// Cold email protection rules (one document, key "main"), like Apollo's "Sending protection".
const mongoose = require("mongoose");

const coldSettingsSchema = new mongoose.Schema({
  key: { type: String, default: "main", unique: true },
  // Sending safeguards: pause a mailbox / campaign whose bounce rate (last 30 days) goes over the limit.
  autoPause: { type: Boolean, default: true },
  // Only send Monday–Friday, 8am–6pm UK time. Off = send any day, any time (still paced).
  businessHoursOnly: { type: Boolean, default: true },
  maxBounceRate: { type: Number, default: 3 },   // %
  minSendsBeforePause: { type: Number, default: 20 },
  // Who gets emailed
  skipRisky: { type: Boolean, default: false },  // shared/role addresses (info@, sales@)
  oneCampaignAtATime: { type: Boolean, default: true },
  oneCampaignDays: { type: Number, default: 30 },
  companySpacingHours: { type: Number, default: 24 }, // 0 = off; same company (domain), first emails only
  // Warm-up network: our mailboxes email each other, rescue those emails from spam and reply.
  warmupNetwork: { type: Boolean, default: true },
  warmupStart: { type: Number, default: 2 },    // warm-up emails a day on day 1
  warmupStep: { type: Number, default: 2 },     // + this many a day
  warmupMax: { type: Number, default: 20 },     // per mailbox per day, at most
  warmupReplyRate: { type: Number, default: 35 }, // % of warm-up emails that get an answer
  updatedAt: { type: Date, default: () => new Date() },
});

module.exports = mongoose.model("ColdSettings", coldSettingsSchema);
