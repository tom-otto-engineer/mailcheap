import "server-only";
import { SYNC_FROM, getPageUrl, getUnsubscribeFilter, isSyncConfigured, isSyncDue, readPage } from "@/lib/beehiiv-sync-rules";
import { getAppUrl } from "@/lib/config";
import { connectDb } from "@/lib/db";
import { publishJob } from "@/lib/sending";
import { moveContacts } from "@/lib/status-changes";
import Newsletter from "@/models/Newsletter";

// The daily copy of beehiiv's unsubscribes onto Ombak, after a cutover (lib/beehiiv-sync-rules.js). The cron starts a
// run for each newsletter it's due for; the job reads pages for a few seconds, then hands the rest to its next step.
// beehiiv refusing or answering something else throws: the queue tries the step again and alerts when it keeps
// failing (lib/qstash-route.js), so a broken key is never a quiet "nobody unsubscribed".
const STEP_BUDGET_MS = 20_000;
const FETCH_TIMEOUT_MS = 15_000;

function publishStep(job) {
	return publishJob({ url: `${getAppUrl()}/api/jobs/beehiiv-sync`, body: job });
}

export async function startBeehiivSync() {
	if (!isSyncConfigured()) return { started: 0, reason: "off" };
	await connectDb();
	const linked = await Newsletter.find({ beehiivPublicationId: { $type: "string" }, cutoverAt: { $type: "date" } })
		.select({ beehiivPublicationId: 1, sendOwner: 1, cutoverAt: 1 })
		.setOptions({ crossAccount: true })
		.lean();
	const due = linked.filter(isSyncDue);
	for (const { _id } of due) await publishStep({ newsletterId: String(_id), cursor: null, pages: 0, seen: 0, unsubscribed: 0 });
	return { started: due.length };
}

async function fetchPage(publicationId, cursor) {
	const response = await fetch(getPageUrl(publicationId, cursor), {
		headers: { Authorization: `Bearer ${process.env.BEEHIIV_API_KEY}`, Accept: "application/json" },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(`beehiiv answered ${response.status} for the publication's subscriptions`);
	const page = readPage(await response.json().catch(() => null));
	if (page.problem) throw new Error(page.problem);
	return page;
}

// One step of a newsletter's run. Read again each step: a newsletter moved back or unlinked meanwhile stops.
export async function runBeehiivSyncStep(job, { budgetMs = STEP_BUDGET_MS, now = () => Date.now() } = {}) {
	if (!isSyncConfigured()) return { done: false, reason: "off" };
	await connectDb();
	const [newsletter] = await Newsletter.find({ _id: job.newsletterId })
		.select({ accountId: 1, beehiivPublicationId: 1, sendOwner: 1, cutoverAt: 1 })
		.setOptions({ crossAccount: true })
		.lean();
	if (!isSyncDue(newsletter)) return { done: false, reason: "not-due" };
	const deadline = now() + budgetMs;
	const state = { ...job };
	let read = 0;
	for (;;) {
		const { emails, nextCursor } = await fetchPage(newsletter.beehiivPublicationId, state.cursor);
		read += 1;
		state.pages += 1;
		state.seen += emails.length;
		if (emails.length > 0) {
			state.unsubscribed += await moveContacts(getUnsubscribeFilter(newsletter, emails), {
				from: SYNC_FROM,
				to: "unsubscribed",
				via: "beehiiv",
				update: { $set: { unsubscribedAt: new Date(now()) } },
			});
		}
		state.cursor = nextCursor;
		if (!nextCursor) break;
		if (read > 0 && now() >= deadline) {
			await publishStep(state);
			return { done: false, newsletterId: state.newsletterId, pages: state.pages, unsubscribed: state.unsubscribed };
		}
	}
	return { done: true, newsletterId: state.newsletterId, pages: state.pages, seen: state.seen, unsubscribed: state.unsubscribed };
}
