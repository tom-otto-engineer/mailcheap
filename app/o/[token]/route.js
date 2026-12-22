import { after } from "next/server";
import { findTrackedMessage, recordEngagement } from "@/lib/email-events";
import { OPEN_PIXEL_GIF, readOpenToken } from "@/lib/tracking";

// The image always loads; the open is recorded after the response, so readers never wait on it.
export async function GET(request, { params }) {
	const messageId = readOpenToken((await params).token);
	const userAgent = request.headers.get("user-agent") ?? "";
	if (messageId) {
		after(() =>
			findTrackedMessage(messageId)
				.then((message) => recordEngagement({ message, type: "Open", userAgent }))
				.catch((error) => console.error("[tracking] Open not recorded:", error))
		);
	}
	return new Response(OPEN_PIXEL_GIF, {
		headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" },
	});
}
