// Companies the lead finder (n8n + Companies House) has already looked at, so the same company
// isn't checked again for 90 days. One row per company number.
const mongoose = require("mongoose");

const coldLeadSourceSchema = new mongoose.Schema({
  companyNumber: { type: String, required: true, unique: true },
  company: String,
  website: String,
  email: String,
  result: { type: String, enum: ["found", "no_website", "no_email"], default: "no_email" },
  checkedAt: { type: Date, default: () => new Date() },
  // For "Look again" (utils/lookAgain.js): what we knew about the business, and when the real
  // browser last looked at its website.
  details: { type: mongoose.Schema.Types.Mixed, default: undefined },
  area: String,
  browserCheckedAt: Date,
  browserTries: { type: Number, default: 0 },
  // When Google Maps was asked for the website of a company that had none (utils/googleMaps.js).
  googleCheckedAt: Date,
});

coldLeadSourceSchema.index({ result: 1, browserCheckedAt: 1, checkedAt: -1 });
coldLeadSourceSchema.index({ result: 1, googleCheckedAt: 1, checkedAt: -1 });

module.exports = mongoose.model("ColdLeadSource", coldLeadSourceSchema);
