const mongoose = require("mongoose");

// Lead bank: businesses whose email the lead finder has already found (overnight), waiting to be
// added to Contacts. "Find new contacts" takes from here first, so it fills in seconds.
const coldLeadBankSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true }, // company number or OpenStreetMap id
  email: { type: String, required: true, lowercase: true, trim: true },
  firstName: { type: String, default: "" },
  lastName: { type: String, default: "" },
  company: { type: String, default: "" },
  businessType: { type: String, default: "" },
  area: { type: String, default: "" }, // the area searched, lower case (e.g. "salford")
  source: { type: String, default: "" }, // "Companies House" | "OpenStreetMap"
  extra: { type: Map, of: String, default: {} },
  foundAt: { type: Date, default: () => new Date() },
  takenAt: { type: Date, default: null },
});

coldLeadBankSchema.index({ takenAt: 1, businessType: 1, area: 1, foundAt: -1 });
coldLeadBankSchema.index({ email: 1 });

module.exports = mongoose.model("ColdLeadBank", coldLeadBankSchema);
