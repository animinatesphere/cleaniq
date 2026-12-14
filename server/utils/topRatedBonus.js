// Top-rated bonus: extra £/hr for cleaners whose customers rate them highly. Set by admin on the
// Staff Pay page (setting "topRatedBonus"). A cleaner qualifies with an average of at least
// minRating stars from at least minRatings ratings, so one lucky 5★ isn't enough.
const SystemSetting = require("../models/SystemSetting");
const { workerStats } = require("./workerStats");

const DEFAULTS = { amount: 0, minRating: 4.8, minRatings: 5 };

async function bonusSettings() {
  const s = await SystemSetting.findOne({ key: "topRatedBonus" }).lean().catch(() => null);
  const v = s?.value || {};
  return {
    amount: Math.max(0, Number(v.amount) || 0),
    minRating: Number(v.minRating) >= 1 && Number(v.minRating) <= 5 ? Number(v.minRating) : DEFAULTS.minRating,
    minRatings: Number(v.minRatings) >= 1 ? Math.floor(Number(v.minRatings)) : DEFAULTS.minRatings,
  };
}

function qualifies(settings, rating, ratingCount) {
  return settings.amount > 0 && rating != null && rating >= settings.minRating && ratingCount >= settings.minRatings;
}

// The bonus (£/hr) this cleaner gets right now, with the figures behind it.
async function bonusFor(workerId) {
  const settings = await bonusSettings();
  if (!settings.amount) return { bonus: 0, settings };
  const stats = await workerStats(workerId);
  const ok = stats && qualifies(settings, stats.rating, stats.ratingCount);
  return { bonus: ok ? settings.amount : 0, settings, rating: stats?.rating ?? null, ratingCount: stats?.ratingCount || 0 };
}

// The cleaner's personal pay rate (£/hr) set by admin, or null when they're on the normal rates.
async function personalRateFor(workerId) {
  if (!workerId) return null;
  const w = await require("../models/Worker").findById(workerId).select("payRate").lean().catch(() => null);
  return Number(w?.payRate) > 0 ? Number(w.payRate) : null;
}

// The job's normal rate, without any bonus or personal rate on it.
const baseRateOf = (booking) => (booking.workerRatePersonal
  ? Number(booking.workerRateBase) || 0
  : (Number(booking.workerRate) || 0) - (Number(booking.workerRateBonus) || 0));

// Put the cleaner's pay on a booking they're taking (or take it off when they're not):
// their personal rate if admin set one, otherwise the job's base rate + top-rated bonus.
async function applyBonus(booking, workerId) {
  const base = baseRateOf(booking);
  const personal = await personalRateFor(workerId);
  if (personal) {
    booking.workerRatePersonal = true;
    booking.workerRateBase = base > 0 ? base : null;
    booking.workerRateBonus = 0;
    booking.workerRate = personal;
    return 0;
  }
  booking.workerRatePersonal = false;
  booking.workerRateBase = null;
  const { bonus } = workerId ? await bonusFor(workerId) : { bonus: 0 };
  booking.workerRateBonus = bonus;
  if (base > 0 || bonus > 0) booking.workerRate = Math.round((base + bonus) * 100) / 100;
  return bonus;
}

module.exports = { bonusSettings, bonusFor, applyBonus, qualifies, personalRateFor, baseRateOf, DEFAULTS };
