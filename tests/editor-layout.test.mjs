import assert from "node:assert/strict";
import { test } from "node:test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { renderIssueBody } from "../lib/archive-content.js";
import { cleanRichHtml } from "../lib/clean-html.js";
import { Callout } from "../lib/editor-callout.js";
import { ImageAligned, readImageLink } from "../lib/editor-image.js";
import { TextLayout } from "../lib/editor-text-layout.js";
import { renderEmail } from "../lib/render-email.js";

// The editor's cards, labels, centered text and linked pictures (lib/editor-callout.js, lib/editor-text-layout.js,
// lib/editor-image.js), as the archive and emails show them.
const ISSUE = `<div data-callout="card" style="background:red"><p data-label="">Top jobs</p><h2 data-align="center">Hiring now</h2></div>
<p data-align="center">Thanks for reading</p>
<a href="https://example.com/ad"><img src="https://example.com/ad.png" alt="Ad"></a>
<div data-callout=""><p>Gray box</p></div>`;

test("cards, labels, centered text and linked pictures keep their markup", () => {
	const html = cleanRichHtml(ISSUE);
	assert.ok(html.includes('<div data-callout="card"><p data-label="">Top jobs</p><h2 data-align="center">Hiring now</h2></div>'));
	assert.ok(html.includes('<p data-align="center">Thanks for reading</p>'));
	assert.ok(html.includes('<a href="https://example.com/ad"><img src="https://example.com/ad.png" alt="Ad"></a>'));
	assert.ok(html.includes('<div data-callout=""><p>Gray box</p></div>'));
	assert.ok(!html.includes("red"));
});

test("text is only centered, and labels carry no value", () => {
	const html = cleanRichHtml('<p data-align="right" data-label="x">One</p><h1 data-align="center">Two</h1><div data-callout="other"><p>Three</p></div>');
	assert.ok(html.includes("<p>One</p>"));
	assert.ok(html.includes('<h1 data-align="center">Two</h1>'));
	assert.ok(html.includes('<div data-callout=""><p>Three</p></div>'));
});

test("the archive page keeps them", () => {
	const { html } = renderIssueBody({ format: "rich", html: ISSUE });
	assert.ok(html.includes('<div data-callout="card">'));
	assert.ok(html.includes('<p data-label="">Top jobs</p>'));
	assert.ok(html.includes('<h2 data-align="center"'));
	assert.ok(/<a href="https:\/\/example\.com\/ad"><img [^>]*src="https:\/\/example\.com\/ad\.png"/.test(html));
});

test("emails draw cards with a border, labels small and gray, centered text inline", () => {
	const { html } = renderEmail({ format: "rich", html: ISSUE, subject: "Issue", newsletter: { name: "The Test" } });
	assert.match(html, /<div class="email-rule email-card" style="margin:24px 0;padding:[^"]*border:1px solid #[0-9a-f]+;background:#ffffff;">/);
	assert.match(html, /<div class="email-box" style="[^"]*background:/);
	assert.match(html, /<p class="email-label email-muted" style="margin:0 0 8px;font-size:12px;[^"]*text-transform:uppercase;color:#[0-9a-f]+;">Top jobs<\/p>/);
	assert.match(html, /<h2 style="text-align:center;">Hiring now<\/h2>/);
	assert.match(html, /<p style="text-align:center;">Thanks for reading<\/p>/);
	assert.match(html, /<a href="https:\/\/example\.com\/ad"><img style="display:block;[^"]*" src="https:\/\/example\.com\/ad\.png"/);
	assert.ok(!html.includes("data-label") && !html.includes("data-callout"));
});

// Like getHTML, which needs a DOM, from the schema's own output specs.
function toHtml(node) {
	if (node.isText) return node.text;
	const inner = [];
	node.forEach((child) => inner.push(toHtml(child)));
	if (node.type.name === "doc") return inner.join("");
	return writeSpec(node.type.spec.toDOM(node), inner.join(""));
}

