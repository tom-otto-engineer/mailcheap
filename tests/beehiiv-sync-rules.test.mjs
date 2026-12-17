import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, test } from "node:test";
import {
	getDrift,
	getPageUrl,
	getSubscriptionUrl,
	getSyncMode,
	getUnsubscribeFilter,
	getWebhookSecrets,
	isSyncConfigured,
	isSyncDue,
	isSyncFresh,
	isWebhookSigned,
	readMirrorPage,
	readPage,
	readSyncJob,
	readWebhookEvent,
	toMirrorRow,
} from "../lib/beehiiv-sync-rules.js";

const PUB = "pub_00000000-0000-4000-8000-000000000001";
const CUTOVER = new Date("2027-01-12T09:00:00Z");

describe("copying beehiiv's unsubscribes after a cutover", () => {
	test("it needs a key", () => {
		assert.equal(isSyncConfigured({}), false);
		assert.equal(isSyncConfigured({ BEEHIIV_API_KEY: "key" }), true);
	});

	test("only a newsletter Ombak sends since a cutover, still linked, is due", () => {
		assert.equal(isSyncDue({ beehiivPublicationId: PUB, sendOwner: "ombak", cutoverAt: CUTOVER }), true);
		assert.equal(isSyncDue({ beehiivPublicationId: PUB, sendOwner: "beehiiv", cutoverAt: CUTOVER }), false, "moved back");
		assert.equal(isSyncDue({ beehiivPublicationId: PUB, sendOwner: "ombak" }), false, "never cut over");
		assert.equal(isSyncDue({ sendOwner: "ombak", cutoverAt: CUTOVER }), false, "unlinked");
		assert.equal(isSyncDue(null), false);
	});

	test("it asks beehiiv for the unsubscribed, a page at a time", () => {
		assert.equal(getPageUrl(PUB), `https://api.beehiiv.com/v2/publications/${PUB}/subscriptions?status=inactive&limit=100`);
		assert.match(getPageUrl(PUB, "abc=="), /&cursor=abc%3D%3D$/);
	});

	test("a page gives its unsubscribed addresses and the next cursor", () => {
		const page = readPage({
			data: [
				{ email: " Gone@Example.org ", status: "inactive" },
				{ email: "gone@example.org", status: "inactive" },
				{ email: "here@example.org", status: "active" },
				{ email: 5, status: "inactive" },
				{ status: "inactive" },
			],
			has_more: true,
			next_cursor: "next",
		});
		assert.deepEqual(page.emails, ["gone@example.org"]);
		assert.equal(page.nextCursor, "next");
		assert.equal(readPage({ data: [], has_more: false, next_cursor: "stale" }).nextCursor, null);
	});

	test("an answer that isn't a page is a problem, never an empty list", () => {
		assert.ok(readPage(null).problem);
		assert.ok(readPage({ errors: [{ message: "Unauthorized" }] }).problem);
	});

	test("someone who signed up on Ombak after the cutover is left alone", () => {
		const filter = getUnsubscribeFilter({ _id: "n1", accountId: "a1", cutoverAt: CUTOVER }, ["gone@example.org"]);
		assert.deepEqual(filter, { accountId: "a1", newsletterId: "n1", email: { $in: ["gone@example.org"] }, subscribedAt: { $lte: CUTOVER } });
	});

	test("a job's state is read strictly", () => {
		assert.equal(readSyncJob({ newsletterId: "nope" }), null);
		assert.deepEqual(readSyncJob({ newsletterId: "6650f1c2e9b1d4a012345678", cursor: "c", pages: 2, seen: 150, unsubscribed: -4 }), {
			newsletterId: "6650f1c2e9b1d4a012345678",
			mode: "unsubscribes",
			startedAt: null,
			cursor: "c",
			pages: 2,
			seen: 150,
			unsubscribed: 0,
			created: 0,
			revived: 0,
			leftOut: 0,
			byStatus: {},
		});
		const mirror = readSyncJob({
			newsletterId: "6650f1c2e9b1d4a012345678",
			mode: "mirror",
			startedAt: "2027-01-05T03:00:00.000Z",
			created: 7,
			byStatus: { active: 90, inactive: 10, "$where": 1, bad: "x" },
		});
		assert.equal(mirror.mode, "mirror");
		assert.equal(mirror.startedAt, "2027-01-05T03:00:00.000Z");
		assert.deepEqual(mirror.byStatus, { active: 90, inactive: 10, bad: 0 });
		assert.equal(readSyncJob({ newsletterId: "6650f1c2e9b1d4a012345678", startedAt: "soon" }).startedAt, null);
	});
});

