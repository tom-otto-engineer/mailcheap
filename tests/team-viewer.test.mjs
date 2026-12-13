import assert from "node:assert/strict";
import test from "node:test";
import { canRunAction, hasRole, roleWithArticle } from "../lib/team-rules.js";

test("a viewer runs only the read-only actions a member could", () => {
	assert.equal(canRunAction("viewer", { role: "member", readOnly: true }), true);
	assert.equal(canRunAction("viewer", { role: "member", readOnly: false }), false);
	assert.equal(canRunAction("viewer", { role: "admin", readOnly: true }), false);
	assert.equal(canRunAction("viewer", { role: "owner", readOnly: true }), false);
});

test("members and admins keep what they had", () => {
	assert.equal(canRunAction("member", { role: "member", readOnly: false }), true);
	assert.equal(canRunAction("member", { role: "admin", readOnly: true }), false);
	assert.equal(canRunAction("admin", { role: "admin", readOnly: false }), true);
	assert.equal(hasRole("viewer", "member"), false);
	assert.equal(hasRole("member", "viewer"), true);
});

test("roles with their article", () => {
	assert.equal(roleWithArticle("admin"), "an admin");
	assert.equal(roleWithArticle("member"), "a member");
	assert.equal(roleWithArticle("viewer"), "a viewer");
});
