import { scoped } from "@/lib/account-scope";
import { getLinkKey, normalizeLink } from "@/lib/link-stats";
import CampaignLink from "@/models/CampaignLink";
import Sponsorship from "@/models/Sponsorship";

// Which of an issue's links are its sponsors': the link of each sponsorship put in it with the Sponsor block
// (place_sponsorship), by the key its clicks count under (models/CampaignLink.js). A link two of them share counts
// as the first's. Map(linkKey → sponsorshipId).
export async function findSponsorLinkKeys(account, campaignId) {
	const rows = await Sponsorship.find(scoped(account, { campaignId, deletedAt: null }), { url: 1 })
		.sort({ _id: 1 })
		.limit(20)
		.lean();
	return toSponsorLinkKeys(rows);
}

export function toSponsorLinkKeys(sponsorships) {
	const keys = new Map();
	for (const { _id, url } of sponsorships) {
		const link = normalizeLink(url);
		if (link && !keys.has(getLinkKey(link))) keys.set(getLinkKey(link), String(_id));
	}
	return keys;
}

// Each sponsorship's clicks (ObjectIds) across the issues it ran in, once clicks carry it: { [sponsorshipId]: { clicks, clickers } }.
export async function sumSponsorClicks(account, sponsorshipIds) {
	if (!sponsorshipIds.length) return {};
	const { accountId } = scoped(account);
	const rows = await CampaignLink.aggregate([
		{ $match: { accountId, sponsorshipId: { $in: sponsorshipIds } } },
		{ $group: { _id: "$sponsorshipId", clicks: { $sum: "$clicks" }, clickers: { $sum: "$clickers" } } },
	]);
	return Object.fromEntries(rows.map((row) => [String(row._id), { clicks: row.clicks, clickers: row.clickers }]));
}
