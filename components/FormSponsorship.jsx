"use client";

import { useState, useTransition } from "react";
import { Loader2, PenLine, Plus, Trash2 } from "lucide-react";
import { deleteSponsorship, saveSponsorship } from "@/app/(app)/campaigns/sponsors/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/lib/toast";

const STATUSES = [
	{ value: "booked", label: "Booked" },
	{ value: "paid", label: "Paid" },
	{ value: "canceled", label: "Canceled" },
];

// Adds a sponsor of the open newsletter, or changes one (sponsorship): their name, the issue's day, what they pay in
// pounds, the readers it runs for, and the ad the editor's Sponsor block puts in the issue. For the newsletter's admins.
export function FormSponsorship({ newsletterId, sponsorship = null, onSaved }) {
	const [isPending, startTransition] = useTransition();
	const [key, setKey] = useState(0);
	const values = sponsorship ?? {};

	function submit(event) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const pounds = Number.parseFloat(String(data.get("amount") || "0"));
		startTransition(async () => {
			const result = await saveSponsorship(newsletterId, {
				...(sponsorship && { id: sponsorship.id }),
				name: data.get("name"),
				runsOn: data.get("runsOn"),
				amountCents: Number.isFinite(pounds) ? Math.round(pounds * 100) : 0,
				status: data.get("status"),
				audience: data.get("audience"),
				url: data.get("url"),
				headline: data.get("headline"),
				body: data.get("body"),
				ctaLabel: data.get("ctaLabel"),
				imageUrl: data.get("imageUrl"),
			});
			if (result?.error) return void toast.error(result.error);
			toast.success(sponsorship ? "Sponsor saved" : "Sponsor added");
			if (!sponsorship) setKey((value) => value + 1);
			onSaved?.();
		});
	}

	return (
		<form key={key} onSubmit={submit} className={sponsorship ? "grid gap-3 sm:grid-cols-6 sm:items-end" : "grid gap-3 rounded-xl p-4 shadow-border sm:grid-cols-6 sm:items-end"}>
			<Field label="Sponsor" className="sm:col-span-2">
				<Input name="name" required maxLength={100} placeholder="The Corner Café" defaultValue={values.name} />
			</Field>
			<Field label="Issue day">
				<Input name="runsOn" type="date" required defaultValue={values.runsOn} />
			</Field>
			<Field label="Amount (£)">
				<Input
					name="amount"
					type="number"
					min="0"
					step="0.01"
					inputMode="decimal"
					placeholder="35"
					defaultValue={values.amountCents ? values.amountCents / 100 : undefined}
				/>
			</Field>
			<Field label="Status">
				<select name="status" defaultValue={values.status ?? "booked"} className="h-9 rounded-md border bg-transparent px-2 text-sm">
					{STATUSES.map((status) => (
						<option key={status.value} value={status.value}>
							{status.label}
						</option>
					))}
				</select>
			</Field>
			<Field label="Readers (tag)">
				<Input name="audience" maxLength={40} placeholder="Everyone" defaultValue={values.audience ?? ""} />
			</Field>
			<Field label="Link" className="sm:col-span-6">
				<Input name="url" type="url" maxLength={500} placeholder="https://" defaultValue={values.url ?? ""} />
			</Field>
			<Field label="Headline" className="sm:col-span-4">
				<Input name="headline" maxLength={200} placeholder="Their name" defaultValue={values.headline ?? ""} />
			</Field>
			<Field label="Button" className="sm:col-span-2">
				<Input name="ctaLabel" maxLength={60} placeholder="Learn more" defaultValue={values.ctaLabel ?? ""} />
			</Field>
			<Field label="Copy" className="sm:col-span-6">
				<Textarea name="body" maxLength={3000} rows={3} defaultValue={values.body ?? ""} />
			</Field>
			<Field label="Image or logo" className="sm:col-span-5">
				<Input name="imageUrl" type="url" maxLength={1000} placeholder="https://" defaultValue={values.imageUrl ?? ""} />
			</Field>
			<Button type="submit" disabled={isPending}>
				{isPending ? <Loader2 data-icon="inline-start" className="animate-spin" /> : !sponsorship && <Plus data-icon="inline-start" />}
				{sponsorship ? "Save" : "Add sponsor"}
			</Button>
		</form>
	);
}

// A sponsor's details and ad, changed in a dialog. For the newsletter's admins.
export function ButtonEditSponsorship({ newsletterId, sponsorship }) {
	const [isOpen, setIsOpen] = useState(false);

	return (
		<>
			<Button variant="ghost" size="icon-sm" aria-label="Edit" onClick={() => setIsOpen(true)}>
				<PenLine />
			</Button>
			<Dialog open={isOpen} onOpenChange={setIsOpen}>
				<DialogContent aria-describedby={undefined} className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>{sponsorship.name}</DialogTitle>
					</DialogHeader>
					<FormSponsorship newsletterId={newsletterId} sponsorship={sponsorship} onSaved={() => setIsOpen(false)} />
				</DialogContent>
			</Dialog>
		</>
	);
}

function Field({ label, className, children }) {
	return (
		<div className={`flex flex-col gap-1.5 ${className ?? ""}`}>
			<Label className="text-xs text-muted-foreground">{label}</Label>
			{children}
		</div>
	);
}

// A sponsor's status, changed in place, and its remove button. For the newsletter's admins.
export function ControlsSponsorship({ newsletterId, sponsorship }) {
	const { id, status } = sponsorship;
	const [isPending, startTransition] = useTransition();

	function run(action) {
		startTransition(async () => {
			const result = await action();
			if (result?.error) toast.error(result.error);
		});
	}

	return (
		<span className="flex items-center justify-end gap-1">
			<select
				aria-label="Status"
				value={status}
				disabled={isPending}
				onChange={(event) => run(() => saveSponsorship(newsletterId, { id, status: event.target.value }))}
				className="h-8 rounded-md border bg-transparent px-1.5 text-xs"
			>
				{STATUSES.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
			<ButtonEditSponsorship newsletterId={newsletterId} sponsorship={sponsorship} />
			<Button variant="ghost" size="icon-sm" aria-label="Remove" disabled={isPending} onClick={() => run(() => deleteSponsorship(id))}>
				{isPending ? <Loader2 className="animate-spin" /> : <Trash2 />}
			</Button>
		</span>
	);
}
