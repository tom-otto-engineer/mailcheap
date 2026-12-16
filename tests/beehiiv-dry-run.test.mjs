import assert from "node:assert/strict";
import { test } from "node:test";
import { planImport } from "../scripts/beehiiv-dry-run.mjs";

const HEADERS = ["subscriber_id", "email", "status", "created_at", "unsubscribed_at", "subscription_tier"];
const row = (email, status, extra = {}) => ({ subscriber_id: "x", email, status, created_at: "2025-01-01 00:00:00 UTC", unsubscribed_at: "", subscription_tier: "free", ...extra });

test("only beehiiv's active readers stay active, and unknown statuses wait as dormant", () => {
	const rows = [
		row("one@example.com", "active"),
		row("two@example.com", "inactive", { unsubscribed_at: "2026-01-01 00:00:00 UTC" }),
		row("three@example.com", "pending"),
		row("four@example.com", "needs_attention"),
		row("five@example.com", "something_new"),
		row("not-an-email", "active"),
	];
	const { report } = planImport({ rows, headers: HEADERS });
	assert.deepEqual(report.byOmbakStatus, { active: 1, unsubscribed: 1, dormant: 3 });
	assert.equal(report.invalid, 1);
	assert.deepEqual(report.failures, []);
});

test("an address twice keeps its strictest status", () => {
	const { report } = planImport({ rows: [row("a@example.com", "active"), row("A@example.com", "inactive")], headers: HEADERS });
	assert.equal(report.duplicates, 1);
	assert.deepEqual(report.byOmbakStatus, { unsubscribed: 1 });
});

test("permanent suppressions win over active, temporary ones change nothing", () => {
	const suppressions = new Map([
		["b@example.com", { reason: "not_deliverable", status: "bounced" }],
		["c@example.com", { reason: "temporary_suppression", status: null }],
		["gone@example.com", { reason: "bad_address", status: "bounced" }],
	]);
	const rows = [row("b@example.com", "active"), row("c@example.com", "active")];
	const { report } = planImport({ rows, headers: HEADERS }, suppressions);
	assert.deepEqual(report.byOmbakStatus, { bounced: 1, active: 1 });
	assert.deepEqual(report.suppressions, { listed: 3, permanent: 2, temporary: 1, applied: 1, notInExport: 1 });
	assert.deepEqual(report.failures, []);
});

test("paid readers are counted, and stay on the list like any reader", () => {
	const { report } = planImport({ rows: [row("p@example.com", "active", { subscription_tier: "premium" })], headers: HEADERS });
	assert.equal(report.paidTier, 1);
	assert.equal(report.byOmbakStatus.active, 1);
});
