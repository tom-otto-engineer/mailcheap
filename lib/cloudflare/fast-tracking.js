// Opens and clicks answered by the Worker's own entry (lib/cloudflare/lazy-server.js), before the Next.js server: on
// Workers that server takes about a second of CPU to start in a new isolate, and each request opens its own database
// connection, so a click waited on both before it redirected. Here a signed click redirects and an open gets its
// pixel at once, and the caller hands the same request to the app in the background, whose routes (app/c, app/o)
// record it as before. Anything else, a HEAD or an unsigned link included, gets null and goes to the app.
// MailCheap Cloud keeps the app's own route, which checks the sender's account isn't blocked before redirecting.
import { OPEN_PIXEL_GIF, readClickToken, readOpenToken } from "../tracking.js";

const CLICK_PATH = /^\/c\/([^/]+)$/;
const OPEN_PATH = /^\/o\/([^/]+)$/;

export function getFastTrackingResponse(request) {
	if (request.method !== "GET" || process.env.MAILCHEAP_CLOUD === "true") return null;
	const { pathname } = new URL(request.url);

	const clickToken = CLICK_PATH.exec(pathname)?.[1];
	if (clickToken) {
		const link = readClickToken(clickToken);
		if (!link?.isSigned) return null;
		return new Response(null, { status: 302, headers: { Location: link.url, "Cache-Control": "no-store" } });
	}

	const openToken = OPEN_PATH.exec(pathname)?.[1];
	if (openToken && readOpenToken(openToken)) {
		return new Response(OPEN_PIXEL_GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });
	}
	return null;
}
