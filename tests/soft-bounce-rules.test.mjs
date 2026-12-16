import assert from "node:assert/strict";
import { test } from "node:test";
import { getEventPlan, isMailboxSoftBounce } from "../lib/email-event-rules.js";

test("only a soft bounce over the reader's own mailbox counts toward giving the address up", () => {
	for (const reason of [
		"MailboxFull",
		"MailboxFull, 452 4.2.2 The recipient's inbox is out of storage space",
		"552 5.2.2 Mailbox full",
		"452 4.2.2 user is over quota",
		"550 5.2.1 The email account that you tried to reach is disabled",
		"554 mailbox is inactive",
	]) {
		assert.equal(isMailboxSoftBounce(reason), true, reason);
	}
	for (const reason of [
		"550 5.7.1 reputation",
		"ContentRejected, 554 message rejected as spam",
		"MessageTooLarge",
		"General, 421 4.7.0 try again later",
		"Reputation, Gmail has detected that this message is likely unsolicited mail",
		"",
		null,
	]) {
		assert.equal(isMailboxSoftBounce(reason), false, String(reason));
	}
});

test("the plan marks them, and deliveries, and leaves hard bounces to their suppression", () => {
	const base = { email: "reader@example.org" };
	const soft = getEventPlan({ ...base, type: "bounce", bounce: "soft", reason: "MailboxFull" });
	assert.deepEqual([soft.isMailboxSoftBounce, soft.suppression, soft.firsts], [true, null, []]);
	const hard = getEventPlan({ ...base, type: "bounce", bounce: "hard", reason: "550 mailbox full" });
	assert.deepEqual([hard.isMailboxSoftBounce, hard.suppression.reason], [false, "bounce"]);
	assert.equal(getEventPlan({ ...base, type: "delivered" }).isDelivery, true);
	assert.equal(soft.isDelivery, false);
});
