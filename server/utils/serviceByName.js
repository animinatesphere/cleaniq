// Finds a service in admin → Services by name. Bookings and regular cleans keep the service name
// they were made with, so when a service is renamed in admin, the old name still finds it
// (cleaner pay, regular-clean charges, offers and "What's included" stay right).
const Service = require("../models/Service");

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Old name → how to find the service now. Add a line here if a service is renamed again.
const FORMER_NAMES = [
  // 2026-12-20: "Standard House Cleaning" was renamed "Standard Regular Cleaning".
  { old: /^standard house clean(ing)?$/i, now: (s) => s.category === "Base" && /^standard\b/i.test(s.name) && !/one.?off/i.test(s.name) },
  // One-off standard cleans are saved as "Standard One-off Cleaning" (utils/oneOffName.js): it is
  // the standard service at its one-off price. A real service with this name in admin wins.
  { old: /^standard one.?off clean(ing)?$/i, now: (s) => s.category === "Base" && /^standard\b/i.test(s.name) && !/one.?off/i.test(s.name) },
];

/** The service's new-name match for a name that is no longer in admin, or null. */
function formerMatch(name, list) {
  const rule = FORMER_NAMES.find((r) => r.old.test(String(name || "").trim()));
  return rule ? list.find(rule.now) || null : null;
}

async function findServiceByName(name) {
  const n = String(name || "").trim();
  if (!n) return null;
  const matches = await Service.find({ name: new RegExp(`^${esc(n)}$`, "i") }).lean();
  const hit = matches.find((x) => x.category === "Base") || matches[0];
  if (hit) return hit;
  if (!FORMER_NAMES.some((r) => r.old.test(n))) return null;
  return formerMatch(n, await Service.find({ category: "Base" }).lean());
}

module.exports = { findServiceByName, formerMatch };
