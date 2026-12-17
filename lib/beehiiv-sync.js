import "server-only";
import {
	REVIVABLE_FROM,
	SYNC_FROM,
	getDrift,
	getPageUrl,
	getSubscriptionUrl,
	getSyncMode,
	getUnsubscribeFilter,
	isSyncConfigured,
	readMirrorPage,
	readPage,
} from "@/lib/beehiiv-sync-rules";
import { getAppUrl } from "@/lib/config";
import { createContactImport, processImportRows } from "@/lib/contact-import";
import { connectDb } from "@/lib/db";
import { publishJob } from "@/lib/sending";
import { moveContacts } from "@/lib/status-changes";
import Account from "@/models/Account";
import Contact from "@/models/Contact";
import ContactImport from "@/models/ContactImport";
import Newsletter from "@/models/Newsletter";

// Keeping a newsletter that moves from beehiiv in step with it (lib/beehiiv-sync-rules.js): before its cutover the
// daily copy of beehiiv's whole list, after it the daily copy of beehiiv's unsubscribes. The cron starts a run for
// each newsletter that's due one; the job reads pages for a few seconds, then hands the rest to its next step.
// beehiiv refusing or answering something else throws: the queue tries the step again and alerts when it keeps
// failing (lib/qstash-route.js), so a broken key is never a quiet "nothing changed".
const STEP_BUDGET_MS = 20_000;
const FETCH_TIMEOUT_MS = 15_000;
const SAMPLE_SIZE = 20;
const NEWSLETTER_FIELDS = { accountId: 1, beehiivPublicationId: 1, sendOwner: 1, cutoverAt: 1, beehiivSync: 1 };

function publishStep(job) {
	return publishJob({ url: `${getAppUrl()}/api/jobs/beehiiv-sync`, body: job });
}

// The import a newsletter's copied rows count under, and where the addresses Ombak won't email are listed
// (lib/contact-import.js): made once, by its first run.
async function getImportId(newsletter) {
	if (newsletter.beehiivSync?.importId) return newsletter.beehiivSync.importId;
	const { contactImport, error } = await createContactImport({
		account: { _id: newsletter.accountId },
		newsletterId: String(newsletter._id),
		consent: true,
		source: "beehiiv",
		fileName: "beehiiv (daily copy)",
	});
	if (error) throw new Error(error);
	await ContactImport.updateOne({ accountId: newsletter.accountId, _id: contactImport._id }, { $set: { status: "done", finishedAt: new Date() } });
	return contactImport._id;
}

// Starts a newsletter's run, when it's due one. A run started while another reads takes over from it.
export async function startNewsletterSync(newsletter, now = new Date()) {
	const mode = getSyncMode(newsletter);
	if (!mode) return null;
	const set = { "beehiivSync.runningSince": now };
	if (mode === "mirror") set["beehiivSync.importId"] = await getImportId(newsletter);
	await Newsletter.updateOne({ accountId: newsletter.accountId, _id: newsletter._id }, { $set: set });
	await publishStep({ newsletterId: String(newsletter._id), mode, startedAt: now.toISOString(), cursor: null });
	return { mode, startedAt: now };
}

export async function startBeehiivSync() {
	if (!isSyncConfigured()) return { started: 0, reason: "off" };
	await connectDb();
	const linked = await Newsletter.find({ beehiivPublicationId: { $type: "string" } }).select(NEWSLETTER_FIELDS).setOptions({ crossAccount: true }).lean();
	const started = { mirror: 0, unsubscribes: 0 };
	for (const newsletter of linked) {
		const run = await startNewsletterSync(newsletter);
		if (run) started[run.mode] += 1;
	}
	return { started: started.mirror + started.unsubscribes, ...started };
}

