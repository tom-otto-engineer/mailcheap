import { HandCoins } from "lucide-react";
import BadgeStatus from "@/components/BadgeStatus";
import ButtonCopy from "@/components/ButtonCopy";
import { ControlsSponsorship, FormSponsorship } from "@/components/FormSponsorship";
import HeaderPage from "@/components/HeaderPage";
import StateEmpty from "@/components/StateEmpty";
import TextEmpty from "@/components/TextEmpty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { findSponsorships, formatMoney, totalSponsorships } from "@/lib/sponsorships";
import { getSelectedNewsletter } from "@/lib/selected-newsletter";
import { sumSponsorClicks } from "@/lib/sponsor-links";
import { hasRole } from "@/lib/team-rules";
import { getAppUrl } from "@/lib/config";
import { formatNumber } from "@/lib/format";
import { createSponsorReportToken } from "@/lib/sponsor-report-token";
import { formatDateKey } from "@/lib/time-zone";

export const metadata = { title: "Sponsors" };

const DAY = { weekday: "short", day: "numeric", month: "short", year: "numeric" };

// The open newsletter's sponsors: who sponsors which issue day, what they pay and whether they paid, with the totals.
// Admins add them and change their status here; an app that sells them sends them with save_sponsorship.
export default async function SponsorsPage() {
	const view = await getSelectedNewsletter();
	const { account, selected } = view;
	const canEdit = hasRole(view.role, "admin");
	const rows = selected ? await findSponsorships(account, selected._id) : [];
	const totals = totalSponsorships(rows);
	const clicks = await sumSponsorClicks(account, rows.map((row) => row._id));
	const todayKey = new Date().toISOString().slice(0, 10);
	const upcoming = rows.filter((row) => row.runsOn.toISOString().slice(0, 10) >= todayKey);
	const past = rows.filter((row) => row.runsOn.toISOString().slice(0, 10) < todayKey).toReversed();
	const newsletterId = selected ? String(selected._id) : null;

	return (
		<>
			<HeaderPage
				title="Sponsors"
				parent={{ label: "Campaigns", href: "/campaigns" }}
				details={
					<p className="text-sm text-muted-foreground tabular-nums">
						{Object.keys(totals).length === 0
							? "No sponsors yet."
							: Object.entries(totals)
									.map(([currency, { paid, booked }]) => `${formatMoney(paid, currency)} paid, ${formatMoney(booked, currency)} booked`)
									.join(" · ")}
					</p>
				}
			/>
			<div className="flex flex-col gap-6 animate-enter">
				{canEdit && newsletterId && <FormSponsorship newsletterId={newsletterId} />}
				{rows.length === 0 ? (
					<StateEmpty icon={HandCoins} title="No sponsors yet" />
				) : (
					<>
						{upcoming.length > 0 && <TableSponsors title="Coming up" rows={upcoming} clicks={clicks} canEdit={canEdit} newsletterId={newsletterId} />}
						{past.length > 0 && <TableSponsors title="Past" rows={past} clicks={clicks} canEdit={canEdit} newsletterId={newsletterId} />}
					</>
				)}
			</div>
		</>
	);
}

function TableSponsors({ title, rows, clicks, canEdit, newsletterId }) {
	return (
		<section className="flex flex-col gap-2">
			<h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
			<div className="overflow-hidden rounded-xl shadow-border">
				<Table>
					<TableHeader>
						<TableRow className="hover:bg-transparent">
							<TableHead className="pl-4">Issue day</TableHead>
							<TableHead>Sponsor</TableHead>
							<TableHead className="hidden md:table-cell">Readers</TableHead>
							<TableHead className="hidden text-right sm:table-cell">Clicks</TableHead>
							<TableHead className="text-right">Amount</TableHead>
							<TableHead className="hidden text-right sm:table-cell">Report</TableHead>
							<TableHead className="pr-4 text-right">Status</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{rows.map((row) => (
							<TableRow key={String(row._id)} className="tabular-nums">
								<TableCell className="pl-4">{formatDateKey(row.runsOn.toISOString().slice(0, 10), DAY)}</TableCell>
								<TableCell className="max-w-56 truncate font-medium">
									{row.url ? (
										<a href={row.url} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline">
											{row.name}
										</a>
									) : (
										row.name
									)}
								</TableCell>
								<TableCell className="hidden text-muted-foreground md:table-cell">{row.audience || <TextEmpty />}</TableCell>
								<TableCell className="hidden text-right sm:table-cell">
									{clicks[String(row._id)] ? formatNumber(clicks[String(row._id)].clicks) : <TextEmpty />}
								</TableCell>
								<TableCell className="text-right">{formatMoney(row.amountCents, row.currency)}</TableCell>
								<TableCell className="hidden text-right sm:table-cell">
									{row.status !== "canceled" && (
										<ButtonCopy value={reportUrl(row)} label={`Copy ${row.name}'s report link`} />
									)}
								</TableCell>
								<TableCell className="pr-4 text-right">
									{canEdit ? (
										<ControlsSponsorship newsletterId={newsletterId} sponsorship={toFormValues(row)} />
									) : (
										<BadgeStatus status={row.status} />
									)}
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</section>
	);
}

// The page the sponsor opens without signing in (app/sponsor/[token]).
function reportUrl(row) {
	return new URL(`/sponsor/${createSponsorReportToken({ accountId: row.accountId, sponsorshipId: row._id })}`, getAppUrl()).toString();
}

// What the edit dialog starts from.
function toFormValues(row) {
	return {
		id: String(row._id),
		name: row.name,
		runsOn: row.runsOn.toISOString().slice(0, 10),
		amountCents: row.amountCents ?? 0,
		status: row.status,
		audience: row.audience ?? "",
		url: row.url ?? "",
		headline: row.headline ?? "",
		body: row.body ?? "",
		ctaLabel: row.ctaLabel ?? "",
		imageUrl: row.imageUrl ?? "",
	};
}
