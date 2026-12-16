#!/usr/bin/env node
// Read-only: lists the messages collection's indexes and says whether the unique indexes that stop a send from mailing
// anyone twice are there (lib/send-guards.js). Sends refuse to start without them, so run this after a deploy.
//
//   MONGODB_URI=... node scripts/check-send-guards.mjs

import { MongoClient } from "mongodb";
import { findMissingIndexes } from "../lib/send-guards.js";

const uri = process.env.MONGODB_URI;
if (!uri) {
	console.error("Set MONGODB_URI");
	process.exit(2);
}
const client = new MongoClient(uri, { readPreference: "secondaryPreferred" });
try {
	await client.connect();
	const indexes = await client.db().collection("messages").indexes();
	for (const { name, key, unique, partialFilterExpression } of indexes) {
		console.log(`${unique ? "unique " : "       "}${name} ${JSON.stringify(key)}${partialFilterExpression ? ` where ${JSON.stringify(partialFilterExpression)}` : ""}`);
	}
	const missing = findMissingIndexes(indexes);
	console.log(missing.length === 0 ? "\nDuplicate protection is in place." : `\nMISSING: ${missing.map(({ name }) => name).join(", ")}`);
	process.exitCode = missing.length === 0 ? 0 : 1;
} finally {
	await client.close();
}
