import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";

// Webpack, not Turbopack: Turbopack's server chunks made a 41 MB Worker whose startup went over Cloudflare's CPU limit.
const config = defineCloudflareConfig({ incrementalCache: r2IncrementalCache, queue: doQueue });
// CLOUDFLARE_WORKERS: next.config.mjs leaves out what the Worker never runs (lib/cloudflare).
config.buildCommand = "CLOUDFLARE_WORKERS=1 npx next build --webpack";

export default config;
