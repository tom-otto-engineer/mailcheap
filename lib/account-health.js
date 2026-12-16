import "server-only";
import { blockAccount } from "@/lib/account-blocks";
import { sendAlert } from "@/lib/alerts";
import { connectDb } from "@/lib/db";
import { getSettledAt, holdsNewsletters, isHeld } from "@/lib/newsletter-hold-rules";
import { holdNewsletter } from "@/lib/newsletter-holds";
import { getAccountCheckWindow, getAccountRateProblem } from "@/lib/sending-rules";
import Account from "@/models/Account";
import Message from "@/models/Message";
import Newsletter from "@/models/Newsletter";

// A burst of bounces runs the check once a minute at most, not once per event.
const CHECK_INTERVAL_MS = 60_000;
const WARNING_COOLDOWN_MINUTES = 24 * 60;
const COUNTED_KINDS = ["campaign", "last-chance", "welcome", "confirmation"];

async function claimCheck(accountId, now) {
	const cutoff = new Date(now.getTime() - CHECK_INTERVAL_MS);
	const { modifiedCount } = await Account.updateOne(
		{ _id: accountId, $or: [{ "health.checkedAt": { $lt: cutoff } }, { "health.checkedAt": null }] },
		{ $set: { "health.checkedAt": now } }
	);
	return modifiedCount > 0;
}

export async function countRecentSends(accountId, since, newsletterId = null) {
	const [counts] = await Message.aggregate([
		{ $match: { accountId, ...(newsletterId && { newsletterId }), sentAt: { $gte: since }, kind: { $in: COUNTED_KINDS } } },
		{
			$group: {
				_id: null,
				sent: { $sum: 1 },
				delivered: { $sum: { $cond: [{ $ifNull: ["$deliveredAt", false] }, 1, 0] } },
				bounced: { $sum: { $cond: [{ $ifNull: ["$bouncedAt", false] }, 1, 0] } },
				complained: { $sum: { $cond: [{ $ifNull: ["$complainedAt", false] }, 1, 0] } },
			},
		},
	]);
	return { sent: counts?.sent ?? 0, delivered: counts?.delivered ?? 0, bounced: counts?.bounced ?? 0, complained: counts?.complained ?? 0 };
}

function warn(accountId, reason, newsletter = null) {
	return sendAlert({
		accountId,
		key: newsletter ? `rates-warning:${newsletter._id}` : "rates-warning",
		title: newsletter ? `${newsletter.name}: bounces or complaints are high` : "Bounces or complaints are high",
		detail: reason,
		path: "/",
		cooldownMinutes: WARNING_COOLDOWN_MINUTES,
	});
}

// Where newsletters are held (lib/newsletter-holds.js), the same levels judge each newsletter's own last days: one
// over the block level is held, one over the pause level warns its owner, and the others keep sending. A held one
// isn't judged again until its hold is released, and then only on the emails sent since. The worst level found.
async function checkNewsletters(account, now) {
	const newsletters = await Newsletter.find({ accountId: account._id }).select({ name: 1, sendingHold: 1, sendingHoldReleasedAt: 1 }).lean();
	let level = null;
	let reason = null;
	for (const newsletter of newsletters) {
		if (isHeld(newsletter)) continue;
		const { since, where } = getAccountCheckWindow(now, getSettledAt(account, newsletter));
		const problem = getAccountRateProblem(await countRecentSends(account._id, since, newsletter._id), where);
		if (!problem) continue;
		// Its owner reads about one newsletter, not the account.
		const text = problem.reason.replace("the account is blocked", "this newsletter's sending is put on hold");
		if (problem.level === "block") await holdNewsletter(account._id, newsletter._id, { reason: text, by: "rates" });
		else await warn(account._id, text, newsletter);
		if (problem.level === "block" || !level) [level, reason] = [problem.level, text];
	}
	return { level, reason };
}

// After each bounce or complaint: per-campaign limits catch one bad send, this catches an account whose sends
// are each just under them. Over the block level, the whole account is blocked until an admin unblocks it; over the
// pause level, its owner is warned at most once a day. A self-hosted server judges each newsletter instead
// (checkNewsletters). isUrgent: runs even within a minute of the last check.
export async function checkAccountHealth(accountId, { now = new Date(), isUrgent = false } = {}) {
	await connectDb();
	if (!(await claimCheck(accountId, now)) && !isUrgent) return null;
	const account = await Account.findById(accountId).select({ unblockedAt: 1 }).lean();
	const { since, where } = getAccountCheckWindow(now, account?.unblockedAt);
	const counts = await countRecentSends(accountId, since);
	const ratio = (value) => (counts.sent ? value / counts.sent : 0);
	await Account.updateOne(
		{ _id: accountId },
		{
			$set: {
				"health.sent": counts.sent,
				"health.delivered": counts.delivered,
				"health.bounceRate": ratio(counts.bounced),
				"health.complaintRate": ratio(counts.complained),
			},
		}
	);
	if (holdsNewsletters()) return { ...counts, ...(await checkNewsletters({ _id: accountId, unblockedAt: account?.unblockedAt }, now)) };
	const problem = getAccountRateProblem(counts, where);
	if (problem?.level === "block") await blockAccount(accountId, { reason: problem.reason, by: "rates" });
	if (problem?.level === "pause") await warn(accountId, problem.reason);
	return { ...counts, level: problem?.level ?? null, reason: problem?.reason ?? null };
}
