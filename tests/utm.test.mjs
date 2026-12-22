import assert from "node:assert/strict";
import { test } from "node:test";
import { getLinkKey, normalizeLink } from "../lib/link-stats.js";
import { readSettingsForm } from "../lib/newsletter-sections.js";
import { getNewsletterProblem, mergeNewsletterSettings, toNewsletterDocument, toNewsletterSettings } from "../lib/newsletter-settings.js";
import { buildRecipientEmail } from "../lib/sending-rules.js";
import { getClickUrl, readClickToken } from "../lib/tracking.js";
import { UTM_MAX_LENGTH, addUtmTags, addUtmToUrl } from "../lib/utm.js";

process.env.BETTER_AUTH_SECRET = "test-session-secret-with-at-least-32-characters";
process.env.APP_URL = "https://mail.example.com";

const UTM = { source: "example.com", medium: "newsletter", campaign: "weekly issue" };
const TAGS = "utm_source=example.com&utm_medium=newsletter&utm_campaign=weekly%20issue";

test("links get the newsletter's tags, after their own query and before their fragment", () => {
	assert.equal(addUtmToUrl("https://example.org", UTM), `https://example.org?${TAGS}`);
	assert.equal(addUtmToUrl("https://example.org/a?ref=1", UTM), `https://example.org/a?ref=1&${TAGS}`);
	assert.equal(addUtmToUrl("https://example.org/a?", UTM), `https://example.org/a?${TAGS}`);
	assert.equal(addUtmToUrl("https://example.org/a#jobs", UTM), `https://example.org/a?${TAGS}#jobs`);
	assert.equal(addUtmToUrl("https://example.org", { source: "example.com" }), "https://example.org?utm_source=example.com");
});

test("a link's own UTM tags, Ombak's pages and other schemes stay as they are", () => {
	const sponsor = "https://sponsor.example/?utm_source=partner&utm_campaign=launch";
	assert.equal(addUtmToUrl(sponsor, UTM), sponsor, "one tag of its own keeps them all");
	assert.equal(addUtmToUrl("https://sponsor.example/?UTM_MEDIUM=email", UTM), "https://sponsor.example/?UTM_MEDIUM=email");
	assert.equal(addUtmToUrl("https://mail.example.com/unsubscribe?t=1", UTM), "https://mail.example.com/unsubscribe?t=1");
	assert.equal(addUtmToUrl("https://mail.example.com/api/confirm/abc", UTM), "https://mail.example.com/api/confirm/abc");
	assert.equal(addUtmToUrl("mailto:hi@example.com", UTM), "mailto:hi@example.com");
	assert.equal(addUtmToUrl("https://example.org", {}), "https://example.org");
	assert.equal(addUtmToUrl("https://example.org", undefined), "https://example.org");
});

test("an email's links are tagged with their HTML escaping kept", () => {
	const html = [
		'<a href="https://example.org/a?x=1&amp;y=2">A</a>',
		"<a class='b' href='https://example.org/b'>B</a>",
		'<a href="https://sponsor.example/?utm_source=partner">S</a>',
		'<a href="mailto:hi@example.com">Mail</a>',
		'<a href="{{unsubscribe_url}}">Unsubscribe</a>',
	].join("");
	const tagged = addUtmTags(html, UTM);
	const amp = TAGS.replaceAll("&", "&amp;");
	assert.ok(tagged.includes(`href="https://example.org/a?x=1&amp;y=2&amp;${amp}"`));
	assert.ok(tagged.includes(`href='https://example.org/b?${amp}'`));
	assert.ok(tagged.includes('href="https://sponsor.example/?utm_source=partner"'));
	assert.ok(tagged.includes('href="mailto:hi@example.com"'));
	assert.ok(tagged.includes('href="{{unsubscribe_url}}"'));
	assert.equal(addUtmTags(html, {}), html, "no tags, nothing changes");
});

test("sent emails' tracked links lead to the tagged address, and still count as the link written", () => {
	const messageId = "66f1a2b3c4d5e6f7a8b9c0d1";
	const email = buildRecipientEmail({
		campaign: { format: "rich", subject: "Hi", html: '<p><a href="https://example.org/post">Read</a></p>' },
		newsletter: { _id: "74f1a2b3c4d5e6f7a8b9c0d2", name: "Field notes", fromEmail: "hi@mail.example.com", utm: UTM },
		contact: { _id: "64f1a2b3c4d5e6f7a8b9c0d1", email: "reader@example.com" },
		messageId,
	});
	const tagged = `https://example.org/post?${TAGS}`;
	assert.ok(email.html.includes(getClickUrl("https://mail.example.com", messageId, tagged)));
	assert.ok(email.html.includes(`href="${email.unsubscribeUrl}"`), "the unsubscribe link stays direct and untagged");
	const [token] = email.html.match(/\/c\/([^"]+)/).slice(1);
	assert.equal(readClickToken(token).url, tagged);
	assert.equal(getLinkKey(normalizeLink(tagged)), getLinkKey(normalizeLink("https://example.org/post")), "reports keep one row per link");

	const plain = buildRecipientEmail({
		campaign: { format: "rich", subject: "Hi", html: '<p><a href="https://example.org/post">Read</a></p>' },
		newsletter: { _id: "74f1a2b3c4d5e6f7a8b9c0d2", name: "Field notes", fromEmail: "hi@mail.example.com" },
		contact: { _id: "64f1a2b3c4d5e6f7a8b9c0d1", email: "reader@example.com" },
		messageId,
	});
	assert.ok(plain.html.includes(getClickUrl("https://mail.example.com", messageId, "https://example.org/post")), "without tags, links go as written");
});

test("the tags save trimmed, empty ones left out, and a change keeps the ones it leaves out", () => {
	const saved = { name: "Field notes", slug: "field-notes", fromEmail: "hi@example.com", utm: { source: "example.com", medium: "newsletter" } };
	const settings = toNewsletterSettings(saved);
	assert.deepEqual(settings.utm, { source: "example.com", medium: "newsletter", campaign: "" });
	const merged = mergeNewsletterSettings(settings, { utm: { campaign: "  weekly " } });
	assert.deepEqual(toNewsletterDocument(merged).utm, { source: "example.com", medium: "newsletter", campaign: "weekly" });
	assert.deepEqual(toNewsletterDocument(mergeNewsletterSettings(settings, { utm: { source: "", medium: "" } })).utm, {});
	assert.match(getNewsletterProblem(mergeNewsletterSettings(settings, { utm: { campaign: "x".repeat(UTM_MAX_LENGTH + 1) } })), /utm_campaign/);
	assert.equal(getNewsletterProblem(merged), null);
});

test("the sender settings page sends the tags", () => {
	const form = new FormData();
	form.set("section", "sender");
	form.set("fromName", "Field notes");
	form.set("utmSource", " example.com ");
	form.set("utmMedium", "newsletter");
	form.set("utmCampaign", "");
	assert.deepEqual(readSettingsForm(form).utm, { source: "example.com", medium: "newsletter", campaign: "" });
	const website = new FormData();
	website.set("section", "website");
	assert.equal(readSettingsForm(website).utm, undefined, "another page leaves them as they are");
});
