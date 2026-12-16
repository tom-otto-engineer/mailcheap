import { NextResponse } from "next/server";
import { runBeehiivSyncStep } from "@/lib/beehiiv-sync";
import { readSyncJob } from "@/lib/beehiiv-sync-rules";
import { withQStashSignature } from "@/lib/qstash-route";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// A body that isn't a run answers 200 so QStash doesn't retry it; a thrown error (beehiiv or the database down) is
// retried. Counts only, never an address.
async function handleSync(request) {
	const job = readSyncJob(await request.json().catch(() => null));
	if (!job) return NextResponse.json({ done: false, reason: "invalid" });
	const result = await runBeehiivSyncStep(job);
	console.info(`[beehiiv-sync] ${JSON.stringify(result)}`);
	return NextResponse.json(result);
}

export const POST = withQStashSignature(handleSync);
