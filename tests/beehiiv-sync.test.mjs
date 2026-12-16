import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";
import { readSyncJob } from "../lib/beehiiv-sync-rules.js";
import { startTestApp, withEnv } from "./helpers/app.mjs";
import { published } from "./stubs/qstash.mjs";

const PUB = "pub_00000000-0000-4000-8000-0000000000aa";
const OTHER_PUB = "pub_00000000-0000-4000-8000-0000000000bb";
const CUTOVER = new Date("2027-01-12T09:00:00Z");
const BEFORE = new Date("2026-06-01T08:00:00Z");
const AFTER = new Date("2027-01-20T08:00:00Z");

let app;
let sync;
let db;
let pages = {};
let requests = [];
let answer = null;
const accountId = new mongoose.Types.ObjectId();
const newsletterId = new mongoose.Types.ObjectId();
const stillBeehiivId = new mongoose.Types.ObjectId();
const otherNewsletterId = new mongoose.Types.ObjectId();

const contact = (email, status, subscribedAt = BEFORE, newsletter = newsletterId) => ({ accountId, newsletterId: newsletter, email, status, subscribedAt, statusChanges: [] });
const statusOf = async (email, newsletter = newsletterId) => (await db.collection("contacts").findOne({ newsletterId: newsletter, email })).status;

async function runSteps(from) {
	const results = [];
	for (let index = from; index < published.length; index++) {
		const { url, body } = published[index];
		if (!url.endsWith("/api/jobs/beehiiv-sync")) continue;
		results.push(await sync.runBeehiivSyncStep(readSyncJob(body), { budgetMs: 0 }));
	}
	return results;
}

describe("beehiiv's unsubscribes after a cutover", () => {
	before(async () => {
		app = await startTestApp();
		sync = await import("../lib/beehiiv-sync.js");
		db = mongoose.connection.db;
		const appFetch = globalThis.fetch;
		globalThis.fetch = async (input, init = {}) => {
			const url = new URL(String(input?.url ?? input));
			if (url.hostname !== "api.beehiiv.com") return appFetch(input, init);
			requests.push({ path: url.pathname, cursor: url.searchParams.get("cursor"), status: url.searchParams.get("status"), authorization: new Headers(init.headers).get("authorization") });
			if (answer) return answer();
			return Response.json(pages[url.searchParams.get("cursor") ?? "first"]);
		};
		await db.collection("newsletters").insertMany([
			{ _id: newsletterId, accountId, name: "Moved", slug: "moved", beehiivPublicationId: PUB, sendOwner: "ombak", cutoverAt: CUTOVER },
			{ _id: stillBeehiivId, accountId, name: "Not yet", slug: "not-yet", beehiivPublicationId: OTHER_PUB, sendOwner: "beehiiv" },
			{ _id: otherNewsletterId, accountId, name: "Other", slug: "other" },
		]);
		await db.collection("contacts").insertMany([
			contact("left@example.org", "active"),
			contact("dormant@example.org", "dormant"),
			contact("pending@example.org", "pending"),
			contact("stays@example.org", "active"),
			contact("back@example.org", "active", AFTER),
			contact("bounced@example.org", "bounced"),
			contact("left@example.org", "active", BEFORE, otherNewsletterId),
		]);
	});
	after(async () => {
		await app?.stop();
	});

	test("without a key nothing starts", async () => {
		const from = published.length;
		assert.deepEqual(await sync.startBeehiivSync(), { started: 0, reason: "off" });
		assert.equal(published.length, from);
	});

	test("everyone beehiiv lists as unsubscribed is unsubscribed here, across pages, and nobody else", async () => {
		pages = {
			first: { data: [{ email: "Left@example.org", status: "inactive" }, { email: "unknown@example.org", status: "inactive" }], has_more: true, next_cursor: "two" },
			two: {
				data: [
					{ email: "dormant@example.org", status: "inactive" },
					{ email: "pending@example.org", status: "inactive" },
					{ email: "back@example.org", status: "inactive" },
					{ email: "bounced@example.org", status: "inactive" },
					{ email: "stays@example.org", status: "active" },
				],
				has_more: false,
			},
		};
		await withEnv({ BEEHIIV_API_KEY: "bh-test-key" }, async () => {
			const from = published.length;
			assert.deepEqual(await sync.startBeehiivSync(), { started: 1 }, "only the newsletter that was cut over");
			const results = await runSteps(from);
			assert.deepEqual(results.at(-1), { done: true, newsletterId: String(newsletterId), pages: 2, seen: 6, unsubscribed: 3 });
		});
		assert.ok(requests.every(({ path, status, authorization }) => path === `/v2/publications/${PUB}/subscriptions` && status === "inactive" && authorization === "Bearer bh-test-key"));
		assert.deepEqual(requests.map(({ cursor }) => cursor), [null, "two"]);
		assert.equal(await statusOf("left@example.org"), "unsubscribed");
		assert.equal(await statusOf("dormant@example.org"), "unsubscribed");
		assert.equal(await statusOf("pending@example.org"), "unsubscribed");
		assert.equal(await statusOf("stays@example.org"), "active");
		assert.equal(await statusOf("back@example.org"), "active", "signed up on Ombak after the cutover");
		assert.equal(await statusOf("bounced@example.org"), "bounced");
		assert.equal(await statusOf("left@example.org", otherNewsletterId), "active", "another newsletter's reader");
		const left = await db.collection("contacts").findOne({ newsletterId, email: "left@example.org" });
		assert.equal(left.statusChanges.at(-1).via, "beehiiv");
		assert.equal(left.statusChanges.at(-1).from, "active");
		assert.ok(left.unsubscribedAt instanceof Date);
	});

	test("a second run changes nothing", async () => {
		await withEnv({ BEEHIIV_API_KEY: "bh-test-key" }, async () => {
			const from = published.length;
			await sync.startBeehiivSync();
			assert.equal((await runSteps(from)).at(-1).unsubscribed, 0);
		});
	});

	test("beehiiv refusing the key fails the step instead of passing for an empty list", async () => {
		answer = () => Response.json({ errors: [{ message: "Unauthorized" }] }, { status: 401 });
		await withEnv({ BEEHIIV_API_KEY: "bh-bad-key" }, async () => {
			await assert.rejects(sync.runBeehiivSyncStep(readSyncJob({ newsletterId: String(newsletterId) })), /beehiiv answered 401/);
		});
		answer = () => Response.json({ message: "ok" });
		await withEnv({ BEEHIIV_API_KEY: "bh-test-key" }, async () => {
			await assert.rejects(sync.runBeehiivSyncStep(readSyncJob({ newsletterId: String(newsletterId) })), /isn't a list of subscriptions/);
		});
		answer = null;
	});

	test("a newsletter moved back to beehiiv is no longer synced", async () => {
		await db.collection("newsletters").updateOne({ _id: newsletterId }, { $set: { sendOwner: "beehiiv" } });
		await withEnv({ BEEHIIV_API_KEY: "bh-test-key" }, async () => {
			assert.deepEqual(await sync.startBeehiivSync(), { started: 0 });
			assert.deepEqual(await sync.runBeehiivSyncStep(readSyncJob({ newsletterId: String(newsletterId) })), { done: false, reason: "not-due" });
		});
	});
});
