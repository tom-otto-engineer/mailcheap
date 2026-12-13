import { Suspense } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import CookieTimezone from "@/components/CookieTimezone";
import HeaderPage from "@/components/HeaderPage";
import { Button } from "@/components/ui/button";
import { scopedNewsletter } from "@/lib/account-scope";
import { CALENDAR_STATUSES, formatMonth, groupByDay, monthGrid, readMonth, shiftMonth } from "@/lib/campaign-calendar";
import { getSelectedNewsletter } from "@/lib/selected-newsletter";
import { TIME_ZONE_COOKIE, resolveTimeZone, shiftDateKey, startOfDateKey, timeZoneLabel, toDateKey } from "@/lib/time-zone";
import { cn } from "@/lib/utils";
import Campaign from "@/models/Campaign";

export const metadata = { title: "Calendar" };

const COLORS = [
	"border-sky-500 bg-sky-50 text-sky-950 dark:bg-sky-950/40 dark:text-sky-100",
	"border-orange-500 bg-orange-50 text-orange-950 dark:bg-orange-950/40 dark:text-orange-100",
	"border-emerald-500 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/40 dark:text-emerald-100",
	"border-violet-500 bg-violet-50 text-violet-950 dark:bg-violet-950/40 dark:text-violet-100",
	"border-rose-500 bg-rose-50 text-rose-950 dark:bg-rose-950/40 dark:text-rose-100",
	"border-amber-500 bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100",
	"border-teal-500 bg-teal-50 text-teal-950 dark:bg-teal-950/40 dark:text-teal-100",
	"border-fuchsia-500 bg-fuchsia-50 text-fuchsia-950 dark:bg-fuchsia-950/40 dark:text-fuchsia-100",
];
const DOTS = ["bg-sky-500", "bg-orange-500", "bg-emerald-500", "bg-violet-500", "bg-rose-500", "bg-amber-500", "bg-teal-500", "bg-fuchsia-500"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MAX_CAMPAIGNS = 500;

// A month of the issues sent, sending and scheduled, on their days in the user's timezone: every newsletter of the
// account for its owner, the open one for a team member. ?month=YYYY-MM picks the month. Each issue opens its page,
// where a scheduled one can be changed or unscheduled.
export default async function CalendarPage({ searchParams }) {
	const [view, params, cookieStore] = await Promise.all([getSelectedNewsletter(), searchParams, cookies()]);
	const { account, selected } = view;
	const timeZone = resolveTimeZone(cookieStore.get(TIME_ZONE_COOKIE)?.value);
	const todayKey = toDateKey(new Date(), timeZone);
	const month = readMonth(params.month, todayKey);
	const grid = monthGrid(month);
	const newsletters = !selected ? [] : selected.team ? [selected] : view.newsletters.filter((newsletter) => !newsletter.team);
	const colorOf = new Map(newsletters.map((newsletter, index) => [String(newsletter._id), index % COLORS.length]));
	const nameOf = new Map(newsletters.map((newsletter) => [String(newsletter._id), newsletter.name]));

	const from = startOfDateKey(grid.first, timeZone);
	const to = startOfDateKey(shiftDateKey(grid.last, 1), timeZone);
	const inRange = { $gte: from, $lt: to };
	const campaigns = newsletters.length
		? await Campaign.find(
				scopedNewsletter(account, {
					newsletterId: { $in: newsletters.map((newsletter) => newsletter._id) },
					status: { $in: CALENDAR_STATUSES },
					$or: [{ scheduledAt: inRange }, { startedAt: inRange }, { sentAt: inRange }],
				}),
				{ subject: 1, status: 1, newsletterId: 1, scheduledAt: 1, startedAt: 1, sentAt: 1 }
			)
				.limit(MAX_CAMPAIGNS)
				.lean()
		: [];
	const days = groupByDay(campaigns, timeZone);
	const upcoming = campaigns.filter((campaign) => campaign.status === "scheduled").length;
	const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });

	return (
		<>
			<Suspense fallback={null}>
				<CookieTimezone />
			</Suspense>
			<HeaderPage
				title="Calendar"
				parent={{ label: "Campaigns", href: "/campaigns" }}
				details={
					<p className="text-sm text-muted-foreground">
						{upcoming === 1 ? "1 issue" : `${upcoming} issues`} scheduled this month. Times are {timeZoneLabel(timeZone)}.
					</p>
				}
			>
				<Button asChild variant="outline" size="sm">
					<Link href={`/campaigns/calendar?month=${todayKey.slice(0, 7)}`}>Today</Link>
				</Button>
				<Button asChild variant="ghost" size="icon">
					<Link href={`/campaigns/calendar?month=${shiftMonth(month, -1)}`} aria-label="Previous month">
						<ChevronLeft />
					</Link>
				</Button>
				<span className="min-w-32 text-center text-sm font-medium">{formatMonth(month)}</span>
				<Button asChild variant="ghost" size="icon">
					<Link href={`/campaigns/calendar?month=${shiftMonth(month, 1)}`} aria-label="Next month">
						<ChevronRight />
					</Link>
				</Button>
			</HeaderPage>

			{newsletters.length > 1 && (
				<ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground animate-enter">
					{newsletters.map((newsletter) => (
						<li key={String(newsletter._id)} className="inline-flex items-center gap-1.5">
							<span className={cn("size-2.5 rounded-full", DOTS[colorOf.get(String(newsletter._id))])} />
							{newsletter.name}
						</li>
					))}
				</ul>
			)}

			<div className="overflow-x-auto rounded-xl shadow-border animate-enter">
				<div className="grid min-w-[720px] grid-cols-7 gap-px bg-border/60">
					{WEEKDAYS.map((weekday) => (
						<div key={weekday} className="bg-card px-2 py-1.5 text-xs font-medium text-muted-foreground">
							{weekday}
						</div>
					))}
					{grid.weeks.flat().map((day) => (
						<div key={day.key} className={cn("flex min-h-28 flex-col gap-1 bg-card p-1.5", !day.inMonth && "bg-muted/40")}>
							<span
								className={cn(
									"self-end px-1 text-xs tabular-nums text-muted-foreground",
									day.key === todayKey && "rounded-md bg-primary font-semibold text-primary-foreground"
								)}
							>
								{Number(day.key.slice(8))}
							</span>
							{(days[day.key] ?? []).map((campaign) => (
								<Link
									key={String(campaign._id)}
									href={`/campaigns/${campaign._id}`}
									title={`${nameOf.get(String(campaign.newsletterId)) ?? ""}: ${campaign.subject || "Untitled"}`}
									className={cn(
										"block rounded-md border-l-2 px-1.5 py-1 text-xs leading-tight hover:opacity-80",
										COLORS[colorOf.get(String(campaign.newsletterId)) ?? 0],
										campaign.status === "scheduled" && "border-dashed"
									)}
								>
									<span className="block font-medium tabular-nums">
										{time.format(campaign.at)}
										{campaign.status !== "sent" && ` · ${campaign.status}`}
									</span>
									<span className="line-clamp-2">{campaign.subject || "Untitled"}</span>
								</Link>
							))}
						</div>
					))}
				</div>
			</div>
		</>
	);
}
