import BadgeStatus from "@/components/BadgeStatus";
import HeaderPage from "@/components/HeaderPage";
import PreviewEmail from "@/components/PreviewEmail";
import { getAuthorByline } from "@/lib/author-rules";
import { toPreviewFrame } from "@/lib/email-preview";
import { formatDateTime } from "@/lib/format";
import { renderEmail } from "@/lib/render-email";
import { withEmailSections } from "@/lib/sections";
import { getIssueWebUrl } from "@/lib/sending-rules";

// A draft or scheduled campaign as a viewer of the newsletter's team sees it (lib/team-rules.js): the email as it
// stands, without the editor, since viewers change nothing.
export default function CampaignViewOnly({ campaign, newsletter, timeZone }) {
	const { html } = renderEmail({
		format: campaign.format,
		markdown: campaign.markdown,
		html: campaign.format === "rich" ? withEmailSections(campaign.html) : campaign.html,
		subject: campaign.subject,
		previewText: campaign.previewText,
		newsletter,
		webUrl: getIssueWebUrl({ campaign, newsletter }),
		author: getAuthorByline(campaign.author, "email"),
	});
	return (
		<>
			<HeaderPage
				title={campaign.subject || "Untitled"}
				parent={{ label: "Campaigns", href: "/campaigns" }}
				meta={<BadgeStatus status={campaign.status} />}
				details={
					<p className="text-sm text-muted-foreground">
						{campaign.status === "scheduled" && campaign.scheduledAt
							? `Goes out ${formatDateTime(campaign.scheduledAt, timeZone)}. `
							: ""}
						You can view this issue. Admins and members edit it.
					</p>
				}
			/>
			<div className="animate-enter">
				<PreviewEmail
					html={toPreviewFrame(html)}
					fit="content"
					subject={campaign.subject}
					previewText={campaign.previewText}
					sender={{ name: newsletter.name, fromName: newsletter.fromName, fromEmail: newsletter.fromEmail, imageUrl: newsletter.imageUrl }}
				/>
			</div>
		</>
	);
}
