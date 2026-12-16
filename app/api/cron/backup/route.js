import { startBackup } from "@/lib/backup";
import { withCronSecret } from "@/lib/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every night: starts the copy of subscribers, suppressions, newsletters and issues to storage outside the database
// (lib/backup.js). Does nothing until BACKUP_S3_BUCKET is set.
export const GET = withCronSecret(async () => {
	const result = await startBackup();
	console.info(`[backup] ${JSON.stringify(result)}`);
	return result;
});
