import { isPlainObject } from "../validation.js";

// beehiiv's address for adding a subscriber, POST /v2/publications/<id>/subscriptions, so a site that signs people up on
// beehiiv moves to Ombak by changing the host and the key. Its body becomes add_contact's input and add_contact's
// output becomes beehiiv's answer. A beehiiv publication ID (pub_...) picks the newsletter linked to it (set_send_owner),
// else the key's account's first newsletter; an Ombak newsletter's ID or slug picks that one.

const BEEHIIV_STATUSES = { active: "active", pending: "validating" };

// custom_fields: beehiiv's [{ name, value }]. A name matches an account field by its key or its label, without case;
// others are left out, as beehiiv leaves out fields the publication doesn't have.
export function toAddContactInput(body, { pub, contactFields = [] } = {}) {
	if (!isPlainObject(body)) return null;
	const fields = {};
	for (const field of Array.isArray(body.custom_fields) ? body.custom_fields : []) {
		const name = typeof field?.name === "string" ? field.name.trim().toLowerCase() : "";
		const match = contactFields.find(({ key, label }) => key === name || String(label ?? "").toLowerCase() === name);
		if (match && (typeof field.value === "string" || typeof field.value === "number")) fields[match.key] = field.value;
	}
	const tags = Array.isArray(body.tags) ? body.tags.filter((tag) => typeof tag === "string") : undefined;
	const text = (value) => (typeof value === "string" ? value : undefined);
	return {
		...(pub && !String(pub).startsWith("pub_") && { newsletter: String(pub) }),
		email: text(body.email) ?? "",
		utm: {
			source: text(body.utm_source),
			medium: text(body.utm_medium),
			campaign: text(body.utm_campaign),
			content: text(body.utm_content),
			term: text(body.utm_term),
		},
		referrer: text(body.referring_site),
		landingPage: text(body.landing_page),
		resubscribe: body.reactivate_existing === true,
		...(Object.keys(fields).length > 0 && { fields }),
		...(tags?.length && { tags }),
	};
}

// add_contact's output as beehiiv's subscription.
export function toBeehiivSubscription(output, input, now = new Date()) {
	return {
		data: {
			id: output.id,
			email: output.email,
			status: BEEHIIV_STATUSES[output.status] ?? "inactive",
			created: Math.floor(now.getTime() / 1000),
			subscription_tier: "free",
			utm_source: input.utm?.source ?? "",
			utm_medium: input.utm?.medium ?? "",
			utm_channel: "api",
			utm_campaign: input.utm?.campaign ?? "",
			referring_site: input.referrer ?? "",
			custom_fields: [],
			tags: input.tags ?? [],
		},
	};
}
