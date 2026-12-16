import assert from "node:assert/strict";
import { test } from "node:test";
import { getHoldMessage, getSettledAt, holdsNewsletters, isHeld } from "../lib/newsletter-hold-rules.js";

test("a self-hosted server holds one newsletter, the cloud blocks the account", () => {
	assert.equal(holdsNewsletters({ MAILCHEAP_CLOUD: "true" }), false);
	assert.equal(holdsNewsletters({ MAILCHEAP_CLOUD: "" }), true);
	assert.equal(holdsNewsletters({}), true);
	assert.equal(isHeld({}), false);
	assert.equal(isHeld({ sendingHold: { reason: "old" } }), false, "released: no time left");
	assert.equal(isHeld({ sendingHold: { at: new Date() } }), true);
	assert.match(getHoldMessage({ sendingHold: { at: new Date(), reason: "Bounce rate of 9%" } }), /on hold: Bounce rate of 9%\. .*release_newsletter_hold/);
});

test("rates count from the later of the account's unblock and the newsletter's release", () => {
	const early = new Date("2026-12-01T00:00:00Z");
	const late = new Date("2026-12-05T00:00:00Z");
	assert.equal(getSettledAt({}, {}), null);
	assert.equal(getSettledAt(null, null), null);
	assert.deepEqual(getSettledAt({ unblockedAt: early }, {}), early);
	assert.deepEqual(getSettledAt({ unblockedAt: early }, { sendingHoldReleasedAt: late }), late);
	assert.deepEqual(getSettledAt({ unblockedAt: late }, { sendingHoldReleasedAt: early }), late);
});
