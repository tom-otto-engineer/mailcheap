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

const lastOf = (results, newsletter) => results.findLast((result) => result.newsletterId === String(newsletter));

describe("beehiiv's unsubscribes after a cutover", () => {
	before(async () => {
		app = await startTestApp();
		sync = await import("../lib/beehiiv-sync.js");
		db = mongoose.connection.db;
		const appFetch = globalThis.fetch;
		globalThis.fetch = async (input, init = {}) => {
			const url = new URL(String(input?.url ?? input));
			if (url.hostname !== "api.beehiiv.com") return appFetch(input, init);
			const publication = url.pathname.split("/")[3];
			requests.push({ publication, path: url.pathname, cursor: url.searchParams.get("cursor"), status: url.searchParams.get("status"), expand: url.searchParams.getAll("expand[]"), authorization: new Headers(init.headers).get("authorization") });
			if (answer) return answer();
			return Response.json(pages[publication]?.[url.searchParams.get("cursor") ?? "first"] ?? { data: [], has_more: false });
		};
		await db.collection("accounts").insertOne({ _id: accountId, contactFields: [{ key: "role", label: "Role", type: "text" }] });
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
		pages[PUB] = {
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
			assert.deepEqual(await sync.startBeehiivSync(), { started: 2, mirror: 1, unsubscribes: 1 }, "the unlinked newsletter has no run");
			const results = await runSteps(from);
			assert.deepEqual(lastOf(results, newsletterId), { done: true, newsletterId: String(newsletterId), pages: 2, seen: 6, unsubscribed: 3 });
		});
		const moved = requests.filter(({ publication }) => publication === PUB);
		assert.ok(moved.every(({ path, status, authorization }) => path === `/v2/publications/${PUB}/subscriptions` && status === "inactive" && authorization === "Bearer bh-test-key"));
		assert.deepEqual(moved.map(({ cursor }) => cursor), [null, "two"]);
		const { beehiivSync } = await db.collection("newsletters").findOne({ _id: newsletterId });
		assert.equal(beehiivSync.last.mode, "unsubscribes");
		assert.equal(beehiivSync.last.unsubscribed, 3);
		assert.equal(beehiivSync.runningSince, undefined);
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
			assert.equal(lastOf(await runSteps(from), newsletterId).unsubscribed, 0);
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

	test("a newsletter moved back to beehiiv no longer has its unsubscribes copied", async () => {
		await db.collection("newsletters").updateOne({ _id: newsletterId }, { $set: { sendOwner: "beehiiv" } });
		await withEnv({ BEEHIIV_API_KEY: "bh-test-key" }, async () => {
			assert.deepEqual(await sync.runBeehiivSyncStep(readSyncJob({ newsletterId: String(newsletterId) })), { done: false, reason: "not-due" });
		});
		await db.collection("newsletters").updateOne({ _id: newsletterId }, { $unset: { beehiivPublicationId: 1 } });
	});
});

describe("beehiiv's whole list before a cutover", () => {
	const mine = { accountId, newsletterId: stillBeehiivId };
	const find = (email) => db.collection("contacts").findOne({ newsletterId: stillBeehiivId, email });
	const reportOf = async () => (await db.collection("newsletters").findOne({ _id: stillBeehiivId })).beehiivSync;

	async function run() {
		return withEnv({ BEEHIIV_API_KEY: "bh-test-key" }, async () => {
			const from = published.length;
			assert.deepEqual(await sync.startBeehiivSync(), { started: 1, mirror: 1, unsubscribes: 0 });
			return lastOf(await runSteps(from), stillBeehiivId);
		});
	}

	before(async () => {
		requests = [];
		await db.collection("contacts").insertMany([
			{ ...mine, email: "existing@example.com", status: "active", subscribedAt: BEFORE, statusChanges: [] },
			{ ...mine, email: "leaver@example.com", status: "active", subscribedAt: BEFORE, statusChanges: [] },
			{ ...mine, email: "direct@example.com", status: "unsubscribed", subscribedAt: BEFORE, statusChanges: [] },
		]);
	});

	test("a run copies everyone with their data, stops whoever left or bounced there, and says how the lists compare", async () => {
		pages[OTHER_PUB] = {
			first: {
				data: [
					{
						id: "sub_new",
						email: "Fresh@example.com",
						status: "active",
						created: 1767225600,
						utm_source: "Jobs-Board",
						utm_channel: "api",
						referral_code: "ref1",
						stats: { emails_received: 12, open_rate: 50, click_through_rate: 10 },
						custom_fields: [{ name: "Role", value: "Engineer" }, { name: "first_name", value: "Sam" }],
					},
					{ email: "existing@example.com", status: "active", stats: { emails_received: 30, open_rate: 80, click_through_rate: 0 } },
					{ email: "leaver@example.com", status: "inactive" },
				],
				has_more: true,
				next_cursor: "m2",
			},
			m2: {
				data: [
					{ email: "bouncer@example.com", status: "invalid" },
					{ email: "direct@example.com", status: "active" },
					{ email: "waiting@example.com", status: "pending" },
				],
				has_more: false,
			},
		};
		const result = await run();
		assert.equal(result.done, true);
		assert.equal(result.pages, 2);
		assert.equal(result.created, 3);
		assert.equal(result.revived, 0);
		const mirrored = requests.filter(({ publication }) => publication === OTHER_PUB);
		assert.ok(mirrored.every(({ status, expand }) => status === "all" && expand.join() === "stats,custom_fields"));
		assert.deepEqual(mirrored.map(({ cursor }) => cursor), [null, "m2"]);

		const fresh = await find("fresh@example.com");
		assert.equal(fresh.status, "active");
		assert.equal(fresh.source, "beehiiv");
		assert.equal(fresh.subscribedAt.toISOString(), "2026-01-01T00:00:00.000Z");
		assert.equal(fresh.firstName, "Sam");
		assert.equal(fresh.fields.role, "Engineer");
		assert.deepEqual(fresh.imported, { emailsReceived: 12, openRate: 0.5, clickRate: 0.1 });
		assert.deepEqual(fresh.signup, { utmSource: "jobs-board" });
		assert.equal(fresh.beehiiv.status, "active");
		assert.equal(fresh.beehiiv.id, "sub_new");
		assert.equal(fresh.beehiiv.referralCode, "ref1");
		assert.equal((await find("existing@example.com")).imported.openRate, 0.8);
		const leaver = await find("leaver@example.com");
		assert.equal(leaver.status, "unsubscribed");
		assert.equal(leaver.beehiiv.status, "inactive");
		assert.equal((await find("bouncer@example.com")).status, "bounced");
		assert.equal(await db.collection("suppressions").countDocuments({ accountId, email: "bouncer@example.com" }), 1);
		assert.equal((await find("waiting@example.com")).status, "dormant");
		assert.equal((await find("direct@example.com")).status, "unsubscribed", "left on Ombak itself: beehiiv's active doesn't bring them back");

		const { last, runningSince, importId } = await reportOf();
		assert.equal(runningSince, undefined);
		assert.ok(importId);
		assert.equal(last.mode, "mirror");
		assert.deepEqual(last.beehiiv, { active: 3, inactive: 1, invalid: 1, pending: 1 });
		assert.deepEqual(last.ombak, { active: 2, unsubscribed: 2, bounced: 1, dormant: 1 });
		assert.deepEqual(
			[last.beehiivTotal, last.beehiivActive, last.ombakActive, last.activeOnBoth, last.activeOnlyOnBeehiiv, last.activeOnlyOnOmbak],
			[6, 3, 2, 2, 1, 0]
		);
		assert.deepEqual(last.onlyOnOmbak, []);
	});

	test("the next run brings back whoever is active on beehiiv again, and names who is only on Ombak", async () => {
		pages[OTHER_PUB] = {
			first: {
				data: [
					{ email: "fresh@example.com", status: "inactive" },
					{ email: "leaver@example.com", status: "active" },
					{ email: "waiting@example.com", status: "active" },
					{ email: "direct@example.com", status: "active" },
					{ email: "bouncer@example.com", status: "active" },
				],
				has_more: false,
			},
		};
		const before = (await reportOf()).importId;
		const result = await run();
		assert.equal(result.revived, 2);
		assert.equal(result.created, 0);
		assert.equal((await find("fresh@example.com")).status, "unsubscribed");
		const leaver = await find("leaver@example.com");
		assert.equal(leaver.status, "active");
		assert.equal(leaver.unsubscribedAt, undefined);
		assert.equal(leaver.statusChanges.at(-1).via, "beehiiv");
		assert.equal((await find("waiting@example.com")).status, "active");
		assert.equal((await find("direct@example.com")).status, "unsubscribed");
		assert.equal((await find("bouncer@example.com")).status, "bounced", "a bounce stays a bounce");
		const { last, importId } = await reportOf();
		assert.equal(String(importId), String(before), "one import for every run");
		assert.deepEqual([last.activeOnBoth, last.activeOnlyOnBeehiiv, last.activeOnlyOnOmbak], [2, 2, 1]);
		assert.deepEqual(last.onlyOnOmbak, ["existing@example.com"], "gone from beehiiv's list");
		assert.equal(sync.toSyncReport(await db.collection("newsletters").findOne({ _id: stillBeehiivId })).last.onlyOnOmbak.length, 1);
	});

	test("a newer run takes over from the one in progress, and a cutover stops the copy", async () => {
		await withEnv({ BEEHIIV_API_KEY: "bh-test-key" }, async () => {
			const stale = readSyncJob({ newsletterId: String(stillBeehiivId), mode: "mirror", startedAt: "2026-12-01T00:00:00.000Z" });
			await db.collection("newsletters").updateOne({ _id: stillBeehiivId }, { $set: { "beehiivSync.runningSince": new Date("2026-12-02T00:00:00Z") } });
			assert.deepEqual(await sync.runBeehiivSyncStep(stale), { done: false, reason: "superseded" });
			await db.collection("newsletters").updateOne({ _id: stillBeehiivId }, { $set: { sendOwner: "ombak", cutoverAt: CUTOVER } });
			assert.deepEqual(await sync.runBeehiivSyncStep(stale), { done: false, reason: "not-due" });
		});
	});
});
