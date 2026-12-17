import "server-only";
import mongoose from "mongoose";
import { scoped } from "@/lib/account-scope";
import { STOP_LOG_PAGE_SIZE, lastChangeTo } from "@/lib/stop-log-rules";
import Contact from "@/models/Contact";
import Suppression from "@/models/Suppression";

// A page of the newsletter's contacts with this status, the latest to get it first: when, how (the change that gave it,
// lib/status-changes.js) and, for a bounce or a complaint, what the provider said (models/Suppression.js).
export async function listStoppedContacts(account, { newsletterId, status, page = 1 }) {
	const match = scoped(account, { newsletterId: new mongoose.Types.ObjectId(String(newsletterId)), status });
	const [total, contacts] = await Promise.all([
		Contact.countDocuments(match),
		Contact.aggregate([
			{ $match: match },
			{
				$project: {
					email: 1,
					unsubscribedAt: 1,
					undeliverableAt: 1,
					statusChanges: { $filter: { input: { $ifNull: ["$statusChanges", []] }, as: "change", cond: { $eq: ["$$change.to", status] } } },
				},
			},
			// A contact imported as unsubscribed has no change and maybe no date: it goes last.
			{ $addFields: { stoppedAt: { $ifNull: [{ $max: "$statusChanges.at" }, "$unsubscribedAt", "$undeliverableAt", null] } } },
			{ $sort: { stoppedAt: -1, _id: -1 } },
			{ $skip: (page - 1) * STOP_LOG_PAGE_SIZE },
			{ $limit: STOP_LOG_PAGE_SIZE },
		]).allowDiskUse(true),
	]);

	const details =
		status === "unsubscribed" || contacts.length === 0
			? new Map()
			: new Map(
					(
						await Suppression.find(scoped(account, { email: { $in: contacts.map(({ email }) => email) } }))
							.select({ email: 1, detail: 1 })
							.lean()
					).map(({ email, detail }) => [email, detail])
				);

	const rows = contacts.map((contact) => {
		const change = lastChangeTo(contact.statusChanges, status);
		return {
			id: String(contact._id),
			email: contact.email,
			at: contact.stoppedAt ?? null,
			via: change?.via ?? null,
			reason: change?.reason ?? null,
			detail: details.get(contact.email) ?? null,
		};
	});
	return { rows, total };
}

// A page of the account's never-email list, newest first: every newsletter skips these addresses.
export async function listSuppressions(account, { page = 1 }) {
	const filter = scoped(account);
	const [total, suppressions] = await Promise.all([
		Suppression.countDocuments(filter),
		Suppression.find(filter)
			.sort({ createdAt: -1, _id: -1 })
			.skip((page - 1) * STOP_LOG_PAGE_SIZE)
			.limit(STOP_LOG_PAGE_SIZE)
			.select({ email: 1, reason: 1, detail: 1, createdAt: 1 })
			.lean(),
	]);
	const rows = suppressions.map(({ _id, email, reason, detail, createdAt }) => ({ id: String(_id), email, reason, detail, at: createdAt }));
	return { rows, total };
}
