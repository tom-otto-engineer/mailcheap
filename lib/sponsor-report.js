import "server-only";
import mongoose from "mongoose";
import { findCampaignLinks } from "@/lib/campaign-links";
import { connectDb } from "@/lib/db";
import { getIssueDay, getSponsorLinks } from "@/lib/sponsor-clicks";
import { reachedOf, toOpenStats } from "@/lib/report-stats";
import Campaign from "@/models/Campaign";
import Newsletter from "@/models/Newsletter";
import Sponsorship from "@/models/Sponsorship";

const SENT = { status: { $in: ["sending", "sent"] }, publishTo: { $ne: "web" } };
const ISSUE_FIELDS = { subject: 1, status: 1, stats: 1, links: 1, startedAt: 1, scheduledAt: 1, realOpensCountedAt: 1, newsletterId: 1, accountId: 1 };

// What a sponsor's report link shows (app/sponsor/[token]): the sponsorship, its newsletter's name and the issue it ran
// in, with the issue's reach and opens and the sponsor's links' clicks, readers' (real) and with link scanners' visits
// in (raw). Totals only, never a reader. null when the sponsorship is gone.
export async function getSponsorReport({ accountId, sponsorshipId }) {
	await connectDb();
	const account = new mongoose.Types.ObjectId(accountId);
	const sponsorship = await Sponsorship.findOne({ accountId: account, _id: new mongoose.Types.ObjectId(sponsorshipId), deletedAt: null }).lean();
	if (!sponsorship || sponsorship.status === "canceled") return null;
	const [newsletter, issue] = await Promise.all([
		Newsletter.findOne({ accountId: account, _id: sponsorship.newsletterId }, { name: 1 }).lean(),
		findIssue(sponsorship),
	]);
	if (!newsletter) return null;

	const report = {
		sponsor: { name: sponsorship.name, url: sponsorship.url ?? null, runsOn: sponsorship.runsOn, audience: sponsorship.audience ?? null },
		newsletter: { name: newsletter.name },
		issue: null,
	};
	if (!issue) return report;

	const stats = toOpenStats(issue.campaign);
	const links = issue.links.map(({ url, clicks, clickers, rawClicks }) => ({ url, clicks: clicks ?? 0, clickers: clickers ?? 0, rawClicks }));
	return {
		...report,
		issue: {
			subject: issue.campaign.subject,
			sentAt: issue.campaign.startedAt ?? null,
			isSending: issue.campaign.status === "sending",
			reached: reachedOf(stats),
			opened: stats.opened ?? 0,
			clicks: links.reduce((sum, link) => sum + link.clicks, 0),
			rawClicks: links.some((link) => link.rawClicks == null) ? null : links.reduce((sum, link) => sum + link.rawClicks, 0),
			links,
		},
	};
}

// The issue the sponsor ran in: the one its Sponsor block was put in, else, of the newsletter's issues sent on its
// day, the one whose links are most the sponsor's.
async function findIssue(sponsorship) {
	const { accountId, newsletterId, campaignId } = sponsorship;
	let candidates = [];
	if (campaignId) {
		candidates = await Campaign.find({ accountId, _id: campaignId, ...SENT }, ISSUE_FIELDS).lean();
	} else {
		const day = getIssueDay({ startedAt: sponsorship.runsOn });
		candidates = await Campaign.find({ accountId, newsletterId, ...SENT, startedAt: { $gte: day.since, $lt: day.until } }, ISSUE_FIELDS)
			.sort({ startedAt: 1 })
			.limit(10)
			.lean();
	}
	let best = null;
	for (const campaign of candidates) {
		const { links } = await findCampaignLinks(campaign);
		const own = getSponsorLinks(sponsorship, links);
		const clicks = own.reduce((sum, link) => sum + (link.rawClicks ?? link.clicks ?? 0), 0);
		if (!best || (own.length > 0 && clicks > best.clicks) || (best.links.length === 0 && own.length > 0)) best = { campaign, links: own, clicks };
	}
	return best;
}
