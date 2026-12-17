// A sponsor's clicks in an issue: the clicks on the issue's links that are the sponsor's. A link is a sponsor's when it
// carries the sponsorship's ID, or, without one, when it opens the site of the sponsor's own link.
const DAY_MS = 86_400_000;

function toSite(url) {
	try {
		return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
	} catch {
		return null;
	}
}

function isSponsorLink(link, sponsorship, site) {
	if (link.sponsorshipId) return String(link.sponsorshipId) === String(sponsorship._id);
	return Boolean(site) && toSite(link.url) === site;
}

// The UTC day an issue went out, as the range sponsorships running on it fall in: { since, until }, or null before it
// has a day.
export function getIssueDay(campaign) {
	const at = campaign?.startedAt ?? campaign?.scheduledAt;
	if (!at) return null;
	const since = new Date(Math.floor(new Date(at).getTime() / DAY_MS) * DAY_MS);
	return { since, until: new Date(since.getTime() + DAY_MS) };
}

// The issue's links that are the sponsorship's. links: as lib/campaign-links.js gives them.
export function getSponsorLinks(sponsorship, links) {
	const site = toSite(sponsorship.url);
	return links.filter((link) => isSponsorLink(link, sponsorship, site));
}

// Each sponsorship with its links' clicks summed: clicks are the readers', rawClicks have link scanners' visits in and
// are null when one of its links was counted before raw counts existed. Canceled ones are left out. links: as
// lib/campaign-links.js gives them.
export function getSponsorClicks(sponsorships, links) {
	return sponsorships
		.filter(({ status }) => status !== "canceled")
		.map((sponsorship) => {
			const own = getSponsorLinks(sponsorship, links);
			return {
				id: String(sponsorship._id),
				name: sponsorship.name,
				audience: sponsorship.audience || null,
				links: own.length,
				clicks: own.reduce((sum, { clicks }) => sum + (clicks ?? 0), 0),
				rawClicks: own.some(({ rawClicks }) => rawClicks == null) ? null : own.reduce((sum, { rawClicks }) => sum + rawClicks, 0),
			};
		});
}
