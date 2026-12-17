"use server";

import { revalidatePath } from "next/cache";
import { runDashboardAction, toFormError } from "@/lib/actions/dashboard";

// The Sponsors page's form: a new sponsor of the open newsletter, or a change to one (id).
export async function saveSponsorship(newsletterId, values) {
	const { failure } = await runDashboardAction("save_sponsorship", {
		newsletter: String(newsletterId ?? ""),
		...(values?.id && { id: String(values.id) }),
		...(values?.name !== undefined && { name: String(values.name) }),
		...(values?.url !== undefined && { url: String(values.url) }),
		...(values?.runsOn !== undefined && { runsOn: String(values.runsOn) }),
		...(values?.amountCents !== undefined && { amountCents: Number(values.amountCents) }),
		...(values?.status !== undefined && { status: String(values.status) }),
		...(values?.audience !== undefined && { audience: String(values.audience) }),
		...(values?.headline !== undefined && { headline: String(values.headline) }),
		...(values?.body !== undefined && { body: String(values.body) }),
		...(values?.imageUrl !== undefined && { imageUrl: String(values.imageUrl) }),
		...(values?.ctaLabel !== undefined && { ctaLabel: String(values.ctaLabel) }),
	});
	if (failure) return toFormError(failure);
	revalidatePath("/campaigns/sponsors");
	return { ok: true };
}

export async function deleteSponsorship(id) {
	const { failure } = await runDashboardAction("delete_sponsorship", { id: String(id ?? "") });
	if (failure) return toFormError(failure);
	revalidatePath("/campaigns/sponsors");
	return { ok: true };
}

// The editor's Sponsor block: the open newsletter's sponsors from a week ago on, soonest first, canceled left out.
export async function listIssueSponsors(newsletterId) {
	const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
	const { output, failure } = await runDashboardAction("list_sponsorships", { newsletter: String(newsletterId ?? ""), from });
	if (failure) return toFormError(failure);
	return { sponsorships: output.sponsorships.filter((row) => row.status !== "canceled") };
}

// The Sponsor block put this sponsor's ad in the issue: its clicks there count as theirs.
export async function placeSponsorship(id, campaignId) {
	const { failure } = await runDashboardAction("place_sponsorship", { id: String(id ?? ""), campaign: String(campaignId ?? "") });
	if (failure) return toFormError(failure);
	revalidatePath("/campaigns/sponsors");
	return { ok: true };
}
