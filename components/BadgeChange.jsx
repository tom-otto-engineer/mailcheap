import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn } from "@/lib/utils";

// A change in percent as beehiiv shows it: an arrow and the number, green when it's good. lowerIsBetter: for rates
// like unsubscribes. label: what it's compared with, for screen readers and the tooltip.
export default function BadgeChange({ change, lowerIsBetter = false, label, className }) {
	if (typeof change !== "number" || !Number.isFinite(change)) return null;
	const rounded = Number(change.toFixed(2));
	const Icon = rounded > 0 ? ArrowUpRight : rounded < 0 ? ArrowDownRight : Minus;
	const isGood = rounded !== 0 && rounded > 0 !== lowerIsBetter;
	return (
		<span
			title={label}
			className={cn(
				"inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-xs font-medium tabular-nums",
				rounded === 0 ? "bg-muted text-muted-foreground" : isGood ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground",
				className
			)}
		>
			<Icon aria-hidden="true" className="size-3.5" />
			{Math.abs(rounded).toFixed(rounded === 0 ? 0 : 2)}%{label && <span className="sr-only"> {label}</span>}
		</span>
	);
}
