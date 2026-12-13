"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { deleteSponsorship, saveSponsorship } from "@/app/(app)/campaigns/sponsors/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/lib/toast";

const STATUSES = [
	{ value: "booked", label: "Booked" },
	{ value: "paid", label: "Paid" },
	{ value: "canceled", label: "Canceled" },
];

// Adds a sponsor of the open newsletter: their name, the issue's day, what they pay in pounds, and the readers it runs
// for. For the newsletter's admins.
export function FormSponsorship({ newsletterId }) {
	const [isPending, startTransition] = useTransition();
	const [key, setKey] = useState(0);

	function submit(event) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const pounds = Number.parseFloat(String(data.get("amount") || "0"));
		startTransition(async () => {
			const result = await saveSponsorship(newsletterId, {
				name: data.get("name"),
				runsOn: data.get("runsOn"),
				amountCents: Number.isFinite(pounds) ? Math.round(pounds * 100) : 0,
				status: data.get("status"),
				audience: data.get("audience"),
				url: data.get("url"),
			});
			if (result?.error) return void toast.error(result.error);
			toast.success("Sponsor added");
			setKey((value) => value + 1);
		});
	}

	return (
		<form key={key} onSubmit={submit} className="grid gap-3 rounded-xl p-4 shadow-border sm:grid-cols-6 sm:items-end">
			<Field label="Sponsor" className="sm:col-span-2">
				<Input name="name" required maxLength={100} placeholder="The Corner Café" />
			</Field>
			<Field label="Issue day">
				<Input name="runsOn" type="date" required />
			</Field>
			<Field label="Amount (£)">
				<Input name="amount" type="number" min="0" step="0.01" inputMode="decimal" placeholder="35" />
			</Field>
			<Field label="Status">
				<select name="status" defaultValue="booked" className="h-9 rounded-md border bg-transparent px-2 text-sm">
					{STATUSES.map((status) => (
						<option key={status.value} value={status.value}>
							{status.label}
						</option>
					))}
				</select>
			</Field>
			<Field label="Readers (tag)">
				<Input name="audience" maxLength={40} placeholder="Everyone" />
			</Field>
			<Field label="Link" className="sm:col-span-5">
				<Input name="url" type="url" maxLength={500} placeholder="https://" />
			</Field>
			<Button type="submit" disabled={isPending}>
				{isPending ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Plus data-icon="inline-start" />}
				Add sponsor
			</Button>
		</form>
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
export function ControlsSponsorship({ newsletterId, id, status }) {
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
			<Button variant="ghost" size="icon-sm" aria-label="Remove" disabled={isPending} onClick={() => run(() => deleteSponsorship(id))}>
				{isPending ? <Loader2 className="animate-spin" /> : <Trash2 />}
			</Button>
		</span>
	);
}
