import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { isReady, readyServerModule } from "../lib/cloudflare/lazy-server.js";

const SERVER_DIR = "/build/repo/.open-next/server-functions/default";

const BUNDLE = `
import wasm from "${SERVER_DIR}/node_modules/next/dist/compiled/@vercel/og/yoga.wasm?module";
const font = () => import("${SERVER_DIR}/node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf.bin");
export function load(name) { return require(name); }
export const joined = require("path").join("a", "b");
export const hash = require("node:crypto").createHash("sha256").update("x").digest("hex").length;
export const label = "require(\\"snappy\\") is optional";
`;

test("the server bundle imports its wasm and font relative to itself, without ?module", async () => {
	const { code, rewritten } = await readyServerModule(BUNDLE, SERVER_DIR);
	assert.equal(rewritten, 2);
	assert.match(code, /"\.\/node_modules\/next\/dist\/compiled\/@vercel\/og\/yoga\.wasm"/);
	assert.match(code, /"\.\/node_modules\/next\/dist\/compiled\/@vercel\/og\/Geist-Regular\.ttf\.bin"/);
	assert.doesNotMatch(code, /\/build\/repo|\?module/);
});

test("an absolute import outside the server folder fails the build", async () => {
	await assert.rejects(readyServerModule(`import x from "/elsewhere/x.wasm";`, SERVER_DIR), /absolute paths: \/elsewhere\/x\.wasm/);
});

test("require() finds Node.js built-ins and throws for anything else, as wrangler's bundle did", async () => {
	const source = BUNDLE.split("\n").filter((line) => !line.includes(SERVER_DIR)).join("\n");
	const { code, builtins } = await readyServerModule(source, SERVER_DIR);
	assert.deepEqual(builtins, ["crypto", "path"]);
	const dir = await mkdtemp(path.join(tmpdir(), "lazy-server-"));
	try {
		const file = path.join(dir, "handler.mjs");
		await writeFile(file, code);
		const bundle = await import(pathToFileURL(file).href);
		assert.equal(bundle.joined, path.join("a", "b"));
		assert.equal(bundle.hash, 64);
		assert.equal(bundle.load("node:path").join("c", "d"), path.join("c", "d"));
		assert.throws(() => bundle.load("snappy"), /Dynamic require of "snappy" is not supported/);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("a readied bundle is marked, so wrangler dev's second build leaves it alone", async () => {
	const { code } = await readyServerModule("export const a = 1;", SERVER_DIR);
	assert.equal(isReady(code), true);
	assert.equal(isReady("export const a = 1;"), false);
});
