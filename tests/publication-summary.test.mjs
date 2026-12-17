import assert from "node:assert/strict";
import test from "node:test";
import { describeAcquisition } from "../lib/acquisition.js";
import {
	buildGrowthBars,
	getBeehiivPostsUrl,
	lastPostPerformance,
	ordinal,
	periodRates,
	readBeehiivPosts,
	relativeChange,
} from "../lib/publication-summary-rules.js";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-17T12:00:00Z");

function post(daysAgo, { recipients = 1000, opens = 300, clicks = 6, unsubscribes = 4, openers } = {}) {
	return {
		id: `p${daysAgo}`,
		title: `Issue ${daysAgo}`,
		url: null,
		at: new Date(now.getTime() - daysAgo * DAY),
		recipients,
		delivered: recipients,
		opens,
		openers: openers ?? opens,
		clicks,
		unsubscribes,
	};
}

test("a change in percent of the earlier value, null without one", () => {
	assert.equal(relativeChange(110, 100), 10);
	assert.equal(Number(relativeChange(0.3125, 0.3283).toFixed(1)), -4.8);
	assert.equal(relativeChange(5, 0), null);
	assert.equal(relativeChange(null, 3), null);
});

test("the period's rates weigh each post by its readers, click-to-open on real openers", () => {
	const posts = [post(1, { recipients: 1000, opens: 400, clicks: 10, openers: 200 }), post(3, { recipients: 3000, opens: 600, clicks: 10 }), post(40)];
	const since = new Date(now.getTime() - 30 * DAY);
	const rates = periodRates(posts, since, now);
	assert.equal(rates.posts, 2);
	assert.equal(rates.openRate, 1000 / 4000);
	assert.equal(rates.clickToOpen, 20 / 800);
	assert.equal(periodRates([], since, now).openRate, null);
});

test("the last post against the average of the 10 before it, ranked by open rate", () => {
	const posts = [post(1, { recipients: 1100, opens: 286 }), ...Array.from({ length: 12 }, (_, index) => post(index + 2))];
	const result = lastPostPerformance(posts, now);
	assert.equal(result.post.id, "p1");
	assert.equal(result.hoursSince, 24);
	assert.equal(result.compared, 10);
	assert.equal(result.rankedPosts, 10);
	assert.equal(result.rank, 10, "26% opened is below every other post's 30%");
	assert.equal(Math.round(result.recipients.change), 10);
	assert.equal(result.openRate.value, 0.26);
	assert.ok(Math.abs(result.openRate.change - ((0.26 - 0.3) / 0.3) * 100) < 1e-9);
	assert.equal(lastPostPerformance([], now), null);
	assert.equal(lastPostPerformance([post(2)], now).compared, 0);
});

test("ordinals", () => {
	assert.deepEqual([1, 2, 3, 4, 9, 11, 12, 13, 21, 22, 101].map(ordinal), ["1st", "2nd", "3rd", "4th", "9th", "11th", "12th", "13th", "21st", "22nd", "101st"]);
});

test("each day's signups and unsubscribes, and the days a post went out", () => {
	const { bars, net } = buildGrowthBars(["2026-12-15", "2026-12-16", "2026-12-17"], {
		subscribed: [{ _id: "2026-12-15", count: 10 }, { _id: "2026-12-17", count: 4 }],
		unsubscribed: [{ _id: "2026-12-17", count: 3 }],
		postKeys: ["2026-12-16"],
	});
	assert.deepEqual(bars, [
		{ key: "2026-12-15", subscribed: 10, unsubscribed: 0, posted: false },
		{ key: "2026-12-16", subscribed: 0, unsubscribed: 0, posted: true },
		{ key: "2026-12-17", subscribed: 4, unsubscribed: 3, posted: false },
	]);
	assert.equal(net, 11);
});

test("beehiiv's emailed posts, newest first, in Ombak's shape", () => {
	const posts = readBeehiivPosts({
		data: [
			{ id: "post_web", title: "Blog post", publish_date: 1797500000, stats: { email: { recipients: 0 } } },
			{
				id: "post_old",
				title: "Issue 66",
				publish_date: 1797000000,
				web_url: "https://example.com/p/issue-66",
				stats: { email: { recipients: 900, delivered: 880, unique_opens: 250, unique_clicks: 5, unsubscribes: 2 } },
			},
			{
				id: "post_new",
				title: "Issue 67",
				publish_date: 1797300000,
				web_url: "javascript:alert(1)",
				stats: { email: { total_sent: 1000, total_delivered: 990, total_unique_opened: 280, total_unique_email_clicked_raw: 4, total_unsubscribes: 3 } },
			},
		],
	});
	assert.deepEqual(
		posts.map(({ id, recipients, delivered, opens, clicks, unsubscribes, url }) => [id, recipients, delivered, opens, clicks, unsubscribes, url]),
		[
			["post_new", 1000, 990, 280, 4, 3, null],
			["post_old", 900, 880, 250, 5, 2, "https://example.com/p/issue-66"],
		]
	);
	assert.deepEqual(readBeehiivPosts(null), []);
	const url = new URL(getBeehiivPostsUrl("pub_00000000-0000-0000-0000-000000000000", 2));
	assert.equal(url.searchParams.get("expand[]"), "stats");
	assert.equal(url.searchParams.get("direction"), "desc");
	assert.equal(url.searchParams.get("page"), "2");
});

test("where a contact came from, written like beehiiv's list", () => {
	assert.equal(describeAcquisition({ source: "beehiiv", beehiiv: { channel: "api" }, signup: { utmSource: "email_signup", utmMedium: "signup" } }), "api: email_signup / signup");
	assert.equal(describeAcquisition({ source: "email_signup" }), "api: email_signup");
	assert.equal(describeAcquisition({ source: "api_saascity", signup: { utmSource: "saascity" } }), "api: saascity");
	assert.equal(describeAcquisition({ source: "website", signup: { utmSource: "x", utmMedium: "social" } }), "Signup form: x / social");
	assert.equal(describeAcquisition({ source: "import" }), "Import");
	assert.equal(describeAcquisition({}), null);
});
