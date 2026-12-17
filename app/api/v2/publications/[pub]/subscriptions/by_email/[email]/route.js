import { runAction } from "@/lib/actions/run-action";
import { actionError } from "@/lib/actions/errors";
import { authenticateRequest } from "@/lib/api-keys";
import { CORS_HEADERS, REQUESTS_PER_KEY, UNAUTHORIZED_HEADERS, errorResponse } from "@/lib/api/rest";
import { toBeehiivSubscription, toSubscriptionUpdate } from "@/lib/api/beehiiv";
import { findBeehiivNewsletter } from "@/lib/api/beehiiv-newsletter";
import { fillContactPlace } from "@/lib/contacts";
import { isRateLimited } from "@/lib/rate-limit";

// beehiiv's address for changing a subscriber by email (lib/api/beehiiv.js), for the sites that unsubscribe people or
// send their place again after signing them up. Unsubscribing is update_contact_status's, with its keys.
export async function PUT(request, { params }) {
	const { pub, email } = await params;
	const auth = await authenticateRequest(request);
	if (!auth) {
		return errorResponse(actionError("unauthorized", "Send a valid API key: Authorization: Bearer <key>"), { ...CORS_HEADERS, ...UNAUTHORIZED_HEADERS });
	}
	if (await isRateLimited({ ...REQUESTS_PER_KEY, key: String(auth.apiKey._id) })) {
		return errorResponse(actionError("rate_limited", "Too many requests with this key, try again in a minute"), { ...CORS_HEADERS, "retry-after": "60" });
	}
	const update = toSubscriptionUpdate(await request.json().catch(() => null));
	if (!update) return errorResponse(actionError("validation_failed", "Send a JSON body"), CORS_HEADERS);
	const linked = String(pub).startsWith("pub_") ? await findBeehiivNewsletter(auth.account, String(pub)) : String(pub);
	const context = { account: auth.account, apiKey: auth.apiKey, via: "api" };
	const input = { id: readEmail(email), ...(linked && { newsletter: linked }) };
	try {
		const contact = update.unsubscribe
			? await runAction("update_contact_status", { ...context, input: { ...input, status: "unsubscribed" } })
			: await runAction("get_contact", { ...context, input });
		if (update.country || update.region) await fillContactPlace(auth.account, contact.id, update);
		return Response.json(toBeehiivSubscription(contact, {}), { headers: CORS_HEADERS });
	} catch (error) {
		return errorResponse(error, CORS_HEADERS);
	}
}

// The address as the path has it, percent-encoded or not.
function readEmail(value) {
	try {
		return decodeURIComponent(value);
	} catch {
		return value;
	}
}

export function OPTIONS() {
	return new Response(null, { status: 204, headers: CORS_HEADERS });
}
