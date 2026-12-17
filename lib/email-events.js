import "server-only";
import mongoose from "mongoose";
import { checkAccountHealth } from "@/lib/account-health";
import { isBlocked } from "@/lib/account-state";
import { sendAlert } from "@/lib/alerts";
import { withEngagement } from "@/lib/cleanup";
import { SOFT_BOUNCES } from "@/lib/config";
import { connectDb } from "@/lib/db";
import { getEventPlan, getTrackingPlan, withRefusal } from "@/lib/email-event-rules";
import { suppressGlobally } from "@/lib/global-suppressions";
import { backOffSender } from "@/lib/send-backoff";
import { getLinkKey, isSystemLink, normalizeLink } from "@/lib/link-stats";
import { stopSending } from "@/lib/newsletter-holds";
import { CAMPAIGN_MESSAGE_KINDS, getCampaignStatsPath } from "@/lib/sending-rules";
import { mailboxProvider } from "@/lib/providers";
import { moveContacts } from "@/lib/status-changes";
import { isBurstClick, isLikelyScanner } from "@/lib/tracking";
import Account from "@/models/Account";
import Campaign from "@/models/Campaign";
import CampaignLink from "@/models/CampaignLink";
import Contact from "@/models/Contact";
import Event from "@/models/Event";
import Message from "@/models/Message";
import Suppression from "@/models/Suppression";

const DAY_MS = 24 * 60 * 60 * 1000;
const SUBSCRIBED_STATUSES = ["active", "dormant"];
const SPAM_TRAP_REASON = "An email reached a spam trap, an address found only on bought, scraped or old lists";

// Every email carries its account in a tag or unique arg, so an event only ever looks inside that account.
// The message id covers events that arrive before providerMessageId is saved.
async function findMessage({ accountId, providerMessageId, messageId }) {
	if (!accountId) return null;
	if (providerMessageId) {
		const message = await Message.findOne({ accountId, providerMessageId }).lean();
		if (message) return message;
	}
	if (!messageId) return null;

	const message = await Message.findOne({ accountId, _id: messageId }).lean();
	if (!message) return null;
	if (message.providerMessageId && providerMessageId && message.providerMessageId !== providerMessageId) return null;
	if (!message.providerMessageId && providerMessageId) {
		await Message.updateOne({ accountId, _id: message._id, providerMessageId: null }, { $set: { providerMessageId } });
	}
	return message;
}

// Each counter moves only on the first transition, so redelivered events are harmless.
async function applyMessageUpdates(message, plan) {
	const { accountId } = message;
	const campaignInc = {};
	const contactInc = {};
	const statsPath = getCampaignStatsPath(message.kind);

	for (const { field, stat, contactStat } of plan.firsts) {
		const { matchedCount } = await Message.updateOne(
			{ accountId, _id: message._id, [field]: null },
			{ $set: { [field]: plan.occurredAt } }
		);
		if (!matchedCount) continue;
		if (stat) campaignInc[`${statsPath}.${stat}`] = 1;
		if (contactStat) contactInc[`stats.${contactStat}`] = 1;
	}

	if (plan.status) {
		const { matchedCount } = await Message.updateOne(
			{ accountId, _id: message._id, status: { $in: plan.status.from } },
			{ $set: { status: plan.status.to } }
		);
		if (matchedCount && plan.status.stat) campaignInc[`${statsPath}.${plan.status.stat}`] = 1;
	}

	if (plan.error) {
		await Message.updateOne({ accountId, _id: message._id }, { $set: { error: plan.error.slice(0, 500) } });
	}

	const updates = [];
	if (CAMPAIGN_MESSAGE_KINDS.includes(message.kind) && message.campaignId && Object.keys(campaignInc).length > 0) {
		updates.push(Campaign.updateOne({ accountId, _id: message.campaignId }, { $inc: campaignInc }));
	}
	if (message.contactId && (plan.engagement || Object.keys(contactInc).length > 0)) {
		const update = {
			...(plan.engagement && { $max: plan.engagement }),
			...(Object.keys(contactInc).length > 0 && { $inc: contactInc }),
		};
		updates.push(
			Contact.updateOne(
				{ accountId, _id: message.contactId },
				plan.engagement ? withEngagement(update, plan.occurredAt) : update
			)
		);
	}
	await Promise.all(updates);
}

