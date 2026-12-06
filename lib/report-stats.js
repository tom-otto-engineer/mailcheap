// What a sent campaign's report computes from its messages and from the newsletter's earlier issues. Pure, so the
// page and the API agree and tests can check them.
import { REVIEW_PAUSE_CODE } from "./content-review-codes.js";
import { countDateKeys, shiftDateKey, toDateKey } from "./time-zone.js";

const HOUR_MS = 60 * 60 * 1000;

// Hours the timeline shows: most opens come in the first three days.
export const TIMELINE_HOURS = 72;
// A send younger than this still shows a whole first day, where its opens are headed.
const TIMELINE_MIN_HOURS = 24;
export const COMPARED_ISSUES = 10;
// Fewer earlier issues than this make no average worth showing.
const MIN_COMPARED_ISSUES = 2;
// A page's views by day cover its first month at least, the days to come empty, and its last 90 days at most.
export const MIN_VIEW_DAYS = 30;
export const MAX_VIEW_DAYS = 90;
// A report takes its numbers again every REFRESH_SECONDS, without a reload, while they move most: as its send goes out,
// and for REFRESH_HOURS after its last email, when the first opens come.
export const REFRESH_SECONDS = 30;
export const REFRESH_HOURS = 1;
// The pauses that lift by themselves, Gmail's slowing down and Ombak's review: the others wait for someone.
const LIFTING_PAUSE_CODES = new Set(["rate_limited", REVIEW_PAUSE_CODE]);

// First opens and first clicks in each clock hour from the hour the send started, until the third day or now; a
// fresh send's hours to come are marked so the chart leaves them empty. rows: [{ _id: hour start, count }], as
// $dateTrunc groups them. Opens and clicks after the last hour are summed in later.
export function buildTimeline({ startedAt, now = new Date(), opens = [], clicks = [] }) {
	const start = floorHour(new Date(startedAt));
	const elapsed = Math.max(1, Math.floor((now.getTime() - start.getTime()) / HOUR_MS) + 1);
	const length = Math.min(TIMELINE_HOURS, Math.max(TIMELINE_MIN_HOURS, elapsed));
	const hours = Array.from({ length }, (_, index) => ({
		at: new Date(start.getTime() + index * HOUR_MS),
		opens: 0,
		clicks: 0,
		isFuture: index >= elapsed,
	}));
	const later = { opens: 0, clicks: 0 };
	for (const [rows, key] of [
		[opens, "opens"],
		[clicks, "clicks"],
	]) {
		for (const { _id, count } of rows) {
			// An event stamped before the start (a provider's clock) counts in the first hour.
			const index = Math.max(0, Math.floor((new Date(_id).getTime() - start.getTime()) / HOUR_MS));
			if (index < length) hours[index][key] += count;
			else later[key] += count;
		}
	}
	return { start, hours, later };
}

// The hour with the most opens, the earliest of equals; null without opens.
export function findPeak(hours) {
	let peak = null;
	hours.forEach(({ opens }, index) => {
		if (opens > 0 && (peak === null || opens > hours[peak].opens)) peak = index;
	});
	return peak;
}

// How many hours after the start half of all opens had come, counting the ones after the timeline; null without
// opens or when half came later than the timeline shows.
export function hoursToHalf({ hours, later }) {
	const total = hours.reduce((sum, { opens }) => sum + opens, later.opens);
	if (total === 0) return null;
	let seen = 0;
	for (const [index, { opens }] of hours.entries()) {
		seen += opens;
		if (seen * 2 >= total) return index + 1;
	}
	return null;
}

// This send's open and click rates against the earlier issues' pooled rates: all their opens over all the contacts
// they reached, and all their clickers over all their real openers, so a test send to three people barely moves it.
// Each item is a campaign's stats, with openers from toOpenStats. Null with fewer than two earlier issues that reached
// anyone, or when this one reached nobody yet. delta: this rate minus the average, as a fraction.
export function compareRates(stats, previous) {
	const reached = reachedOf(stats);
	const earlier = previous.filter((item) => reachedOf(item) > 0);
	if (!reached || earlier.length < MIN_COMPARED_ISSUES) return null;
	const earlierReached = sum(earlier.map(reachedOf));
	const earlierOpeners = sum(earlier.map(openersOf));
	const average = {
		opened: sum(earlier.map((item) => item.opened ?? 0)) / earlierReached,
		clicked: earlierOpeners ? sum(earlier.map((item) => item.clicked ?? 0)) / earlierOpeners : 0,
	};
	const openers = openersOf(stats);
	return {
		issues: earlier.length,
		average,
		delta: {
			opened: (stats.opened ?? 0) / reached - average.opened,
			clicked: (openers ? (stats.clicked ?? 0) / openers : 0) - average.clicked,
		},
	};
}

