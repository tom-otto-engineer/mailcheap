import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { getSlashItems } from "../components/MenuSlash.jsx";
import { cleanRichHtml } from "../lib/clean-html.js";
import { ButtonBlock } from "../lib/editor-button.js";
import { Callout } from "../lib/editor-callout.js";
import { ImageAligned } from "../lib/editor-image.js";
import { getLinkKey, getLinkLabels, normalizeLink } from "../lib/link-stats.js";
import { renderEmail } from "../lib/render-email.js";
import { DEFAULT_CTA, toSponsorBlock } from "../lib/sponsor-block.js";
import { toSponsorLinkKeys } from "../lib/sponsor-links.js";

process.env.APP_URL = "https://mail.example.com";

const NEWSLETTER = { _id: "74f1a2b3c4d5e6f7a8b9c0d3", name: "Field notes", fromEmail: "jane@example.com", postalAddress: "1 Main St, Paris" };
const SPONSOR = {
	name: "Acme",
	url: "https://acme.example.com/start?utm_source=stack",
	headline: "Ship faster with Acme",
	body: "Acme checks every pull request.\n\nTry it free for 14 days.",
	imageUrl: "https://cdn.example.com/acme.png",
	ctaLabel: "Try Acme",
};
const schema = getSchema([StarterKit.configure({ codeBlock: false }), ImageAligned, Callout, ButtonBlock]);

function texts(node) {
	return (node.content ?? []).map((child) => child.text ?? texts(child)).join("");
}

describe("the Sponsor block", () => {
	test("is a box the editor's schema takes: label, linked headline, picture, copy and button", () => {
		const block = toSponsorBlock(SPONSOR);
		schema.nodeFromJSON({ type: "doc", content: [block] }).check();
		assert.equal(block.type, "callout");
		assert.deepEqual(
			block.content.map((node) => node.type),
			["paragraph", "heading", "image", "paragraph", "paragraph", "button"]
		);
		assert.equal(texts(block.content[0]), "SPONSORED");
		assert.equal(block.content[1].content[0].marks[0].attrs.href, SPONSOR.url);
		assert.equal(block.content[2].attrs.src, SPONSOR.imageUrl);
		assert.equal(texts(block.content[4]), "Try it free for 14 days.");
		assert.equal(block.content[5].attrs.href, SPONSOR.url);
		assert.equal(texts(block.content[5]), "Try Acme");
	});

	test("leaves out what the sponsor has none of, but a line for the copy", () => {
		const block = toSponsorBlock({ name: "Acme", url: "https://acme.example.com" });
		schema.nodeFromJSON({ type: "doc", content: [block] }).check();
		assert.deepEqual(
			block.content.map((node) => node.type),
			["paragraph", "heading", "paragraph", "button"]
		);
		assert.equal(texts(block.content[1]), "Acme");
		assert.equal(texts(block.content[3]), DEFAULT_CTA);
		const bare = toSponsorBlock({ name: "Acme" });
		assert.deepEqual(
			bare.content.map((node) => node.type),
			["paragraph", "heading", "paragraph"]
		);
	});

	test("only takes web addresses", () => {
		const block = toSponsorBlock({ name: "Acme", url: "javascript:alert(1)", imageUrl: "data:image/png;base64,AAAA" });
		assert.ok(!JSON.stringify(block).includes("javascript:"));
		assert.ok(!JSON.stringify(block).includes("data:"));
	});

	test("goes out as a box with its links, which count under the sponsor's link", () => {
		const html = cleanRichHtml(
			`<div data-callout=""><p><strong>SPONSORED</strong></p><h2><a href="${SPONSOR.url}">Ship faster</a></h2><img src="${SPONSOR.imageUrl}" alt="Acme"><p>Copy</p><div data-button=""><a href="${SPONSOR.url}">Try Acme</a></div></div>`
		);
		const { html: email } = renderEmail({ format: "rich", html, subject: "Hi", newsletter: NEWSLETTER });
		assert.ok(email.includes("background:#f4f4f5"), "the box");
		assert.ok(email.includes(SPONSOR.imageUrl));
		const keys = toSponsorLinkKeys([{ _id: "6650f1c2e9b1d4a012345678", url: SPONSOR.url }]);
		const key = getLinkKey(normalizeLink(SPONSOR.url));
		assert.equal(keys.get(key), "6650f1c2e9b1d4a012345678");
		assert.ok(getLinkLabels(email).has(key), "the email's sponsor links share the key");
	});

	test("a link two sponsors share counts as the first's, and one without a link has none", () => {
		const keys = toSponsorLinkKeys([
			{ _id: "a", url: "https://acme.example.com" },
			{ _id: "b", url: "https://acme.example.com/" },
			{ _id: "c", url: "" },
		]);
		assert.equal(keys.size, 1);
		assert.equal([...keys.values()][0], "a");
	});

	test("is in a campaign's slash menu only", () => {
		assert.ok(getSlashItems([], { withSponsors: true }).some((item) => item.title === "Sponsor" && item.isSponsor));
		assert.ok(!getSlashItems([]).some((item) => item.isSponsor));
	});
});
