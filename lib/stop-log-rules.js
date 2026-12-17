// The log of contacts a newsletter stopped emailing (app/(app)/contacts/stopped): one list per way they left, newest
// first, and the account's never-email list. suppressed is account-wide, so a team member, who works on one
// newsletter, doesn't get it.
export const STOP_LOGS = [
	{ value: "unsubscribed", label: "Unsubscribed" },
	{ value: "bounced", label: "Bounced" },
	{ value: "complained", label: "Marked as spam" },
	{ value: "suppressed", label: "Never emailed", isAccountWide: true },
];

export const STOP_LOG_PAGE_SIZE = 50;

// The list ?log= names, or the first, among those the viewer can open.
export function readStopLog(value, { canSeeAccount = true } = {}) {
	const logs = STOP_LOGS.filter((log) => canSeeAccount || !log.isAccountWide);
	return logs.find((log) => log.value === value)?.value ?? logs[0].value;
}

// What made the change (Contact.statusChanges via, lib/status-changes.js), in a few words.
const HOW = {
	link: "Unsubscribe link",
	"mail-app": "Mail app's unsubscribe button",
	provider: "Their email provider",
	beehiiv: "On beehiiv",
	bounce: "Bounced",
	complaint: "Marked an email as spam",
	dashboard: "By you",
	api: "Through the API",
	mcp: "By an AI assistant",
	hygiene: "List hygiene",
	undeliverable: "Can't receive email",
	import: "From an import",
};

export function describeStopVia(via) {
	return HOW[via] ?? null;
}

// The contact's last change into the status it has now, from its oldest-first changes, or null when none was recorded
// (an import before changes were kept).
export function lastChangeTo(statusChanges, status) {
	const changes = statusChanges ?? [];
	for (let index = changes.length - 1; index >= 0; index--) {
		if (changes[index]?.to === status) return changes[index];
	}
	return null;
}

const SUPPRESSION_REASONS = { bounce: "Bounced", complaint: "Marked as spam", manual: "Added by you", provider: "Refused by the provider" };

export function describeSuppressionReason(reason) {
	return SUPPRESSION_REASONS[reason] ?? reason;
}
