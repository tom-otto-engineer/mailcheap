"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Columns3, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CONTACT_COLUMNS_COOKIE, MAX_CONTACT_COLUMNS, toColumnsCookie } from "@/lib/contact-columns";

// The contacts list's Columns menu: the source and the account's fields, each a column of the table once ticked. The
// choice is kept in a cookie (lib/contact-columns.js) for this browser. options: [{ id, label }], shown: the ids ticked.
export default function MenuContactColumns({ options, shown }) {
	const router = useRouter();
	const [isPending, startTransition] = useTransition();
	const isFull = shown.length >= MAX_CONTACT_COLUMNS;

	function toggle(id, isChecked) {
		const ids = isChecked ? [...shown, id] : shown.filter((shownId) => shownId !== id);
		saveColumns(ids);
		startTransition(() => router.refresh());
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="icon" aria-label="Columns" className="relative z-10 size-8">
					{isPending ? <Loader2 className="animate-spin" /> : <Columns3 />}
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="min-w-48">
				<DropdownMenuLabel>Columns</DropdownMenuLabel>
				<DropdownMenuSeparator />
				{options.map((option) => {
					const isChecked = shown.includes(option.id);
					return (
						<DropdownMenuCheckboxItem
							key={option.id}
							checked={isChecked}
							disabled={!isChecked && isFull}
							onCheckedChange={(checked) => toggle(option.id, checked)}
							onSelect={(event) => event.preventDefault()}
						>
							{option.label}
						</DropdownMenuCheckboxItem>
					);
				})}
				{options.length === 1 && (
					<p className="px-2 py-1.5 text-xs text-muted-foreground">Contact fields you add show here too.</p>
				)}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function saveColumns(ids) {
	document.cookie = `${CONTACT_COLUMNS_COOKIE}=${encodeURIComponent(toColumnsCookie(ids))}; path=/; max-age=31536000; samesite=lax`;
}
