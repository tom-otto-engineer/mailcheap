import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { UserMinus } from "lucide-react";
import HeaderPage from "@/components/HeaderPage";
import StateEmpty from "@/components/StateEmpty";
import TableStopLog from "@/components/TableStopLog";
import { NavPages } from "@/components/TableContacts";
import { getTeamAccess } from "@/lib/account-scope";
import { formatNumber } from "@/lib/format";
import { getSelectedNewsletter } from "@/lib/selected-newsletter";
import { listStoppedContacts, listSuppressions } from "@/lib/stop-log";
import { STOP_LOGS, STOP_LOG_PAGE_SIZE, readStopLog } from "@/lib/stop-log-rules";
import { TIME_ZONE_COOKIE, resolveTimeZone } from "@/lib/time-zone";
import { cn } from "@/lib/utils";

export const metadata = { title: "Unsubscribes and bounces" };

const EMPTY_TITLES = {
	unsubscribed: "No one has unsubscribed",
	bounced: "No addresses bounced",
	complained: "No one marked an email as spam",
	suppressed: "No addresses on the never-email list",
};

// Who the open newsletter stopped emailing, one list per way they left (?log=), newest first, and the account's
// never-email list, which every newsletter skips.
export default async function StoppedContactsPage({ searchParams }) {
	const [{ account, selected }, params, cookieStore] = await Promise.all([getSelectedNewsletter(), searchParams, cookies()]);
	const canSeeAccount = !getTeamAccess(account);
	const log = readStopLog(params.log, { canSeeAccount });
	const page = Math.max(1, Number.parseInt(params.page, 10) || 1);
	const timeZone = resolveTimeZone(cookieStore.get(TIME_ZONE_COOKIE)?.value);
	const isSuppressions = log === "suppressed";

	const { rows, total } = isSuppressions
		? await listSuppressions(account, { page })
		: selected
			? await listStoppedContacts(account, { newsletterId: selected._id, status: log, page })
			: { rows: [], total: 0 };
	const pageCount = Math.max(1, Math.ceil(total / STOP_LOG_PAGE_SIZE));

	function hrefFor(target, value = log) {
		const query = new URLSearchParams({ ...(value !== STOP_LOGS[0].value && { log: value }), ...(target > 1 && { page: target }) });
		return `/contacts/stopped${query.size ? `?${query}` : ""}`;
	}

	if (page > pageCount) redirect(hrefFor(pageCount));

	return (
		<>
			<HeaderPage title="Unsubscribes and bounces" parent={{ label: "Contacts", href: "/contacts" }} />

			<nav aria-label="Logs" className="mb-4 flex gap-6 overflow-x-auto border-b border-border/60 [scrollbar-width:none]">
				{STOP_LOGS.filter((item) => canSeeAccount || !item.isAccountWide).map((item) => (
					<Link
						key={item.value}
						href={hrefFor(1, item.value)}
						aria-current={item.value === log ? "page" : undefined}
						className={cn(
							"-mb-px flex h-11 flex-none items-center border-b-2 px-0.5 text-sm font-medium whitespace-nowrap transition-colors duration-150",
							item.value === log
								? "border-foreground text-foreground"
								: "border-transparent text-muted-foreground hover:text-foreground"
						)}
					>
						{item.label}
					</Link>
				))}
			</nav>

			{rows.length === 0 ? (
				<StateEmpty icon={UserMinus} title={EMPTY_TITLES[log]} />
			) : (
				<div className="flex flex-col gap-4">
					<p className="text-sm text-muted-foreground tabular-nums">
						{formatNumber(total)} {isSuppressions ? "on the never-email list, across all your newsletters" : "in total"}
					</p>
					<TableStopLog rows={rows} isSuppressions={isSuppressions} timeZone={timeZone} />
					<NavPages page={page} pageCount={pageCount} total={total} hrefFor={(target) => hrefFor(target)} />
				</div>
			)}
		</>
	);
}
