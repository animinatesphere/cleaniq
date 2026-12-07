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
});

module.exports = mongoose.model("ColdLeadSource", coldLeadSourceSchema);
