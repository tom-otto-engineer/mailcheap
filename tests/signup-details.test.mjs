import assert from "node:assert/strict";
import { test } from "node:test";
import { toAddContactInput, toBeehiivSubscription } from "../lib/api/beehiiv.js";
import { checkSegmentRules, compileSegment, describeSegment } from "../lib/segments.js";
import { formatSignupDetails, readSignupDetails, readUtmFromUrl } from "../lib/signup-details.js";

test("signup details keep UTM tags lowercase and only http(s) pages", () => {
	assert.deepEqual(
		readSignupDetails({
			utm: { source: " Newsletter ", medium: "EMAIL", campaign: "", term: 5 },
			referrer: "https://t.co/abc",
			landingPage: "javascript:alert(1)",
		}),
		{ utmSource: "newsletter", utmMedium: "email", referrer: "https://t.co/abc" }
	);
	assert.equal(readSignupDetails({}), null);
	assert.equal(readSignupDetails({ utm: { source: "x".repeat(101) } }), null, "too long is left out");
	assert.deepEqual(readUtmFromUrl("https://example.com/?utm_source=Popup&utm_medium=modal&ref=1"), { source: "Popup", medium: "modal" });
	assert.deepEqual(readUtmFromUrl("not a url"), {});
	assert.deepEqual(formatSignupDetails({ utmCampaign: "launch" }), {
		utm: { source: null, medium: null, campaign: "launch", content: null, term: null },
		referrer: null,
		landingPage: null,
	});
});

test("segments pick contacts by UTM tags and by click rate", () => {
	const rules = (conditions) => {
		const checked = checkSegmentRules({ match: "all", conditions });
		assert.ok(checked.rules, checked.problem);
		return checked.rules;
	};
	assert.deepEqual(compileSegment(rules([{ field: "utm_source", op: "is", value: " Jobs_Board " }])), { "signup.utmSource": "jobs_board" });
	assert.deepEqual(compileSegment(rules([{ field: "utm_campaign", op: "not_set" }])), { "signup.utmCampaign": { $in: [null, ""] } });

	const atLeast = compileSegment(rules([{ field: "click_rate", op: "at_least", value: "25" }]));
	assert.deepEqual(atLeast["stats.opens"], { $gt: 0 }, "only contacts who opened have a rate");
	assert.equal(atLeast.$expr.$gte[1], 25);
	const below = compileSegment(rules([{ field: "click_rate", op: "less_than", value: 10 }]));
	assert.ok(below.$expr.$and, "below a rate needs a rate");

	for (const value of [0, 101, 2.5]) {
		assert.match(checkSegmentRules({ conditions: [{ field: "click_rate", op: "at_least", value }] }).problem, /whole percentage/);
	}
	assert.equal(
		describeSegment(rules([{ field: "utm_medium", op: "contains", value: "email" }, { field: "click_rate", op: "at_least", value: 20 }])),
		'UTM medium contains "email" and clicked at least 20% of the emails they opened'
	);
});

test("beehiiv's subscription body becomes a contact, and the answer looks like beehiiv's", () => {
	const input = toAddContactInput(
		{
			email: "jane@example.com",
			reactivate_existing: true,
			send_welcome_email: true,
			utm_source: "jobs_board",
			utm_medium: "popup",
			referring_site: "https://example.com/jobs",
			custom_fields: [{ name: "City", value: "Bristol" }, { name: "unknown", value: "x" }, { name: "plan", value: { bad: 1 } }],
		},
		{ pub: "pub_123", contactFields: [{ key: "city", label: "City", type: "text" }, { key: "plan", label: "Plan", type: "text" }] }
	);
	assert.equal(input.newsletter, undefined, "a beehiiv publication ID picks the first newsletter");
	assert.equal(input.email, "jane@example.com");
	assert.equal(input.resubscribe, true);
	assert.deepEqual(input.fields, { city: "Bristol" });
	assert.equal(input.utm.source, "jobs_board");
	assert.equal(input.referrer, "https://example.com/jobs");
	assert.equal(toAddContactInput({ email: "a@example.com" }, { pub: "hey-cities" }).newsletter, "hey-cities");
	assert.equal(toAddContactInput(null), null);

	const answer = toBeehiivSubscription({ id: "c1", email: "jane@example.com", status: "pending", created: true }, input, new Date(1_700_000_000_000));
	assert.equal(answer.data.status, "validating");
	assert.equal(answer.data.created, 1_700_000_000);
	assert.equal(answer.data.utm_source, "jobs_board");
	assert.equal(toBeehiivSubscription({ id: "c1", email: "x", status: "unsubscribed" }, {}).data.status, "inactive");
});
