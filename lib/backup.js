import "server-only";
import { gzipSync } from "node:zlib";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import mongoose from "mongoose";
import {
	BACKUP_COLLECTIONS,
	PART_SIZE,
	getBackupConfig,
	getManifestKey,
	getPartKey,
	getRunId,
	serializeDocs,
} from "@/lib/backup-rules";
import { getAppUrl } from "@/lib/config";
import { connectDb, getConnection } from "@/lib/db";
import { publishJob } from "@/lib/sending";

// The nightly copy outside the database (lib/backup-rules.js). The cron starts a run; the job copies parts for a few
// seconds, then hands the rest to its next step, so no step comes near a function's time or memory limit. A step that
// fails throws: the queue tries it again, the same keys with the same content, and alerts when it keeps failing
// (lib/qstash-route.js).
const STEP_BUDGET_MS = 20_000;
const PUT_TIMEOUT_MS = 30_000;

let s3;
let s3Key;

function getS3(config) {
	const key = `${config.region}|${config.endpoint}|${config.accessKeyId}`;
	if (!s3 || s3Key !== key) {
		s3 = new S3Client({
			region: config.region,
			...(config.endpoint && { endpoint: config.endpoint, forcePathStyle: true }),
			credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
		});
		s3Key = key;
	}
	return s3;
}

async function put(config, key, body, contentType) {
	const command = new PutObjectCommand({ Bucket: config.bucket, Key: key, Body: body, ContentType: contentType, ServerSideEncryption: "AES256" });
	await getS3(config).send(command, { abortSignal: AbortSignal.timeout(PUT_TIMEOUT_MS) });
}

function publishStep(job) {
	return publishJob({ url: `${getAppUrl()}/api/jobs/backup`, body: job });
}

// Starts tonight's run. Off without a bucket; a half-set one is a problem the caller reports.
export async function startBackup(now = new Date()) {
	const config = getBackupConfig();
	if (config.isOff) return { started: false, reason: "off" };
	if (config.problem) throw new Error(config.problem);
	const job = { runId: getRunId(now), index: 0, part: 0, after: null, counts: {}, partCounts: {}, startedAt: new Date(now).toISOString() };
	await publishStep(job);
	return { started: true, runId: job.runId };
}

// One step of a run: parts of the collection it's at, then the next one's, until the time is up or all are copied.
// Documents are read by _id, straight from the collection: every account's, as they are stored.
export async function runBackupStep(job, { budgetMs = STEP_BUDGET_MS, now = () => Date.now() } = {}) {
	const config = getBackupConfig();
	if (config.isOff) return { done: false, reason: "off" };
	if (config.problem) throw new Error(config.problem);
	await connectDb();
	const { db } = getConnection();
	const deadline = now() + budgetMs;
	const state = { ...job, counts: { ...job.counts }, partCounts: { ...job.partCounts } };
	let parts = 0;

	while (state.index < BACKUP_COLLECTIONS.length) {
		if (parts > 0 && now() >= deadline) {
			await publishStep(state);
			return { done: false, runId: state.runId, parts, next: BACKUP_COLLECTIONS[state.index] };
		}
		const name = BACKUP_COLLECTIONS[state.index];
		const filter = state.after ? { _id: { $gt: new mongoose.Types.ObjectId(state.after) } } : {};
		const docs = await db.collection(name).find(filter).sort({ _id: 1 }).limit(PART_SIZE).toArray();
		if (docs.length > 0) {
			await put(config, getPartKey(config.prefix, state.runId, name, state.part), gzipSync(serializeDocs(docs)), "application/gzip");
			parts += 1;
			state.counts[name] = (state.counts[name] ?? 0) + docs.length;
			state.part += 1;
			state.after = String(docs.at(-1)._id);
		}
		if (docs.length < PART_SIZE) {
			state.partCounts[name] = state.part;
			state.index += 1;
			state.part = 0;
			state.after = null;
		}
	}

	const collections = {};
	for (const name of BACKUP_COLLECTIONS) collections[name] = { count: state.counts[name] ?? 0, parts: state.partCounts[name] ?? 0 };
	const manifest = { runId: state.runId, startedAt: state.startedAt, finishedAt: new Date(now()).toISOString(), partSize: PART_SIZE, collections };
	await put(config, getManifestKey(config.prefix, state.runId), JSON.stringify(manifest, null, "\t"), "application/json");
	return { done: true, runId: state.runId, parts, collections };
}
