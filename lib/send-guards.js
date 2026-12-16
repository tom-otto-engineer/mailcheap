import { createHash } from "node:crypto";

// Duplicate protection beyond one campaign, and which system sends a newsletter's emails.
//
// Issue keys: each campaign email carries the keys of the issue it is (models/Message.js issueKeys), and a unique index
// on (newsletterId, issueKeys, email) lets the database refuse a second email of the same issue to the same address,
// whichever campaign it comes from. An issue is the same when it's a copy of it (Campaign.issueId, kept by
// duplicate_campaign) or when its content is the same, whatever its subject says.
//
// Send owner: a newsletter moving from beehiiv is still sent by beehiiv until its cutover. While it is, Ombak sends its
// readers nothing, only tests, so nobody is on two systems at once.

export const SEND_OWNERS = ["ombak", "beehiiv"];

export const DUPLICATE_ISSUE_ERROR = "This reader already got this issue";
export const BEEHIIV_OWNER_PROBLEM =
	"This newsletter's emails still go out from beehiiv. Switch it to Ombak at the cutover to send it from here.";
export const GUARD_MISSING_PROBLEM =
	"Duplicate protection isn't set up on the database, so nothing is sent. An admin has been told.";

// Every unique index a campaign send relies on, by its key. Missing any, sends stop.
export const REQUIRED_MESSAGE_INDEXES = [
	{ name: "one email per contact per campaign", key: { campaignId: 1, contactId: 1 } },
	{ name: "one email per address per issue", key: { newsletterId: 1, issueKeys: 1, email: 1 } },
];

// The text an issue's content hashes from: its format and its body, with runs of white space as one space, so saving a
// copy again or an editor's line breaks don't make a new issue. The subject is left out: the same issue under a new
// subject is still the same issue for whoever got it.
function contentText(campaign) {
	const body = campaign?.format === "markdown" ? campaign?.markdown : campaign?.html;
	return String(body ?? "")
		.replace(/\s+/g, " ")
		.trim();
}

// The keys a campaign's emails carry: its issue (the campaign it was copied from, else itself) and its content's hash.
// An empty body has no content key: two empty drafts aren't the same issue. Without an _id there's no issue key, and
// the caller refuses to send it.
export function getIssueKeys(campaign) {
	const keys = [];
	const issueId = campaign?.issueId ?? campaign?._id;
	if (issueId) keys.push(`issue:${String(issueId)}`);
	const text = contentText(campaign);
	if (text) keys.push(`content:${createHash("sha256").update(`${campaign.format ?? ""}\n${text}`).digest("hex")}`);
	return keys;
}

// Who sends a newsletter's emails. One linked to a beehiiv publication stays with beehiiv until it's switched: a link
// alone never moves its readers.
export function getSendOwner(newsletter) {
	if (SEND_OWNERS.includes(newsletter?.sendOwner)) return newsletter.sendOwner;
	return newsletter?.beehiivPublicationId ? "beehiiv" : "ombak";
}

export function getSendOwnerProblem(newsletter) {
	return getSendOwner(newsletter) === "ombak" ? null : BEEHIIV_OWNER_PROBLEM;
}

function sameKey(a, b) {
	const left = Object.entries(a ?? {});
	const right = Object.entries(b ?? {});
	return left.length === right.length && left.every(([field, value], index) => right[index]?.[0] === field && right[index]?.[1] === value);
}

// The required indexes the collection's list lacks: each must be there, unique, with the same key in the same order.
export function findMissingIndexes(indexes) {
	return REQUIRED_MESSAGE_INDEXES.filter(({ key }) => !(indexes ?? []).some((index) => index.unique && sameKey(index.key, key)));
}

export function isDuplicateKeyError(error) {
	if (error?.code === 11000) return true;
	const codes = (error?.writeErrors ?? []).map(({ err, code }) => err?.code ?? code);
	return codes.length > 0 && codes.every((code) => code === 11000);
}

export const BEEHIIV_PUBLICATION_ID = /^pub_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const CUTOVER_CONFIRMATION_NEEDED =
	"Moving a newsletter's emails from beehiiv to Ombak is the cutover: send confirmCutover once beehiiv has stopped sending it";

// The change set_send_owner makes: { set, unset } for the newsletter, or { problem }. Linking a publication never moves
// the emails; moving them from beehiiv to Ombak takes confirmCutover and suppressionsImported, and moving them back to
// beehiiv after a cutover takes unsubscribesReturned.
export const SUPPRESSIONS_CONFIRMATION_NEEDED =
	"Import beehiiv's bounced, complained and suppressed addresses as suppressions first, then send suppressionsImported";

// Once Ombak has sent a newsletter, the people who left there (unsubscribed, bounced, complained) are unknown to
// beehiiv: sending from beehiiv again would email them.
export const RETURN_CONFIRMATION_NEEDED =
	"Moving its emails back to beehiiv: first unsubscribe on beehiiv everyone who unsubscribed, bounced or complained on Ombak since the cutover, then send unsubscribesReturned";

export function getSendOwnerChange(
	newsletter,
	{ beehiivPublicationId, sendOwner, confirmCutover = false, suppressionsImported = false, unsubscribesReturned = false, now = new Date() } = {}
) {
	const next = {
		beehiivPublicationId: beehiivPublicationId === undefined ? (newsletter?.beehiivPublicationId ?? null) : beehiivPublicationId,
		sendOwner: sendOwner === undefined ? (newsletter?.sendOwner ?? null) : sendOwner,
	};
	if (next.beehiivPublicationId !== null && !BEEHIIV_PUBLICATION_ID.test(next.beehiivPublicationId)) {
		return { problem: "A beehiiv publication ID looks like pub_ followed by a UUID" };
	}
	if (sendOwner !== undefined && !SEND_OWNERS.includes(sendOwner)) return { problem: `sendOwner is one of ${SEND_OWNERS.join(", ")}` };
	// Linked to beehiiv with no owner set, the link alone keeps beehiiv as the sender: say so in the document.
	if (next.beehiivPublicationId && !next.sendOwner) next.sendOwner = "beehiiv";
	const before = getSendOwner(newsletter);
	const after = getSendOwner(next);
	if (before === "beehiiv" && after === "ombak" && !confirmCutover) return { problem: CUTOVER_CONFIRMATION_NEEDED };
	// A hard gate: no SES send to a moved list before beehiiv's suppressions are on Ombak's.
	if (before === "beehiiv" && after === "ombak" && !suppressionsImported) return { problem: SUPPRESSIONS_CONFIRMATION_NEEDED };
	if (before === "ombak" && after === "beehiiv" && newsletter?.cutoverAt && !unsubscribesReturned) return { problem: RETURN_CONFIRMATION_NEEDED };
	const set = {};
	const unset = {};
	for (const [field, value] of Object.entries(next)) {
		if (value === null) unset[field] = 1;
		else set[field] = value;
	}
	// When the cutover happened: who left beehiiv since is copied over each day (lib/beehiiv-sync.js), and whoever
	// signed up on Ombak after it is left alone.
	if (before === "beehiiv" && after === "ombak") set.cutoverAt = now;
	return { set, unset, sendOwner: after, beehiivPublicationId: next.beehiivPublicationId };
}
