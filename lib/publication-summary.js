import "server-only";
import { toOpenStats } from "@/lib/report-stats";
import { COMPARED_POSTS, getBeehiivPostsUrl, readBeehiivPosts } from "@/lib/publication-summary-rules";
import { getSendOwner } from "@/lib/send-guards";
import Campaign from "@/models/Campaign";
import Contact from "@/models/Contact";
import Newsletter from "@/models/Newsletter";

// What the overview's top reads (lib/publication-summary-rules.js): the newsletter's posts and each point's signups and
// unsubscribes. Before its cutover, a newsletter moving from beehiiv has its issues sent by beehiiv, so its posts come
// from beehiiv's API, kept a few minutes per server; beehiiv failing leaves them out, never the page.
const SENT_ISSUE = { status: "sent", publishTo: { $ne: "web" } };
const POINT_FORMATS = { day: "%Y-%m-%d", hour: "%Y-%m-%d %H" };
const BEEHIIV_CACHE_MS = 10 * 60 * 1000;
const BEEHIIV_TIMEOUT_MS = 6_000;
const BEEHIIV_PAGES = 3;
const beehiivCache = new Map();

// The posts sent since `since`, newest first, and at least the last COMPARED_POSTS + 1 whenever they were. source: who
// sent them.
export async function getRecentPosts({ accountId, newsletterId, since }) {
	const newsletter = await Newsletter.findOne({ _id: newsletterId, accountId }, { beehiivPublicationId: 1, sendOwner: 1 }).lean();
	if (newsletter && getSendOwner(newsletter) === "beehiiv" && newsletter.beehiivPublicationId && process.env.BEEHIIV_API_KEY) {
		return { source: "beehiiv", posts: await getBeehiivPosts(newsletter.beehiivPublicationId, since) };
	}
	return { source: "ombak", posts: await getOmbakPosts({ accountId, newsletterId, since }) };
}

async function getOmbakPosts({ accountId, newsletterId, since }) {
	const fields = { subject: 1, stats: 1, startedAt: 1, realOpensCountedAt: 1 };
	const filter = { accountId, newsletterId, ...SENT_ISSUE, startedAt: { $ne: null } };
	const [recent, last] = await Promise.all([
		Campaign.find({ ...filter, startedAt: { $gte: since } }, fields).sort({ startedAt: -1 }).limit(500).lean(),
		Campaign.find(filter, fields).sort({ startedAt: -1 }).limit(COMPARED_POSTS + 1).lean(),
	]);
	const byId = new Map([...recent, ...last].map((campaign) => [String(campaign._id), campaign]));
	return [...byId.values()].map(toPost).toSorted((a, b) => b.at.getTime() - a.at.getTime());
}

function toPost(campaign) {
	const stats = toOpenStats(campaign);
	return {
		id: String(campaign._id),
		title: campaign.subject || "",
		url: `/campaigns/${campaign._id}`,
		at: new Date(campaign.startedAt),
		recipients: stats.sent ?? 0,
		delivered: stats.delivered ?? 0,
		opens: stats.opened ?? 0,
		openers: stats.openers ?? 0,
		clicks: stats.clicked ?? 0,
		unsubscribes: stats.unsubscribed ?? 0,
	};
}

async function getBeehiivPosts(publicationId, since) {
	const key = `${publicationId}:${since.toISOString().slice(0, 10)}`;
	const cached = beehiivCache.get(key);
	if (cached && cached.until > Date.now()) return cached.posts;
	const posts = [];
	try {
		for (let page = 1; page <= BEEHIIV_PAGES; page += 1) {
			const response = await fetch(getBeehiivPostsUrl(publicationId, page), {
				headers: { Authorization: `Bearer ${process.env.BEEHIIV_API_KEY}`, Accept: "application/json" },
				signal: AbortSignal.timeout(BEEHIIV_TIMEOUT_MS),
			});
			if (response.status !== 200) break;
			const json = await response.json().catch(() => null);
			posts.push(...readBeehiivPosts(json));
			const oldest = posts.at(-1)?.at;
			const pages = Number(json?.total_pages) || 1;
			if (page >= pages || (oldest && oldest < since && posts.length > COMPARED_POSTS)) break;
		}
	} catch {
		// Shown as no posts: the rest of the overview still loads.
	}
	const unique = [...new Map(posts.map((post) => [post.id, post])).values()].toSorted((a, b) => b.at.getTime() - a.at.getTime());
	if (beehiivCache.size > 50) beehiivCache.clear();
	beehiivCache.set(key, { posts: unique, until: Date.now() + BEEHIIV_CACHE_MS });
	return unique;
}

// Each point's signups (every contact whose signup falls in it, whatever happened to them since, like beehiiv counts
// them) and unsubscribes, by the point's key in timeZone.
export async function getGrowthRows({ accountId, newsletterId, since, until, timeZone, unit }) {
	const format = POINT_FORMATS[unit] ?? POINT_FORMATS.day;
	const keyOf = (field) => ({ $dateToString: { date: field, format, timezone: timeZone } });
	const [subscribed, unsubscribed] = await Promise.all([
		Contact.aggregate([
			{ $match: { accountId, newsletterId, subscribedAt: { $gte: since, $lt: until }, status: { $ne: "pending" } } },
			{ $group: { _id: keyOf("$subscribedAt"), count: { $sum: 1 } } },
		]),
		Contact.aggregate([
			{ $match: { accountId, newsletterId, status: "unsubscribed", unsubscribedAt: { $gte: since, $lt: until } } },
			{ $group: { _id: keyOf("$unsubscribedAt"), count: { $sum: 1 } } },
		]),
	]);
	return { subscribed, unsubscribed };
}
