#!/usr/bin/env node
// A dry run of moving a beehiiv publication's list to Ombak: reads beehiiv's full subscriber export and, optionally,
// its suppression list, maps every row the way Ombak's import would (lib/csv-import.js), and reports what would land.
// It writes nothing anywhere: no database, no network. Exits 1 when a safety check fails, so it can gate a cutover.
//
//   node scripts/beehiiv-dry-run.mjs --subscribers export.csv [--suppressions suppressions.csv] [--expect-active 19565]
//     [--rows plan.csv]
//
// --suppressions: CSV or JSON (an array, or beehiiv's { suppressions: [...] }) with email and reason. Permanent reasons
//   (bad_address, not_deliverable, hard bounces, spam) make the contact bounced or complained; temporary_suppression is
//   counted and changes nothing, as beehiiv retries those.
// --expect-active: beehiiv's active count at export time; a difference over 0.5% fails the run.
// --rows: a per-row plan (email, beehiiv status, Ombak status, why) for spot checks. It holds addresses: keep it off
//   the repository and delete it after.

import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import Papa from "papaparse";
import { STATUS_RANK, mapColumns, normalizeEmail, normalizeImportRow } from "../lib/csv-import.js";

const TEMPORARY_REASONS = new Set(["temporary_suppression", "soft_bounce", "temporary"]);
const COMPLAINT_REASONS = new Set(["spam", "spam_report", "complaint", "complained", "abuse"]);
const ACTIVE_TOLERANCE = 0.005;

function parseCsv(text) {
	const { data, meta, errors } = Papa.parse(text, { header: true, skipEmptyLines: true });
	return { rows: data, headers: meta.fields ?? [], errors };
}

async function readSuppressions(path) {
	const text = await readFile(path, "utf8");
	const trimmed = text.trimStart();
	const items = trimmed.startsWith("[") || trimmed.startsWith("{") ? [JSON.parse(trimmed)].flat().flatMap((item) => item?.suppressions ?? item) : parseCsv(text).rows;
	const byEmail = new Map();
	for (const item of items) {
		const email = normalizeEmail(item?.email);
		if (!email) continue;
		const reason = String(item?.reason ?? "").trim().toLowerCase();
		const status = TEMPORARY_REASONS.has(reason) ? null : COMPLAINT_REASONS.has(reason) ? "complained" : "bounced";
		const known = byEmail.get(email);
		if (!known || (status && (!known.status || STATUS_RANK[status] > STATUS_RANK[known.status]))) byEmail.set(email, { reason, status });
	}
	return byEmail;
}

function stricter(a, b) {
	return STATUS_RANK[b] > STATUS_RANK[a] ? b : a;
}

function increment(counts, key, by = 1) {
	counts[key] = (counts[key] ?? 0) + by;
}

export function planImport({ rows, headers }, suppressions = new Map()) {
	const columns = mapColumns(headers);
	if (!columns.email) throw new Error("The export has no email column");
	const report = {
		rows: rows.length,
		invalid: 0,
		duplicates: 0,
		byOmbakStatus: {},
		matrix: {},
		suppressions: { listed: suppressions.size, permanent: 0, temporary: 0, applied: 0, notInExport: 0 },
		paidTier: 0,
		failures: [],
	};
	const contacts = new Map();
	for (const row of rows) {
		const mapped = normalizeImportRow(row, columns);
		if (!mapped) {
			report.invalid++;
			continue;
		}
		const beehiivStatus = String(row[columns.status] ?? "").trim().toLowerCase() || "(none)";
		let status = mapped.status;
		let why = "status";
		const suppression = suppressions.get(mapped.email);
		if (suppression?.status && STATUS_RANK[suppression.status] > STATUS_RANK[status]) {
			status = suppression.status;
			why = `suppressed: ${suppression.reason || "unknown"}`;
		}
		const tier = String(row.subscription_tier ?? row.tier ?? row.tiers ?? "").trim().toLowerCase();
		if (tier && tier !== "free") report.paidTier++;
		const known = contacts.get(mapped.email);
		if (known) {
			report.duplicates++;
			// The strictest status of an address's rows wins, as the import keeps it.
			known.status = stricter(known.status, status);
			continue;
		}
		contacts.set(mapped.email, { email: mapped.email, beehiivStatus, status, why });
	}

	for (const contact of contacts.values()) {
		increment(report.byOmbakStatus, contact.status);
		report.matrix[contact.beehiivStatus] ??= {};
		increment(report.matrix[contact.beehiivStatus], contact.status);
		// Safety: nobody beehiiv doesn't mail ends up mailed by Ombak.
		if (contact.status === "active" && contact.beehiivStatus !== "active") {
			report.failures.push(`${contact.beehiivStatus} on beehiiv but active on Ombak`);
		}
	}
	for (const [email, { status }] of suppressions) {
		if (!status) {
			report.suppressions.temporary++;
			continue;
		}
		report.suppressions.permanent++;
		const contact = contacts.get(email);
		if (!contact) report.suppressions.notInExport++;
		else if (contact.status === "active") report.failures.push("permanently suppressed on beehiiv but active on Ombak");
		else report.suppressions.applied++;
	}
	report.failures = [...new Set(report.failures)];
	report.contacts = contacts.size;
	return { report, contacts };
}

async function main() {
	const { values } = parseArgs({
		options: {
			subscribers: { type: "string" },
			suppressions: { type: "string" },
			"expect-active": { type: "string" },
			rows: { type: "string" },
		},
	});
	if (!values.subscribers) {
		console.error("Usage: node scripts/beehiiv-dry-run.mjs --subscribers export.csv [--suppressions file] [--expect-active N] [--rows plan.csv]");
		process.exit(2);
	}
	const parsed = parseCsv(await readFile(values.subscribers, "utf8"));
	const suppressions = values.suppressions ? await readSuppressions(values.suppressions) : new Map();
	const { report, contacts } = planImport(parsed, suppressions);
	report.parseErrors = parsed.errors.length;

	if (values["expect-active"]) {
		const expected = Number(values["expect-active"]);
		// beehiiv counts its suppressed readers as active, so this compares the export's own active rows.
		const active = report.matrix.active ? Object.values(report.matrix.active).reduce((sum, count) => sum + count, 0) : 0;
		report.expectedActive = expected;
		if (!Number.isFinite(expected) || Math.abs(active - expected) > expected * ACTIVE_TOLERANCE) {
			report.failures.push(`${active} active rows in the export, beehiiv says ${expected}`);
		}
	}
	if (values.rows) {
		const lines = [...contacts.values()].map(({ email, beehiivStatus, status, why }) => ({ email, beehiivStatus, ombakStatus: status, why }));
		await writeFile(values.rows, Papa.unparse(lines));
	}
	console.log(JSON.stringify(report, null, 2));
	console.log(report.failures.length === 0 ? "\nDry run passed: nothing was written." : `\nDry run FAILED: ${report.failures.join("; ")}`);
	process.exit(report.failures.length === 0 ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
