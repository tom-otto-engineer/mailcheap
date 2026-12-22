import assert from "node:assert/strict";
import { test } from "node:test";
import { getFastTrackingResponse } from "../lib/cloudflare/fast-tracking.js";
import { getClickUrl, getOpenUrl } from "../lib/tracking.js";

process.env.BETTER_AUTH_SECRET = "test-session-secret-with-at-least-32-characters";

const BASE = "https://links.example.com";
const MESSAGE_ID = "0123456789abcdef01234567";

function withCloud(value, run) {
	const previous = process.env.MAILCHEAP_CLOUD;
	if (value === undefined) delete process.env.MAILCHEAP_CLOUD;
	else process.env.MAILCHEAP_CLOUD = value;
	try {
		return run();
	} finally {
		if (previous === undefined) delete process.env.MAILCHEAP_CLOUD;
		else process.env.MAILCHEAP_CLOUD = previous;
	}
}

test("a signed click redirects at once, without the app", () => {
	const response = withCloud(undefined, () => getFastTrackingResponse(new Request(getClickUrl(BASE, MESSAGE_ID, "https://example.com/a?b=1"))));
	assert.equal(response.status, 302);
	assert.equal(response.headers.get("location"), "https://example.com/a?b=1");
	assert.equal(response.headers.get("cache-control"), "no-store");
});

test("a signed open gets its pixel at once", async () => {
	const response = withCloud(undefined, () => getFastTrackingResponse(new Request(getOpenUrl(BASE, MESSAGE_ID))));
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("content-type"), "image/gif");
	assert.equal((await response.arrayBuffer()).byteLength, 42);
});

test("forged, unsigned or other requests go to the app", () => {
	const click = getClickUrl(BASE, MESSAGE_ID, "https://example.com/a");
	const forged = click.replace(/\.[A-Za-z0-9_-]{22}\./, `.${"A".repeat(22)}.`);
	withCloud(undefined, () => {
		assert.equal(getFastTrackingResponse(new Request(forged)), null, "unsigned: the app offers a plain link");
		assert.equal(getFastTrackingResponse(new Request(click, { method: "HEAD" })), null);
		assert.equal(getFastTrackingResponse(new Request(`${BASE}/o/nope`)), null);
		assert.equal(getFastTrackingResponse(new Request(`${BASE}/campaigns`)), null);
	});
});

test("MailCheap Cloud keeps the app's route, which checks the account before redirecting", () => {
	const click = getClickUrl(BASE, MESSAGE_ID, "https://example.com/a");
	assert.equal(withCloud("true", () => getFastTrackingResponse(new Request(click))), null);
});
