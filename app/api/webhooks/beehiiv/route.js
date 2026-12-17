import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { copyBeehiivSubscription } from "@/lib/beehiiv-sync";
import { getWebhookSecrets, isWebhookSigned, readWebhookEvent } from "@/lib/beehiiv-sync-rules";

export const dynamic = "force-dynamic";

function hmac(key, text) {
	return crypto.createHmac("sha256", Buffer.from(key, "base64")).update(text).digest("base64");
}

// beehiiv's subscription webhooks (lib/beehiiv-sync-rules.js): a signup, confirmation or unsubscribe there is copied here
// at once. Unsigned or stale calls are refused, an event that isn't a subscription's answers 200 so beehiiv doesn't
// send it again, and a failed copy answers 500 so it does. Counts only in the log, never an address.
export async function POST(request) {
	const secrets = getWebhookSecrets();
	if (secrets.length === 0) return NextResponse.json({ error: "Webhooks are off" }, { status: 503 });
	const body = await request.text();
	const isSigned = isWebhookSigned({
		id: request.headers.get("svix-id"),
		timestamp: request.headers.get("svix-timestamp"),
		signature: request.headers.get("svix-signature"),
		body,
		secrets,
		hmac,
	});
	if (!isSigned) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
	let json = null;
	try {
		json = JSON.parse(body);
	} catch {}
	const event = readWebhookEvent(json);
	if (!event) return NextResponse.json({ copied: false, reason: "ignored" });
	const result = await copyBeehiivSubscription(event);
	console.info(`[beehiiv-webhook] ${JSON.stringify({ type: event.type, ...result })}`);
	return NextResponse.json(result);
}
