import { getCountryName } from "../countries.js";
import { isPlainObject } from "../validation.js";

// beehiiv's address for adding a subscriber, POST /v2/publications/<id>/subscriptions, so a site that signs people up on
// beehiiv moves to Ombak by changing the host and the key. Its body becomes add_contact's input and add_contact's
// output becomes beehiiv's answer. A beehiiv publication ID (pub_...) picks the newsletter linked to it (set_send_owner),
// else the key's account's first newsletter; an Ombak newsletter's ID or slug picks that one.

const BEEHIIV_STATUSES = { active: "active", pending: "validating" };
export const CONSENT_BASES = ["explicit", "implied"];
const MAX_REGION = 100;
const MAX_CONSENT_TEXT = 500;
// The custom fields a signup's own app sends about where the person was and what they agreed to. They go on the
// contact's consent record whether or not the account has a field of that name.
const GEO_FIELDS = { country: "country", geo_country: "country", region: "region", geo_region: "region" };
const CONSENT_FIELDS = { consent_basis: "consentBasis", consent_text: "consentText", signup_source: "source" };

// What a body says about the signup's place and consent, from its custom fields and, for the consent, its own
// consent_basis and consent_text: { country, region, consentBasis, consentText, source }, each only when valid.
export function readConsentDetails(body) {
	const found = {};
	for (const field of Array.isArray(body?.custom_fields) ? body.custom_fields : []) {
		const name = typeof field?.name === "string" ? field.name.trim().toLowerCase() : "";
		const key = GEO_FIELDS[name] ?? CONSENT_FIELDS[name];
		if (key && typeof field.value === "string" && field.value.trim() && found[key] === undefined) found[key] = field.value.trim();
	}
	for (const [name, key] of [["consent_basis", "consentBasis"], ["consent_text", "consentText"]]) {
		if (typeof body?.[name] === "string" && body[name].trim()) found[key] = body[name].trim();
	}
	const country = found.country?.toUpperCase();
	const basis = found.consentBasis?.toLowerCase();
	return {
		...(getCountryName(country) && { country }),
		...(found.region && found.region.length <= MAX_REGION && { region: found.region }),
		...(CONSENT_BASES.includes(basis) && { consentBasis: basis }),
		...(found.consentText && { consentText: found.consentText.slice(0, MAX_CONSENT_TEXT) }),
		...(found.source && found.source.length <= 100 && { source: found.source }),
	};
}

// custom_fields: beehiiv's [{ name, value }]. A name matches an account field by its key or its label, without case;
// others are left out, as beehiiv leaves out fields the publication doesn't have, except the place and consent ones
// (readConsentDetails). double_opt_override "on" asks this person to confirm whatever the newsletter's setting, and
// send_welcome_email false skips their welcome email.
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
		...readConsentDetails(body),
		...(body.double_opt_override === "on" && { confirm: true }),
		...(body.send_welcome_email === false && { welcome: false }),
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

// PUT /v2/publications/<id>/subscriptions/by_email/<email>, as the same sites use it: unsubscribe true unsubscribes the
// person, and the place custom fields fill in what their contact has none of. Null for a body that isn't an object.
export function toSubscriptionUpdate(body) {
	if (!isPlainObject(body)) return null;
	const { country, region } = readConsentDetails(body);
	return { unsubscribe: body.unsubscribe === true, ...(country && { country }), ...(region && { region }) };
}
