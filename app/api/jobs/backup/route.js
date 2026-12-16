import { NextResponse } from "next/server";
import { runBackupStep } from "@/lib/backup";
import { readBackupJob } from "@/lib/backup-rules";
import { withQStashSignature } from "@/lib/qstash-route";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// A body that isn't a run answers 200 so QStash doesn't retry it; a thrown error (storage or database down) is retried.
async function handleBackup(request) {
	const job = readBackupJob(await request.json().catch(() => null));
	if (!job) return NextResponse.json({ done: false, reason: "invalid" });
	const result = await runBackupStep(job);
	console.info(`[backup] ${JSON.stringify(result)}`);
	return NextResponse.json(result);
}

export const POST = withQStashSignature(handleBackup);
