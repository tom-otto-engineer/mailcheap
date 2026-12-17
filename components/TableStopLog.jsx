import Link from "next/link";
import AvatarContact from "@/components/AvatarContact";
import TextEmpty from "@/components/TextEmpty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { UNDELIVERABLE_LABELS } from "@/lib/contact-status";
import { formatDateTime } from "@/lib/format";
import { gravatarHash } from "@/lib/gravatar";
import { describeStopVia, describeSuppressionReason } from "@/lib/stop-log-rules";

// A page of the stop log (lib/stop-log.js): who, when, how and what the provider said. A contact opens its page; an
// address on the never-email list belongs to no newsletter, so it has none.
export default function TableStopLog({ rows, isSuppressions = false, timeZone }) {
	return (
		<div className="overflow-hidden rounded-xl shadow-border animate-fade-in">
			<Table>
				<TableHeader>
					<TableRow className="hover:bg-transparent">
						<TableHead className="pl-4">Email</TableHead>
						<TableHead>When</TableHead>
						<TableHead>How</TableHead>
						<TableHead className="hidden pr-4 lg:table-cell">Detail</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{rows.map((row) => {
						const how = isSuppressions
							? describeSuppressionReason(row.reason)
							: (UNDELIVERABLE_LABELS[row.reason] ?? describeStopVia(row.via));
						return (
							<TableRow key={row.id} className={isSuppressions ? undefined : "relative"}>
								<TableCell className="max-w-72 pl-4">
									<span className="flex min-w-0 items-center gap-2.5">
										<AvatarContact email={row.email} gravatarHash={gravatarHash(row.email)} size={26} />
										{isSuppressions ? (
											<span className="truncate">{row.email}</span>
										) : (
											<Link href={`/contacts/${row.id}`} className="truncate after:absolute after:inset-0">
												{row.email}
											</Link>
										)}
									</span>
								</TableCell>
								<TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
									{formatDateTime(row.at, timeZone) ?? <TextEmpty />}
								</TableCell>
								<TableCell className="whitespace-nowrap">{how ?? <TextEmpty />}</TableCell>
								<TableCell className="hidden max-w-md pr-4 text-muted-foreground lg:table-cell">
									{row.detail ? (
										<span title={row.detail} className="block truncate">
											{row.detail}
										</span>
									) : (
										<TextEmpty />
									)}
								</TableCell>
							</TableRow>
						);
					})}
				</TableBody>
			</Table>
		</div>
	);
}