// The address is never emailed again by this account, from any of its newsletters.
async function suppress({ accountId, emails, reason, detail, contactStatus, contactStatusFrom }) {
	if (emails.length === 0) return;
	await Promise.all(
		emails.map((email) =>
			Suppression.updateOne(
				{ accountId, email },
				// A complaint outranks an earlier bounce or manual suppression.
				reason === "complaint"
					? { $set: { reason, detail } }
					: { $setOnInsert: { reason, detail } },
				{ upsert: true }
			)
		)
	);
	if (!contactStatus) return;
	await moveContacts({ accountId, email: { $in: emails } }, { from: contactStatusFrom, to: contactStatus, via: reason });
}

// An issue that soft bounced over its reader's mailbox, once per email: SOFT_BOUNCES.limit of them in a row, the first
// at least SOFT_BOUNCES.minDays before the last, and the address is suppressed like a hard bounce. Nothing else moves:
// the email isn't a bounce in its campaign's rates, which count hard ones. True when it gave the address up.
export async function countSoftBounce(message, occurredAt) {
	if (message.kind !== "campaign" || !message.contactId) return false;
	const { accountId } = message;
	const { matchedCount } = await Message.updateOne({ accountId, _id: message._id, softBouncedAt: null }, { $set: { softBouncedAt: occurredAt } });
	if (!matchedCount) return false;
	const contact = await Contact.findOneAndUpdate(
		{ accountId, _id: message.contactId, "softBounces.count": { $gte: 1 } },
		{ $inc: { "softBounces.count": 1 } },
		{ returnDocument: "after", projection: { softBounces: 1 } }
	).lean();
	if (!contact) {
		await Contact.updateOne({ accountId, _id: message.contactId }, { $set: { softBounces: { count: 1, since: occurredAt } } });
		return false;
	}
	const { count, since } = contact.softBounces;
	const days = Math.floor((new Date(occurredAt).getTime() - new Date(since).getTime()) / DAY_MS);
	if (count < SOFT_BOUNCES.limit || days < SOFT_BOUNCES.minDays) return false;
	await suppress({
		accountId,
		emails: [message.email],
		reason: "bounce",
		detail: `soft bounces: ${count} issues in a row over ${days} days`,
		contactStatus: "bounced",
		contactStatusFrom: ["active", "dormant"],
	});
	return true;
}

// A delivered issue ends its reader's run of soft bounces.
async function clearSoftBounces(message) {
	if (message.kind !== "campaign" || !message.contactId) return;
	await Contact.updateOne({ accountId: message.accountId, _id: message.contactId, "softBounces.count": { $gte: 1 } }, { $unset: { softBounces: 1 } });
}

// The provider suppresses the address for the whole tenant, so every newsletter of the account loses it.
async function unsubscribe({ accountId, email, message }) {
	if (!email) return;
	const at = new Date();
	const moved = await moveContacts(
		{ accountId, email },
		{ from: SUBSCRIBED_STATUSES, to: "unsubscribed", via: "provider", at, update: { $set: { unsubscribedAt: at } } }
	);
	if (moved > 0 && message?.kind === "campaign" && message.campaignId) {
		// Once per email, like an unsubscribe link's (app/api/unsubscribe).
		const { modifiedCount } = await Message.updateOne(
			{ accountId, _id: message._id },
			{ $min: { unsubscribedAt: at } },
			{ timestamps: false }
		);
		if (modifiedCount) await Campaign.updateOne({ accountId, _id: message.campaignId }, { $inc: { "stats.unsubscribed": 1 } });
	}
}

