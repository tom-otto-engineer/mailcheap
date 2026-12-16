import assert from "node:assert/strict";
import { test } from "node:test";
import { getIssueDay, getSponsorClicks } from "../lib/sponsor-clicks.js";

const link = (url, clicks, rawClicks, sponsorshipId) => ({ url, clicks, clickers: clicks, rawClicks, rawClickers: rawClicks, ...(sponsorshipId && { sponsorshipId }) });

test("a sponsor gets the clicks on the links to its own site, readers' and raw", () => {
	const sponsors = [
		{ _id: "a", name: "Toast Co", url: "https://www.toast.example/offer?utm_source=news", status: "paid", audience: "reading" },
		{ _id: "b", name: "No link yet", status: "booked" },
		{ _id: "c", name: "Gone", url: "https://toast.example", status: "canceled" },
	];
	const links = [
		link("https://toast.example/offer", 4, 25),
		link("https://TOAST.example/", 0, 7),
		link("https://shop.toast.example/", 9, 9),
		link("https://example.com/story", 30, 40),
	];
	assert.deepEqual(getSponsorClicks(sponsors, links), [
		{ id: "a", name: "Toast Co", audience: "reading", links: 2, clicks: 4, rawClicks: 32 },
		{ id: "b", name: "No link yet", audience: null, links: 0, clicks: 0, rawClicks: 0 },
	]);
});

test("a link that names its sponsorship counts for that one only, whatever its site", () => {
	const sponsors = [
		{ _id: "a", name: "First", url: "https://brand.example", status: "booked" },
		{ _id: "b", name: "Second", url: "https://brand.example", status: "booked" },
	];
	const links = [link("https://track.example/r/1", 3, 5, "b"), link("https://brand.example/", 2, 2)];
	assert.deepEqual(
		getSponsorClicks(sponsors, links).map(({ id, clicks, rawClicks }) => [id, clicks, rawClicks]),
		[
			["a", 2, 2],
			["b", 5, 7],
		]
	);
});

test("raw clicks are unknown when one of the sponsor's links was counted before they were kept", () => {
	const [sponsor] = getSponsorClicks([{ _id: "a", name: "Old", url: "https://old.example", status: "paid" }], [link("https://old.example/", 3, null)]);
	assert.deepEqual([sponsor.clicks, sponsor.rawClicks], [3, null]);
});

test("an issue's day is the UTC day it started going out, or was scheduled for", () => {
	assert.deepEqual(getIssueDay({ startedAt: new Date("2026-12-09T07:30:00Z") }), {
		since: new Date("2026-12-09T00:00:00Z"),
		until: new Date("2026-12-10T00:00:00Z"),
	});
	assert.equal(getIssueDay({ scheduledAt: "2026-12-09T23:59:00Z" }).since.toISOString(), "2026-12-09T00:00:00.000Z");
	assert.equal(getIssueDay({}), null);
});
