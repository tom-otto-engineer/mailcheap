import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { readConsentDetails, toAddContactInput, toSubscriptionUpdate } from "../lib/api/beehiiv.js";
import { activate, anonymous, as, catchRedirect, form, jsonRequest, signIn, startTestApp } from "./helpers/app.mjs";

test("a signup's place and consent come from its custom fields, whatever fields the account has", () => {
	const body = {
		email: "jane@example.com",
		double_opt_override: "on",
		send_welcome_email: false,
		custom_fields: [
			{ name: "geo_country", value: "gb" },
			{ name: "geo_region", value: "ENG" },
			{ name: "signup_source", value: "tools_signup" },
			{ name: "consent_basis", value: "Explicit" },
			{ name: "consent_text", value: "Send me the newsletter" },
			{ name: "twitter", value: "someone" },
		],
	};
	assert.deepEqual(readConsentDetails(body), {
		country: "GB",
		region: "ENG",
		consentBasis: "explicit",
		consentText: "Send me the newsletter",
		source: "tools_signup",
	});
	const input = toAddContactInput(body, { pub: "pub_123" });
	assert.deepEqual(
		[input.country, input.region, input.consentBasis, input.source, input.confirm, input.welcome, input.fields],
		["GB", "ENG", "explicit", "tools_signup", true, false, undefined]
	);

	const plain = toAddContactInput({ email: "a@example.com", send_welcome_email: true, double_opt_override: "not_set" }, { pub: "pub_123" });
	assert.deepEqual([plain.country, plain.consentBasis, plain.confirm, plain.welcome, plain.source], [undefined, undefined, undefined, undefined, undefined]);

	assert.deepEqual(
		readConsentDetails({ consent_basis: "implied", custom_fields: [{ name: "country", value: "Atlantis" }, { name: "region", value: "" }, { name: "consent_basis", value: "maybe" }] }),
		{ consentBasis: "implied" },
		"an unknown country, an empty region and an unknown basis are left out; the body's own basis counts"
	);
});

test("a change by email reads unsubscribe and the place fields only", () => {
	assert.deepEqual(toSubscriptionUpdate({ unsubscribe: true }), { unsubscribe: true });
	assert.deepEqual(toSubscriptionUpdate({ unsubscribe: "true", custom_fields: [{ name: "country", value: "de" }, { name: "geo_region", value: "BE" }] }), {
		unsubscribe: false,
		country: "DE",
		region: "BE",
	});
	assert.equal(toSubscriptionUpdate("nope"), null);
});

