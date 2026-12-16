import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	BEEHIIV_OWNER_PROBLEM,
	CUTOVER_CONFIRMATION_NEEDED,
	RETURN_CONFIRMATION_NEEDED,
	SUPPRESSIONS_CONFIRMATION_NEEDED,
	REQUIRED_MESSAGE_INDEXES,
	findMissingIndexes,
	getIssueKeys,
	getSendOwner,
	getSendOwnerChange,
	getSendOwnerProblem,
	isDuplicateKeyError,
} from "../lib/send-guards.js";

const PUB = "pub_00000000-0000-4000-8000-000000000001";
const ORIGINAL = { _id: "6650f1c2e9b1d4a012345678", format: "rich", subject: "Issue 12", html: "<p>Hello</p>\n<p>World</p>" };

describe("issue keys", () => {
	test("a campaign is its own issue, with its content's hash", () => {
		const keys = getIssueKeys(ORIGINAL);
		assert.equal(keys.length, 2);
		assert.equal(keys[0], `issue:${ORIGINAL._id}`);
		assert.match(keys[1], /^content:[0-9a-f]{64}$/);
	});

	test("a copy keeps the issue it was copied from, under a new subject too", () => {
		const copy = { ...ORIGINAL, _id: "6650f1c2e9b1d4a012345679", issueId: ORIGINAL._id, subject: "Issue 12 (copy)" };
		assert.deepEqual(getIssueKeys(copy), getIssueKeys(ORIGINAL));
	});

	test("a new campaign with the same content shares its content key, white space aside", () => {
		const again = { ...ORIGINAL, _id: "6650f1c2e9b1d4a01234567a", subject: "Did you miss this?", html: "<p>Hello</p>  <p>World</p>" };
		const [, content] = getIssueKeys(again);
		assert.equal(content, getIssueKeys(ORIGINAL)[1]);
		assert.notEqual(getIssueKeys(again)[0], getIssueKeys(ORIGINAL)[0]);
	});

	test("new content from a template is a new issue", () => {
		const next = { ...ORIGINAL, _id: "6650f1c2e9b1d4a01234567b", html: "<p>Next week</p>" };
		const keys = getIssueKeys(next);
		assert.ok(keys.every((key) => !getIssueKeys(ORIGINAL).includes(key)));
	});

	test("markdown hashes its markdown, and an empty body has no content key", () => {
		assert.equal(getIssueKeys({ _id: ORIGINAL._id, format: "markdown", markdown: "# Hi" }).length, 2);
		assert.deepEqual(getIssueKeys({ _id: ORIGINAL._id, format: "rich", html: "  " }), [`issue:${ORIGINAL._id}`]);
		assert.deepEqual(getIssueKeys(null), []);
	});
});

