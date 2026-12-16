import { startBeehiivSync } from "@/lib/beehiiv-sync";
import { withCronSecret } from "@/lib/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every day: for each newsletter linked to a beehiiv publication, starts the copy of beehiiv's whole list until its
// cutover, and of beehiiv's unsubscribes after it (lib/beehiiv-sync.js). Does nothing without BEEHIIV_API_KEY.
export const GET = withCronSecret(async () => {
	const result = await startBeehiivSync();
	console.info(`[beehiiv-sync] ${JSON.stringify(result)}`);
	return result;
});
