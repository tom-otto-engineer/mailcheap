import { startBeehiivSync } from "@/lib/beehiiv-sync";
import { withCronSecret } from "@/lib/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every day: for each newsletter moved from beehiiv, starts the copy of beehiiv's unsubscribes since
// (lib/beehiiv-sync.js). Does nothing without BEEHIIV_API_KEY.
export const GET = withCronSecret(async () => {
	const result = await startBeehiivSync();
	console.info(`[beehiiv-sync] ${JSON.stringify(result)}`);
	return result;
});
