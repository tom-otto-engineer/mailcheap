import "server-only";
import { blockAccount } from "@/lib/account-blocks";
import { BLOCKED_BY } from "@/lib/account-state";
import { sendAlert } from "@/lib/alerts";
import { connectDb } from "@/lib/db";
import { HELD_CAMPAIGN_REASON, HOLD_PAUSE_CODE, holdsNewsletters } from "@/lib/newsletter-hold-rules";
import Campaign from "@/models/Campaign";
import Newsletter from "@/models/Newsletter";

// One newsletter's campaign sends stop: the ones going out pause, and none starts or resumes (lib/sending.js
// queueCampaign) until someone on the account releases the hold. The account's other newsletters, and this one's
// welcome and confirmation emails, keep going. reason: what its owner reads. detail: for the admins only.
// True when this call held it.
export async function holdNewsletter(accountId, newsletterId, { reason, by, detail } = {}) {
	await connectDb();
	const at = new Date();
	const newsletter = await Newsletter.findOneAndUpdate(
		{ accountId, _id: newsletterId, "sendingHold.at": null },
		{ $set: { sendingHold: { at, reason: reason || undefined, by, detail: detail || undefined } } },
		{ projection: { name: 1 } }
	).lean();
	if (!newsletter) return false;
	const { modifiedCount } = await Campaign.updateMany(
		{ accountId, newsletterId, status: "sending" },
		{ $set: { status: "paused", pauseReason: HELD_CAMPAIGN_REASON, pauseCode: HOLD_PAUSE_CODE } }
	);
	const why = [reason, detail].filter(Boolean).join(". ") || "no reason given";
	const paused = modifiedCount === 1 ? "Its send paused." : modifiedCount > 1 ? `Its ${modifiedCount} sends paused.` : "";
	await Promise.all([
		sendAlert({
			accountId: null,
			key: `newsletter-held:${newsletterId}:${at.getTime()}`,
			title: "Newsletter's sending on hold",
			detail: `${newsletter.name}, account ${accountId}, held by ${BLOCKED_BY[by] ?? by}: ${why}.`,
			action: "Its account's other newsletters keep sending.",
			path: `/admin/newsletters/${newsletterId}`,
			cooldownMinutes: 0,
		}),
		sendAlert({
			accountId,
			key: `newsletter-held:${newsletterId}`,
			title: `${newsletter.name}: sending on hold`,
			detail: `${reason ? `${reason}. ` : ""}${paused} No issue of ${newsletter.name} goes out until the hold is released; your other newsletters aren't affected. Check where its recent contacts came from, release the hold, then resume the paused send.`,
			path: "/campaigns",
			cooldownMinutes: 0,
			isUrgent: true,
		}),
	]);
	return true;
}

// The owner's own call, once the list is checked. The sends the hold paused stay paused, each for its owner to resume,
// and the rates that held it count only the emails sent from now (lib/newsletter-hold-rules.js getSettledAt).
// True when this call released it.
export async function releaseNewsletterHold(accountId, newsletterId) {
	await connectDb();
	const { modifiedCount } = await Newsletter.updateOne(
		{ accountId, _id: newsletterId, "sendingHold.at": { $ne: null } },
		{ $unset: { sendingHold: 1 }, $set: { sendingHoldReleasedAt: new Date() } }
	);
	return modifiedCount > 0;
}

// A spam signal over the block level: a spam trap, or bounces or complaints past it. Where newsletters are held and
// the signal names one, that newsletter's sends stop ("held"); anywhere else the whole account does ("blocked").
// Null when it was stopped that way already.
export async function stopSending({ accountId, newsletterId = null, reason, by, detail }) {
	if (holdsNewsletters() && newsletterId) {
		return (await holdNewsletter(accountId, newsletterId, { reason, by, detail })) ? "held" : null;
	}
	return (await blockAccount(accountId, { reason, by, detail })) ? "blocked" : null;
}
