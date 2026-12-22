// One-off standard cleans are saved as "Standard One-off Cleaning", so everyone (admin, emails,
// invoices, cleaner app, customer app) sees what they are. There is no such service in
// admin → Services: it is the standard service at its one-off price, and serviceByName.js
// finds the standard service for this name (prices, cleaner pay, "What's included").
const ONE_OFF_STANDARD = "Standard One-off Cleaning";
const STANDARD_REGULAR = "Standard Regular Cleaning";

const isStandardRegularName = (n) => /^standard (regular|house) clean(ing)?$/i.test(String(n || "").trim());
const isOneOffStandardName = (n) => /^standard one.?off clean(ing)?$/i.test(String(n || "").trim());
const isOnce = (f) => /^(once|one.?off)$/i.test(String(f || "").trim());
const isRepeat = (f) => /^(weekly|fortnightly|monthly|quarterly|every\b)/i.test(String(f || "").trim());

/** The name a booking should be saved with, or the same name if nothing needs changing. */
function serviceNameFor(service, frequency) {
  if (isStandardRegularName(service) && isOnce(frequency)) return ONE_OFF_STANDARD;
  if (isOneOffStandardName(service) && isRepeat(frequency)) return STANDARD_REGULAR;
  return service;
}

module.exports = { ONE_OFF_STANDARD, STANDARD_REGULAR, serviceNameFor, isOneOffStandardName, isStandardRegularName };
