import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getPageUrl, getUnsubscribeFilter, isSyncConfigured, isSyncDue, readPage, readSyncJob } from "../lib/beehiiv-sync-rules.js";

const PUB = "pub_00000000-0000-4000-8000-000000000001";
const CUTOVER = new Date("2027-01-12T09:00:00Z");

describe("copying beehiiv's unsubscribes after a cutover", () => {
	test("it needs a key", () => {
		assert.equal(isSyncConfigured({}), false);
		assert.equal(isSyncConfigured({ BEEHIIV_API_KEY: "key" }), true);
	});

	test("only a newsletter Ombak sends since a cutover, still linked, is due", () => {
		assert.equal(isSyncDue({ beehiivPublicationId: PUB, sendOwner: "ombak", cutoverAt: CUTOVER }), true);
		assert.equal(isSyncDue({ beehiivPublicationId: PUB, sendOwner: "beehiiv", cutoverAt: CUTOVER }), false, "moved back");
		assert.equal(isSyncDue({ beehiivPublicationId: PUB, sendOwner: "ombak" }), false, "never cut over");
		assert.equal(isSyncDue({ sendOwner: "ombak", cutoverAt: CUTOVER }), false, "unlinked");
		assert.equal(isSyncDue(null), false);
	});

	test("it asks beehiiv for the unsubscribed, a page at a time", () => {
		assert.equal(getPageUrl(PUB), `https://api.beehiiv.com/v2/publications/${PUB}/subscriptions?status=inactive&limit=100`);
		assert.match(getPageUrl(PUB, "abc=="), /&cursor=abc%3D%3D$/);
	});

	test("a page gives its unsubscribed addresses and the next cursor", () => {
		const page = readPage({
			data: [
				{ email: " Gone@Example.org ", status: "inactive" },
				{ email: "gone@example.org", status: "inactive" },
				{ email: "here@example.org", status: "active" },
				{ email: 5, status: "inactive" },
				{ status: "inactive" },
			],
			has_more: true,
			next_cursor: "next",
		});
		assert.deepEqual(page.emails, ["gone@example.org"]);
		assert.equal(page.nextCursor, "next");
		assert.equal(readPage({ data: [], has_more: false, next_cursor: "stale" }).nextCursor, null);
	});

	test("an answer that isn't a page is a problem, never an empty list", () => {
		assert.ok(readPage(null).problem);
		assert.ok(readPage({ errors: [{ message: "Unauthorized" }] }).problem);
	});

	test("someone who signed up on Ombak after the cutover is left alone", () => {
		const filter = getUnsubscribeFilter({ _id: "n1", accountId: "a1", cutoverAt: CUTOVER }, ["gone@example.org"]);
		assert.deepEqual(filter, { accountId: "a1", newsletterId: "n1", email: { $in: ["gone@example.org"] }, subscribedAt: { $lte: CUTOVER } });
	});

	test("a job's state is read strictly", () => {
		assert.equal(readSyncJob({ newsletterId: "nope" }), null);
		assert.deepEqual(readSyncJob({ newsletterId: "6650f1c2e9b1d4a012345678", cursor: "c", pages: 2, seen: 150, unsubscribed: -4 }), {
			newsletterId: "6650f1c2e9b1d4a012345678",
			cursor: "c",
			pages: 2,
			seen: 150,
			unsubscribed: 0,
		});
	});
});
