import mongoose from "mongoose";
import { requestModel } from "../lib/db.js";
import { accountScoped } from "../lib/account-scope.js";

// A sponsor of one of a newsletter's issues (lib/actions/sponsorships.js): who, the day the issue goes out, what they
// pay and whether they paid, for the Sponsors page and the overview's earnings. audience: the readers it runs for, a
// tag, like a city, when it isn't everyone. headline, body, imageUrl and ctaLabel: the ad the editor's Sponsor block puts
// in an issue (lib/sponsor-block.js), and campaignId the issue it was last put in, whose links count as its clicks.
// externalId: the booking's ID in the app that sold it, so syncing it again updates the same one. A removed one is
// kept with deletedAt, like every customer document.
const sponsorshipSchema = new mongoose.Schema(
	{
		newsletterId: { type: mongoose.Schema.Types.ObjectId, ref: "Newsletter", required: true, immutable: true },
		name: { type: String, required: true, trim: true },
		url: { type: String, trim: true },
		runsOn: { type: Date, required: true },
		amountCents: { type: Number, default: 0, min: 0 },
		currency: { type: String, default: "GBP", uppercase: true, trim: true },
		status: { type: String, enum: ["booked", "paid", "canceled"], default: "booked" },
		audience: { type: String, trim: true },
		note: { type: String, trim: true },
		headline: { type: String, trim: true },
		body: { type: String, trim: true },
		imageUrl: { type: String, trim: true },
		ctaLabel: { type: String, trim: true },
		campaignId: { type: mongoose.Schema.Types.ObjectId, ref: "Campaign" },
		externalId: { type: String, trim: true },
		deletedAt: { type: Date },
	},
	{ timestamps: true }
);

sponsorshipSchema.plugin(accountScoped);
sponsorshipSchema.index({ accountId: 1, newsletterId: 1, runsOn: -1 });
sponsorshipSchema.index({ accountId: 1, campaignId: 1 }, { partialFilterExpression: { campaignId: { $exists: true } } });
sponsorshipSchema.index(
	{ accountId: 1, newsletterId: 1, externalId: 1 },
	{ unique: true, partialFilterExpression: { externalId: { $type: "string" } } }
);

export default requestModel(mongoose.models.Sponsorship || mongoose.model("Sponsorship", sponsorshipSchema));
