import CardSettings from "@/components/CardSettings";
import ImageFavicon from "@/components/ImageFavicon";
import TextEmpty from "@/components/TextEmpty";
import { describeAcquisition } from "@/lib/acquisition";
import { getCountryName } from "@/lib/countries";
import { formatDate, formatDateTime } from "@/lib/format";

const SIGNUP_UTMS = [
	{ key: "utmSource", label: "UTM source" },
	{ key: "utmMedium", label: "UTM medium" },
	{ key: "utmCampaign", label: "UTM campaign" },
	{ key: "utmContent", label: "UTM content" },
	{ key: "utmTerm", label: "UTM term" },
];

// Where a contact came from: the acquisition source as beehiiv writes it, the signup's UTM tags, pages and country,
// what they agreed to when an app signed them up, and how beehiiv last saw a reader copied from it.
export default function CardContactSignup({ contact, timeZone }) {
	return (
		<CardSettings title="Where they came from">
			<dl className="grid grid-cols-1 gap-x-6 gap-y-5 p-4 sm:grid-cols-2 lg:grid-cols-3">
				<Property label="Acquisition source">{describeAcquisition(contact) ?? <TextEmpty />}</Property>
				{SIGNUP_UTMS.map(({ key, label }) => (
					<Property key={key} label={label}>
						{contact.signup?.[key] ? <span className="truncate">{contact.signup[key]}</span> : <TextEmpty />}
					</Property>
				))}
				<Property label="Referrer">
					<TextUrl value={contact.signup?.referrer} />
				</Property>
				<Property label="Signup page">
					<TextUrl value={contact.signup?.landingPage} />
				</Property>
				<Property label="Country">
					{contact.country ? (getCountryName(contact.country) ?? contact.country) : <TextEmpty />}
				</Property>
				{contact.signupConsent && (
					<>
						<Property label="Consent">
							{contact.signupConsent.basis === "explicit" ? "Ticked a box" : "Added where no box is needed"}
							{contact.signupConsent.at && `, ${formatDateTime(contact.signupConsent.at, timeZone)}`}
						</Property>
						{contact.signupConsent.text && (
							<Property label="What they agreed to">
								<span className="line-clamp-3">{contact.signupConsent.text}</span>
							</Property>
						)}
						{(contact.signupConsent.region || contact.signupConsent.country) && (
							<Property label="Signed up from">
								{[contact.signupConsent.region, contact.signupConsent.country].filter(Boolean).join(", ")}
							</Property>
						)}
					</>
				)}
				{contact.beehiiv?.status && (
					<Property label="On beehiiv">
						<span className="truncate">
							{contact.beehiiv.status}
							{contact.beehiiv.seenAt && `, seen ${formatDate(contact.beehiiv.seenAt, timeZone)}`}
						</span>
					</Property>
				)}
			</dl>
		</CardSettings>
	);
}

function Property({ label, children }) {
	return (
		<div className="flex min-w-0 flex-col gap-1">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="flex min-h-5 min-w-0 items-center text-sm break-words">{children}</dd>
		</div>
	);
}

// A page address they came through, linked when it's a web address, with its site's favicon.
function TextUrl({ value }) {
	if (!value) return <TextEmpty />;
	let url = null;
	try {
		url = new URL(value);
	} catch {
		// Shown as text.
	}
	if (!url || !["http:", "https:"].includes(url.protocol)) return <span className="truncate">{value}</span>;
	return (
		<a href={url.href} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1.5 hover:underline">
			<ImageFavicon domain={url.hostname} size={14} />
			<span className="truncate">{url.host + url.pathname}</span>
		</a>
	);
}
