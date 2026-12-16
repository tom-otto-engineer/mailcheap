// The subpath, not the package: its index also loads its WebSocket helper and the ws package with it.
import { attachDatabasePool } from "@vercel/functions/db-connections";
import mongoose from "mongoose";

const cached = globalThis.__mailcheapMongoose ?? { connection: null, promise: null };
globalThis.__mailcheapMongoose = cached;

// Cloudflare Workers can't use a socket in a request other than the one that opened it, so a connection shared
// between requests hangs. There each request opens its own connection, with the models bound to it.
const onWorkers = typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";
const requestConnections = new WeakMap();
const openConnections = new Set();
const STALE_AFTER_MS = 60_000;

function requestKey() {
	if (!onWorkers) return null;
	return globalThis[Symbol.for("__cloudflare-context__")]?.ctx ?? null;
}

function closeStaleConnections(now) {
	for (const entry of openConnections) {
		if (now - entry.openedAt < STALE_AFTER_MS) continue;
		openConnections.delete(entry);
		entry.connection.close(true).catch(() => {});
	}
}

function registerModels(connection) {
	for (const [name, model] of Object.entries(mongoose.models)) {
		if (!connection.models[name]) connection.model(name, model.schema, model.collection.collectionName);
	}
}

// The connection of the request being served on Workers, opened on first use; null elsewhere.
export function requestConnection() {
	const key = requestKey();
	if (!key) return null;
	let entry = requestConnections.get(key);
	if (!entry) {
		if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
		const now = Date.now();
		closeStaleConnections(now);
		const connection = mongoose.createConnection(process.env.MONGODB_URI, {
			maxPoolSize: 5,
			maxIdleTimeMS: 5000,
			serverSelectionTimeoutMS: 5000,
			serverMonitoringMode: "poll",
		});
		registerModels(connection);
		const ready = connection.asPromise();
		ready.catch(() => requestConnections.delete(key));
		entry = { connection, ready, openedAt: now };
		requestConnections.set(key, entry);
		openConnections.add(entry);
	}
	return entry.connection;
}

// The connection to query through: the request's own on Workers, Mongoose's default one elsewhere.
export function getConnection() {
	return requestConnection() ?? mongoose.connection;
}

// A model that queries through the request's connection on Workers, and is the model itself elsewhere.
export function requestModel(model) {
	if (!onWorkers) return model;
	const current = () => {
		const connection = requestConnection();
		if (!connection) return model;
		return connection.models[model.modelName] ?? connection.model(model.modelName, model.schema, model.collection.collectionName);
	};
	return new Proxy(model, {
		get: (_, property) => Reflect.get(current(), property),
		set: (_, property, value) => Reflect.set(current(), property, value),
		has: (_, property) => Reflect.has(current(), property),
		apply: (_, thisArg, args) => Reflect.apply(current(), thisArg, args),
		construct: (_, args) => Reflect.construct(current(), args),
	});
}

export async function connectDb() {
	const connection = requestConnection();
	if (connection) {
		await requestConnections.get(requestKey()).ready;
		return connection;
	}
	if (cached.connection) return cached.connection;
	if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");

	// Each Vercel instance has a pool of its own, and a suspended instance keeps its sockets open: idle connections
	// close after 5 seconds, and attachDatabasePool keeps the instance awake that long after its last query. It does
	// nothing off Vercel.
	cached.promise ??= mongoose
		.connect(process.env.MONGODB_URI, {
			maxPoolSize: 10,
			maxIdleTimeMS: 5000,
			serverSelectionTimeoutMS: 5000,
		})
		.then((connected) => {
			attachDatabasePool(connected.connection.getClient());
			return connected;
		})
		.catch((error) => {
			cached.promise = null;
			throw error;
		});
	cached.connection = await cached.promise;
	return cached.connection;
}