function writeSpec(spec, inner) {
	if (spec === 0) return inner;
	const [tag, ...rest] = spec;
	const attrs = rest[0] && typeof rest[0] === "object" && !Array.isArray(rest[0]) ? rest.shift() : {};
	const open = Object.entries(attrs)
		.filter(([, value]) => value !== null && value !== undefined)
		.map(([key, value]) => ` ${key}="${value}"`)
		.join("");
	if (VOID_TAGS.has(tag)) return `<${tag}${open}>`;
	return `<${tag}${open}>${rest.map((child) => writeSpec(child, inner)).join("")}</${tag}>`;
}

const VOID_TAGS = new Set(["img", "hr", "br"]);

function openEditor(content) {
	return new Editor({ element: null, extensions: [StarterKit, ImageAligned, Callout, TextLayout], content });
}

const text = (value) => ({ type: "text", text: value });
// Tests have no DOM to parse HTML with, so the editor starts from its JSON and the parse rules are read on their own.
const DOC = {
	type: "doc",
	content: [
		{
			type: "callout",
			attrs: { variant: "card" },
			content: [
				{ type: "paragraph", attrs: { isLabel: true }, content: [text("Top jobs")] },
				{ type: "heading", attrs: { level: 2, textAlign: "center" }, content: [text("Hiring now")] },
			],
		},
		{ type: "paragraph", attrs: { textAlign: "center" }, content: [text("Thanks for reading")] },
		{ type: "image", attrs: { src: "https://example.com/ad.png", alt: "Ad", href: "https://example.com/ad" } },
		{ type: "callout", content: [{ type: "paragraph", content: [text("Gray box")] }] },
	],
};

test("the editor writes the markup the cleaners keep", () => {
	const editor = openEditor(DOC);
	const html = toHtml(editor.state.doc);
	assert.ok(html.includes('<div data-callout="card"><p data-label="">Top jobs</p><h2 data-align="center">Hiring now</h2></div>'), html);
	assert.ok(html.includes('<p data-align="center">Thanks for reading</p>'));
	assert.ok(/<a href="https:\/\/example\.com\/ad"><img src="https:\/\/example\.com\/ad\.png" alt="Ad"><\/a>/.test(html), html);
	assert.ok(html.includes('<div data-callout=""><p>Gray box</p></div>'));
	assert.equal(cleanRichHtml(html), html, "and keeps all of it");
	editor.destroy();
});

test("a label is a paragraph of its own, center turns on and off, and Text makes it text again", () => {
	const editor = openEditor({ type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [text("Jobs")] }] });
	editor.chain().setTextSelection(1).setLabel().run();
	assert.equal(toHtml(editor.state.doc), '<p data-label="">Jobs</p>');
	editor.chain().toggleCenter().run();
	assert.equal(toHtml(editor.state.doc), '<p data-align="center" data-label="">Jobs</p>');
	editor.chain().toggleCenter().setParagraph().updateAttributes("paragraph", { isLabel: false }).run();
	assert.equal(toHtml(editor.state.doc), "<p>Jobs</p>");
	editor.destroy();
});

test("a picture only links to the web or mail", () => {
	const editor = openEditor({ type: "doc", content: [{ type: "image", attrs: { src: "https://example.com/a.png", href: "javascript:alert(1)" } }] });
	assert.ok(!toHtml(editor.state.doc).includes("<a"));
	editor.destroy();
	assert.equal(readImageLink(" https://example.com "), "https://example.com");
	assert.equal(readImageLink("mailto:a@example.com"), "mailto:a@example.com");
	assert.equal(readImageLink("data:text/html,x"), null);
});

test("a full-width button keeps its place and spans the email's column", () => {
	const source = '<div data-button="" data-align="full"><a href="https://example.com/jobs">See all jobs</a></div>';
	assert.ok(cleanRichHtml(source).includes(source));
	assert.ok(renderIssueBody({ format: "rich", html: source }).html.includes('data-align="full"'));
	const { html } = renderEmail({ format: "rich", html: source, subject: "Issue", newsletter: { name: "The Test" } });
	assert.match(html, /<table role="presentation" align="center" width="100%"[^>]*><tr><td class="email-button"/);
	assert.match(html, /<a href="https:\/\/example\.com\/jobs" style="display:block;text-align:center;padding:/);
});
