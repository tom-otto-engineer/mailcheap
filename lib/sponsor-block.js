// The editor's Sponsor block (components/DialogPickSponsor.jsx): a sponsor's ad as the editor's own blocks, in a box
// (lib/editor-callout.js), so it's written, moved and changed like the rest of the issue. A small "Sponsored" label, the
// headline linked to the sponsor, their picture, their copy and a button to their link. What a sponsor has no value for
// is left out, but for the copy, an empty line to type it on. sponsor: { name, url, headline, body, imageUrl, ctaLabel }.
export const SPONSOR_LABEL = "Sponsored";
export const DEFAULT_CTA = "Learn more";

export function toSponsorBlock(sponsor) {
	const url = readLink(sponsor?.url);
	const headline = String(sponsor?.headline || sponsor?.name || "").trim();
	const image = readLink(sponsor?.imageUrl);
	const paragraphs = String(sponsor?.body ?? "")
		.split(/\n\s*\n/)
		.map((part) => part.replace(/\s+/g, " ").trim())
		.filter(Boolean);
	const content = [
		{ type: "paragraph", content: [{ type: "text", marks: [{ type: "bold" }], text: SPONSOR_LABEL.toUpperCase() }] },
		...(headline
			? [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: headline, ...(url && { marks: [{ type: "link", attrs: { href: url } }] }) }] }]
			: []),
		...(image ? [{ type: "image", attrs: { src: image, alt: String(sponsor?.name ?? "").trim() } }] : []),
		...(paragraphs.length ? paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) : [{ type: "paragraph" }]),
		...(url ? [{ type: "button", attrs: { href: url }, content: [{ type: "text", text: String(sponsor?.ctaLabel || DEFAULT_CTA).trim() }] }] : []),
	];
	return { type: "callout", content };
}

// Only web addresses go in an issue.
function readLink(value) {
	try {
		const url = new URL(String(value ?? "").trim());
		return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
	} catch {
		return null;
	}
}
