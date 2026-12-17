import assert from "node:assert/strict";
import { test } from "node:test";
import { buildArchiveFeed } from "../lib/archive-feed.js";
import { getArchiveUrls } from "../lib/archive-hosts.js";
import { getSponsorClicks, getSponsorLinks } from "../lib/sponsor-clicks.js";
import { createSponsorReportToken, verifySponsorReportToken } from "../lib/sponsor-report-token.js";
import { STOP_LOGS, STOP_LOG_PAGE_SIZE, describeStopVia, lastChangeTo, readStopLog } from "../lib/stop-log-rules.js";

process.env.BETTER_AUTH_SECRET ||= "test-secret-for-sponsor-reports";

const ACCOUNT = "64b7f0c2a1b2c3d4e5f60718";
const SPONSORSHIP = "64b7f0c2a1b2c3d4e5f60719";

test("the stop log opens unsubscribes first and keeps the never-email list from team members", () => {
	assert.equal(readStopLog(undefined), "unsubscribed");
	assert.equal(readStopLog("bounced"), "bounced");
	assert.equal(readStopLog("$where"), "unsubscribed");
	assert.equal(readStopLog("suppressed"), "suppressed");
	assert.equal(readStopLog("suppressed", { canSeeAccount: false }), "unsubscribed");
	assert.deepEqual(
		STOP_LOGS.map(({ value }) => value),
		["unsubscribed", "bounced", "complained", "suppressed"]
	);
	assert.equal(STOP_LOG_PAGE_SIZE, 50, "the contacts' page links count 50 a page");
});

test("the stop log says how a contact left, from their last change into the status", () => {
	const changes = [
		{ from: "active", to: "unsubscribed", via: "link", at: new Date("2026-01-01") },
		{ from: "unsubscribed", to: "active", via: "signup", at: new Date("2026-02-01") },
		{ from: "active", to: "unsubscribed", via: "mail-app", at: new Date("2026-03-01") },
	];
	assert.equal(lastChangeTo(changes, "unsubscribed").via, "mail-app");
	assert.equal(lastChangeTo(changes, "bounced"), null);
	assert.equal(lastChangeTo(undefined, "bounced"), null);
	assert.equal(describeStopVia("beehiiv"), "On beehiiv");
	assert.equal(describeStopVia("something-new"), null);
});

test("a sponsor's report link names one sponsorship and can't be forged or changed", () => {
	const token = createSponsorReportToken({ accountId: ACCOUNT, sponsorshipId: SPONSORSHIP });
	assert.deepEqual(verifySponsorReportToken(token), { accountId: ACCOUNT, sponsorshipId: SPONSORSHIP });
	const [payload, signature] = token.split(".");
	const other = Buffer.from(JSON.stringify({ a: ACCOUNT, s: "64b7f0c2a1b2c3d4e5f60720" })).toString("base64url");
	assert.equal(verifySponsorReportToken(`${other}.${signature}`), null, "another sponsorship with the same signature");
	assert.equal(verifySponsorReportToken(`${payload}.${"A".repeat(43)}`), null);
	assert.equal(verifySponsorReportToken("not-a-token"), null);
	assert.equal(verifySponsorReportToken(undefined), null);
	assert.throws(() => createSponsorReportToken({ accountId: "nope", sponsorshipId: SPONSORSHIP }));
});

test("a sponsor's links are those tagged with it, else those to its site", () => {
	const sponsorship = { _id: SPONSORSHIP, name: "Acme", url: "https://www.acme.example/offer", status: "booked" };
	const links = [
		{ url: "https://acme.example/pricing", clicks: 3, rawClicks: 9 },
		{ url: "https://other.example/", clicks: 5, rawClicks: 6 },
		{ url: "https://tracked.example/", clicks: 2, rawClicks: 4, sponsorshipId: SPONSORSHIP },
	];
	assert.deepEqual(
		getSponsorLinks(sponsorship, links).map(({ url }) => url),
		["https://acme.example/pricing", "https://tracked.example/"]
	);
	const tagged = [{ url: "https://acme.example/", clicks: 1, rawClicks: 1, sponsorshipId: "64b7f0c2a1b2c3d4e5f60720" }, links[2]];
	assert.deepEqual(
		getSponsorLinks(sponsorship, tagged).map(({ url }) => url),
		["https://tracked.example/"],
		"a link tagged with another sponsor isn't this one's"
	);
	assert.equal(getSponsorClicks([sponsorship], links)[0].clicks, 5);
});

test("the archive's RSS feed lists its issues with escaped text and absolute links", () => {
	const newsletter = { slug: "weekly", name: "Field & notes", description: "Notes <weekly>" };
	const urls = getArchiveUrls(newsletter, { sharedDomain: "mailcheapmail.com", appUrl: "https://app.example.com" });
	assert.equal(urls.feed, "https://weekly.mailcheapmail.com/feed.xml");
	assert.equal(getArchiveUrls(newsletter, { sharedDomain: null, appUrl: "https://app.example.com" }).feed, "https://app.example.com/archive/weekly/feed");
	const xml = buildArchiveFeed({
		newsletter,
		urls,
		issues: [
			{ subject: "Issue <script>alert(1)</script>", previewText: "Tom & Jerry", archiveSlug: "issue-2", sentAt: new Date("2026-12-09T08:00:00Z") },
			{ subject: "First", archiveSlug: "issue-1", sentAt: new Date("2026-12-02T08:00:00Z") },
		],
	});
	assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>/);
	assert.match(xml, /<title>Field &amp; notes<\/title>/);
	assert.match(xml, /<description>Notes &lt;weekly&gt;<\/description>/);
	assert.match(xml, /<title>Issue &lt;script&gt;alert\(1\)&lt;\/script&gt;<\/title>/);
	assert.ok(!xml.includes("<script>"));
	assert.match(xml, /<link>https:\/\/weekly\.mailcheapmail\.com\/p\/issue-2<\/link>/);
	assert.match(xml, /<pubDate>Wed, 09 Dec 2026 08:00:00 GMT<\/pubDate>/);
	assert.equal(xml.match(/<item>/g).length, 2);
	assert.ok(!xml.match(/<item>.*issue-1.*<description>/s)?.[0].includes("issue-1</link><description>"), "no description without preview text");
});
