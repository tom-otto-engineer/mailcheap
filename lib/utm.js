// The UTM tags a newsletter adds to the links in its issues (Newsletter.utm), so the sites they lead to see where their
// visitors came from, as beehiiv adds its own. Empty, a tag isn't added; all empty, links stay as they were written.
export const UTM_FIELDS = [
	{ key: "source", param: "utm_source", field: "utmSource" },
	{ key: "medium", param: "utm_medium", field: "utmMedium" },
	{ key: "campaign", param: "utm_campaign", field: "utmCampaign" },
];
export const UTM_MAX_LENGTH = 200;

const LINK_PATTERN = /(<a\b[^>]*?\shref\s*=\s*)(["'])(https?:\/\/[^"'\s]+)\2/gi;
// Ombak's own pages in an email: unsubscribing, keeping a subscription, confirming one.
const SYSTEM_PATH = /^\/(api\/)?(unsubscribe|keep|confirm)(\/|$)/;
const UTM_PARAM = /^utm_/i;

// As lib/tracking.js reads hrefs; not imported from there, which needs node:crypto, so the settings form can use this file.
function decodeHref(href) {
	return href.replace(/&amp;|&#0*38;|&#x0*26;/gi, "&");
}

// The tags as saved: each trimmed, empty ones left out.
export function toUtmDocument(utm) {
	return Object.fromEntries(
		UTM_FIELDS.map(({ key }) => [key, String(utm?.[key] ?? "").trim()]).filter(([, value]) => value)
	);
}

export function toUtmSettings(utm) {
	return Object.fromEntries(UTM_FIELDS.map(({ key }) => [key, String(utm?.[key] ?? "").trim()]));
}

export function getUtmProblem(utm) {
	for (const { key, param } of UTM_FIELDS) {
		const value = String(utm?.[key] ?? "").trim();
		if (value.length > UTM_MAX_LENGTH) return `Keep ${param} under ${UTM_MAX_LENGTH} characters`;
	}
	return null;
}

// The link with the newsletter's tags, or as it was: a link that already has any UTM tag keeps its own, and Ombak's
// own pages, other schemes and links that don't parse are left alone.
export function addUtmToUrl(url, utm) {
	const tags = UTM_FIELDS.filter(({ key }) => utm?.[key]);
	if (!tags.length) return url;
	let parsed;
	try {
		parsed = new URL(url);
	} catch {
		return url;
	}
	if (!["http:", "https:"].includes(parsed.protocol) || SYSTEM_PATH.test(parsed.pathname)) return url;
	if ([...parsed.searchParams.keys()].some((name) => UTM_PARAM.test(name))) return url;
	const query = tags.map(({ key, param }) => `${param}=${encodeURIComponent(utm[key])}`).join("&");
	const hashAt = url.indexOf("#");
	const [base, hash] = hashAt === -1 ? [url, ""] : [url.slice(0, hashAt), url.slice(hashAt)];
	const joiner = !base.includes("?") ? "?" : /[?&]$/.test(base) ? "" : "&";
	return `${base}${joiner}${query}${hash}`;
}

// Every link of an email's HTML, before its clicks are tracked (lib/tracking.js addTracking), so the tracked link
// redirects to the tagged address. Merge-tag placeholders like {{unsubscribe_url}} aren't links yet and stay as they are.
export function addUtmTags(html, utm) {
	if (!UTM_FIELDS.some(({ key }) => utm?.[key])) return html;
	return html.replace(LINK_PATTERN, (link, start, quote, href) => {
		const url = decodeHref(href);
		const tagged = addUtmToUrl(url, utm);
		if (tagged === url) return link;
		return `${start}${quote}${tagged.replaceAll("&", "&amp;")}${quote}`;
	});
}
