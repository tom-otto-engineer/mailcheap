import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatNumber, formatSigned } from "@/lib/format";
import { formatDateKey } from "@/lib/time-zone";
import { cn } from "@/lib/utils";

const DAY = { weekday: "short", month: "short", day: "numeric" };

// The period's days, newest first: who joined and left, the change, the subscribers at the day's end and the issues it
// sent. days: [{ key, joined, left, total }] in order, from the subscribers chart; issues: { [key]: [{ id, subject }] }.
export default function TableSubscriberDays({ days, issues }) {
	const rows = days.toReversed();
	return (
		<div className="overflow-hidden rounded-xl shadow-border animate-fade-in">
			<Table>
				<TableHeader>
					<TableRow className="hover:bg-transparent">
						<TableHead className="pl-4">Day</TableHead>
						<TableHead className="text-right">Subscribed</TableHead>
						<TableHead className="text-right">Left</TableHead>
						<TableHead className="text-right">Change</TableHead>
						<TableHead className="hidden text-right sm:table-cell">Subscribers</TableHead>
						<TableHead className="hidden pr-4 md:table-cell">Issue sent</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((day) => {
						const change = day.joined - day.left;
						return (
							<TableRow key={day.key} className="tabular-nums">
								<TableCell className="pl-4">{formatDateKey(day.key, DAY)}</TableCell>
								<TableCell className="text-right">{formatNumber(day.joined)}</TableCell>
								<TableCell className="text-right">{formatNumber(day.left)}</TableCell>
								<TableCell
									className={cn(
										"text-right",
										change > 0 && "text-emerald-600 dark:text-emerald-400",
										change < 0 && "text-red-600 dark:text-red-400"
									)}
								>
									{formatSigned(change)}
								</TableCell>
								<TableCell className="hidden text-right text-muted-foreground sm:table-cell">{formatNumber(day.total)}</TableCell>
								<TableCell className="hidden max-w-64 truncate pr-4 md:table-cell">
									{(issues[day.key] ?? []).map((issue) => (
										<Link key={issue.id} href={`/campaigns/${issue.id}`} className="block truncate hover:underline">
											{issue.subject || "Untitled"}
										</Link>
									))}
								</TableCell>
							</TableRow>
						);
					})}
				</TableBody>
			</Table>
		</div>
	);
}
