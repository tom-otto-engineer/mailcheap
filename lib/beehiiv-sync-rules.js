import { BEEHIIV_PUBLICATION_ID, getSendOwner } from "./send-guards.js";

// Keeping a newsletter that moves from beehiiv in step with it (lib/beehiiv-sync.js), for as long as it stays linked
// to its publication and BEEHIIV_API_KEY is set. beehiiv's list has no "changed since", so every run reads all of it,
// a page at a time.
//
// Before the cutover ("mirror"): beehiiv still sends, and Ombak holds a copy of its whole list so the cutover only
// changes who sends. Each day every subscription is read with its statistics and custom fields: new ones are added,
// whoever left or bounced there is stopped here, whoever came back there comes back here, and the run ends with how
// the two lists compare. Ombak sends these readers nothing meanwhile (lib/send-guards.js).
//
// After it ("unsubscribes"): the emails beehiiv sent before are still in inboxes, and their unsubscribe links still
// go to beehiiv. Each day everyone beehiiv lists as unsubscribed (its "inactive" status) is unsubscribed here too.
export const BEEHIIV_API = "https://api.beehiiv.com/v2";
export const SYNC_PAGE_SIZE = 100;
// The statuses on Ombak that a beehiiv unsubscribe ends. Bounced and complained stay what they are.
export const SYNC_FROM = ["active", "dormant", "pending"];

export function isSyncConfigured(env = process.env) {
	return Boolean(env.BEEHIIV_API_KEY);
}

// The run a newsletter is due: "mirror" while beehiiv sends it, "unsubscribes" once Ombak does since a cutover, null
// when it isn't linked or never moved.
export function getSyncMode(newsletter) {
	if (!BEEHIIV_PUBLICATION_ID.test(newsletter?.beehiivPublicationId ?? "")) return null;
	if (getSendOwner(newsletter) === "beehiiv") return "mirror";
	return newsletter?.cutoverAt ? "unsubscribes" : null;
}

export function isSyncDue(newsletter) {
	return getSyncMode(newsletter) === "unsubscribes";
}

export function getPageUrl(publicationId, cursor, mode = "unsubscribes") {
	const url = new URL(`${BEEHIIV_API}/publications/${publicationId}/subscriptions`);
	if (mode === "mirror") {
		url.searchParams.set("status", "all");
		url.searchParams.append("expand[]", "stats");
		url.searchParams.append("expand[]", "custom_fields");
	} else {
		url.searchParams.set("status", "inactive");
	}
	url.searchParams.set("limit", String(SYNC_PAGE_SIZE));
	if (cursor) url.searchParams.set("cursor", cursor);
	return url.href;
}

// beehiiv's statuses as Ombak's, the way a beehiiv export is imported (lib/csv-import.js). "unset" is a contact with
// no subscription to the newsletter: not copied.
export const MIRROR_STATUSES = {
	active: "active",
	inactive: "unsubscribed",
	invalid: "bounced",
	pending: "dormant",
	validating: "dormant",
	needs_attention: "dormant",
	paused: "dormant",
};
// The statuses there that explain a dormant or unsubscribed contact here: when beehiiv says active again, they're back.
export const REVIVABLE_FROM = Object.keys(MIRROR_STATUSES).filter((status) => !["active", "invalid"].includes(status));

const text = (value, max = 300) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined);
const rate = (value) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(value / 100, 1) : undefined);

