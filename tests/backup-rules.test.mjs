import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ObjectId } from "bson";
import {
	BACKUP_COLLECTIONS,
	checkBackup,
	getBackupConfig,
	getManifestKey,
	getPartKey,
	getRunId,
	parseDocs,
	parsePartName,
	readBackupJob,
	serializeDocs,
} from "../lib/backup-rules.js";

const KEYS = { BACKUP_S3_ACCESS_KEY_ID: "id", BACKUP_S3_SECRET_ACCESS_KEY: "secret" };

describe("the nightly copy's rules", () => {
	test("it's off without a bucket, and a bucket needs its own keys", () => {
		assert.deepEqual(getBackupConfig({}), { isOff: true });
		assert.match(getBackupConfig({ BACKUP_S3_BUCKET: "copies" }).problem, /BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY have to be set/);
		const config = getBackupConfig({ BACKUP_S3_BUCKET: " copies ", BACKUP_S3_REGION: "eu-west-2", BACKUP_S3_PREFIX: "/live/", ...KEYS });
		assert.equal(config.bucket, "copies");
		assert.equal(config.region, "eu-west-2");
		assert.equal(config.prefix, "live");
		assert.equal(config.endpoint, null);
	});

	test("a run is its UTC day, and its keys sort in order", () => {
		const runId = getRunId(new Date("2027-01-12T23:59:59Z"));
		assert.equal(runId, "2027-01-12");
		assert.equal(getPartKey("ombak", runId, "contacts", 3), "ombak/2027-01-12/contacts-00003.ndjson.gz");
		assert.equal(getManifestKey("ombak", runId), "ombak/2027-01-12/manifest.json");
		assert.deepEqual(parsePartName("ombak/2027-01-12/contacts-00003.ndjson.gz"), { collection: "contacts", part: 3 });
		assert.equal(parsePartName("manifest.json"), null);
		assert.equal(parsePartName("messages-00000.ndjson.gz"), null, "only the collections it copies");
	});

	test("documents come back with their ids and dates as they were", () => {
		const docs = [
			{ _id: new ObjectId(), email: "reader@example.org", status: "unsubscribed", at: new Date("2027-01-01T10:00:00Z"), count: 3, tags: ["a"], note: "line\nbreak" },
			{ _id: new ObjectId(), nested: { id: new ObjectId(), at: new Date(0) } },
		];
		const back = parseDocs(serializeDocs(docs));
		assert.equal(back.length, 2);
		assert.ok(back[0]._id instanceof ObjectId);
		assert.equal(String(back[0]._id), String(docs[0]._id));
		assert.ok(back[0].at instanceof Date);
		assert.equal(back[0].at.getTime(), docs[0].at.getTime());
		assert.equal(back[0].note, "line\nbreak");
		assert.ok(back[1].nested.id instanceof ObjectId);
		assert.deepEqual(parseDocs(""), []);
	});

	test("a job's state is read strictly", () => {
		assert.equal(readBackupJob(null), null);
		assert.equal(readBackupJob({ runId: "today" }), null);
		assert.equal(readBackupJob({ runId: "2027-01-12", index: 99 }), null);
		const job = readBackupJob({ runId: "2027-01-12", index: 1, part: 2, after: "6650f1c2e9b1d4a012345678", counts: { contacts: 10000, other: 5 }, partCounts: { contacts: 2 } });
		assert.equal(job.index, 1);
		assert.equal(job.after, "6650f1c2e9b1d4a012345678");
		assert.equal(job.counts.contacts, 10000);
		assert.equal(job.counts.other, undefined);
		assert.equal(job.partCounts.contacts, 2);
		assert.equal(readBackupJob({ runId: "2027-01-12", after: "not-an-id" }).after, null);
	});

	test("a copy is whole only with its manifest, every part and every document", () => {
		const collections = Object.fromEntries(BACKUP_COLLECTIONS.map((name) => [name, { count: 0, parts: 0 }]));
		collections.contacts = { count: 7, parts: 2 };
		const manifest = { runId: "2027-01-12", finishedAt: "2027-01-12T02:00:00Z", collections };
		const parts = [
			{ collection: "contacts", part: 0, count: 5 },
			{ collection: "contacts", part: 1, count: 2 },
		];
		assert.deepEqual(checkBackup(manifest, parts), []);
		assert.match(checkBackup(null, parts)[0], /manifest is missing/);
		assert.deepEqual(checkBackup(manifest, parts.slice(1)), ["contacts: 1 of 2 parts"]);
		assert.deepEqual(checkBackup(manifest, [parts[0], { ...parts[1], count: 1 }]), ["contacts: 6 of 7 documents"]);
	});
});
