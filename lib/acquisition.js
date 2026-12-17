import { CONTACT_SOURCES } from "@/lib/segments";

// Where a contact came from in one line, the way beehiiv's subscribers list writes it: "api: email_signup / signup",
// the channel, then the UTM source and medium. A reader copied from beehiiv keeps beehiiv's channel; one who signed up
// with Ombak has its own source as the channel, or "api" with the source an app gave when there's no UTM source.
export function describeAcquisition(contact) {
	const utmSource = contact?.signup?.utmSource;
	const utmMedium = contact?.signup?.utmMedium;
	const source = typeof contact?.source === "string" ? contact.source : "";
	const known = Object.hasOwn(CONTACT_SOURCES, source);
	const channel = contact?.beehiiv?.channel || (known ? CONTACT_SOURCES[source].label : source ? "api" : "");
	const first = utmSource || (!known && source && source !== "beehiiv" ? source : "");
	const detail = [first, utmMedium].filter(Boolean).join(" / ");
	if (!channel) return detail || null;
	return detail ? `${channel}: ${detail}` : channel;
}
