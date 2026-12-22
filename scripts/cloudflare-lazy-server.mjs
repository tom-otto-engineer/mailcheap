// The build command in wrangler.jsonc: runs before every wrangler deploy or dev, after `opennextjs-cloudflare build`.
// Cloudflare stops a Worker whose startup takes over 1 s of CPU (error 10021), and parsing the whole Next.js server at
// startup came close to it. wrangler.jsonc uploads the server as its own module, which .open-next/worker.js already
// loads with import() on the first request that reaches it, so startup only parses the proxy and OpenNext's glue.
// OpenNext's worker.js also gets an entry in front of it that answers opens and clicks without the server.
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { WORKER_ENTRY, isReady, readyServerModule } from "../lib/cloudflare/lazy-server.js";

const OPEN_NEXT_DIR = path.resolve(".open-next");
const SERVER_DIR = path.join(OPEN_NEXT_DIR, "server-functions/default");
const HANDLER = path.join(SERVER_DIR, "handler.mjs");
const WORKER = path.join(OPEN_NEXT_DIR, "worker.js");

async function read(file) {
	try {
		return await readFile(file, "utf8");
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
		console.error(`${file} is missing: run \`opennextjs-cloudflare build\` first.`);
		process.exit(1);
	}
}

const code = await read(HANDLER);
if (!isReady(code)) {
	const { code: ready, rewritten, builtins } = await readyServerModule(code, SERVER_DIR);
	await writeFile(HANDLER, ready);
	console.log(
		`cloudflare-lazy-server: ${rewritten} import paths made relative, ${builtins.length} built-ins for require(), ${(ready.length / 1e6).toFixed(1)} MB`,
	);
}

if (!isReady(await read(WORKER))) {
	await rename(WORKER, path.join(OPEN_NEXT_DIR, "worker-opennext.js"));
	await writeFile(WORKER, WORKER_ENTRY);
	console.log("cloudflare-lazy-server: opens and clicks answered before the server");
}
