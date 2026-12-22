// Readies OpenNext's server bundle (server-functions/default/handler.mjs) to be uploaded as its own module, which
// wrangler neither resolves nor minifies (scripts/cloudflare-lazy-server.mjs, wrangler.jsonc):
// - the absolute build-machine paths esbuild wrote for @vercel/og's wasm and font become paths relative to the module,
//   which is how the Workers runtime resolves imports between uploaded modules, without their "?module" suffix;
// - it gets the require() wrangler's bundle had: Node.js built-ins imported up front (the module has no require of its
//   own), anything else throwing as wrangler's did;
// - it's minified, keeping function names as wrangler's own minify does.
import { builtinModules } from "node:module";
import { transform } from "esbuild";

// wrangler dev runs the build command again on the same build.
export const READY_MARKER = "/*! readied by scripts/cloudflare-lazy-server.mjs */";

const IMPORT_PATTERN = /(\bfrom\s*|\bimport\(\s*)"([^"]+)"/g;
const BUILTINS = new Set(builtinModules.map((name) => name.replace(/^node:/, "")));

// The Worker's entry: OpenNext's (moved to worker-opennext.js), with opens and clicks answered first
// (lib/cloudflare/fast-tracking.js) and handed to the app in the background, which records them.
export const WORKER_ENTRY = `${READY_MARKER}
import openNext from "./worker-opennext.js";
import { getFastTrackingResponse } from "../lib/cloudflare/fast-tracking.js";
export * from "./worker-opennext.js";

function fastTrackingResponse(request, env) {
	try {
		for (const [name, value] of Object.entries(env)) {
			if (typeof value === "string" && process.env[name] === undefined) process.env[name] = value;
		}
		return getFastTrackingResponse(request);
	} catch (error) {
		console.error("[tracking] Fast path skipped:", error);
		return null;
	}
}

export default {
	...openNext,
	async fetch(request, env, ctx) {
		const response = fastTrackingResponse(request, env);
		if (!response) return openNext.fetch(request, env, ctx);
		// Started on the next turn: loading the server on a new isolate holds the thread, and would hold the answer.
		ctx.waitUntil(
			new Promise((resolve) => setTimeout(resolve, 0))
				.then(() => openNext.fetch(request, env, ctx))
				.then((recorded) => recorded.body?.cancel())
				.catch((error) => console.error("[tracking] Not recorded:", error))
		);
		return response;
	},
};
`;

export function isReady(code) {
	return code.slice(0, 1000).includes(READY_MARKER);
}

export async function readyServerModule(code, serverDir) {
	const absolutePrefix = `${serverDir.replaceAll("\\", "/").replace(/\/$/, "")}/`;
	let rewritten = 0;
	code = code.replace(IMPORT_PATTERN, (match, keyword, specifier) => {
		if (!specifier.startsWith(absolutePrefix)) return match;
		rewritten += 1;
		return `${keyword}"./${specifier.slice(absolutePrefix.length).replace(/\?module$/, "")}"`;
	});
	const absolute = [...code.matchAll(IMPORT_PATTERN)].map(([, , specifier]) => specifier).filter((specifier) => specifier.startsWith("/"));
	if (absolute.length > 0) throw new Error(`The server bundle still imports absolute paths: ${absolute.join(", ")}`);

	const required = new Set();
	for (const [, specifier] of code.matchAll(/\brequire\("([^"]+)"\)/g)) {
		const name = specifier.replace(/^node:/, "");
		if (BUILTINS.has(name)) required.add(name);
	}
	const builtins = [...required].sort();
	const prelude = [
		READY_MARKER,
		...builtins.map((name, index) => `import __builtin${index} from "node:${name}";`),
		`const __builtins = { ${builtins.map((name, index) => `${JSON.stringify(name)}: __builtin${index}`).join(", ")} };`,
		"function require(id) {",
		'\tconst builtin = __builtins[String(id).replace(/^node:/, "")];',
		"\tif (builtin) return builtin;",
		"\tthrow new Error(`Dynamic require of \"${id}\" is not supported`);",
		"}",
	].join("\n");

	const result = await transform(`${prelude}\n${code}`, {
		format: "esm",
		minify: true,
		keepNames: true,
		target: "esnext",
		legalComments: "inline",
	});
	return { code: result.code, rewritten, builtins };
}
