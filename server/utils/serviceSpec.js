// "What's included" for a booking: the same cleaning specification customers see when they book
// (admin → Services → the service → What's included). Shown to the cleaner on the job and to the
// customer on their booking, so everyone works from the same list.
const Service = require("../models/Service");

let cache = { at: 0, list: [] };
const TTL = 60 * 1000;

async function services() {
  if (Date.now() - cache.at < TTL) return cache.list;
  const list = await Service.find({ region: "UK" }).select("name spec category").lean().catch(() => []);
  cache = { at: Date.now(), list };
  return list;
}

const clean = (spec) => (Array.isArray(spec) ? spec : [])
  .filter((r) => r && (r.title || r.text))
  .map((r) => ({ title: String(r.title || ""), text: String(r.text || "") }));

const norm = (s) => String(s || "").trim().toLowerCase();

// The service's spec, matched by name ("Deep Cleaning"); a booking named with extra words
// ("Deep Cleaning – weekly") still matches the service it starts with.
async function specFor(serviceName) {
  const n = norm(serviceName);
  if (!n) return [];
  const list = await services();
  const hit = list.find((s) => norm(s.name) === n)
    || list.filter((s) => s.category === "Base" && norm(s.name) && n.startsWith(norm(s.name)))
      .sort((a, b) => norm(b.name).length - norm(a.name).length)[0]
    || require("./serviceByName").formerMatch(serviceName, list); // renamed in admin since the booking
  return hit ? clean(hit.spec) : [];
}

// Adds serviceSpec to each booking (one lookup per service name).
async function withSpecs(bookings) {
  const names = [...new Set(bookings.map((b) => b.service).filter(Boolean))];
  const map = new Map(await Promise.all(names.map(async (n) => [n, await specFor(n)])));
  return bookings.map((b) => ({ ...b, serviceSpec: map.get(b.service) || [] }));
}

module.exports = { specFor, withSpecs, _reset: () => { cache = { at: 0, list: [] }; } };
