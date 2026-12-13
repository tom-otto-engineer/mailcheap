import Link from "next/link";
import TextEmpty from "@/components/TextEmpty";
import { formatDate, formatNumber, formatRateChange } from "@/lib/format";
import { cn } from "@/lib/utils";

// The last issue sent by email: who it reached, its open and click rates, and each against the issues before it.
// issue: from lib/overview-more.js getLastIssue.
export default function CardLastIssue({ issue, timeZone }) {
	const { stats, rates, comparison } = issue;
	const reached = stats.delivered || stats.sent || 0;
	const items = [
		{ label: "Reached", value: formatNumber(reached) },
		{ label: "Opened", value: percent(rates.opened), delta: comparison?.delta.opened, average: comparison?.average.opened },
		{ label: "Click-to-open", value: percent(rates.clicked), delta: comparison?.delta.clicked, average: comparison?.average.clicked },
		{ label: "Unsubscribed", value: formatNumber(stats.unsubscribed ?? 0) },
	];
	return (
		<div className="flex flex-col gap-4 rounded-2xl bg-card p-5 shadow-border animate-fade-in sm:p-6">
			<div className="flex flex-col gap-1">
				<h2 className="text-sm font-medium text-muted-foreground">Last issue</h2>
				<Link href={`/campaigns/${issue.id}`} className="truncate font-medium hover:underline">
					{issue.subject || "Untitled"}
				</Link>
				<p className="text-xs text-muted-foreground">
					Sent {formatDate(issue.startedAt, timeZone)}
					{comparison
						? `, compared with the ${comparison.issues} issues before it`
						: ", too few issues before it to compare"}
					{comparison && !comparison.isSettled && " (still counting)"}
				</p>
			</div>
			<dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
				{items.map((item) => (
					<div key={item.label} className="flex flex-col gap-0.5">
						<dt className="text-xs text-muted-foreground">{item.label}</dt>
						<dd className="text-lg font-semibold tracking-tight tabular-nums">{item.value ?? <TextEmpty />}</dd>
						{typeof item.delta === "number" && (
							<dd className={cn("text-xs tabular-nums", item.delta >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400")}>
								{formatRateChange(item.delta)} pts vs {percent(item.average)} average
							</dd>
						)}
					</div>
				))}
			</dl>
		</div>
	);
}

function percent(rate) {
	return typeof rate === "number" ? `${(rate * 100).toFixed(1)}%` : null;
}
