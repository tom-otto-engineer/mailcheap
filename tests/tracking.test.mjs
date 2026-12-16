import assert from "node:assert/strict";
import { test } from "node:test";
import { getTrackingPlan, isAppleAutoOpen } from "../lib/email-event-rules.js";
import { buildRecipientEmail } from "../lib/sending-rules.js";
import { addTracking, getClickUrl, getOpenUrl, isBurstClick, isLikelyScanner, isPrefetch, readClickToken, readOpenToken } from "../lib/tracking.js";

process.env.BETTER_AUTH_SECRET = "test-session-secret-with-at-least-32-characters";
process.env.APP_URL = "https://mail.example.com";

const BASE = "https://mail.example.com";
const MESSAGE_ID = "66f1a2b3c4d5e6f7a8b9c0d1";

function tokenOf(url) {
	return url.split("/").pop();
}

test("open and click links carry the message and can't be forged", () => {
	assert.equal(readOpenToken(tokenOf(getOpenUrl(BASE, MESSAGE_ID))), MESSAGE_ID);
	const openToken = tokenOf(getOpenUrl(BASE, MESSAGE_ID));
	assert.equal(readOpenToken(openToken.replace(MESSAGE_ID, "66f1a2b3c4d5e6f7a8b9c0d2")), null);

	const url = "https://example.org/?utm_source=newsletter&ref=1";
	const link = readClickToken(tokenOf(getClickUrl(BASE, MESSAGE_ID, url)));
	assert.deepEqual(link, { messageId: MESSAGE_ID, url, isSigned: true });

	const [id, signature] = tokenOf(getClickUrl(BASE, MESSAGE_ID, url)).split(".");
	const swapped = `${id}.${signature}.${Buffer.from("https://evil.example").toString("base64url")}`;
	assert.equal(readClickToken(swapped).isSigned, false, "another destination breaks the signature");
	assert.equal(readClickToken(`${id}.${signature}.${Buffer.from("javascript:alert(1)").toString("base64url")}`), null);
	assert.equal(readClickToken("not-a-token"), null);
});

test("links go through Ombak except unsubscribe links, and the pixel comes first", () => {
	const html = [
		'<html><body style="margin:0"><p><a href="https://example.org/?a=1&amp;b=2">Example</a>',
		"<a href='https://x.com/example'>X</a>",
		'<a href="mailto:hi@example.com">Mail</a> <a href="#top">Top</a>',
		'<a href="{{unsubscribe_url}}">Unsubscribe</a>',
		'<a href="https://mail.example.com/unsubscribe?token=abc">Unsubscribe here</a></p></body></html>',
	].join("");
	const tracked = addTracking(html, { baseUrl: BASE, messageId: MESSAGE_ID });

	assert.ok(tracked.startsWith(`<html><body style="margin:0"><img src="${getOpenUrl(BASE, MESSAGE_ID)}"`));
	assert.ok(tracked.includes(`href="${getClickUrl(BASE, MESSAGE_ID, "https://example.org/?a=1&b=2")}"`));
	assert.ok(tracked.includes(`href='${getClickUrl(BASE, MESSAGE_ID, "https://x.com/example")}'`));
	assert.ok(tracked.includes('href="mailto:hi@example.com"'));
	assert.ok(tracked.includes('href="#top"'));
	assert.ok(tracked.includes('href="{{unsubscribe_url}}"'));
	assert.ok(tracked.includes('href="https://mail.example.com/unsubscribe?token=abc"'));
});

test("sent emails are tracked and keep a direct unsubscribe link", () => {
	const email = buildRecipientEmail({
		campaign: { format: "rich", subject: "Hi", html: '<p><a href="https://example.org">Example</a></p>' },
		newsletter: { _id: "74f1a2b3c4d5e6f7a8b9c0d2", name: "Field notes", fromEmail: "hi@mail.example.com" },
		contact: { _id: "64f1a2b3c4d5e6f7a8b9c0d1", email: "reader@example.com" },
		messageId: MESSAGE_ID,
	});
	assert.ok(email.html.includes(getOpenUrl(BASE, MESSAGE_ID)));
	assert.ok(email.html.includes(getClickUrl(BASE, MESSAGE_ID, "https://example.org")));
	assert.ok(email.html.includes(`href="${email.unsubscribeUrl}"`), "the footer link isn't rewritten");
	assert.ok(email.text.includes("https://example.org"), "the text part keeps the original links");
	assert.ok(!email.html.includes("{{unsubscribe_url}}"));
});

test("security scanners don't count as clicks", () => {
	const sentAt = new Date("2026-10-06T10:00:00Z");
	const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/141.0 Safari/537.36";
	assert.equal(isLikelyScanner({ userAgent: chrome, sentAt, now: sentAt.getTime() + 5 * 60_000 }), false);
	assert.equal(isLikelyScanner({ userAgent: chrome, sentAt, now: sentAt.getTime() + 5_000 }), true, "too fast for a person");
	assert.equal(isLikelyScanner({ userAgent: "Mimecast Link Checker", sentAt, now: sentAt.getTime() + 600_000 }), true);
	assert.equal(isLikelyScanner({ userAgent: "", sentAt }), true);
});

test("a scanner's run through an email's links counts as its first link only", () => {
	const at = new Date("2026-10-06T10:05:00Z");
	const now = at.getTime();
	assert.equal(isBurstClick({ previousAt: null, previousKey: null, key: "a", now }), false, "the first click");
	assert.equal(isBurstClick({ previousAt: at, previousKey: "a", key: "b", now: now + 300 }), true, "another link, at once");
	assert.equal(isBurstClick({ previousAt: at, previousKey: "a", key: "a", now: now + 300 }), false, "a double click");
	assert.equal(isBurstClick({ previousAt: at, previousKey: "a", key: "b", now: now + 2000 }), false, "a reader's second link");
	assert.equal(isBurstClick({ previousAt: at, previousKey: "a", key: "b", now: now - 50 }), false, "clocks apart");
});

test("a link fetched ahead of a click says so", () => {
	assert.equal(isPrefetch(new Headers({ "Sec-Purpose": "prefetch;prerender" })), true);
	assert.equal(isPrefetch(new Headers({ Purpose: "prefetch" })), true);
	assert.equal(isPrefetch(new Headers({ "User-Agent": "Mozilla/5.0" })), false);
});

test("tracked clicks also count as opens", () => {
	const at = new Date("2026-10-06T10:05:00Z");
	const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";
	assert.deepEqual(getTrackingPlan("Open", at, { userAgent: iphone }).firsts.map(({ field }) => field), ["openedAt", "realOpenedAt"]);
	const click = getTrackingPlan("Click", at);
	assert.deepEqual(click.firsts.map(({ field }) => field), ["openedAt", "realOpenedAt", "clickedAt"]);
	assert.deepEqual(click.engagement, { lastOpenAt: at, lastClickAt: at });
});

test("Apple Mail's automatic opens count as opens, not real opens", () => {
	const at = new Date("2026-10-06T10:05:00Z");
	assert.equal(isAppleAutoOpen("Mozilla/5.0"), true);
	assert.equal(isAppleAutoOpen("Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)"), false);
	assert.equal(isAppleAutoOpen(undefined), false);
	const plan = getTrackingPlan("Open", at, { userAgent: "Mozilla/5.0" });
	assert.deepEqual(plan.firsts.map(({ field }) => field), ["openedAt"]);
	assert.deepEqual(plan.engagement, { lastOpenAt: at });
});