// The message a tracking link names, whatever its account, with that account's status: one query, both by _id.
// Null when either is gone.
export async function findTrackedMessage(messageId) {
	await connectDb();
	const [message] = await Message.aggregate([
		{ $match: { _id: new mongoose.Types.ObjectId(String(messageId)) } },
		{ $project: { accountId: 1, kind: 1, campaignId: 1, contactId: 1, sentAt: 1 } },
		{
			$lookup: {
				from: Account.collection.collectionName,
				localField: "accountId",
				foreignField: "_id",
				pipeline: [{ $project: { status: 1 } }],
				as: "account",
			},
		},
		{ $unwind: "$account" },
	]).option({ crossAccount: true });
	return message ?? null;
}

// Ombak's own open pixel and click links update messages the way provider events do. A blocked account's
// opens and clicks don't count. country: the clicking browser's, for a contact without one; opens come through the
// inboxes' image proxies, so they never give one.
// isPrefetch: a link fetched ahead of any click (lib/tracking.js), which only its raw count has.
export async function recordEngagement({ message, type, userAgent, url, country = null, isPrefetch = false }) {
	if (!message || isBlocked(message.account)) return;
	if (type === "Click") {
		// The raw count never costs a reader's click its own.
		await recordRawClick(message, url).catch((error) => console.error("[tracking] Raw click not counted:", error));
		if (isPrefetch || isLikelyScanner({ userAgent, sentAt: message.sentAt })) return;
		if (await isScannerBurst(message, url)) return;
	}
	await applyMessageUpdates(message, getTrackingPlan(type, new Date(), { userAgent }));
	if (type !== "Click") return;
	if (url) await recordLinkClick(message, url);
	if (country && message.contactId) {
		await Contact.updateOne({ accountId: message.accountId, _id: message.contactId, country: null }, { $set: { country } });
	}
}

// Whether this click follows the email's last one, on another link, too fast for a person (lib/tracking.js). The
// message keeps its last click's time and link, counted or not, so a scanner's whole run counts as its first link.
async function isScannerBurst(message, href) {
	const url = href ? normalizeLink(href) : null;
	if (!url) return false;
	const key = getLinkKey(url);
	const now = new Date();
	const before = await Message.findOneAndUpdate(
		{ accountId: message.accountId, _id: message._id },
		{ $set: { lastClick: { at: now, key } } },
		{ projection: { lastClick: 1 } }
	).lean();
	return isBurstClick({ previousAt: before?.lastClick?.at, previousKey: before?.lastClick?.key, key, now: now.getTime() });
}

// Every visit to one of the issue's links, scanners' included, counted like recordLinkClick counts the readers' own.
async function recordRawClick(message, href) {
	if (message.kind !== "campaign" || !message.campaignId) return;
	const url = href ? normalizeLink(href) : null;
	if (!url || isSystemLink(url)) return;
	const { accountId, campaignId } = message;
	const key = getLinkKey(url);
	const before = await Message.findOneAndUpdate(
		{ accountId, _id: message._id, rawClickedLinks: { $ne: key } },
		{ $push: { rawClickedLinks: key } },
		{ projection: { rawClickedLinks: 1 } }
	).lean();
	await Promise.all([
		CampaignLink.updateOne(
			{ accountId, campaignId, key },
			{ $inc: { rawClicks: 1, rawClickers: before ? 1 : 0 }, $setOnInsert: { url } },
			{ upsert: true }
		),
		before && !before.rawClickedLinks?.length
			? Campaign.updateOne({ accountId, _id: campaignId }, { $inc: { "links.rawClickers": 1 } })
			: null,
	]);
}

// The issue's clicks per link: every click, and its reader once per link and once per issue. The message keeps the links
// its reader clicked, and the first time one is added says whether the click is the reader's first on it.
async function recordLinkClick(message, href) {
	if (message.kind !== "campaign" || !message.campaignId) return;
	const url = normalizeLink(href);
	if (!url || isSystemLink(url)) return;
	const { accountId, campaignId } = message;
	const key = getLinkKey(url);
	const before = await Message.findOneAndUpdate(
		{ accountId, _id: message._id, clickedLinks: { $ne: key } },
		{ $push: { clickedLinks: key } },
		{ projection: { clickedLinks: 1 } }
	).lean();
	await Promise.all([
		CampaignLink.updateOne(
			{ accountId, campaignId, key },
			{ $inc: { clicks: 1, clickers: before ? 1 : 0 }, $setOnInsert: { url } },
			{ upsert: true }
		),
		before && !before.clickedLinks?.length
			? Campaign.updateOne({ accountId, _id: campaignId }, { $inc: { "links.clickers": 1 } })
			: null,
	]);
}

