import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { activate, addAuthor, as, catchRedirect, form, signIn, startTestApp } from "./helpers/app.mjs";

// A newsletter's template, which New starts each issue from (set_campaign_template), and a sponsor put in an issue
// with the editor's Sponsor block (place_sponsorship), whose clicks there count as theirs.
let app;
let m;

before(async () => {
	app = await startTestApp();
	m = {
		campaigns: await import("../app/(app)/campaigns/actions.js"),
		sponsors: await import("../app/(app)/campaigns/sponsors/actions.js"),
		newsletters: await import("../app/(app)/newsletters/actions.js"),
		sponsorLinks: await import("../lib/sponsor-links.js"),
		Campaign: (await import("../models/Campaign.js")).default,
		Sponsorship: (await import("../models/Sponsorship.js")).default,
	};
});

after(() => app?.stop());

async function customer(email) {
	const user = await signIn(email);
	await activate(user);
	const slug = email.split("@")[0];
	const settings = { name: slug, slug, postalAddress: "1 Main St, Paris", welcomeSubject: "Welcome", welcomeContent: "Glad you're here." };
	const url = await as(user, () => catchRedirect(m.newsletters.saveNewsletter(null, form(settings))));
	user.newsletterId = url.split("/").at(-1);
	await addAuthor(user);
	return user;
}

async function draft(user, subject) {
	const url = await as(user, () => catchRedirect(m.campaigns.createCampaign(user.newsletterId)));
	const id = url.split("/").at(-1);
	await as(user, () => m.campaigns.saveCampaign(id, { subject, previewText: "This week", body: "<p>Hello</p>" }));
	return id;
}

test("a newsletter has one template, and an issue started from it has its content and an empty subject", async () => {
	const user = await customer("template@example.com");
	const first = await draft(user, "The Stack layout");
	const second = await draft(user, "Another layout");

	assert.deepEqual(await as(user, () => m.campaigns.setCampaignTemplate(first)), { ok: true });
	assert.deepEqual(await as(user, () => m.campaigns.setCampaignTemplate(second)), { ok: true });
	const templates = await m.Campaign.find({ accountId: user.accountId, isTemplate: true }).lean();
	assert.deepEqual(
		templates.map(({ _id }) => String(_id)),
		[second],
		"the newest one only"
	);

	const url = await as(user, () => catchRedirect(m.campaigns.duplicateCampaign(second, { newIssue: true })));
	const copy = await m.Campaign.findOne({ accountId: user.accountId, _id: url.split("/").at(-1) }).lean();
	assert.equal(copy.subject, "");
	assert.equal(copy.html, templates[0].html);
	assert.ok(!copy.isTemplate, "the copy isn't the template");
	assert.ok(!copy.issueId, "it's a new issue");

	const again = await as(user, () => catchRedirect(m.campaigns.duplicateCampaign(first)));
	assert.equal((await m.Campaign.findOne({ accountId: user.accountId, _id: again.split("/").at(-1) }).lean()).subject, "The Stack layout (copy)", "other copies keep theirs");

	assert.deepEqual(await as(user, () => m.campaigns.setCampaignTemplate(second, false)), { ok: true });
	assert.equal(await m.Campaign.countDocuments({ accountId: user.accountId, isTemplate: true }), 0);
});

test("a sponsor put in an issue keeps its ad and the issue, and its link's key", async () => {
	const user = await customer("sponsor@example.com");
	const issue = await draft(user, "Issue 1");
	const runsOn = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
	const saved = await as(user, () =>
		m.sponsors.saveSponsorship(user.newsletterId, {
			name: "Acme",
			runsOn,
			url: "https://acme.example.com/?utm_source=stack",
			headline: "Ship faster",
			body: "Acme checks every pull request.",
			ctaLabel: "Try Acme",
			imageUrl: "https://cdn.example.com/acme.png",
		})
	);
	assert.deepEqual(saved, { ok: true });
	const listed = await as(user, () => m.sponsors.listIssueSponsors(user.newsletterId));
	assert.equal(listed.sponsorships.length, 1);
	const [sponsor] = listed.sponsorships;
	assert.equal(sponsor.headline, "Ship faster");
	assert.equal(sponsor.ctaLabel, "Try Acme");
	assert.equal(sponsor.campaignId, null);

	assert.match((await as(user, () => m.sponsors.saveSponsorship(user.newsletterId, { id: sponsor.id, imageUrl: "javascript:alert(1)" }))).error, /http/);

	assert.deepEqual(await as(user, () => m.sponsors.placeSponsorship(sponsor.id, issue)), { ok: true });
	const row = await m.Sponsorship.findOne({ accountId: user.accountId, _id: sponsor.id }).lean();
	assert.equal(String(row.campaignId), issue);
	const keys = await m.sponsorLinks.findSponsorLinkKeys(user.accountId, issue);
	assert.deepEqual([...keys.values()], [sponsor.id]);

	const other = await customer("other-sponsor@example.com");
	assert.ok((await as(other, () => m.sponsors.placeSponsorship(sponsor.id, issue))).error, "not another account's");
	const theirs = await draft(other, "Theirs");
	assert.ok((await as(user, () => m.sponsors.placeSponsorship(sponsor.id, theirs))).error, "nor into another account's issue");
});
