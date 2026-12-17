import { Link2Off } from "lucide-react";
import ReportSponsor from "@/components/ReportSponsor";
import { getSponsorReport } from "@/lib/sponsor-report";
import { verifySponsorReportToken } from "@/lib/sponsor-report-token";

// The URL carries the link's token: keep it out of search results and referrer headers.
export const metadata = {
	title: "Sponsor report",
	robots: { index: false, follow: false },
	referrer: "no-referrer",
};

// A sponsor's results in the issue they ran in, for the newsletter to send them: the issue's reach and opens, and the
// clicks on the sponsor's links, readers' own and with link scanners' visits in. Live numbers, no sign-in.
export default async function SponsorReportPage({ params }) {
	const { token } = await params;
	const reference = verifySponsorReportToken(token);
	const report = reference ? await getSponsorReport(reference) : null;

	if (!report) {
		return (
			<main className="flex min-h-dvh items-center justify-center bg-background px-4 py-16">
				<div className="w-full max-w-sm rounded-xl bg-card p-6 text-center shadow-border sm:p-8">
					<div className="mx-auto flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
						<Link2Off className="size-5" aria-hidden="true" />
					</div>
					<h1 className="mt-4 text-lg font-semibold text-balance">This report isn&apos;t available</h1>
					<p className="mt-1.5 text-sm text-pretty text-muted-foreground">Ask the newsletter for a new link.</p>
				</div>
			</main>
		);
	}

	return <ReportSponsor report={report} />;
}