async function recordEvent({ accountId, plan, message }) {
	try {
		await Event.create({
			accountId,
			type: plan.type,
			providerMessageId: plan.providerMessageId,
			...(plan.providerEventId && { providerEventId: plan.providerEventId }),
			messageId: message?._id,
			campaignId: message?.campaignId,
			email: plan.email ?? message?.email,
			occurredAt: plan.occurredAt,
			data: plan.data,
		});
	} catch (error) {
		// The same event delivered twice keeps its first record.
		if (error?.code !== 11000) throw error;
	}
}

// One normalized event (lib/email-event-rules.js), only ever inside the account it names. Without a known
// message, it only shows in the logs, unless isAccountTrusted: the provider named the account itself
// (its tenant), so its suppressions and unsubscribes still apply there.
export async function handleEmailEvent(event, { isAccountTrusted = false } = {}) {
	const plan = getEventPlan(event);
	if (!plan) return { handled: false };

	await connectDb();
	const message = await findMessage(plan);
	// An ObjectId either way: the account check aggregates, and aggregation stages don't cast strings.
	const accountId = message?.accountId ?? (isAccountTrusted && plan.accountId ? new mongoose.Types.ObjectId(String(plan.accountId)) : null);
	if (!accountId) {
		if (plan.suppression || plan.unsubscribe) {
			console.warn(`[email-events] ${plan.type} for an unknown message (${plan.providerMessageId ?? "no id"})`);
		}
		return { handled: true, messageId: null };
	}

	if (message) await applyMessageUpdates(message, withRefusal(plan, message.email));
	if (plan.suppression) await suppress({ accountId, ...plan.suppression });
	if (message && plan.isMailboxSoftBounce) await countSoftBounce(message, plan.occurredAt);
	if (message && plan.isDelivery) await clearSoftBounces(message);
	// Every account skips these, so only the address of an email Ombak sent: an account's events never list another.
	if (message && plan.globalSuppression) {
		const { emails, ...listing } = plan.globalSuppression;
		await suppressGlobally({ ...listing, emails: emails.filter((email) => email === message.email), at: plan.occurredAt });
	}
	if (plan.unsubscribe) await unsubscribe({ accountId, email: plan.email, message });
	// The trap's address and the server's words go to the admins only.
	if (plan.isSpamTrap) {
		const detail = `${plan.email ?? message?.email ?? "An address"} bounced: ${plan.error}`.slice(0, 300);
		await stopSending({ accountId, newsletterId: message?.newsletterId, reason: SPAM_TRAP_REASON, by: "trap", detail });
	}
	// Complaints are few, so each one is counted at once instead of waiting for the next check.
	if (plan.suppression) await checkAccountHealth(accountId, { isUrgent: plan.suppression.reason === "complaint" });
	if (plan.suppression?.reason === "complaint") {
		await sendAlert({
			accountId,
			key: "complaints",
			title: "Spam complaint",
			detail: `${plan.suppression.emails.join(", ")} marked an email as spam. Contacts are suppressed.`,
			path: message?.campaignId ? `/campaigns/${message.campaignId}` : "",
		});
	}
	if (plan.isRecorded) await recordEvent({ accountId, plan, message });
	// Only an email to a Gmail address: any other mail server can answer with Gmail's words, to stall a newsletter.
	if (message && plan.rateLimit && mailboxProvider(message.email) === "gmail") {
		await backOffSender({ accountId, newsletterId: message.newsletterId, reason: plan.rateLimit });
	}
	return { handled: true, messageId: message ? String(message._id) : null };
}