// Apple Mail Privacy Protection fetches every email's images on arrival, read or not, so its opens say nothing about
// readers. Open rate counts every open, Apple's included. Click rate is click-to-open: clickers over openers, the real
// ones (stats.realOpened) for a send counted from its start (realOpensCountedAt), every opener for an older one.
// isReal: openers leave Apple's automatic opens out; autoOpens: how many, when they do.
export function toOpenStats(campaign) {
	const stats = campaign?.stats ?? {};
	const isReal = hasRealOpens(campaign);
	const opened = stats.opened ?? 0;
	const openers = isReal ? (stats.realOpened ?? 0) : opened;
	return { ...stats, openers, isReal, autoOpens: isReal ? Math.max(0, opened - openers) : null };
}

export function hasRealOpens(campaign) {
	const { realOpensCountedAt, startedAt } = campaign ?? {};
	return Boolean(realOpensCountedAt && startedAt && new Date(realOpensCountedAt) <= new Date(startedAt));
}

// Fractions from 0 to 1, null without a base: opened (every open) and realOpened of the contacts reached, clicked of
// the openers (click-to-open), clickThrough of the contacts reached.
export function toEngagementRates(stats) {
	const reached = reachedOf(stats);
	const openers = openersOf(stats);
	const share = (part, total) => (total ? (part ?? 0) / total : null);
	return {
		opened: share(stats?.opened, reached),
		realOpened: share(openers, reached),
		clicked: share(stats?.clicked, openers),
		clickThrough: share(stats?.clicked, reached),
	};
}

function openersOf(stats) {
	return stats?.openers ?? stats?.opened ?? 0;
}

// The contacts a send reached: delivered when the provider reports deliveries, else sent.
export function reachedOf(stats) {
	return stats?.delivered || stats?.sent || 0;
}

// Whether a campaign's report takes its numbers again on its own (components/RefreshPage.jsx): a pause that lifts by
// itself counts as going out. finishedAt: a date, or its string once serialized for the page.
export function isRefreshing(campaign, now = new Date()) {
	if (campaign.status === "sending") return true;
	if (campaign.status === "paused") return LIFTING_PAUSE_CODES.has(campaign.pauseCode);
	if (campaign.status !== "sent" || !campaign.finishedAt) return false;
	return now.getTime() - new Date(campaign.finishedAt).getTime() < REFRESH_HOURS * HOUR_MS;
}

// A campaign's page views by day in timeZone: { total, days: [{ key, views }], today, published, since }, from rows:
// [{ _id: day key, views }] (lib/page-views.js). days start the day it went on the website, published's key, the days to
// come with null views. Views counted before views were counted by the hour stay in total only, so for a page that had
// some, days start with the first counted hour, which since names. today: the key of today's day.
export function toPageViews({ campaign, rows, timeZone, now = new Date() }) {
	const counts = new Map(rows.map(({ _id, views }) => [_id, views]));
	const counted = sum(rows.map(({ views }) => views));
	const total = Math.max(campaign.webViews ?? 0, counted);
	const today = toDateKey(now, timeZone);
	const firstCounted = [...counts.keys()].sort()[0] ?? today;
	const published = toDateKey(campaign.startedAt ?? campaign.sentAt ?? now, timeZone);
	const since = total > counted ? firstCounted : null;
	const first = since ?? (published < firstCounted ? published : firstCounted);
	const start = countDateKeys(first, today) > MAX_VIEW_DAYS ? shiftDateKey(today, 1 - MAX_VIEW_DAYS) : first;
	const length = Math.max(MIN_VIEW_DAYS, countDateKeys(start, today));
	const days = Array.from({ length }, (_, index) => {
		const key = shiftDateKey(start, index);
		return { key, views: key > today ? null : (counts.get(key) ?? 0) };
	});
	return {
		total,
		days,
		today,
		published: !since && first === published && published >= start ? published : null,
		since: since && since >= start ? since : null,
	};
}

function floorHour(date) {
	return new Date(Math.floor(date.getTime() / HOUR_MS) * HOUR_MS);
}

function sum(values) {
	return values.reduce((total, value) => total + value, 0);
}
