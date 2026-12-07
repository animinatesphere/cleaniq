// Free second lead source: OpenStreetMap (via the public Overpass API). Finds local businesses in a
// town that list a website or email on the map (offices, estate agents, dentists, nurseries, gyms,
// hotels…). OpenStreetMap data is free to use (© OpenStreetMap contributors, ODbL).
// Business types use the same codes as the Companies House search (UK SIC codes), plus a few
// map-only ones ("map:offices"…). Tests replace `lib.fetch`.
const lib = { fetch: (...a) => fetch(...a) };

// Public map servers, tried in turn when one is busy.
const OVERPASS = () => (process.env.OVERPASS_URL ? [process.env.OVERPASS_URL] : ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"]);
const UA = "CleaniqLeadFinder/1.0 (+https://www.cleaniqservices.com)";

// Business type → OpenStreetMap tags.
const KINDS = {
  "68310": ['["office"="estate_agent"]', '["shop"="estate_agent"]'],
  "68320": ['["office"="property_management"]', '["office"="estate_agent"]'],
  "55209": ['["tourism"~"^(apartment|guest_house|chalet)$"]'],
  "55100": ['["tourism"~"^(hotel|hostel|motel)$"]'],
  "86230": ['["amenity"="dentist"]', '["healthcare"="dentist"]'],
  "86210": ['["amenity"~"^(doctors|clinic)$"]'],
  "88910": ['["amenity"~"^(kindergarten|childcare)$"]'],
  "93130": ['["leisure"~"^(fitness_centre|sports_centre)$"]'],
  "69201": ['["office"~"^(accountant|tax_advisor)$"]'],
  "69102": ['["office"~"^(lawyer|notary)$"]'],
  "map:offices": ['["office"]'],
  "map:food": ['["amenity"~"^(restaurant|cafe|pub|bar)$"]'],
  "map:salons": ['["shop"~"^(hairdresser|beauty)$"]'],
};
const LABELS = {
  "68310": "Estate and letting agents", "68320": "Property management", "55209": "Holiday lets and short stays",
  "55100": "Hotels", "86230": "Dentists", "86210": "GP surgeries and clinics", "88910": "Nurseries", "93130": "Gyms",
  "69201": "Accountants", "69102": "Solicitors", "map:offices": "Offices", "map:food": "Restaurants, cafes and pubs",
  "map:salons": "Hair and beauty salons",
};
// Only places that list a way to reach them (one line per key: much faster than a key pattern).
const CONTACT_KEYS = ["website", "contact:website", "email", "contact:email"];

function buildQuery(area, types) {
  const name = String(area).replace(/[^A-Za-z \-']/g, "").trim();
  const filters = [...new Set(types.flatMap((t) => KINDS[t] || []))];
  if (!name || !filters.length) return null;
  const lines = filters.flatMap((f) => CONTACT_KEYS.map((k) => `nwr(area.a)${f}["${k}"];`)).join("");
  return `[out:json][timeout:170];area["boundary"="administrative"]["admin_level"~"^(6|8)$"]["name"~"^(City of |Metropolitan Borough of |Borough of )?${name}$",i]->.a;(${lines});out tags 3000;`;
}

function kindOf(tags, types) {
  for (const t of types) {
    for (const f of KINDS[t] || []) {
      const [, k, op, v] = f.match(/^\["([^"]+)"(?:(=|~)"([^"]*)")?\]$/) || [];
      if (!k || tags[k] == null) continue;
      if (!op || (op === "=" && tags[k] === v) || (op === "~" && new RegExp(v).test(tags[k]))) return LABELS[t] || t;
    }
  }
  return "";
}

async function runQuery(q, start = 0) {
  let last = "";
  const servers = OVERPASS();
  // Searches running together start on different servers, so no one server gets them all.
  for (const url of servers.slice(start % servers.length).concat(servers.slice(0, start % servers.length))) {
    try {
      const res = await lib.fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA, Accept: "application/json" },
        body: `data=${encodeURIComponent(q)}`,
        signal: AbortSignal.timeout(180000),
      });
      if (!res.ok) { last = `HTTP ${res.status}`; continue; }
      const text = await res.text();
      // A busy server sometimes answers "200" with an XML error page instead of results.
      try { return JSON.parse(text); } catch { last = "busy"; }
    } catch (err) {
      last = err.name === "TimeoutError" ? "too slow" : err.message;
    }
  }
  throw new Error(`OpenStreetMap search is busy (${last}), try again in a few minutes`);
}

function toBusiness(el, area, types) {
  const t = el.tags || {};
  if (!t.name) return null;
  return {
    id: `osm-${el.type}-${el.id}`,
    name: t.name,
    website: t.website || t["contact:website"] || t.url || "",
    email: String(t.email || t["contact:email"] || "").split(/[;,\s]/)[0],
    phone: t.phone || t["contact:phone"] || "",
    town: t["addr:city"] || t["addr:town"] || area,
    postcode: t["addr:postcode"] || "",
    address: [t["addr:housenumber"], t["addr:street"], t["addr:city"] || t["addr:town"], t["addr:postcode"]].filter(Boolean).join(" "),
    kind: kindOf(t, types),
  };
}

const CACHE_DAYS = 7;
const cacheModel = () => {
  const mongoose = require("mongoose");
  return mongoose.models.ColdMapCache || mongoose.model("ColdMapCache", new mongoose.Schema({ key: { type: String, unique: true }, businesses: Array, at: Date }));
};

/**
 * Businesses in `area` of the given types that list a website or email:
 * [{ id, name, website, email, phone, town, postcode, address, kind }].
 * One small search per type (big combined searches time out on the free servers), each remembered
 * for 7 days. Types that fail are skipped; it only fails when every type fails.
 */
async function searchMap(area, types) {
  const out = new Map();
  let ok = 0;
  let lastErr = null;
  const Cache = cacheModel();
  const lists = [];
  // Up to 3 business types at once (one per free server).
  const queue = types.map((type, i) => ({ type, i }));
  const worker = async (w) => {
    for (let job = queue.shift(); job; job = queue.shift()) lists[job.i] = await searchType(Cache, area, job.type, w);
  };
  await Promise.all([0, 1, 2].map(worker));
  for (const r of lists) {
    if (!r) continue;
    if (r.error) { lastErr = r.error; continue; }
    ok++;
    for (const b of r.list) if (!out.has(b.id)) out.set(b.id, b);
  }
  if (!ok && lastErr) throw lastErr;
  return [...out.values()];
}

async function searchType(Cache, area, type, server) {
  {
    const q = buildQuery(area, [type]);
    if (!q) return null;
    const key = `${String(area).toLowerCase().trim()}|${type}`;
    let list = null;
    const hit = await Cache.findOne({ key, at: { $gte: new Date(Date.now() - CACHE_DAYS * 864e5) } }).lean().catch(() => null);
    if (hit) list = hit.businesses;
    else {
      try {
        const data = await runQuery(q, server);
        list = (data.elements || []).map((el) => toBusiness(el, area, [type])).filter(Boolean);
        await Cache.updateOne({ key }, { $set: { businesses: list, at: new Date() } }, { upsert: true }).catch(() => {});
      } catch (err) {
        return { error: err };
      }
    }
    return { list };
  }
}

module.exports = { searchMap, buildQuery, KINDS, LABELS, lib };
