// A newsletter's team (models/TeamMember.js): people its account's owner invites to work on it. Each has a role on that
// newsletter alone; the account's owner can do everything, on every newsletter of the account.
export const TEAM_ROLES = ["admin", "member", "viewer"];
export const OWNER_ROLE = "owner";
const ROLE_RANKS = { viewer: 1, member: 2, admin: 3, [OWNER_ROLE]: 4 };
// Invited and joined alike, so an owner can't email more people than that from one newsletter.
export const MAX_TEAM_MEMBERS = 5;
export const INVITATION_DAYS = 7;
export const MAX_MEMBER_NAME_LENGTH = 60;
export const JOIN_PATH = "/join";

export const ROLE_LABELS = { [OWNER_ROLE]: "Owner", admin: "Admin", member: "Member", viewer: "Viewer" };
export const ROLE_DESCRIPTIONS = {
	admin: "Everything on this newsletter: writing, sending, contacts and settings. Not billing, domains or API keys.",
	member: "Writes and edits drafts, sends tests to the team, and adds, imports and edits contacts. Doesn't send, change settings, export or delete.",
	viewer: "Sees the overview, campaigns and their reports, contacts and segments. Changes nothing and doesn't export.",
};

// "an admin", "a member", "a viewer"
export function roleWithArticle(role) {
	return role === "admin" ? "an admin" : `a ${role === "viewer" ? "viewer" : "member"}`;
}

// Whether a role can do what needs another: a member can do what a viewer can, an admin what a member can, the owner
// what anyone can.
export function hasRole(role, needed) {
	return (ROLE_RANKS[role] ?? 0) >= (ROLE_RANKS[needed] ?? Number.POSITIVE_INFINITY);
}

// Whether a team role can run an action (lib/actions/define-action.js): its role allows it, and a viewer only reads,
// so runs the read-only actions a member could.
export function canRunAction(role, action) {
	if (role === "viewer") return Boolean(action.readOnly) && hasRole("member", action.role);
	return hasRole(role, action.role);
}

export function getJoinPath(token) {
	return `${JOIN_PATH}/${token}`;
}

// The invitation's token in a /join path, as sign-in gets it in next; null for any other path.
export function readJoinToken(path) {
	return /^\/join\/([A-Za-z0-9_-]{43})$/.exec(String(path ?? ""))?.[1] ?? null;
}

// joined: they accepted. expired: the link's week is over, until the owner sends it again. invited: waiting for them.
export function getMemberStatus(member, now = new Date()) {
	if (member.joinedAt) return "joined";
	return member.expiresAt && new Date(member.expiresAt).getTime() <= now.getTime() ? "expired" : "invited";
}

export function getInvitationExpiry(now = new Date()) {
	return new Date(now.getTime() + INVITATION_DAYS * 24 * 60 * 60 * 1000);
}
