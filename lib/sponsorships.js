import { scoped } from "@/lib/account-scope";
import Sponsorship from "@/models/Sponsorship";

export const SPONSORSHIP_STATUSES = ["booked", "paid", "canceled"];
export const MAX_SPONSOR_NAME = 100;

// "£35.00", "$1,200.00": an amount in cents (pence) in its currency.
export function formatMoney(cents, currency = "GBP") {
	try {
		return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format((cents ?? 0) / 100);
	} catch {
		return `${((cents ?? 0) / 100).toFixed(2)} ${currency}`;
	}
}

// The newsletter's sponsorships running from since to until, soonest first.
export function findSponsorships(account, newsletterId, { since, until } = {}) {
	const runsOn = { ...(since && { $gte: since }), ...(until && { $lt: until }) };
	return Sponsorship.find(scoped(account, { newsletterId, deletedAt: null, ...(Object.keys(runsOn).length && { runsOn }) }))
		.sort({ runsOn: 1, _id: 1 })
		.limit(500)
		.lean();
}

// Paid and booked totals by currency, canceled left out: { GBP: { paid, booked } }.
export function totalSponsorships(sponsorships) {
	const totals = {};
	for (const { status, amountCents, currency } of sponsorships) {
		if (status === "canceled") continue;
		const total = (totals[currency || "GBP"] ??= { paid: 0, booked: 0 });
		total[status === "paid" ? "paid" : "booked"] += amountCents ?? 0;
	}
	return totals;
}
