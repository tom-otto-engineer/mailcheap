import "server-only";
import { connectDb } from "@/lib/db";
import Newsletter from "@/models/Newsletter";

// The newsletter linked to this beehiiv publication (set_send_owner) in this account, or null: then the address works
// as it did before links, with the account's first newsletter, so signups already posting there keep landing.
export async function findBeehiivNewsletter(account, pub) {
	await connectDb();
	const linked = await Newsletter.findOne({ accountId: account._id, beehiivPublicationId: pub }).select({ _id: 1 }).lean();
	return linked ? String(linked._id) : null;
}
