import * as z from "zod";

// Where someone signed up from: the UTM tags of the page, the site that sent them there, and the page itself. Kept on the
// contact when it's created and never changed after, so a signup again doesn't rewrite where they first came from.
// Segments (lib/segments.js) and the sources report read the UTM tags lowercase.

const MAX_TAG = 100;
const MAX_URL = 500;

export const UTM_KEYS = ["source", "medium", "campaign", "content", "term"];
const UTM_PATHS = { source: "utmSource", medium: "utmMedium", campaign: "utmCampaign", content: "utmContent", term: "utmTerm" };

export const utmInput = z
	.object(Object.fromEntries(UTM_KEYS.map((key) => [key, z.string().trim().max(MAX_TAG).optional()])))
	.optional()
	.describe("The UTM tags of the page they signed up on: source, medium, campaign, content, term. Kept from their first signup.");
export const referrerInput = z.string().trim().max(MAX_URL).optional().describe("The page that sent them to the signup, an http(s) URL");
export const landingPageInput = z.string().trim().max(MAX_URL).optional().describe("The page they signed up on, an http(s) URL");

export const signupDetailsOutput = z
	.object({
		utm: z.object(Object.fromEntries(UTM_KEYS.map((key) => [key, z.string().nullable()]))),
		referrer: z.string().nullable(),
		landingPage: z.string().nullable(),
	})
	.describe("Where they first signed up from");

function cleanTag(value) {
	if (typeof value !== "string") return null;
	const text = value.trim().toLowerCase();
	return text && text.length <= MAX_TAG ? text : null;
}

function cleanUrl(value) {
	if (typeof value !== "string") return null;
	const text = value.trim();
	if (!text || text.length > MAX_URL) return null;
	try {
		const url = new URL(text);
		return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
	} catch {
		return null;
	}
}

// What Contact.signup keeps of a signup's details, or null when there's nothing to keep. Anything that isn't a tag or an
// http(s) URL is left out rather than refused: a form's hidden fields are often empty or odd.
export function readSignupDetails({ utm = {}, referrer, landingPage } = {}) {
	const details = {};
	for (const key of UTM_KEYS) {
		const value = cleanTag(utm?.[key]);
		if (value) details[UTM_PATHS[key]] = value;
	}
	const referrerUrl = cleanUrl(referrer);
	const landingUrl = cleanUrl(landingPage);
	if (referrerUrl) details.referrer = referrerUrl;
	if (landingUrl) details.landingPage = landingUrl;
	return Object.keys(details).length > 0 ? details : null;
}

// UTM tags in a page's address: what a signup form on that page passes on.
export function readUtmFromUrl(value) {
	const url = cleanUrl(value);
	if (!url) return {};
	const params = new URL(url).searchParams;
	return Object.fromEntries(UTM_KEYS.map((key) => [key, params.get(`utm_${key}`)]).filter(([, tag]) => cleanTag(tag)));
}

// The contact's signup details as the API and MCP show them.
export function formatSignupDetails(signup) {
	return {
		utm: Object.fromEntries(UTM_KEYS.map((key) => [key, signup?.[UTM_PATHS[key]] ?? null])),
		referrer: signup?.referrer ?? null,
		landingPage: signup?.landingPage ?? null,
	};
}
