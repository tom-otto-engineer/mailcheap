import { Suspense } from "react";
import ChartFrame from "@/components/ChartFrame";
import ChartHover from "@/components/ChartHover";
import { niceScale, toRatio } from "@/lib/charts";
import { formatHour, formatNumber } from "@/lib/format";
import { formatDateKey } from "@/lib/time-zone";
import { cn } from "@/lib/utils";

// Each point's signups above the line and unsubscribes under it, with a dot under the points a post went out, like
// beehiiv's subscriber growth. bars: from lib/publication-summary-rules.js buildGrowthBars.
export default function ChartGrowth({ bars, unit }) {
	const scale = niceScale([0, ...bars.flatMap((bar) => [bar.subscribed, -bar.unsubscribed])], 4);
	const zero = toRatio(0, scale);
	const xOf = (index) => (index + 0.5) / bars.length;
	const year = bars.at(-1)?.key.slice(0, 4) ?? "";

	const points = bars.map((bar, index) => ({
		x: xOf(index),
		title: describeKey(bar.key, unit, year),
		rows: [
			{ label: "Subscribed", value: formatNumber(bar.subscribed), swatch: "subscribed" },
			{ label: "Unsubscribed", value: formatNumber(bar.unsubscribed), swatch: "unsubscribed" },
			bar.posted && { label: "Post sent", value: "", swatch: "post" },
		].filter(Boolean),
	}));
	const step = Math.max(1, Math.round(bars.length / 5));
	const xLabels = [];
	for (let index = bars.length - 1; index >= 0; index -= step) {
		xLabels.push({ x: xOf(index), label: describeKey(bars[index].key, unit, year, true) });
	}

	return (
		<div className="flex flex-col gap-2">
			<ChartFrame scale={scale} xLabels={xLabels} className="h-44 sm:h-52">
				<div role="img" aria-label="Subscribed and unsubscribed" className={cn("absolute inset-0 flex", bars.length > 31 ? "gap-px" : "gap-[3px] sm:gap-1")}>
					{bars.map((bar) => (
						<div key={bar.key} className="relative h-full flex-1">
							{bar.subscribed > 0 && (
								<span
									className="absolute inset-x-0 min-h-0.5 rounded-t-[3px] bg-linear-to-t from-pink-200 to-pink-500 dark:from-pink-900"
									style={{ bottom: `${zero * 100}%`, height: `${(toRatio(bar.subscribed, scale) - zero) * 100}%` }}
								/>
							)}
							{bar.unsubscribed > 0 && (
								<span
									className="absolute inset-x-0 min-h-0.5 rounded-b-[3px] bg-muted-foreground/40"
									style={{ top: `${(1 - zero) * 100}%`, height: `${(zero - toRatio(-bar.unsubscribed, scale)) * 100}%` }}
								/>
							)}
							{bar.posted && (
								<span aria-hidden="true" className="absolute -bottom-1 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-violet-500" />
							)}
						</div>
					))}
				</div>
				<Suspense fallback={null}>
					<ChartHover points={points} band={1 / bars.length} />
				</Suspense>
			</ChartFrame>
		</div>
	);
}

// "Dec 17", "Wed, Dec 17", "Dec 17, 2 PM".
function describeKey(key, unit, year, isShort = false) {
	const day = key.slice(0, 10);
	const options = isShort ? { month: "short", day: "numeric" } : { weekday: "short", month: "short", day: "numeric" };
	const label = formatDateKey(day, day.startsWith(year) ? options : { ...options, year: "numeric" });
	return unit === "hour" ? `${label}, ${formatHour(Number(key.slice(11)))}` : label;
}
