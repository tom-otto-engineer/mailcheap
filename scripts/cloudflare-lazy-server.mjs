// The build command in wrangler.jsonc: runs before every wrangler deploy or dev, after `opennextjs-cloudflare build`.
// Cloudflare stops a Worker whose startup takes over 1 s of CPU (error 10021), and parsing the whole Next.js server at
// startup came close to it. wrangler.jsonc uploads the server as its own module, which .open-next/worker.js already
// loads with import() on the first request that reaches it, so startup only parses the proxy and OpenNext's glue.
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isReady, readyServerModule } from "../lib/cloudflare/lazy-server.js";

const SERVER_DIR = path.resolve(".open-next/server-functions/default");
const HANDLER = path.join(SERVER_DIR, "handler.mjs");

let code;
try {
	code = await readFile(HANDLER, "utf8");
} catch (error) {
	if (error.code !== "ENOENT") throw error;
	console.error(`${HANDLER} is missing: run \`opennextjs-cloudflare build\` first.`);
	process.exit(1);
}
if (!isReady(code)) {
	const { code: ready, rewritten, builtins } = await readyServerModule(code, SERVER_DIR);
	await writeFile(HANDLER, ready);
	console.log(
		`cloudflare-lazy-server: ${rewritten} import paths made relative, ${builtins.length} built-ins for require(), ${(ready.length / 1e6).toFixed(1)} MB`,
	);
}
