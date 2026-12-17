import HeaderPage from "@/components/HeaderPage";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
	return (
		<>
			<HeaderPage title="Unsubscribes and bounces" parent={{ label: "Contacts", href: "/contacts" }} />
			<Skeleton className="mb-4 h-11 w-full rounded-lg" />
			<Skeleton className="h-96 w-full rounded-xl" />
		</>
	);
}