describe("copying beehiiv's whole list before a cutover", () => {
	test("a linked newsletter beehiiv still sends is mirrored, and only its unsubscribes are copied once Ombak sends it", () => {
		assert.equal(getSyncMode({ beehiivPublicationId: PUB }), "mirror", "a link alone means beehiiv sends");
		assert.equal(getSyncMode({ beehiivPublicationId: PUB, sendOwner: "beehiiv", cutoverAt: CUTOVER }), "mirror", "moved back");
		assert.equal(getSyncMode({ beehiivPublicationId: PUB, sendOwner: "ombak", cutoverAt: CUTOVER }), "unsubscribes");
		assert.equal(getSyncMode({ beehiivPublicationId: PUB, sendOwner: "ombak" }), null);
		assert.equal(getSyncMode({ sendOwner: "beehiiv" }), null, "unlinked");
	});

	test("it asks for every subscription with its statistics and custom fields", () => {
		const url = new URL(getPageUrl(PUB, "abc", "mirror"));
		assert.equal(url.searchParams.get("status"), "all");
		assert.deepEqual(url.searchParams.getAll("expand[]"), ["stats", "custom_fields"]);
		assert.equal(url.searchParams.get("limit"), "100");
		assert.equal(url.searchParams.get("cursor"), "abc");
	});

	test("a subscription becomes an import row plus what only beehiiv knows", () => {
		const mapped = toMirrorRow(
			{
				id: "sub_1",
				email: " Reader@Example.org ",
				status: "active",
				created: 1767225600,
				utm_source: "Twitter",
				utm_channel: "api",
				referring_site: "https://example.com/jobs",
				referral_code: "abc123",
				tags: ["vip", 4],
				stats: { emails_received: 40, open_rate: 62.5, click_through_rate: 250 },
				custom_fields: [
					{ name: "First Name", value: "Sam" },
					{ name: "Role", value: "Engineer" },
					{ name: "Unknown", value: "x" },
					{ name: "role", value: { nested: true } },
				],
			},
			[{ key: "role", label: "Role", type: "text" }]
		);
		assert.deepEqual(mapped.row, {
			email: "reader@example.org",
			status: "active",
			source: "beehiiv",
			subscribedAt: new Date("2026-01-01T00:00:00Z"),
			emailsReceived: 40,
			openRate: 0.625,
			clickRate: 1,
			firstName: "Sam",
			tags: ["vip"],
			fields: { role: "Engineer" },
		});
		assert.deepEqual(mapped.beehiiv, { status: "active", id: "sub_1", channel: "api", referralCode: "abc123" });
		assert.deepEqual(mapped.signup, { utmSource: "twitter", referrer: "https://example.com/jobs" });
	});

	test("beehiiv's statuses become Ombak's, and what has no subscription isn't copied", () => {
		const statusOf = (status) => toMirrorRow({ email: "a@example.org", status })?.row.status ?? null;
		assert.deepEqual(
			["active", "inactive", "invalid", "pending", "validating", "needs_attention", "paused", "unset", "new_one"].map(statusOf),
			["active", "unsubscribed", "bounced", "dormant", "dormant", "dormant", "dormant", null, null]
		);
		assert.equal(toMirrorRow({ email: "nope", status: "active" }), null);
		assert.equal(toMirrorRow({ email: "a@example.org", status: "active" }).signup, null);
	});

	test("a page gives its rows once per address and counts every status it held", () => {
		const page = readMirrorPage({
			data: [
				{ email: "a@example.org", status: "active" },
				{ email: "A@example.org", status: "inactive" },
				{ email: "b@example.org", status: "invalid" },
				{ email: "c@example.org", status: "unset" },
			],
			has_more: true,
			next_cursor: "next",
		});
		assert.deepEqual(page.rows.map(({ row }) => [row.email, row.status]), [["a@example.org", "active"], ["b@example.org", "bounced"]]);
		assert.deepEqual(page.byStatus, { active: 1, inactive: 1, invalid: 1, unset: 1 });
		assert.equal(page.nextCursor, "next");
		assert.ok(readMirrorPage({ errors: [] }).problem);
	});

	test("the report says who gets emails on one list only", () => {
		assert.deepEqual(getDrift({ beehiivByStatus: { active: 100, inactive: 20 }, ombakByStatus: { active: 97, unsubscribed: 20 }, activeOnBoth: 96 }), {
			beehiivTotal: 120,
			beehiivActive: 100,
			ombakActive: 97,
			activeOnBoth: 96,
			activeOnlyOnBeehiiv: 4,
			activeOnlyOnOmbak: 1,
		});
	});

	test("a cutover wants a copy of the whole list finished in the last day", () => {
		const now = Date.parse("2027-01-12T09:00:00Z");
		const finished = (hoursAgo, mode = "mirror") => ({ beehiivSync: { last: { mode, finishedAt: new Date(now - hoursAgo * 3_600_000) } } });
		assert.equal(isSyncFresh(finished(2), now), true);
		assert.equal(isSyncFresh(finished(25), now), false);
		assert.equal(isSyncFresh(finished(2, "unsubscribes"), now), false);
		assert.equal(isSyncFresh({}, now), false);
	});
});