describe("send owner", () => {
	test("Ombak sends unless beehiiv still does, and a beehiiv link alone keeps beehiiv", () => {
		assert.equal(getSendOwner({}), "ombak");
		assert.equal(getSendOwner({ beehiivPublicationId: PUB }), "beehiiv");
		assert.equal(getSendOwner({ beehiivPublicationId: PUB, sendOwner: "ombak" }), "ombak");
		assert.equal(getSendOwner({ sendOwner: "beehiiv" }), "beehiiv");
		assert.equal(getSendOwner({ sendOwner: "something else", beehiivPublicationId: PUB }), "beehiiv");
		assert.equal(getSendOwnerProblem({}), null);
		assert.equal(getSendOwnerProblem({ beehiivPublicationId: PUB }), BEEHIIV_OWNER_PROBLEM);
	});

	test("linking a publication keeps beehiiv sending it", () => {
		const change = getSendOwnerChange({}, { beehiivPublicationId: PUB });
		assert.deepEqual(change.set, { beehiivPublicationId: PUB, sendOwner: "beehiiv" });
		assert.equal(change.sendOwner, "beehiiv");
	});

	test("the cutover to Ombak needs confirmCutover; going back to beehiiv never does", () => {
		const linked = { beehiivPublicationId: PUB, sendOwner: "beehiiv" };
		assert.equal(getSendOwnerChange(linked, { sendOwner: "ombak" }).problem, CUTOVER_CONFIRMATION_NEEDED);
		assert.equal(getSendOwnerChange(linked, { beehiivPublicationId: null }).sendOwner, "beehiiv", "unlinking keeps beehiiv sending");
		assert.equal(getSendOwnerChange({ beehiivPublicationId: PUB }, { beehiivPublicationId: null }).problem, CUTOVER_CONFIRMATION_NEEDED, "unless that moves it");
		assert.equal(getSendOwnerChange(linked, { sendOwner: "ombak", confirmCutover: true }).problem, SUPPRESSIONS_CONFIRMATION_NEEDED);
		assert.equal(getSendOwnerChange(linked, { sendOwner: "ombak", confirmCutover: true, suppressionsImported: true }).sendOwner, "ombak");
		assert.equal(getSendOwnerChange({ beehiivPublicationId: PUB, sendOwner: "ombak" }, { sendOwner: "beehiiv" }).sendOwner, "beehiiv");
	});

	test("the cutover records when it happened, and going back after it needs the people who left returned", () => {
		const now = new Date("2027-01-12T09:00:00Z");
		const cutover = getSendOwnerChange({ beehiivPublicationId: PUB, sendOwner: "beehiiv" }, { sendOwner: "ombak", confirmCutover: true, suppressionsImported: true, now });
		assert.deepEqual(cutover.set, { beehiivPublicationId: PUB, sendOwner: "ombak", cutoverAt: now });
		const moved = { beehiivPublicationId: PUB, sendOwner: "ombak", cutoverAt: now };
		assert.equal(getSendOwnerChange(moved, { sendOwner: "beehiiv" }).problem, RETURN_CONFIRMATION_NEEDED);
		const back = getSendOwnerChange(moved, { sendOwner: "beehiiv", unsubscribesReturned: true });
		assert.equal(back.sendOwner, "beehiiv");
		assert.equal(back.set.cutoverAt, undefined, "its first cutover stays on record");
		assert.equal(getSendOwnerChange(moved, {}).problem, undefined, "reading it asks for nothing");
	});

	test("a publication ID has beehiiv's shape", () => {
		assert.ok(getSendOwnerChange({}, { beehiivPublicationId: "pub_nope" }).problem);
		assert.ok(getSendOwnerChange({}, { beehiivPublicationId: "{ $ne: 1 }" }).problem);
	});

	test("reading it changes nothing", () => {
		const change = getSendOwnerChange({ beehiivPublicationId: PUB, sendOwner: "beehiiv" }, {});
		assert.deepEqual(change.set, { beehiivPublicationId: PUB, sendOwner: "beehiiv" });
		assert.deepEqual(change.unset, {});
	});
});

describe("index check", () => {
	const present = [
		{ key: { _id: 1 } },
		{ key: { campaignId: 1, contactId: 1 }, unique: true },
		{ key: { newsletterId: 1, issueKeys: 1, email: 1 }, unique: true },
	];

	test("both unique indexes there: nothing missing", () => {
		assert.deepEqual(findMissingIndexes(present), []);
	});

	test("missing, not unique, or in another order: sends stop", () => {
		assert.deepEqual(findMissingIndexes([]), REQUIRED_MESSAGE_INDEXES);
		assert.equal(findMissingIndexes([present[0], present[1], { ...present[2], unique: false }]).length, 1);
		assert.equal(findMissingIndexes([present[1], { key: { email: 1, newsletterId: 1, issueKeys: 1 }, unique: true }]).length, 1);
		assert.equal(findMissingIndexes(undefined).length, 2);
	});

	test("duplicate key errors, alone or in a bulk write", () => {
		assert.ok(isDuplicateKeyError({ code: 11000 }));
		assert.ok(isDuplicateKeyError({ writeErrors: [{ err: { code: 11000 } }, { code: 11000 }] }));
		assert.ok(!isDuplicateKeyError({ writeErrors: [{ code: 11000 }, { code: 121 }] }));
		assert.ok(!isDuplicateKeyError(new Error("boom")));
	});
});
