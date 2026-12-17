import TextEmpty from "@/components/TextEmpty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getSourceLabel } from "@/lib/contact-filters";
import { formatNumber, formatRate } from "@/lib/format";

// How readers from each source open and click, over every email the newsletter sent them: by channel, then by UTM
// source. channels and utmSources: [{ name, contacts, sent, opens, clicks }], most contacts first.
export default function CardSourceEngagement({ channels, utmSources }) {
	return (
		<div className="flex flex-col gap-5 rounded-2xl bg-card p-5 shadow-border animate-fade-in sm:p-6">
			<h2 className="text-sm font-medium text-muted-foreground">Opens and clicks by source</h2>
			{channels.length === 0 ? (
				<p className="py-4 text-center text-sm text-muted-foreground">No emails sent yet</p>
			) : (
				<div className="grid gap-6 xl:grid-cols-2">
					<TableSources title="Source" rows={channels} label={(name) => (name === "unknown" ? "Not recorded" : getSourceLabel(name))} />
					{utmSources.length > 0 && <TableSources title="UTM source" rows={utmSources} label={(name) => name} />}
				</div>
			)}
		</div>
	);
}

function TableSources({ title, rows, label }) {
	return (
		<Table>
			<TableHeader>
				<TableRow className="hover:bg-transparent">
					<TableHead className="pl-0">{title}</TableHead>
					<TableHead className="text-right">Readers</TableHead>
					<TableHead className="text-right">Opened</TableHead>
					<TableHead className="pr-0 text-right">Clicked</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{rows.map((row) => (
					<TableRow key={row.name} className="tabular-nums">
						<TableCell className="max-w-48 truncate pl-0">{label(row.name) || <TextEmpty />}</TableCell>
						<TableCell className="text-right">{formatNumber(row.contacts)}</TableCell>
						<TableCell className="text-right">{formatRate(row.opens, row.sent, 1)}</TableCell>
						<TableCell className="pr-0 text-right">{formatRate(row.clicks, row.sent, 1)}</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}
