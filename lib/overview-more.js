import "server-only";
import { getCampaignComparison } from "@/lib/campaign-report";
import { toEngagementRates, toOpenStats } from "@/lib/report-stats";
import { DEFAULT_TIME_ZONE, toDateKey } from "@/lib/time-zone";
import Campaign from "@/models/Campaign";
import Contact from "@/models/Contact";

// The overview's sections after its charts: where the period's signups came from, the last issue against the ones
// before it, and the issues each day of the period sent.

const SOURCE_ROWS = 8;
const UNKNOWN_SOURCE = "unknown";
// Imports keep the file's signup date, so their rows aren't signups of the period: an import's contacts created within
// a minute of their signup date are left out, like the subscribers chart does (lib/overview-data.js).
const IMPORT_WINDOW_MS = 60_000;
const SENT_ISSUE = { status: "sent", publishTo: { $ne: "web" } };

// The contacts who signed up from since to until, grouped by where they came from and by UTM source, most first, each
// with how many are still active. Contacts an import brought in at once are left out.
export async function getSignupSources({ accountId, newsletterId, since, until = new Date() }) {
	const [result] = await Contact.aggregate([
		{
			$match: {
				accountId,
				newsletterId,
				subscribedAt: { $gte: since, $lt: until },
				$expr: {
					$not: {
						$and: [
							{ $eq: ["$source", "import"] },
							{ $lt: [{ $abs: { $subtract: ["$subscribedAt", "$createdAt"] } }, IMPORT_WINDOW_MS] },
						],
					},
				},
			},
		},
		{
			$facet: {
				sources: groupBy({ $ifNull: ["$source", UNKNOWN_SOURCE] }),
				utmSources: [{ $match: { "signup.utmSource": { $type: "string" } } }, ...groupBy("$signup.utmSource")],
			},
		},
	]);
	return { sources: toRows(result?.sources), utmSources: toRows(result?.utmSources) };
}

function groupBy(key) {
	return [
		{ $group: { _id: key, count: { $sum: 1 }, active: { $sum: { $cond: [{ $eq: ["$status", "active"] }, 1, 0] } } } },
		{ $sort: { count: -1, _id: 1 } },
		{ $limit: SOURCE_ROWS },
	];
}

function toRows(rows = []) {
	return rows.map(({ _id, count, active }) => ({ name: String(_id), count, active }));
}

// The newsletter's last issue sent by email, with its rates and how they compare with the issues before it (null
// without enough of them). Null before any issue went out.
export async function getLastIssue({ accountId, newsletterId }) {
	const campaign = await Campaign.findOne(
		{ accountId, newsletterId, ...SENT_ISSUE, startedAt: { $ne: null } },
		{ subject: 1, stats: 1, startedAt: 1, sentAt: 1, realOpensCountedAt: 1, accountId: 1, newsletterId: 1 }
	)
		.sort({ startedAt: -1 })
		.lean();
	if (!campaign) return null;
	const stats = toOpenStats(campaign);
	return {
		id: String(campaign._id),
		subject: campaign.subject,
		startedAt: campaign.startedAt,
		stats,
		rates: toEngagementRates(stats),
		comparison: await getCampaignComparison(campaign),
	};
}

// The issues that started sending in each day from since to until, by the day's key in timeZone: { [key]: [{ id,
// subject }] }.
export async function getIssuesByDay({ accountId, newsletterId, since, until = new Date(), timeZone = DEFAULT_TIME_ZONE }) {
	const campaigns = await Campaign.find(
		{ accountId, newsletterId, ...SENT_ISSUE, startedAt: { $gte: since, $lt: until } },
		{ subject: 1, startedAt: 1 }
	)
		.sort({ startedAt: 1 })
		.limit(200)
		.lean();
	const days = {};
	for (const campaign of campaigns) {
		const key = toDateKey(campaign.startedAt, timeZone);
		(days[key] ??= []).push({ id: String(campaign._id), subject: campaign.subject });
	}
	return days;
}
