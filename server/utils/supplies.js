// Cleaning supplies (products, never equipment) brought by Cleaniq are charged PER HOUR of the clean. The price is
// the "Cleaning Supply" line in admin → Services (e.g. £2.50 an hour); if that line is missing, the
// supplies fee in admin → AI settings is used as the hourly price.
const Service = require("../models/Service");

const SUPPLY_NAME = /^cleaning suppl/i;

/** £ per hour for supplies (0 = free). */
// Fixed by the owner: £2.50 per hour of the clean, everywhere (booking, quotes, AI receptionist).
const SUPPLIES_PER_HOUR = 2.5;

async function suppliesRate() {
  return SUPPLIES_PER_HOUR;
  /* Old way, kept to put back: price from admin → Services → "Cleaning Supply", then AI settings.
  const s = await Service.findOne({ region: "UK", name: SUPPLY_NAME }).lean().catch(() => null);
  if (s && Number.isFinite(Number(s.rate))) return Math.max(0, Number(s.rate));
  const settings = await require("../models/AiSettings").get().catch(() => ({}));
  return Math.max(0, Number(settings?.suppliesFee ?? 0) || 0);
  */
}

module.exports = { suppliesRate, SUPPLY_NAME, SUPPLIES_PER_HOUR };
