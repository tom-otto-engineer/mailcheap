import { BEEHIIV_PUBLICATION_ID, getSendOwner } from "./send-guards.js";

// After a newsletter's cutover from beehiiv, the emails beehiiv sent before it are still in inboxes, and their
// unsubscribe links still go to beehiiv. Each day, everyone beehiiv lists as unsubscribed (its "inactive" status) is
// unsubscribed on Ombak too (lib/beehiiv-sync.js), for as long as the newsletter stays linked to its publication and
// BEEHIIV_API_KEY is set. beehiiv's list has no "changed since", so every run reads all of it, a page at a time.
export const BEEHIIV_API = "https://api.beehiiv.com/v2";
export const SYNC_PAGE_SIZE = 100;
// The statuses on Ombak that a beehiiv unsubscribe ends. Bounced and complained stay what they are.
export const SYNC_FROM = ["active", "dormant", "pending"];

export function isSyncConfigured(env = process.env) {
	return Boolean(env.BEEHIIV_API_KEY);
}

// Only a newsletter Ombak sends since a cutover, still linked to its publication.
export function isSyncDue(newsletter) {
	return Boolean(newsletter?.cutoverAt) && BEEHIIV_PUBLICATION_ID.test(newsletter?.beehiivPublicationId ?? "") && getSendOwner(newsletter) === "ombak";
}

export function getPageUrl(publicationId, cursor) {
	const url = new URL(`${BEEHIIV_API}/publications/${publicationId}/subscriptions`);
	url.searchParams.set("status", "inactive");
	url.searchParams.set("limit", String(SYNC_PAGE_SIZE));
	if (cursor) url.searchParams.set("cursor", cursor);
	return url.href;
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
	return {
		newsletterId: body.newsletterId,
		cursor: typeof body.cursor === "string" && body.cursor ? body.cursor : null,
		pages: count(body.pages),
		seen: count(body.seen),
		unsubscribed: count(body.unsubscribed),
	};
}