describe("beehiiv's subscription addresses", () => {
	const PUB = "pub_00000000-0000-4000-8000-000000000001";
	let app;
	let m;
	let user;

	before(async () => {
		app = await startTestApp();
		m = {
			apiKeys: await import("../app/(app)/api-keys/actions.js"),
			newsletters: await import("../app/(app)/newsletters/actions.js"),
			post: (await import("../app/api/v2/publications/[pub]/subscriptions/route.js")).POST,
			put: (await import("../app/api/v2/publications/[pub]/subscriptions/by_email/[email]/route.js")).PUT,
			Contact: (await import("../models/Contact.js")).default,
			Newsletter: (await import("../models/Newsletter.js")).default,
		};
		user = await signIn("consentapi@example.com");
		await activate(user);
		const url = await as(user, () => catchRedirect(m.newsletters.saveNewsletter(null, form({ name: "Consent", slug: "consentapi", postalAddress: "1 Main St, Paris" }))));
		user.newsletterId = url.split("/").at(-1);
		await m.Newsletter.updateOne({ accountId: user.accountId, _id: user.newsletterId }, { $set: { beehiivPublicationId: PUB, requireConfirmation: false } });
		user.key = (await as(user, () => m.apiKeys.createApiKey(null, form({ name: "App", level: "full" })))).key;
		user.signupsKey = (await as(user, () => m.apiKeys.createApiKey(null, form({ name: "Form", level: "signups" })))).key;
	});

	after(() => app?.stop());

	async function call(handler, path, { key = user.key, method, body, params }) {
		const request = jsonRequest(path, { method, body, headers: { authorization: `Bearer ${key}` } });
		const response = await anonymous(() => handler(request, { params: Promise.resolve(params) }));
		return { status: response.status, body: await response.json().catch(() => null) };
	}

	const subscribe = (body, key) =>
		call(m.post, `/api/v2/publications/${PUB}/subscriptions`, { key, method: "POST", body, params: { pub: PUB } });
	const change = (email, body, key) =>
		call(m.put, `/api/v2/publications/${PUB}/subscriptions/by_email/${encodeURIComponent(email)}`, {
			key,
			method: "PUT",
			body,
			params: { pub: PUB, email: encodeURIComponent(email) },
		});
	const find = (email) => m.Contact.findOne({ accountId: user.accountId, newsletterId: user.newsletterId, email }).lean();

	test("an app's signup keeps where the person was and how they agreed, on the contact", async () => {
		const answer = await subscribe(
			{
				email: "geo@example.org",
				reactivate_existing: true,
				send_welcome_email: true,
				utm_source: "tools_signup",
				custom_fields: [
					{ name: "geo_country", value: "GB" },
					{ name: "geo_region", value: "ENG" },
					{ name: "signup_source", value: "tools_signup" },
					{ name: "consent_basis", value: "explicit" },
				],
			},
			user.signupsKey
		);
		assert.equal(answer.status, 201);
		assert.equal(answer.body.data.status, "active");
		const contact = await find("geo@example.org");
		assert.deepEqual([contact.status, contact.country, contact.source], ["active", "GB", "tools_signup"]);
		const { at, apiKeyId, ...consent } = contact.signupConsent;
		assert.deepEqual(consent, { basis: "explicit", country: "GB", region: "ENG", source: "tools_signup" });
		assert.ok(at instanceof Date && apiKeyId, "with the time and the key that sent it");

		const plain = await subscribe({ email: "plain@example.org", utm_source: "jobs_board" });
		assert.equal(plain.status, 201);
		assert.equal((await find("plain@example.org")).signupConsent, undefined, "a signup that says nothing of it has no record");
	});

	test("double_opt_override on asks that one person to confirm, though the newsletter doesn't", async () => {
		const answer = await subscribe({ email: "agent@example.org", double_opt_override: "on" });
		assert.equal(answer.body.data.status, "validating");
		assert.equal((await find("agent@example.org")).status, "pending");
	});

	test("a change by email fills in a missing place and unsubscribes, with a full key only", async () => {
		const filled = await change("plain@example.org", { custom_fields: [{ name: "country", value: "de" }] });
		assert.equal(filled.status, 200);
		assert.equal(filled.body.data.status, "active");
		assert.equal((await find("plain@example.org")).country, "DE");
		await change("geo@example.org", { custom_fields: [{ name: "country", value: "FR" }, { name: "region", value: "IDF" }] });
		const kept = await find("geo@example.org");
		assert.deepEqual([kept.country, kept.signupConsent.country, kept.signupConsent.region], ["GB", "GB", "ENG"], "what the signup said stays");

		assert.equal((await change("plain@example.org", { unsubscribe: true }, user.signupsKey)).status, 403, "a signups key can't unsubscribe anyone");
		assert.equal((await find("plain@example.org")).status, "active");
		const gone = await change("plain@example.org", { unsubscribe: true });
		assert.deepEqual([gone.status, gone.body.data.status], [200, "inactive"]);
		assert.equal((await find("plain@example.org")).status, "unsubscribed");
		assert.equal((await change("plain@example.org", { unsubscribe: true })).status, 200, "again changes nothing");

		assert.equal((await change("nobody@example.org", { unsubscribe: true })).status, 404);
		assert.equal((await change("geo@example.org", {}, "not-a-key")).status, 401);
	});
});