// One subscription as the import's row (lib/contact-import.js) plus what only beehiiv knows, or null when it isn't
// copied. contactFields: the account's own; a custom field matches one by its key or its label, without case, and a
// "first name" field is the contact's first name.
export function toMirrorRow(subscription, contactFields = []) {
	const email = typeof subscription?.email === "string" ? subscription.email.trim().toLowerCase() : "";
	const status = MIRROR_STATUSES[subscription?.status];
	if (!email.includes("@") || !status) return null;
	const fields = {};
	let firstName;
	for (const field of Array.isArray(subscription.custom_fields) ? subscription.custom_fields : []) {
		const name = typeof field?.name === "string" ? field.name.trim().toLowerCase() : "";
		if (!name || (typeof field.value !== "string" && typeof field.value !== "number")) continue;
		if (/^first[\s_-]?name$/.test(name)) firstName = String(field.value);
		const match = contactFields.find(({ key, label }) => key === name || String(label ?? "").toLowerCase() === name);
		if (match) fields[match.key] = field.value;
	}
	const created = Number.isFinite(subscription.created) && subscription.created > 0 ? new Date(subscription.created * 1000) : undefined;
	const stats = subscription.stats ?? {};
	const signup = {
		utmSource: text(subscription.utm_source)?.toLowerCase(),
		utmMedium: text(subscription.utm_medium)?.toLowerCase(),
		utmCampaign: text(subscription.utm_campaign)?.toLowerCase(),
		utmContent: text(subscription.utm_content)?.toLowerCase(),
		utmTerm: text(subscription.utm_term)?.toLowerCase(),
		referrer: text(subscription.referring_site, 500),
	};
	return {
		row: {
			email,
			status,
			source: "beehiiv",
			...(created && { subscribedAt: created }),
			...(Number.isInteger(stats.emails_received) && stats.emails_received >= 0 && { emailsReceived: stats.emails_received }),
			...(rate(stats.open_rate) !== undefined && { openRate: rate(stats.open_rate) }),
			...(rate(stats.click_through_rate) !== undefined && { clickRate: rate(stats.click_through_rate) }),
			...(firstName && { firstName }),
			...(Array.isArray(subscription.tags) && subscription.tags.length > 0 && { tags: subscription.tags.filter((tag) => typeof tag === "string") }),
			...(Object.keys(fields).length > 0 && { fields }),
		},
		beehiiv: {
			status: subscription.status,
			...(text(subscription.id, 80) && { id: text(subscription.id, 80) }),
			...(text(subscription.utm_channel, 40) && { channel: text(subscription.utm_channel, 40) }),
			...(text(subscription.referral_code, 80) && { referralCode: text(subscription.referral_code, 80) }),
		},
		signup: Object.values(signup).some(Boolean) ? Object.fromEntries(Object.entries(signup).filter(([, value]) => value)) : null,
	};
}

// A page of the whole list: its rows to copy, and how many subscriptions of each status it held.
export function readMirrorPage(json, contactFields = []) {
	if (!Array.isArray(json?.data)) return { problem: "beehiiv's answer isn't a list of subscriptions" };
	const byStatus = {};
	const byEmail = new Map();
	for (const subscription of json.data) {
		const status = typeof subscription?.status === "string" ? subscription.status : "unknown";
		byStatus[status] = (byStatus[status] ?? 0) + 1;
		const mapped = toMirrorRow(subscription, contactFields);
		if (mapped && !byEmail.has(mapped.row.email)) byEmail.set(mapped.row.email, mapped);
	}
	const nextCursor = json.has_more === true && typeof json.next_cursor === "string" && json.next_cursor ? json.next_cursor : null;
	return { rows: [...byEmail.values()], byStatus, nextCursor };
}

// How the two lists compare once a mirror run has read all of beehiiv's: the people who get emails on each, on
// both, and on one only. Only on beehiiv: addresses Ombak won't email (suppressed, undeliverable, a role or disposable
// address) or doesn't have yet. Only on Ombak: active here and not active there, which a mirror shouldn't have.
export function getDrift({ beehiivByStatus = {}, ombakByStatus = {}, activeOnBoth = 0 }) {
	const beehiivActive = beehiivByStatus.active ?? 0;
	const ombakActive = ombakByStatus.active ?? 0;
	return {
		beehiivTotal: Object.values(beehiivByStatus).reduce((sum, count) => sum + count, 0),
		beehiivActive,
		ombakActive,
		activeOnBoth,
		activeOnlyOnBeehiiv: Math.max(0, beehiivActive - activeOnBoth),
		activeOnlyOnOmbak: Math.max(0, ombakActive - activeOnBoth),
	};
}

// A page of beehiiv's answer: the addresses it holds, lowercased, and the cursor of the next page, null on the last.
// Rows of another status are left out, whatever the filter returned. An answer that isn't a page is a problem: the
// caller stops instead of taking it for an empty list.
export function readPage(json) {
	if (!Array.isArray(json?.data)) return { problem: "beehiiv's answer isn't a list of subscriptions" };
	const emails = [];
	for (const row of json.data) {
		if (row?.status !== "inactive" || typeof row.email !== "string") continue;
		const email = row.email.trim().toLowerCase();
		if (email.includes("@")) emails.push(email);
	}
	const nextCursor = json.has_more === true && typeof json.next_cursor === "string" && json.next_cursor ? json.next_cursor : null;
	return { emails: [...new Set(emails)], nextCursor };
}

// Whom a page unsubscribes: this newsletter's contacts with those addresses who were subscribed before the cutover.
// Someone who signed up on Ombak after it chose again, and an old unsubscribe on beehiiv doesn't undo that.
export function getUnsubscribeFilter(newsletter, emails) {
	return {
		accountId: newsletter.accountId,
		newsletterId: newsletter._id,
		email: { $in: emails },
		subscribedAt: { $lte: newsletter.cutoverAt },
	};
}

