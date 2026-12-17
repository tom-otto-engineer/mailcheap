// The numbers of the overview's top, laid out like beehiiv's dashboard (lib/publication-summary.js): the period's open
// and click-to-open rates against the period before, the last post against the 10 before it, and each day's signups and
// unsubscribes. Posts are one shape whoever sent them, Ombak or beehiiv before the newsletter's cutover:
// { id, title, url, at, recipients, delivered, opens, openers, clicks, unsubscribes }. opens: unique openers, Apple's
// automatic opens included, for the open rate; openers: the real ones when they're known, for click-to-open.

export const COMPARED_POSTS = 10;

// Change of a value against an earlier one, in percent of the earlier one: 31.25% after 32.83% is -4.8. Null without
// both.
export function relativeChange(current, previous) {
	if (typeof current !== "number" || typeof previous !== "number" || !Number.isFinite(current) || !previous) return null;
	return ((current - previous) / previous) * 100;
}

function share(part, total) {
	return total > 0 ? part / total : null;
}

function reachedOf(post) {
	return post.delivered || post.recipients || 0;
}

export function postRates(post) {
	const reached = reachedOf(post);
	return {
		openRate: share(post.opens ?? 0, reached),
		clickToOpen: share(post.clicks ?? 0, post.openers ?? post.opens ?? 0),
		unsubscribeRate: share(post.unsubscribes ?? 0, reached),
	};
}

// The open and click-to-open rates of the posts sent from since to until, every post weighed by its readers.
export function periodRates(posts, since, until) {
	const inPeriod = posts.filter((post) => post.at >= since && post.at < until);
	const sum = (key) => inPeriod.reduce((total, post) => total + (key(post) || 0), 0);
	const reached = sum(reachedOf);
	const opens = sum((post) => post.opens);
	const openers = sum((post) => post.openers ?? post.opens);
	return {
		posts: inPeriod.length,
		openRate: share(opens, reached),
		clickToOpen: share(sum((post) => post.clicks), openers),
	};
}

// The newest post against the COMPARED_POSTS before it (posts newest first): each number, the average of the others,
// and its change from that average in percent of it; and its place by open rate among them all ("9th out of 10").
export function lastPostPerformance(posts, now = new Date()) {
	const [post, ...rest] = posts;
	if (!post) return null;
	const earlier = rest.slice(0, COMPARED_POSTS);
	const rates = postRates(post);
	const earlierRates = earlier.map(postRates);
	const average = (values) => {
		const known = values.filter((value) => typeof value === "number");
		return known.length ? known.reduce((total, value) => total + value, 0) / known.length : null;
	};
	const metric = (value, averageValue) => ({ value, average: averageValue, change: relativeChange(value, averageValue) });
	const ranked = [post, ...earlier.slice(0, COMPARED_POSTS - 1)].map((item) => postRates(item).openRate ?? -1);
	const rank = ranked.filter((rate) => rate > (rates.openRate ?? -1)).length + 1;
	return {
		post,
		hoursSince: Math.max(0, Math.floor((now.getTime() - post.at.getTime()) / 3_600_000)),
		rank,
		rankedPosts: ranked.length,
		compared: earlier.length,
		recipients: metric(post.recipients ?? 0, average(earlier.map((item) => item.recipients ?? 0))),
		openRate: metric(rates.openRate, average(earlierRates.map((item) => item.openRate))),
		clickToOpen: metric(rates.clickToOpen, average(earlierRates.map((item) => item.clickToOpen))),
		unsubscribeRate: metric(rates.unsubscribeRate, average(earlierRates.map((item) => item.unsubscribeRate))),
	};
}

// "1st", "2nd", "3rd", "11th".
export function ordinal(value) {
	const tens = value % 100;
	if (tens >= 11 && tens <= 13) return `${value}th`;
	return `${value}${{ 1: "st", 2: "nd", 3: "rd" }[value % 10] ?? "th"}`;
}

// Each point's signups and unsubscribes, and whether a post went out then: rows from the contacts' aggregations,
// { _id: key, count }, and the post's keys.
export function buildGrowthBars(keys, { subscribed = [], unsubscribed = [], postKeys = [] } = {}) {
	const byKey = (rows) => new Map(rows.map(({ _id, count }) => [_id, count]));
	const joins = byKey(subscribed);
	const leaves = byKey(unsubscribed);
	const posted = new Set(postKeys);
	const bars = keys.map((key) => ({ key, subscribed: joins.get(key) ?? 0, unsubscribed: leaves.get(key) ?? 0, posted: posted.has(key) }));
	const net = bars.reduce((total, bar) => total + bar.subscribed - bar.unsubscribed, 0);
	return { bars, net };
}

function count(value) {
	const number = Number(value);
	return Number.isFinite(number) && number >= 0 ? number : 0;
}

function firstOf(object, keys) {
	for (const key of keys) if (object?.[key] !== undefined && object[key] !== null) return object[key];
	return undefined;
}

// A post from beehiiv's posts list (expand[]=stats) in the shape above, or null for one that wasn't emailed. beehiiv's
// click-to-open is unique clickers over unique openers, which is what its dashboard shows.
export function readBeehiivPost(post) {
	const email = post?.stats?.email;
	const recipients = count(firstOf(email, ["recipients", "total_sent"]));
	const seconds = Number(firstOf(post, ["publish_date", "displayed_date", "created"]));
	if (!recipients || !Number.isFinite(seconds) || seconds <= 0) return null;
	const opens = count(firstOf(email, ["unique_opens", "total_unique_opened"]));
	return {
		id: String(post.id ?? ""),
		title: typeof post.title === "string" ? post.title.slice(0, 300) : "",
		url: typeof post.web_url === "string" && /^https:\/\//.test(post.web_url) ? post.web_url : null,
		at: new Date(seconds * 1000),
		recipients,
		delivered: count(firstOf(email, ["delivered", "total_delivered"])) || recipients,
		opens,
		openers: opens,
		clicks: count(firstOf(email, ["unique_clicks", "total_unique_email_clicked_raw"])),
		unsubscribes: count(firstOf(email, ["unsubscribes", "total_unsubscribes"])),
	};
}

// beehiiv's posts, newest first, that went out by email.
export function readBeehiivPosts(json) {
	const rows = Array.isArray(json?.data) ? json.data : [];
	return rows
		.map(readBeehiivPost)
		.filter(Boolean)
		.toSorted((a, b) => b.at.getTime() - a.at.getTime());
}

export function getBeehiivPostsUrl(publicationId, page) {
	const url = new URL(`https://api.beehiiv.com/v2/publications/${encodeURIComponent(publicationId)}/posts`);
	url.searchParams.append("expand[]", "stats");
	url.searchParams.set("status", "confirmed");
	url.searchParams.set("order_by", "publish_date");
	url.searchParams.set("direction", "desc");
	url.searchParams.set("limit", "100");
	url.searchParams.set("page", String(page));
	return url.toString();
}
