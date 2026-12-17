import { getIssueDate } from "./archive-issues.js";

// The archive's RSS 2.0 feed (app/archive/[slug]/feed): the newsletter, then its latest issues with their titles,
// descriptions and links. Every value is escaped, so an issue's text never becomes markup in a reader.
export const FEED_ISSUES = 50;

function escapeXml(value) {
	return String(value ?? "")
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&apos;");
}

function toRfc822(date) {
	return date ? new Date(date).toUTCString() : null;
}

export function buildArchiveFeed({ newsletter, urls, issues }) {
	const items = issues.slice(0, FEED_ISSUES).map((issue) => {
		const link = urls.absolutePost(issue.archiveSlug);
		const date = toRfc822(getIssueDate(issue));
		return [
			"<item>",
			`<title>${escapeXml(issue.subject)}</title>`,
			`<link>${escapeXml(link)}</link>`,
			`<guid isPermaLink="true">${escapeXml(link)}</guid>`,
			issue.previewText ? `<description>${escapeXml(issue.previewText)}</description>` : "",
			date ? `<pubDate>${date}</pubDate>` : "",
			"</item>",
		].join("");
	});
	const latest = toRfc822(getIssueDate(issues[0]));
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
		"<channel>",
		`<title>${escapeXml(newsletter.name)}</title>`,
		`<link>${escapeXml(urls.siteIndex)}</link>`,
		`<description>${escapeXml(newsletter.description || newsletter.name)}</description>`,
		`<atom:link href="${escapeXml(urls.feed)}" rel="self" type="application/rss+xml"/>`,
		"<language>en</language>",
		latest ? `<lastBuildDate>${latest}</lastBuildDate>` : "",
		...items,
		"</channel>",
		"</rss>",
	]
		.filter(Boolean)
		.join("\n");
}
