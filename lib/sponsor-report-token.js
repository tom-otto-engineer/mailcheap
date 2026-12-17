import crypto from "node:crypto";
import { getAppSecret } from "./config.js";
import { isObjectIdString } from "./validation.js";

// A sponsor's report link (app/sponsor/[token]), which works without signing in: base64url JSON payload + "." +
// HMAC-SHA256 with a key of its own, so no other signed link stands in for it. It names one sponsorship of one account
// and shows only that sponsorship's issue totals, never a reader; removing the sponsorship ends it.
const INFO = "mailcheap-sponsor-report";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,200}\.[A-Za-z0-9_-]{43}$/;

function sign(payload) {
	const key = Buffer.from(crypto.hkdfSync("sha256", getAppSecret(), "", INFO, 32));
	return crypto.createHmac("sha256", key).update(payload).digest("base64url");
}

export function createSponsorReportToken({ accountId, sponsorshipId }) {
	const account = String(accountId ?? "").toLowerCase();
	const sponsorship = String(sponsorshipId ?? "").toLowerCase();
	if (!isObjectIdString(account) || !isObjectIdString(sponsorship)) throw new Error("Invalid account or sponsorship");
	const payload = Buffer.from(JSON.stringify({ a: account, s: sponsorship })).toString("base64url");
	return `${payload}.${sign(payload)}`;
}

// The sponsorship the link shows, with its account, or null.
export function verifySponsorReportToken(token) {
	if (typeof token !== "string" || !TOKEN_PATTERN.test(token)) return null;
	const [payload, signature] = token.split(".");
	const expected = Buffer.from(sign(payload));
	const provided = Buffer.from(signature);
	if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) return null;
	try {
		const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
		if (!isObjectIdString(data?.a) || !isObjectIdString(data?.s)) return null;
		return { accountId: data.a, sponsorshipId: data.s };
	} catch {
		return null;
	}
}