async function fetchPage(publicationId, cursor, mode) {
	const response = await fetch(getPageUrl(publicationId, cursor, mode), {
		headers: { Authorization: `Bearer ${process.env.BEEHIIV_API_KEY}`, Accept: "application/json" },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(`beehiiv answered ${response.status} for the publication's subscriptions`);
	return response.json().catch(() => null);
}

// A page of beehiiv's unsubscribed, after the cutover: they're unsubscribed here too.
async function copyUnsubscribes(newsletter, json, state, now) {
	const page = readPage(json);
	if (page.problem) throw new Error(page.problem);
	state.seen += page.emails.length;
	if (page.emails.length > 0) {
		state.unsubscribed += await moveContacts(getUnsubscribeFilter(newsletter, page.emails), {
			from: SYNC_FROM,
			to: "unsubscribed",
			via: "beehiiv",
			update: { $set: { unsubscribedAt: new Date(now) } },
		});
	}
	return page.nextCursor;
}

// A page of beehiiv's whole list, before the cutover. Whoever is active there again, after beehiiv itself had stopped
// them here, comes back first; then the import's own rules add the new, stop whoever left or bounced there and leave
// out the addresses Ombak won't email; then every reader keeps how this run saw them on beehiiv.
async function copyPage({ newsletter, account, json, state }) {
	const page = readMirrorPage(json, account.contactFields ?? []);
	if (page.problem) throw new Error(page.problem);
	for (const [status, count] of Object.entries(page.byStatus)) state.byStatus[status] = (state.byStatus[status] ?? 0) + count;
	state.seen += page.rows.length;
	if (page.rows.length === 0) return page.nextCursor;
	const scope = { accountId: newsletter.accountId, newsletterId: newsletter._id };
	const active = page.rows.filter(({ row }) => row.status === "active").map(({ row }) => row.email);
	if (active.length > 0) {
		state.revived += await moveContacts(
			{ ...scope, email: { $in: active }, "beehiiv.status": { $in: REVIVABLE_FROM } },
			{ from: ["dormant", "unsubscribed"], to: "active", via: "beehiiv", update: { $unset: { unsubscribedAt: 1 } } }
		);
	}
	const result = await processImportRows({
		account,
		newsletterId: newsletter._id,
		importId: newsletter.beehiivSync.importId,
		rows: page.rows.map(({ row }) => row),
	});
	state.created += result.created;
	state.leftOut += Object.values(result.dropped).reduce((sum, count) => sum + count, 0);
	const seenAt = new Date(state.startedAt);
	await Contact.bulkWrite(
		page.rows.flatMap(({ row, beehiiv, signup }) => [
			{ updateOne: { filter: { ...scope, email: row.email }, update: { $set: { beehiiv: { ...beehiiv, seenAt } } } } },
			...(signup ? [{ updateOne: { filter: { ...scope, email: row.email, signup: { $exists: false } }, update: { $set: { signup } } } }] : []),
		]),
		{ ordered: false }
	);
	return page.nextCursor;
}

// One subscription that beehiiv's webhook says changed (lib/beehiiv-sync-rules.js readWebhookEvent), copied the way a
// run copies a page of one, from beehiiv's own answer about it. Only while beehiiv sends the newsletter: after its
// cutover the daily run of unsubscribes is what counts. A subscription beehiiv no longer has changes nothing.
export async function copyBeehiivSubscription({ publicationId, subscriptionId }, now = new Date()) {
	if (!isSyncConfigured()) return { copied: false, reason: "off" };
	await connectDb();
	const [newsletter] = await Newsletter.find({ beehiivPublicationId: publicationId }).select(NEWSLETTER_FIELDS).setOptions({ crossAccount: true }).lean();
	if (getSyncMode(newsletter) !== "mirror") return { copied: false, reason: "not-due" };
	const account = await Account.findById(newsletter.accountId).select({ contactFields: 1 }).lean();
	if (!account) return { copied: false, reason: "not-due" };
	const response = await fetch(getSubscriptionUrl(publicationId, subscriptionId), {
		headers: { Authorization: `Bearer ${process.env.BEEHIIV_API_KEY}`, Accept: "application/json" },
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (response.status === 404) return { copied: false, reason: "gone" };
	if (!response.ok) throw new Error(`beehiiv answered ${response.status} for a subscription`);
	const json = await response.json().catch(() => null);
	if (!json?.data || typeof json.data !== "object") throw new Error("beehiiv's answer isn't a subscription");
	const importId = newsletter.beehiivSync?.importId ?? (await getImportId(newsletter));
	if (!newsletter.beehiivSync?.importId) {
		await Newsletter.updateOne({ accountId: newsletter.accountId, _id: newsletter._id }, { $set: { "beehiivSync.importId": importId } });
	}
	const state = { startedAt: now.toISOString(), seen: 0, created: 0, revived: 0, leftOut: 0, byStatus: {} };
	await copyPage({ newsletter: { ...newsletter, beehiivSync: { ...newsletter.beehiivSync, importId } }, account, json: { data: [json.data] }, state });
	return { copied: state.seen > 0, created: state.created, revived: state.revived, leftOut: state.leftOut };
}

// What a finished copy of the whole list leaves on the newsletter: both lists by status, and who gets emails on one
// only. onlyOnOmbak: a few of the readers active here that the run didn't see active on beehiiv.
async function getMirrorReport(newsletter, state) {
	const scope = { accountId: newsletter.accountId, newsletterId: newsletter._id };
	const seenAt = new Date(state.startedAt);
	const onBoth = { ...scope, status: "active", "beehiiv.status": "active", "beehiiv.seenAt": seenAt };
	const [counts, activeOnBoth, onlyOnOmbak] = await Promise.all([
		Contact.aggregate([{ $match: scope }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
		Contact.countDocuments(onBoth),
		Contact.find({ ...scope, status: "active", $or: [{ "beehiiv.seenAt": { $ne: seenAt } }, { "beehiiv.status": { $ne: "active" } }] })
			.select({ email: 1 })
			.limit(SAMPLE_SIZE)
			.lean(),
	]);
	const ombakByStatus = Object.fromEntries(counts.map(({ _id, count }) => [_id ?? "unknown", count]));
	return {
		beehiiv: state.byStatus,
		ombak: ombakByStatus,
		...getDrift({ beehiivByStatus: state.byStatus, ombakByStatus, activeOnBoth }),
		created: state.created,
		revived: state.revived,
		leftOut: state.leftOut,
		onlyOnOmbak: onlyOnOmbak.map(({ email }) => email),
	};
}

async function finishRun(newsletter, state, now) {
	const last = {
		mode: state.mode,
		startedAt: state.startedAt ? new Date(state.startedAt) : null,
		finishedAt: new Date(now),
		pages: state.pages,
		...(state.mode === "mirror" ? await getMirrorReport(newsletter, state) : { seen: state.seen, unsubscribed: state.unsubscribed }),
	};
	await Newsletter.updateOne(
		{ accountId: newsletter.accountId, _id: newsletter._id },
		{ $set: { "beehiivSync.last": last }, $unset: { "beehiivSync.runningSince": 1 } }
	);
	return last;
}

// One step of a newsletter's run. Read again each step: a newsletter cut over, moved back or unlinked meanwhile
// stops the run it was on, and so does a newer run of the same newsletter.
export async function runBeehiivSyncStep(job, { budgetMs = STEP_BUDGET_MS, now = () => Date.now() } = {}) {
	if (!isSyncConfigured()) return { done: false, reason: "off" };
	await connectDb();
	const [newsletter] = await Newsletter.find({ _id: job.newsletterId }).select(NEWSLETTER_FIELDS).setOptions({ crossAccount: true }).lean();
	if (getSyncMode(newsletter) !== job.mode) return { done: false, reason: "not-due" };
	const state = { ...job, byStatus: { ...job.byStatus } };
	const isMirror = state.mode === "mirror";
	const runningSince = newsletter.beehiivSync?.runningSince;
	if (isMirror && (!state.startedAt || !newsletter.beehiivSync?.importId)) return { done: false, reason: "not-started" };
	if (state.startedAt && runningSince && new Date(runningSince).getTime() !== Date.parse(state.startedAt)) return { done: false, reason: "superseded" };
	const account = isMirror ? await Account.findById(newsletter.accountId).select({ contactFields: 1 }).lean() : null;
	if (isMirror && !account) return { done: false, reason: "not-due" };
	const deadline = now() + budgetMs;
	const counts = () => ({
		newsletterId: state.newsletterId,
		pages: state.pages,
		...(isMirror ? { mode: "mirror", created: state.created, revived: state.revived, leftOut: state.leftOut } : { unsubscribed: state.unsubscribed }),
	});
	for (;;) {
		const json = await fetchPage(newsletter.beehiivPublicationId, state.cursor, state.mode);
		state.cursor = isMirror ? await copyPage({ newsletter, account, json, state }) : await copyUnsubscribes(newsletter, json, state, now());
		state.pages += 1;
		if (!state.cursor) break;
		if (now() >= deadline) {
			await publishStep(state);
			return { done: false, ...counts() };
		}
	}
	const last = await finishRun(newsletter, state, now());
	if (!isMirror) return { done: true, newsletterId: state.newsletterId, pages: state.pages, seen: state.seen, unsubscribed: state.unsubscribed };
	// Counts only: the addresses stay on the newsletter.
	const { onlyOnOmbak, beehiiv, ombak, ...numbers } = last;
	return { done: true, newsletterId: state.newsletterId, ...numbers, onlyOnOmbak: onlyOnOmbak.length };
}

// The newsletter's copy as its owner reads it (get_beehiiv_sync).
export function toSyncReport(newsletter) {
	const sync = newsletter?.beehiivSync ?? {};
	return {
		linked: Boolean(newsletter?.beehiivPublicationId),
		configured: isSyncConfigured(),
		due: getSyncMode(newsletter),
		runningSince: sync.runningSince ? new Date(sync.runningSince).toISOString() : null,
		last: sync.last ? JSON.parse(JSON.stringify(sync.last)) : null,
	};
}
