import { shiftDateKey, toDateKey } from "@/lib/time-zone";

// The Campaigns calendar (app/(app)/campaigns/calendar): a month of the issues the account's newsletters sent or will
// send, each on its day in the user's timezone, coloured by newsletter.

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
export const CALENDAR_STATUSES = ["scheduled", "sending", "paused", "sent"];

// ?month=YYYY-MM, else the month of today's date key.
export function readMonth(value, todayKey) {
	return typeof value === "string" && MONTH_PATTERN.test(value) ? value : todayKey.slice(0, 7);
}

export function shiftMonth(month, months) {
	const [year, index] = month.split("-").map(Number);
	const date = new Date(Date.UTC(year, index - 1 + months, 1));
	return date.toISOString().slice(0, 7);
}

// "December 2026"
export function formatMonth(month) {
	return new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

// The weeks a month's grid shows, Monday first: each a list of 7 { key, inMonth }. first and last: the grid's first
// and last day keys.
export function monthGrid(month) {
	const firstOfMonth = `${month}-01`;
	const weekday = (new Date(`${firstOfMonth}T12:00:00Z`).getUTCDay() + 6) % 7;
	const first = shiftDateKey(firstOfMonth, -weekday);
	const weeks = [];
	let key = first;
	do {
		const week = [];
		for (let day = 0; day < 7; day++) {
			week.push({ key, inMonth: key.startsWith(month) });
			key = shiftDateKey(key, 1);
		}
		weeks.push(week);
	} while (key.startsWith(month));
	return { weeks, first, last: shiftDateKey(key, -1) };
}

// When an issue goes or went out: the time it's scheduled for, else when it started sending.
export function calendarTime(campaign) {
	const at = campaign.status === "scheduled" ? campaign.scheduledAt : (campaign.startedAt ?? campaign.sentAt ?? campaign.scheduledAt);
	return at ? new Date(at) : null;
}

// The campaigns by day key in timeZone, each day's in time order.
export function groupByDay(campaigns, timeZone) {
	const days = {};
	const timed = campaigns.map((campaign) => ({ campaign, at: calendarTime(campaign) })).filter(({ at }) => at);
	timed.sort((a, b) => a.at - b.at);
	for (const { campaign, at } of timed) (days[toDateKey(at, timeZone)] ??= []).push({ ...campaign, at });
	return days;
}
