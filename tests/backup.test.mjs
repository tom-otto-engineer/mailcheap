import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";
import { BACKUP_COLLECTIONS, PART_SIZE, readBackupJob } from "../lib/backup-rules.js";
import { restoreBackup } from "../scripts/restore-backup.mjs";
import { startTestApp, withEnv } from "./helpers/app.mjs";
import { published } from "./stubs/qstash.mjs";
import { objects } from "./stubs/s3.mjs";

const BACKUP_ENV = {
	BACKUP_S3_BUCKET: "ombak-copies",
	BACKUP_S3_REGION: "eu-west-2",
	BACKUP_S3_ACCESS_KEY_ID: "backup-key-id",
	BACKUP_S3_SECRET_ACCESS_KEY: "backup-secret",
};

let app;
let backup;
let folder;

// Every step of a run, as QStash would deliver them. budgetMs 0 hands over after each part.
async function runSteps(from) {
	const results = [];
	for (let index = from; index < published.length; index++) {
		const { url, body } = published[index];
		if (!url.endsWith("/api/jobs/backup")) continue;
		results.push(await backup.runBackupStep(readBackupJob(body), { budgetMs: 0 }));
	}
	return results;
}

describe("the nightly copy and its restore", () => {
	before(async () => {
		app = await startTestApp();
		backup = await import("../lib/backup.js");
		folder = await mkdtemp(join(tmpdir(), "ombak-backup-"));
	});
	after(async () => {
		await rm(folder, { recursive: true, force: true });
		await app?.stop();
	});

	test("without a bucket nothing starts", async () => {
		const before = published.length;
		assert.deepEqual(await backup.startBackup(), { started: false, reason: "off" });
		assert.equal(published.length, before);
	});

	test("a run copies every document in parts, and a restore brings them back as they were", async () => {
		const db = mongoose.connection.db;
		const accountId = new mongoose.Types.ObjectId();
		const newsletterId = new mongoose.Types.ObjectId();
		const total = PART_SIZE + 3;
		const contacts = Array.from({ length: total }, (_, index) => ({
			_id: new mongoose.Types.ObjectId(),
			accountId,
			newsletterId,
			email: `reader${index}@example.org`,
			status: index % 7 === 0 ? "unsubscribed" : "active",
			subscribedAt: new Date("2026-06-01T08:00:00Z"),
		}));
		await db.collection("contacts").insertMany(contacts);
		await db.collection("suppressions").insertMany([
			{ accountId, email: "gone@example.org", reason: "bounce", createdAt: new Date("2026-07-01T00:00:00Z") },
			{ accountId, email: "angry@example.org", reason: "complaint", createdAt: new Date("2026-07-02T00:00:00Z") },
		]);

		await withEnv(BACKUP_ENV, async () => {
			const from = published.length;
			const started = await backup.startBackup(new Date("2027-01-12T02:00:00Z"));
			assert.deepEqual(started, { started: true, runId: "2027-01-12" });
			const results = await runSteps(from);
			const last = results.at(-1);
			assert.equal(last.done, true);
			assert.equal(results.filter(({ done }) => done).length, 1, "one step ends the run");
			assert.deepEqual(last.collections.contacts, { count: total, parts: 2 });
			assert.deepEqual(last.collections.suppressions, { count: 2, parts: 1 });
			assert.deepEqual(last.collections.campaigns, { count: 0, parts: 0 });
		});

		const own = objects.filter(({ Bucket }) => Bucket === "ombak-copies");
		assert.ok(own.every(({ Key }) => Key.startsWith("ombak/2027-01-12/")));
		assert.ok(own.every(({ config }) => config.region === "eu-west-2" && config.credentials.accessKeyId === "backup-key-id"));
		assert.equal(own.at(-1).Key, "ombak/2027-01-12/manifest.json", "the manifest goes up last");
		for (const { Key, Body } of own) await writeFile(join(folder, Key.split("/").at(-1)), Body);

		// The scratch database: the same server, another name.
		const scratch = mongoose.connection.getClient().db("restore-scratch");
		const { restored } = await restoreBackup(folder, scratch);
		assert.equal(restored.contacts, total);
		assert.equal(restored.suppressions, 2);
		for (const name of BACKUP_COLLECTIONS) {
			assert.equal(await scratch.collection(name).countDocuments(), await db.collection(name).countDocuments(), name);
		}
		const sample = contacts[PART_SIZE + 1];
		assert.deepEqual(await scratch.collection("contacts").findOne({ _id: sample._id }), await db.collection("contacts").findOne({ _id: sample._id }));
		assert.equal(await scratch.collection("contacts").countDocuments({ status: "unsubscribed" }), contacts.filter(({ status }) => status === "unsubscribed").length);
		assert.equal((await scratch.collection("suppressions").findOne({ email: "angry@example.org" })).reason, "complaint");

		await assert.rejects(restoreBackup(folder, scratch), /already holds documents/, "never over a database in use");
	});

	test("a copy with a part missing isn't restored", async () => {
		await rm(join(folder, "contacts-00001.ndjson.gz"));
		const empty = mongoose.connection.getClient().db("restore-empty");
		await assert.rejects(restoreBackup(folder, empty), /contacts: 1 of 2 parts/);
		assert.equal(await empty.collection("contacts").countDocuments(), 0);
	});

	test("a bucket without its keys is a problem, not a silent skip", async () => {
		await withEnv({ BACKUP_S3_BUCKET: "ombak-copies", BACKUP_S3_ACCESS_KEY_ID: "", BACKUP_S3_SECRET_ACCESS_KEY: "" }, async () => {
			await assert.rejects(backup.startBackup(), /have to be set too/);
		});
	});
});
