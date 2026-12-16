import { runAction } from "@/lib/actions/run-action";
import { authenticateRequest } from "@/lib/api-keys";
import { CORS_HEADERS, REQUESTS_PER_KEY, UNAUTHORIZED_HEADERS, errorResponse } from "@/lib/api/rest";
import { toAddContactInput, toBeehiivSubscription } from "@/lib/api/beehiiv";
import { actionError } from "@/lib/actions/errors";
import { isRateLimited } from "@/lib/rate-limit";
import { findBeehiivNewsletter } from "@/lib/api/beehiiv-newsletter";

// beehiiv's subscriptions address (lib/api/beehiiv.js), with the same keys and limits as POST /api/v1/contacts.
export async function POST(request, { params }) {
	const { pub } = await params;
	const auth = await authenticateRequest(request);
	if (!auth) {
		return errorResponse(actionError("unauthorized", "Send a valid API key: Authorization: Bearer <key>"), { ...CORS_HEADERS, ...UNAUTHORIZED_HEADERS });
	}
	if (await isRateLimited({ ...REQUESTS_PER_KEY, key: String(auth.apiKey._id) })) {
		return errorResponse(actionError("rate_limited", "Too many requests with this key, try again in a minute"), { ...CORS_HEADERS, "retry-after": "60" });
	}
	const body = await request.json().catch(() => null);
	const input = toAddContactInput(body, { pub, contactFields: auth.account.contactFields ?? [] });
	if (!input) return errorResponse(actionError("validation_failed", "Send a JSON body with an email"), CORS_HEADERS);
	// A beehiiv publication ID signs people up to the newsletter linked to it (set_send_owner).
	if (String(pub).startsWith("pub_")) {
		const newsletterId = await findBeehiivNewsletter(auth.account, String(pub));
		if (newsletterId) input.newsletter = newsletterId;
	}
	try {
		const output = await runAction("add_contact", { account: auth.account, apiKey: auth.apiKey, input, via: "api" });
		return Response.json(toBeehiivSubscription(output, input), { status: output.created ? 201 : 200, headers: CORS_HEADERS });
	} catch (error) {
		return errorResponse(error, CORS_HEADERS);
	}
}

export function OPTIONS() {
	return new Response(null, { status: 204, headers: CORS_HEADERS });
}
