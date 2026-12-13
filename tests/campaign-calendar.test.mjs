import assert from "node:assert/strict";
import test from "node:test";
import { calendarTime, groupByDay, monthGrid, readMonth, shiftMonth } from "../lib/campaign-calendar.js";

test("a month's grid starts on the Monday before its first day and ends on a Sunday", () => {
	const { weeks, first, last } = monthGrid("2026-12");
	assert.equal(first, "2026-11-30");
	assert.equal(last, "2027-01-03");
	assert.equal(weeks.length, 5);
	assert.ok(weeks.every((week) => week.length === 7));
	assert.equal(weeks[0][1].key, "2026-12-01");
	assert.equal(weeks[0][0].inMonth, false);
});

test("the month in the address, else today's, and the months around it", () => {
	assert.equal(readMonth("2027-02", "2026-12-13"), "2027-02");
	assert.equal(readMonth("2027-13", "2026-12-13"), "2026-12");
	assert.equal(readMonth(undefined, "2026-12-13"), "2026-12");
	assert.equal(shiftMonth("2026-12", 1), "2027-01");
	assert.equal(shiftMonth("2026-01", -1), "2025-12");
});

test("issues fall on their day in the user's timezone, scheduled ones at the time picked", () => {
	const scheduled = { status: "scheduled", scheduledAt: new Date("2026-12-16T23:30:00Z") };
	const sent = { status: "sent", startedAt: new Date("2026-12-16T08:00:00Z"), sentAt: new Date("2026-12-16T08:05:00Z") };
	assert.equal(calendarTime(sent).toISOString(), "2026-12-16T08:00:00.000Z");
	const days = groupByDay([scheduled, sent], "Europe/Paris");
	assert.equal(days["2026-12-16"].length, 1);
	assert.equal(days["2026-12-17"].length, 1);
});
