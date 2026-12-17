"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { Globe, HandCoins, Loader2 } from "lucide-react";
import { listIssueSponsors, placeSponsorship } from "@/app/(app)/campaigns/sponsors/actions";
import ImageFavicon from "@/components/ImageFavicon";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateKey } from "@/lib/time-zone";
import { toSponsorBlock } from "@/lib/sponsor-block";
import { toast } from "@/lib/toast";

const DAY = { weekday: "short", day: "numeric", month: "short" };

// The Sponsor block: picks one of the newsletter's sponsors (app/(app)/campaigns/sponsors) and gives their ad, as the
// editor's blocks (lib/sponsor-block.js), to onInsert(content). The issue's links to them then count as their clicks.
export default function DialogPickSponsor({ open, onOpenChange, newsletterId, campaignId, onInsert }) {
	const [sponsors, setSponsors] = useState(null);
	const [pendingId, setPendingId] = useState(null);
	const [isPending, startTransition] = useTransition();

	useEffect(() => {
		if (!open) return;
		let isCurrent = true;
		listIssueSponsors(newsletterId).then((result) => {
			if (!isCurrent) return;
			if (result?.error) {
				toast.error(result.error);
				onOpenChange(false);
				return;
			}
			setSponsors(result.sponsorships);
		});
		return () => {
			isCurrent = false;
		};
	}, [open, newsletterId, onOpenChange]);

	function pick(sponsor) {
		setPendingId(sponsor.id);
		startTransition(async () => {
			onInsert(toSponsorBlock(sponsor));
			onOpenChange(false);
			if (!campaignId) return;
			const result = await placeSponsorship(sponsor.id, campaignId);
			if (result?.error) toast.error(result.error);
		});
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent aria-describedby={undefined} className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Add a sponsor</DialogTitle>
				</DialogHeader>
				{sponsors === null ? (
					<div className="grid h-24 place-items-center">
						<Loader2 className="size-4 animate-spin text-muted-foreground" />
					</div>
				) : sponsors.length === 0 ? (
					<div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground">
						<HandCoins className="size-5" />
						<p>
							No sponsors coming up. Add one on <Link href="/campaigns/sponsors" className="underline underline-offset-2">Sponsors</Link>.
						</p>
					</div>
				) : (
					<ul className="-mx-2 max-h-[min(22rem,55dvh)] overflow-y-auto overscroll-contain">
						{sponsors.map((sponsor, index) => (
							<li key={sponsor.id}>
								<button
									type="button"
									autoFocus={index === 0}
									disabled={isPending}
									onClick={() => pick(sponsor)}
									className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-60"
								>
									{readHost(sponsor.url) ? <ImageFavicon domain={readHost(sponsor.url)} size={20} /> : <Globe className="size-5 text-muted-foreground" />}
									<span className="min-w-0 flex-1">
										<span className="block truncate font-medium">{sponsor.name}</span>
										<span className="block truncate text-xs text-muted-foreground">
											{formatDateKey(sponsor.runsOn, DAY)}
											{sponsor.headline ? ` · ${sponsor.headline}` : ""}
										</span>
									</span>
									{isPending && pendingId === sponsor.id && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
								</button>
							</li>
						))}
					</ul>
				)}
			</DialogContent>
		</Dialog>
	);
}

function readHost(url) {
	try {
		return new URL(url).hostname;
	} catch {
		return null;
	}
}
