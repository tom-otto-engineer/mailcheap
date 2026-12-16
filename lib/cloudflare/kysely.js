// The Cloudflare build's stand-in for kysely and @better-auth/kysely-adapter (next.config.mjs). Better Auth loads them
// for SQL databases and their migrations; Ombak gives it the MongoDB adapter (lib/auth.js), so they never run, and
// leaving them out takes about 1.4 MB of code off the Worker, whose startup has to stay under Cloudflare's CPU limit.
const UNAVAILABLE = "SQL databases aren't part of the Cloudflare build: Better Auth runs on MongoDB here";

function unavailable() {
	throw new Error(UNAVAILABLE);
}

// What Better Auth asks of every database at start-up (better-auth/dist/context/init.mjs): the SQL type of a Kysely
// database, which MongoDB's adapter never is.
export function getKyselyDatabaseType() {
	return null;
}

export const createKyselyAdapter = unavailable;
export const kyselyAdapter = unavailable;
export const getMssqlSchema = unavailable;
export const getPostgresSchema = unavailable;
export const toIntrospectedTables = unavailable;
export const toPhysicalSchema = unavailable;
export const sql = unavailable;
