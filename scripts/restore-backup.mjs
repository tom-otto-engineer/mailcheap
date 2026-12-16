#!/usr/bin/env node
// Puts a nightly copy (lib/backup-rules.js) back into a database. Download one day's folder from the backup bucket,
// then:
//
//   node scripts/restore-backup.mjs <folder> --check                 reads it and says whether it's whole
//   MONGODB_URI=... node scripts/restore-backup.mjs <folder>         writes it into that database
//
// It only writes into collections that are empty, so it can't overwrite a database in use: restore into a new, empty
// database, look at it, then point the app at it. Indexes aren't in the copy: the app builds its own when it starts.

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { MongoClient } from "mongodb";
import { BACKUP_COLLECTIONS, MANIFEST_NAME, checkBackup, parseDocs, parsePartName } from "../lib/backup-rules.js";

// The folder's manifest and parts, each part with its documents' count; documents are read again when written.
export async function readBackupFolder(folder) {
	const names = await readdir(folder);
	const manifest = names.includes(MANIFEST_NAME) ? JSON.parse(await readFile(join(folder, MANIFEST_NAME), "utf8")) : null;
	const parts = [];
	for (const name of names.sort()) {
		const part = parsePartName(name);
		if (!part) continue;
		parts.push({ ...part, path: join(folder, name), count: (await readPart(join(folder, name))).length });
	}
	return { manifest, parts };
}

async function readPart(path) {
	return parseDocs(gunzipSync(await readFile(path)).toString("utf8"));
}

// Writes a whole copy into a database whose collections for it are empty. What it wrote, per collection.
export async function restoreBackup(folder, db) {
	const { manifest, parts } = await readBackupFolder(folder);
	const problems = checkBackup(manifest, parts);
	if (problems.length > 0) throw new Error(`This copy isn't whole: ${problems.join("; ")}`);
	for (const name of BACKUP_COLLECTIONS) {
		if ((await db.collection(name).estimatedDocumentCount()) > 0) throw new Error(`${name} already holds documents in this database: restore into an empty one`);
	}
	const restored = {};
	for (const name of BACKUP_COLLECTIONS) {
		restored[name] = 0;
		for (const { path } of parts.filter(({ collection }) => collection === name).sort((a, b) => a.part - b.part)) {
			const docs = await readPart(path);
			if (docs.length === 0) continue;
			await db.collection(name).insertMany(docs, { ordered: true });
			restored[name] += docs.length;
		}
	}
	return { runId: manifest.runId, restored };
}

async function main() {
	const [folder, ...flags] = process.argv.slice(2);
	if (!folder) {
		console.error("Usage: node scripts/restore-backup.mjs <folder> [--check]");
		process.exit(2);
	}
	if (flags.includes("--check")) {
		const { manifest, parts } = await readBackupFolder(folder);
		const problems = checkBackup(manifest, parts);
		for (const name of BACKUP_COLLECTIONS) console.log(`${name}: ${manifest?.collections?.[name]?.count ?? "?"} documents`);
		console.log(problems.length === 0 ? `\nThe copy of ${manifest.runId} is whole.` : `\nNOT WHOLE: ${problems.join("; ")}`);
		process.exit(problems.length === 0 ? 0 : 1);
	}
	const uri = process.env.MONGODB_URI;
	if (!uri) {
		console.error("Set MONGODB_URI to the empty database to restore into");
		process.exit(2);
	}
	const client = new MongoClient(uri);
	try {
		await client.connect();
		const result = await restoreBackup(folder, client.db());
		console.log(JSON.stringify(result, null, 2));
	} finally {
		await client.close();
	}
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
