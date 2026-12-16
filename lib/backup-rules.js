import { EJSON } from "bson";

// The nightly copy of what a newsletter can't get back from anywhere else, kept outside the database (lib/backup.js):
// who is subscribed and who must never be emailed again, with the newsletters and issues they belong to. Emails sent
// and their opens and clicks are left out: they are large, and losing them loses statistics, not anyone's choice.
//
// Each collection goes up in parts of PART_SIZE documents, in _id order, as gzipped lines of Extended JSON, so ids and
// dates come back as what they were. The manifest goes up last, with each collection's count: a day without one isn't
// a complete copy.
export const BACKUP_COLLECTIONS = ["contacts", "suppressions", "globalsuppressions", "deletedcontacts", "newsletters", "campaigns"];
export const PART_SIZE = 5000;
export const MANIFEST_NAME = "manifest.json";

const REQUIRED = ["BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY"];

// Where the copy goes: any S3 bucket, or another store that speaks S3 through BACKUP_S3_ENDPOINT. Off without
// BACKUP_S3_BUCKET. Keys of its own, never the default AWS chain: they should only be able to write to this bucket.
export function getBackupConfig(env = process.env) {
	const bucket = env.BACKUP_S3_BUCKET?.trim();
	if (!bucket) return { isOff: true };
	const missing = REQUIRED.filter((name) => !env[name]);
	if (missing.length > 0) return { problem: `BACKUP_S3_BUCKET is set, so ${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} to be set too` };
	return {
		bucket,
		region: env.BACKUP_S3_REGION?.trim() || "us-east-1",
		endpoint: env.BACKUP_S3_ENDPOINT?.trim() || null,
		prefix: (env.BACKUP_S3_PREFIX?.trim() || "ombak").replace(/^\/+|\/+$/g, ""),
		accessKeyId: env.BACKUP_S3_ACCESS_KEY_ID,
		secretAccessKey: env.BACKUP_S3_SECRET_ACCESS_KEY,
	};
}

// A run is named after its UTC day: a second run the same day writes the same keys again.
export function getRunId(at = new Date()) {
	return new Date(at).toISOString().slice(0, 10);
}

export function isRunId(value) {
	return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function getPartKey(prefix, runId, collection, part) {
	return `${prefix}/${runId}/${collection}-${String(part).padStart(5, "0")}.ndjson.gz`;
}

export function getManifestKey(prefix, runId) {
	return `${prefix}/${runId}/${MANIFEST_NAME}`;
}

// The collection and part a key or file name holds, or null for anything else.
export function parsePartName(name) {
	const match = /(?:^|\/)([a-z]+)-(\d{5})\.ndjson\.gz$/.exec(String(name));
	return match && BACKUP_COLLECTIONS.includes(match[1]) ? { collection: match[1], part: Number(match[2]) } : null;
}

export function serializeDocs(docs) {
	return docs.map((doc) => EJSON.stringify(doc, { relaxed: false })).join("\n");
}

export function parseDocs(text) {
	return String(text)
		.split("\n")
		.filter((line) => line.trim() !== "")
		.map((line) => EJSON.parse(line, { relaxed: false }));
}

function readCounts(given) {
	const counts = {};
	for (const name of BACKUP_COLLECTIONS) {
		const count = Number(given?.[name] ?? 0);
		counts[name] = Number.isInteger(count) && count >= 0 ? count : 0;
	}
	return counts;
}

// The job's state between steps, or null when it isn't one: where it is (collection and the last _id it copied), the
// next part's number, and each collection's documents and parts so far.
export function readBackupJob(body) {
	if (!isRunId(body?.runId)) return null;
	const index = Number(body.index ?? 0);
	const part = Number(body.part ?? 0);
	if (!Number.isInteger(index) || index < 0 || index > BACKUP_COLLECTIONS.length) return null;
	if (!Number.isInteger(part) || part < 0) return null;
	const counts = readCounts(body.counts);
	const partCounts = readCounts(body.partCounts);
	const after = typeof body.after === "string" && /^[a-f0-9]{24}$/.test(body.after) ? body.after : null;
	return { runId: body.runId, index, part, after, counts, partCounts, startedAt: typeof body.startedAt === "string" ? body.startedAt : null };
}

// What a restore checks before it writes anything: every collection's parts are all there, first to last, and hold as
// many documents as the manifest says. The problems found, none when the copy is whole.
export function checkBackup(manifest, parts) {
	const problems = [];
	if (!manifest?.finishedAt) problems.push("The manifest is missing or unfinished");
	for (const name of BACKUP_COLLECTIONS) {
		const expected = manifest?.collections?.[name];
		if (!expected) {
			problems.push(`The manifest doesn't list ${name}`);
			continue;
		}
		const own = parts.filter(({ collection }) => collection === name).sort((a, b) => a.part - b.part);
		if (own.length !== expected.parts || own.some(({ part }, position) => part !== position)) {
			problems.push(`${name}: ${own.length} of ${expected.parts} parts`);
			continue;
		}
		const count = own.reduce((sum, { count: docs }) => sum + docs, 0);
		if (count !== expected.count) problems.push(`${name}: ${count} of ${expected.count} documents`);
	}
	return problems;
}
