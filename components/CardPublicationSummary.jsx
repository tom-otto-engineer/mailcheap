import BadgeChange from "@/components/BadgeChange";
import CardLastPost from "@/components/CardLastPost";
import ChartGrowth from "@/components/ChartGrowth";
import ListLegend from "@/components/ListLegend";
import { formatSigned } from "@/lib/format";

// The overview's top, laid out like beehiiv's dashboard: four numbers with their change from the period before (tiles:
// { label, value, change }), each point's signups and unsubscribes (bars, net), and the last post (performance).
export default function CardPublicationSummary({ firstName, tiles, versus, net, bars, unit, performance, source }) {
	return (
		<div className="flex flex-col gap-4 animate-fade-in">
			<div className="flex flex-col gap-5 rounded-2xl bg-card p-5 shadow-border sm:p-6">
				<div className="flex flex-col gap-1">
					<h2 className="text-lg font-medium">{firstName ? `Hi ${firstName}` : "Hi"}</h2>
					<p className="text-sm text-muted-foreground">Here&apos;s how your publication is doing</p>
				</div>
				<dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
					{tiles.map((tile) => (
						<div key={tile.label} className="flex flex-col gap-2 rounded-xl p-4 shadow-border">
							<span className="min-h-6">
								<BadgeChange change={tile.change} label={versus} />
							</span>
							<dt className="text-sm text-muted-foreground">{tile.label}</dt>
							<dd className="text-3xl font-semibold tracking-tight tabular-nums">{tile.value ?? "–"}</dd>
						</div>
					))}
				</dl>
				{source === "beehiiv" && (
					<p className="text-xs text-muted-foreground">Open and click-to-open rates come from beehiiv, which sends this newsletter until its switch.</p>
				)}
			</div>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<div className="flex flex-col gap-4 rounded-2xl bg-card p-5 shadow-border sm:p-6">
					<div className="flex flex-col gap-1">
						<h2 className="font-medium">Subscriber growth</h2>
						<p className="text-3xl font-semibold tracking-tight tabular-nums">{formatSigned(net)}</p>
					</div>
					<ChartGrowth bars={bars} unit={unit} />
					<ListLegend
						items={[
							{ swatch: "post", label: "Posts sent" },
							{ swatch: "subscribed", label: "Subscribed" },
							{ swatch: "unsubscribed", label: "Unsubscribed" },
						]}
					/>
				</div>
				<CardLastPost performance={performance} source={source} />
			</div>
		</div>
	);
}
