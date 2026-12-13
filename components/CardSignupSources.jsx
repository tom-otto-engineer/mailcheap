import TextEmpty from "@/components/TextEmpty";
import { getSourceLabel } from "@/lib/contact-filters";
import { formatNumber, formatRate } from "@/lib/format";

// Where the period's signups came from, as bars of their share, each with how many are still active, then the UTM
// sources of those that had one. sources and utmSources: [{ name, count, active }], most first.
export default function CardSignupSources({ sources, utmSources, span }) {
	const total = sources.reduce((sum, row) => sum + row.count, 0);
	return (
		<div className="flex flex-col gap-5 rounded-2xl bg-card p-5 shadow-border animate-fade-in sm:p-6">
			<div className="flex flex-col gap-1">
				<h2 className="text-sm font-medium text-muted-foreground">Where subscribers came from</h2>
				<p className="text-sm text-muted-foreground tabular-nums">
					{formatNumber(total)} signed up in the last {span}, not counting imports
				</p>
			</div>
			{total === 0 ? (
				<p className="py-4 text-center text-sm text-muted-foreground">No signups in this period</p>
			) : (
				<div className="grid gap-6 md:grid-cols-2">
					<ListBars title="Source" rows={sources} label={(name) => (name === "unknown" ? "Not recorded" : getSourceLabel(name))} />
					{utmSources.length > 0 && <ListBars title="UTM source" rows={utmSources} label={(name) => name} />}
				</div>
			)}
		</div>
	);
}

function ListBars({ title, rows, label }) {
	const most = Math.max(...rows.map((row) => row.count), 1);
	return (
		<div className="flex flex-col gap-2">
			<div className="flex justify-between text-xs text-muted-foreground">
				<span>{title}</span>
				<span>Signups · still active</span>
			</div>
			<ul className="flex flex-col gap-2">
				{rows.map((row) => (
					<li key={row.name} className="flex flex-col gap-1">
						<div className="flex items-baseline justify-between gap-3 text-sm">
							<span className="truncate">{label(row.name) || <TextEmpty />}</span>
							<span className="shrink-0 tabular-nums">
								{formatNumber(row.count)} <span className="text-muted-foreground">· {formatRate(row.active, row.count, 0)}</span>
							</span>
						</div>
						<div className="h-1.5 overflow-hidden rounded-full bg-muted">
							<div className="h-full rounded-full bg-primary" style={{ width: `${(row.count / most) * 100}%` }} />
						</div>
					</li>
				))}
			</ul>
		</div>
	);
}