describe("beehiiv's webhooks", () => {
	const KEY = Buffer.from("a test signing key, 32 bytes long").toString("base64");
	const SECRET = `whsec_${KEY}`;
	const SUBSCRIPTION = "sub_00000000-0000-4000-8000-000000000002";
	const NOW = Date.parse("2026-12-17T10:00:00Z");
	const hmac = (key, text) => crypto.createHmac("sha256", Buffer.from(key, "base64")).update(text).digest("base64");
	const body = JSON.stringify({ event_type: "subscription.created", uid: "evt_1", data: { id: SUBSCRIPTION, publication_id: PUB, email: "reader@example.com" } });
	const sign = (overrides = {}) => {
		const call = { id: "msg_1", timestamp: String(NOW / 1000), body, ...overrides };
		return { ...call, signature: `v1,${hmac(KEY, `${call.id}.${call.timestamp}.${call.body}`)}`, secrets: [SECRET], hmac, now: NOW };
	};

	test("one signing secret per publication, separated by commas", () => {
		assert.deepEqual(getWebhookSecrets({ BEEHIIV_WEBHOOK_SECRET: ` ${SECRET}, whsec_other ,` }), [SECRET, "whsec_other"]);
		assert.deepEqual(getWebhookSecrets({}), []);
	});

	test("a call signed with the endpoint's secret passes", () => {
		assert.equal(isWebhookSigned(sign()), true);
	});

	test("any of the secrets will do, and any of the signatures in the header", () => {
		const call = sign();
		assert.equal(isWebhookSigned({ ...call, secrets: ["whsec_b3RoZXI=", SECRET] }), true);
		assert.equal(isWebhookSigned({ ...call, signature: `v1,bm90IGl0 ${call.signature}` }), true);
	});

	test("a changed body, another secret, or a missing header is refused", () => {
		const call = sign();
		assert.equal(isWebhookSigned({ ...call, body: body.replace("reader@", "other@") }), false);
		assert.equal(isWebhookSigned({ ...call, secrets: ["whsec_b3RoZXI="] }), false);
		assert.equal(isWebhookSigned({ ...call, secrets: [] }), false);
		assert.equal(isWebhookSigned({ ...call, signature: null }), false);
		assert.equal(isWebhookSigned({ ...call, id: null }), false);
		assert.equal(isWebhookSigned({ ...call, signature: call.signature.replace("v1,", "v2,") }), false);
	});

	test("a call older or newer than five minutes is refused", () => {
		assert.equal(isWebhookSigned(sign({ timestamp: String(NOW / 1000 - 301) })), false);
		assert.equal(isWebhookSigned(sign({ timestamp: String(NOW / 1000 + 301) })), false);
		assert.equal(isWebhookSigned(sign({ timestamp: String(NOW / 1000 - 299) })), true);
		assert.equal(isWebhookSigned(sign({ timestamp: "soon" })), false);
	});

	test("a subscription's event names what to read again from beehiiv", () => {
		assert.deepEqual(readWebhookEvent(JSON.parse(body)), { type: "subscription.created", subscriptionId: SUBSCRIPTION, publicationId: PUB });
	});

	test("other events, and IDs that aren't beehiiv's, are left alone", () => {
		assert.equal(readWebhookEvent(null), null);
		assert.equal(readWebhookEvent({ event_type: "post.sent", data: { id: SUBSCRIPTION, publication_id: PUB } }), null);
		assert.equal(readWebhookEvent({ event_type: "subscription.deleted", data: { id: "sub_1/../../x", publication_id: PUB } }), null);
		assert.equal(readWebhookEvent({ event_type: "subscription.deleted", data: { id: SUBSCRIPTION, publication_id: "pub_x" } }), null);
		assert.equal(readWebhookEvent({ event_type: "subscription.deleted" }), null);
	});

	test("the subscription is read with its custom fields and engagement", () => {
		const url = new URL(getSubscriptionUrl(PUB, SUBSCRIPTION));
		assert.equal(url.pathname.endsWith(`/publications/${PUB}/subscriptions/${SUBSCRIPTION}`), true);
		assert.deepEqual(url.searchParams.getAll("expand[]"), ["stats", "custom_fields"]);
	});
});
