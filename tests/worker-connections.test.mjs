import assert from "node:assert/strict";
import { test } from "node:test";

// Run as if on Cloudflare Workers, where each request gets a connection of its own (lib/db.js).
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Cloudflare-Workers" }, configurable: true });
process.env.MONGODB_URI ||= "mongodb://127.0.0.1:1/mailcheap-test";

const contextSymbol = Symbol.for("__cloudflare-context__");
const { default: mongoose } = await import("mongoose");
const { getConnection, requestConnection, requestModel } = await import("../lib/db.js");

const schema = new mongoose.Schema({ name: String });
const Thing = requestModel(mongoose.models.WorkerThing || mongoose.model("WorkerThing", schema));

function inRequest(fn, ctx = {}) {
	globalThis[contextSymbol] = { ctx };
	try {
		return fn();
	} finally {
		delete globalThis[contextSymbol];
	}
}

test("outside a request, models and the connection are Mongoose's defaults", () => {
	assert.equal(requestConnection(), null);
	assert.equal(getConnection(), mongoose.connection);
	assert.equal(Thing.db, mongoose.connection);
});

test("each request gets its own connection, with the models bound to it", async () => {
	const ctx = {};
	const first = inRequest(() => ({ connection: getConnection(), again: getConnection(), db: Thing.db, doc: new Thing({ name: "a" }) }), ctx);
	const docIsThing = inRequest(() => first.doc instanceof Thing, ctx);
	const second = inRequest(() => ({ connection: getConnection(), db: Thing.db }));
	try {
		assert.notEqual(first.connection, mongoose.connection);
		assert.equal(first.again, first.connection);
		assert.equal(first.db, first.connection);
		assert.notEqual(second.connection, first.connection);
		assert.equal(second.db, second.connection);
		assert.ok(docIsThing);
		assert.equal(first.doc.name, "a");
		assert.equal(first.doc.constructor.db, first.connection);
	} finally {
		await Promise.all([first.connection, second.connection].map((connection) => connection.close(true).catch(() => {})));
	}
});
