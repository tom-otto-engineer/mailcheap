import { isCloud } from "./config.js";

export const HOLD_PAUSE_CODE = "newsletter_held";
export const HELD_CAMPAIGN_REASON = "this newsletter's sending is on hold";

// On Ombak Cloud an account is one customer, and a spam signal blocks all of it (lib/account-blocks.js). A self-hosted
// server's account is its owner's own newsletters, each with its own list: a signal from one holds that newsletter's
// sends and leaves the others going. Only the provider stopping the account itself still blocks all of it there.
export function holdsNewsletters(env = process.env) {
	return !isCloud(env);
}

export function isHeld(newsletter) {
	return Boolean(newsletter?.sendingHold?.at);
}

export function getHoldMessage(newsletter) {
	const reason = newsletter?.sendingHold?.reason;
	return `This newsletter's sending is on hold${reason ? `: ${reason}` : ""}. Check where its contacts came from, then release the hold (release_newsletter_hold) and resume its sends.`;
}

// The later of the two: an admin's unblock of the account and the release of the newsletter's last hold each settle
// the emails sent before them, so the rates that set off the next one count only what went out since.
export function getSettledAt(account, newsletter) {
	const times = [account?.unblockedAt, newsletter?.sendingHoldReleasedAt].filter(Boolean).map((at) => new Date(at));
	if (times.length === 0) return null;
	return new Date(Math.max(...times.map((at) => at.getTime())));
}
