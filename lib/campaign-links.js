import "server-only";
import { getIssueDay, getSponsorClicks } from "@/lib/sponsor-clicks";
import CampaignLink from "@/models/CampaignLink";
import Sponsorship from "@/models/Sponsorship";

export const MAX_CAMPAIGN_LINKS = 200;

// A raw count, scanners' visits in, or null for a link or an issue counted before raw counts existed: it then has
// none, or fewer than the readers' own.
function toRaw(raw, counted) {
	return Number.isInteger(raw) && raw >= (counted ?? 0) ? raw : null;
}

// A sent campaign's clicked links, most clicked first, and whether they hold every click of its send: one that
// started before clicks were counted per link has them since the first one counted, or since it was resumed. Each has
// its readers' clicks and, as rawClicks and rawClickers, the same with link scanners' visits in; a link only scanners
// followed is there with no clicks.
export async function findCampaignLinks(campaign) {
	const links = await CampaignLink.find({ accountId: campaign.accountId, campaignId: campaign._id })
		.sort({ clickers: -1, clicks: -1, rawClickers: -1, url: 1 })
		.limit(MAX_CAMPAIGN_LINKS)
		.lean();
	const { clickers = 0, rawClickers, countedAt } = campaign.links ?? {};
	const isComplete = Boolean(countedAt && campaign.startedAt && new Date(countedAt) <= new Date(campaign.startedAt));
	const firstCounted = [countedAt, ...links.map(({ createdAt }) => createdAt)]
		.filter(Boolean)
		.reduce((earliest, date) => (!earliest || new Date(date) < new Date(earliest) ? date : earliest), null);
	const counted = links.map(toCounted);
	return {
		clickers,
		rawClickers: toRaw(rawClickers, clickers),
		isComplete,
		countedSince: isComplete ? null : firstCounted,
		links: counted,
		sponsors: await findSponsorClicks(campaign, counted),
	};
}

function toCounted({ key, url, clicks, clickers, rawClicks, rawClickers, sponsorshipId }) {
	return {
		key,
		url,
		clicks,
		clickers,
		rawClicks: toRaw(rawClicks, clicks),
		rawClickers: toRaw(rawClickers, clickers),
		...(sponsorshipId && { sponsorshipId: String(sponsorshipId) }),
	};
}

// The sponsors of the day a campaign went out and the clicks its links got them (lib/sponsor-clicks.js). links: the
// campaign's, from findCampaignLinks.
export async function findSponsorClicks(campaign, links) {
	const day = getIssueDay(campaign);
	if (!day) return [];
	const sponsorships = await Sponsorship.find({
		accountId: campaign.accountId,
		newsletterId: campaign.newsletterId,
		deletedAt: null,
		runsOn: { $gte: day.since, $lt: day.until },
	})
		.sort({ runsOn: 1, _id: 1 })
		.limit(50)
		.lean();
	return getSponsorClicks(sponsorships, links);
}
