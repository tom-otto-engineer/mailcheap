import Link from "next/link";
import { ArrowRight, Clock, MailOpen, MousePointerClick, Trophy, UserMinus, Users } from "lucide-react";
import BadgeChange from "@/components/BadgeChange";
import TextEmpty from "@/components/TextEmpty";
import { formatNumber } from "@/lib/format";
import { ordinal } from "@/lib/publication-summary-rules";

// The last post against the posts before it (lib/publication-summary-rules.js lastPostPerformance), like beehiiv's
// "Last post performance".
export default function CardLastPost({ performance, source }) {
	if (!performance) {
		return (
			<div className="flex h-full flex-col gap-2 rounded-2xl bg-card p-5 shadow-border sm:p-6">
				<h2 className="font-medium">Last post performance</h2>
				<p className="text-sm text-muted-foreground">No posts sent yet</p>
			</div>
		);
	}
	const { post, compared } = performance;
	const versus = compared ? `against the average of the ${compared} posts before it` : undefined;
	const rows = [
		{ icon: Clock, label: "Time since publishing", value: formatHours(performance.hoursSince) },
		{ icon: Trophy, label: "Performance ranking", value: `${ordinal(performance.rank)} out of ${performance.rankedPosts}` },
		{ icon: Users, label: "Recipients", value: formatNumber(performance.recipients.value), change: performance.recipients.change },
		{ icon: MailOpen, label: "Open rate", value: percent(performance.openRate.value), change: performance.openRate.change },
		{ icon: MousePointerClick, label: "Click-to-open rate", value: percent(performance.clickToOpen.value), change: performance.clickToOpen.change },
		{
			icon: UserMinus,
			label: "Unsubscribe rate",
			value: percent(performance.unsubscribeRate.value),
			change: performance.unsubscribeRate.change,
			lowerIsBetter: true,
		},
	];
	const isExternal = post.url?.startsWith("https://");

	return (
		<div className="flex h-full flex-col gap-4 rounded-2xl bg-card p-5 shadow-border animate-fade-in sm:p-6">
			<div className="flex items-start justify-between gap-4">
				<div className="flex min-w-0 flex-col gap-1">
					<h2 className="font-medium">Last post performance</h2>
					<p className="truncate text-sm italic text-muted-foreground">{post.title || "Untitled"}</p>
				</div>
				{post.url && (
					<Link
						href={post.url}
						{...(isExternal && { target: "_blank", rel: "noopener noreferrer" })}
						className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium shadow-border transition-colors hover:bg-muted"
					>
						View post
						<ArrowRight className="size-3.5" />
					</Link>
				)}
			</div>
			<dl className="flex flex-col divide-y divide-border/60">
				{rows.map(({ icon: Icon, label, value, change, lowerIsBetter }) => (
					<div key={label} className="flex items-center gap-3 py-2.5">
						<dt className="flex min-w-0 flex-1 items-center gap-2.5 text-sm">
							<Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
							{label}
						</dt>
						<dd className="text-sm tabular-nums text-muted-foreground">{value ?? <TextEmpty />}</dd>
						{change !== undefined && (
							<dd className="w-20 text-right">
								<BadgeChange change={change} lowerIsBetter={lowerIsBetter} label={versus} />
							</dd>
						)}
					</div>
				))}
			</dl>
			<p className="mt-auto text-xs text-muted-foreground">
				{compared ? `Compared with the average of the ${compared} posts before it. Ranked by open rate.` : "Too few posts before it to compare."}
				{source === "beehiiv" && " From beehiiv, which sends this newsletter until its switch."}
			</p>
		</div>
	);
}

function percent(rate) {
	return typeof rate === "number" ? `${(rate * 100).toFixed(2)}%` : null;
}

function formatHours(hours) {
	if (hours < 48) return `${hours} hour${hours === 1 ? "" : "s"}`;
	const days = Math.floor(hours / 24);
	return `${days} days`;
}
