import { buildArchiveFeed, FEED_ISSUES } from "@/lib/archive-feed";
import { getArchiveNewsletter, listArchiveIssues } from "@/lib/archive-data";
import { getArchiveUrls } from "@/lib/archive-hosts";

export const revalidate = 3600;

export async function GET(_request, { params }) {
	const newsletter = await getArchiveNewsletter((await params).slug);
	if (!newsletter) return new Response("Not found", { status: 404 });

	const issues = await listArchiveIssues(newsletter, { limit: FEED_ISSUES });
	return new Response(buildArchiveFeed({ newsletter, urls: getArchiveUrls(newsletter), issues }), {
		headers: {
			"Content-Type": "application/rss+xml; charset=utf-8",
			"Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
		},
	});
}
