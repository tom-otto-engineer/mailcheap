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