// The job's state between steps, or null when it isn't one.
export function readSyncJob(body) {
	if (typeof body?.newsletterId !== "string" || !/^[a-f0-9]{24}$/.test(body.newsletterId)) return null;
	const count = (value) => (Number.isInteger(value) && value >= 0 ? value : 0);
	const startedAt = typeof body.startedAt === "string" && Number.isFinite(Date.parse(body.startedAt)) ? body.startedAt : null;
	const byStatus = {};
	for (const [status, value] of Object.entries(body.byStatus && typeof body.byStatus === "object" ? body.byStatus : {})) {
		if (/^[a-z_]{1,30}$/.test(status)) byStatus[status] = count(value);
	}
	return {
		newsletterId: body.newsletterId,
		mode: body.mode === "mirror" ? "mirror" : "unsubscribes",
		startedAt,
		cursor: typeof body.cursor === "string" && body.cursor ? body.cursor : null,
		pages: count(body.pages),
		seen: count(body.seen),
		unsubscribed: count(body.unsubscribed),
		created: count(body.created),
		revived: count(body.revived),
		leftOut: count(body.leftOut),
		byStatus,
	};
}

// A cutover with the copy running wants a fresh one: a mirror run that finished within this long.
export const FRESH_SYNC_MS = 24 * 60 * 60 * 1000;
export const STALE_SYNC_PROBLEM =
	"Copy beehiiv's list one last time first: once signups go to Ombak, run sync_beehiiv, wait for it to finish, then switch";

export function isSyncFresh(newsletter, now = Date.now()) {
	const last = newsletter?.beehiivSync?.last;
	if (last?.mode !== "mirror" || !last.finishedAt) return false;
	return now - new Date(last.finishedAt).getTime() < FRESH_SYNC_MS;
}

// beehiiv's webhooks, so a signup, a confirmation or an unsubscribe there reaches Ombak at once instead of with the next
// daily copy. beehiiv sends them through Svix: each carries an ID, a time and a signature of both with the body, made
// with the endpoint's signing secret (whsec_..., one per endpoint, so BEEHIIV_WEBHOOK_SECRET lists one per
// publication, separated by commas).
const WEBHOOK_TOLERANCE_SECONDS = 300;
const SUBSCRIPTION_ID = /^sub_[0-9a-fA-F-]{8,60}$/;

export function getWebhookSecrets(env = process.env) {
	return String(env.BEEHIIV_WEBHOOK_SECRET ?? "")
		.split(",")
		.map((secret) => secret.trim())
		.filter(Boolean);
}

// Whether one of the secrets signed this body, recently. hmac: (key bytes, text) => base64, so this file stays free of
// Node's crypto for the tests and the browser bundle.
export function isWebhookSigned({ id, timestamp, signature, body, secrets, hmac, now = Date.now() }) {
	const seconds = Number(timestamp);
	if (!id || !signature || !Number.isFinite(seconds) || Math.abs(now / 1000 - seconds) > WEBHOOK_TOLERANCE_SECONDS) return false;
	const given = String(signature)
		.split(" ")
		.map((part) => part.split(","))
		.filter(([version, value]) => version === "v1" && value)
		.map(([, value]) => value);
	return secrets.some((secret) => {
		const expected = hmac(secret.replace(/^whsec_/, ""), `${id}.${timestamp}.${body}`);
		return given.some((value) => value.length === expected.length && isSameText(value, expected));
	});
}

function isSameText(a, b) {
	let difference = 0;
	for (let index = 0; index < a.length; index += 1) difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
	return difference === 0;
}

// What a webhook says changed: the publication and the subscription to read again from beehiiv, whose own answer is
// what gets copied. Null for any event that isn't about one subscription.
export function readWebhookEvent(json) {
	if (typeof json?.event_type !== "string" || !json.event_type.startsWith("subscription.")) return null;
	const { id, publication_id: publicationId } = json.data ?? {};
	if (!SUBSCRIPTION_ID.test(id ?? "") || !BEEHIIV_PUBLICATION_ID.test(publicationId ?? "")) return null;
	return { type: json.event_type, subscriptionId: id, publicationId };
}

export function getSubscriptionUrl(publicationId, subscriptionId) {
	const url = new URL(`${BEEHIIV_API}/publications/${publicationId}/subscriptions/${subscriptionId}`);
	url.searchParams.append("expand[]", "stats");
	url.searchParams.append("expand[]", "custom_fields");
	return url.href;
}
