// The Cloudflare build's stand-in for @vercel/blob (next.config.mjs). Vercel Blob can't run on Workers: its undici
// dependency compiles WebAssembly as it loads, which Workers refuse. Leaving it out also takes about 2 MB of code off
// the Worker, whose startup has to stay under Cloudflare's CPU limit. Image uploads there go to S3 (IMAGES_S3_BUCKET).
const UNAVAILABLE = "Vercel Blob doesn't run on Cloudflare Workers: set IMAGES_S3_BUCKET for image uploads";

export async function put() {
	throw new Error(UNAVAILABLE);
}

export async function del() {
	throw new Error(UNAVAILABLE);
}
