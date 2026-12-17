import { fetchClientMetadataResource } from "@better-auth/cimd/node";

const onWorkers = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

// How the sign-in for apps (lib/auth.js) fetches an app's client metadata document. On Node, the library's own
// transport checks the host's DNS answers and pins the connection to one. Cloudflare Workers have neither a DNS lookup
// nor a connection to pin, so that transport always fails there, and no app could sign in. Their fetch leaves through
// Cloudflare's network, which reaches no private address: only a host given as an IP address is refused, and a
// redirect is handed back unfollowed, which the library refuses.
function fetchOnWorkers(input, init) {
	const url = new URL(input instanceof Request ? input.url : input);
	const isAddress = /^\[|^\d{1,3}(\.\d{1,3}){3}$/.test(url.hostname);
	if (url.protocol !== "https:" || isAddress) throw new TypeError("Client metadata documents need an HTTPS address with a host name");
	return fetch(input, { ...init, redirect: "manual" });
}

export const fetchClientMetadata = onWorkers ? fetchOnWorkers : fetchClientMetadataResource;
