import ImageFavicon from "@/components/ImageFavicon";
import { formatDateTime, formatNumber, formatRate } from "@/lib/format";
import { formatDateKey } from "@/lib/time-zone";

const DAY = { weekday: "short", month: "short", day: "numeric", year: "numeric" };

function siteOf(url) {
	try {
		const { protocol, hostname } = new URL(url);
		return protocol === "http:" || protocol === "https:" ? hostname.replace(/^www\./, "") : null;
	} catch {
		return null;
	}
}

// A sponsor's results (lib/sponsor-report.js) as their report link shows them: the issue's reach and opens, and the
// clicks on the sponsor's links, readers' own and with link scanners' visits in.
export default function ReportSponsor({ report }) {
	const { sponsor, newsletter, issue } = report;
	const sponsorSite = sponsor.url ? siteOf(sponsor.url) : null;
	return (
		<main className="min-h-dvh bg-background px-4 py-12 sm:py-16">
			<div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
				<header className="flex flex-col gap-1">
					<p className="text-sm text-muted-foreground">
						{newsletter.name} · {formatDateKey(sponsor.runsOn.toISOString().slice(0, 10), DAY)}
						{sponsor.audience && ` · ${sponsor.audience}`}
					</p>
					<h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-balance">
						<ImageFavicon domain={sponsorSite} size={20} />
						{sponsor.name}
					</h1>
					{issue && <p className="text-sm text-pretty text-muted-foreground">In &ldquo;{issue.subject}&rdquo;</p>}
				</header>

				{!issue ? (
					<p className="rounded-xl px-4 py-10 text-center text-sm text-muted-foreground shadow-border">
						The issue hasn&apos;t gone out yet. Its numbers show here once it does.
					</p>
				) : (
					<>
						<dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
							<Stat label="Reach" value={formatNumber(issue.reached)} note="Inboxes it reached" />
							<Stat label="Opens" value={formatNumber(issue.opened)} note={`${formatRate(issue.opened, issue.reached, 1) ?? "–"} open rate`} />
							<Stat label="Real clicks" value={formatNumber(issue.clicks)} note="Bots left out" isMain />
							<Stat label="Raw clicks" value={issue.rawClicks == null ? "–" : formatNumber(issue.rawClicks)} note="Link scanners in" />
						</dl>

						{issue.links.length > 0 && (
							<div className="overflow-hidden rounded-xl shadow-border">
								<table className="w-full text-sm">
									<thead>
										<tr className="border-b text-left text-muted-foreground">
											<th className="py-2.5 pl-4 font-medium">Link</th>
											<th className="py-2.5 text-right font-medium">Real clicks</th>
											<th className="py-2.5 pr-4 text-right font-medium">Raw clicks</th>
										</tr>
									</thead>
									<tbody>
										{issue.links.map((link) => (
											<tr key={link.url} className="border-b tabular-nums last:border-0">
												<td className="max-w-xs py-2.5 pl-4">
													<span className="flex min-w-0 items-center gap-2">
														<ImageFavicon domain={siteOf(link.url)} />
														<span className="truncate">{link.url}</span>
													</span>
												</td>
												<td className="py-2.5 text-right">{formatNumber(link.clicks)}</td>
												<td className="py-2.5 pr-4 text-right">{link.rawClicks == null ? "–" : formatNumber(link.rawClicks)}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
						)}

						<p className="text-xs text-pretty text-muted-foreground">
							{issue.isSending ? "Still sending. " : issue.sentAt ? `Sent ${formatDateTime(issue.sentAt, "UTC")} UTC. ` : ""}
							Real clicks leave out link scanners and bots that open links before anyone reads the email. Opens include Apple
							Mail&apos;s automatic ones.
						</p>
					</>
				)}
			</div>
		</main>
	);
}


function Stat({ label, value, note, isMain = false }) {
	return (
		<div className={`flex flex-col gap-1 rounded-xl p-4 shadow-border ${isMain ? "bg-muted/50" : "bg-card"}`}>
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="text-2xl font-semibold tracking-tight tabular-nums">{value}</dd>
			<dd className="text-xs text-muted-foreground">{note}</dd>
		</div>
	);
}
