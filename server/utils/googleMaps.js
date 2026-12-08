// Google Maps as a lead source (Places API (New) Text Search, the official service — never scraping
// the Maps website). Google gives a business's website and phone, never an email: the website then
// goes through the same email search as every other lead.
//  - searchBusinesses(area, types): businesses of a type in a town, with websites (used by the
//    lead finder's map search, next to OpenStreetMap).
//  - findWebsite({ company, town, postcode }): the website of one company that had none (for the
//    Companies House companies where no website was found, see startWebsites()).
// Every Google request is counted. Admin sets a monthly limit (0 = off, the default), so nothing is
// charged until it is raised. Uses GOOGLE_PLACES_API_KEY (the same key as the website's reviews).
// Tests replace `lib.fetch`.
const SystemSetting = require("../models/SystemSetting");

const lib = { fetch: (...a) => fetch(...a) };
const KEY = "googleMapsLeads";
const URL_SEARCH = "https://places.googleapis.com/v1/places:searchText";
const FIELDS = "places.id,places.displayName,places.formattedAddress,places.websiteUri,places.nationalPhoneNumber,places.businessStatus";

// Business type (same codes as the lead finder) → what to ask Google.
const QUERIES = {
  "68310": ["estate agents", "letting agents"],
  "68320": ["property management companies"],
  "55209": ["holiday lets", "serviced apartments"],
  "55100": ["hotels"],
  "86230": ["dentists"],
  "86210": ["GP surgeries", "medical clinics"],
  "88910": ["nurseries"],
  "93130": ["gyms"],
  "69201": ["accountants"],
  "69102": ["solicitors"],
  "map:offices": ["offices", "coworking spaces"],
  "map:food": ["restaurants", "cafes"],
  "map:salons": ["hair salons", "beauty salons"],
};
const REPEAT_DAYS = 30;
const PAGES = 3; // Google gives at most 3 pages of 20 per search

const apiKey = () => process.env.GOOGLE_PLACES_API_KEY || "";
const month = () => new Date().toISOString().slice(0, 7);

async function load() {
  const v = (await SystemSetting.findOne({ key: KEY }).lean())?.value || {};
  const m = month();
  return { limit: Math.max(0, Number(v.limit) || 0), month: m, used: v.month === m ? Number(v.used) || 0 : 0 };
}

/** { keySet, limit, used, left, month } */
async function status() {
  const s = await load();
  return { keySet: Boolean(apiKey()), ...s, left: Math.max(0, s.limit - s.used) };
}

async function setLimit(limit) {
  const s = await load();
  const n = Math.max(0, Math.min(100000, Math.floor(Number(limit) || 0)));
  await SystemSetting.updateOne({ key: KEY }, { $set: { value: { limit: n, month: s.month, used: s.used }, updatedAt: new Date() } }, { upsert: true });
  return status();
}

// One request at a time takes a place in the monthly count (the API runs as one process).
let chain = Promise.resolve();
function takeOne() {
  const next = chain.then(async () => {
    if (!apiKey()) return false;
    const s = await load();
    if (s.used >= s.limit) return false;
    await SystemSetting.updateOne({ key: KEY }, { $set: { value: { limit: s.limit, month: s.month, used: s.used + 1 }, updatedAt: new Date() } }, { upsert: true });
    return true;
  });
  chain = next.catch(() => {});
  return next;
}

async function search(body) {
  if (!(await takeOne())) return null; // off, no key, or this month's limit reached
  const res = await lib.fetch(URL_SEARCH, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey(), "X-Goog-FieldMask": `${FIELDS},nextPageToken` },
    body: JSON.stringify({ regionCode: "GB", languageCode: "en", ...body }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google Maps ${res.status}: ${data?.error?.message || "error"}`);
  return data;
}

const POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;
function toBusiness(p, area, kind) {
  const address = String(p.formattedAddress || "").replace(/,\s*UK$|,\s*United Kingdom$/i, "");
  const pc = address.match(POSTCODE);
  const parts = address.split(",").map((x) => x.trim());
  const town = (parts.length >= 2 ? parts[parts.length - 1].replace(POSTCODE, "").trim() : "") || area;
  return {
    id: `g-${p.id}`,
    name: p.displayName?.text || "",
    website: p.websiteUri || "",
    email: "",
    phone: p.nationalPhoneNumber || "",
    town,
    postcode: pc ? `${pc[1]} ${pc[2]}`.toUpperCase() : "",
    address,
    kind,
    source: "Google Maps",
  };
}

/** Open businesses in `area` of the given types that have a website. Stops quietly at the monthly limit. */
async function searchBusinesses(area, types) {
  const { LABELS } = require("./mapSource");
  const name = String(area).replace(/[^A-Za-z \-']/g, "").trim();
  const out = new Map();
  if (!name) return [];
  // The same search is done at most once every 30 days (the businesses found are already in the lead finder).
  const doneDoc = (await SystemSetting.findOne({ key: `${KEY}:searched` }).lean())?.value || {};
  const recent = (k) => doneDoc[k.replace(/[.$]/g, "_")] && Date.now() - new Date(doneDoc[k.replace(/[.$]/g, "_")]).getTime() < REPEAT_DAYS * 864e5;
  for (const type of types) {
    for (const q of QUERIES[type] || []) {
      const k = `${name.toLowerCase()}|${q}`;
      if (recent(k)) continue;
      let pageToken = "";
      for (let page = 0; page < PAGES; page++) {
        const data = await search({ textQuery: `${q} in ${name}`, pageSize: 20, ...(pageToken ? { pageToken } : {}) });
        if (!data) return [...out.values()];
        if (!page) await SystemSetting.updateOne({ key: `${KEY}:searched` }, { $set: { [`value.${k.replace(/[.$]/g, "_")}`]: new Date(), updatedAt: new Date() } }, { upsert: true });
        for (const p of data.places || []) {
          if (!p.websiteUri || (p.businessStatus && p.businessStatus !== "OPERATIONAL")) continue;
          const b = toBusiness(p, name, LABELS[type] || type);
          if (b.name && !out.has(b.id)) out.set(b.id, b);
        }
        pageToken = data.nextPageToken || "";
        if (!pageToken) break;
      }
    }
  }
  return [...out.values()];
}

const outward = (pc) => String(pc || "").toUpperCase().replace(/\s+/g, "").slice(0, -3);
const area = (pc) => (outward(pc).match(/^[A-Z]+/) || [""])[0];

/** Is this Google place really the company? Its name must match, and it must be in the same area. */
function sameCompany(place, company, postcode, town) {
  const { keyWords } = require("./leadFinder");
  const want = keyWords(company).filter((w) => w.length > 1);
  const got = new Set(keyWords(place.displayName?.text || ""));
  if (!want.length) return false;
  const hits = want.filter((w) => got.has(w)).length;
  if (hits / want.length < (want.length <= 2 ? 1 : 0.67)) return false;
  const addr = String(place.formattedAddress || "");
  const pc = addr.match(POSTCODE);
  if (postcode && pc) return area(postcode) === area(pc[0]);
  return Boolean(town) && addr.toLowerCase().includes(String(town).toLowerCase());
}

/** The website of one company: null if Google doesn't know it or it doesn't match; undefined at the limit. */
async function findWebsite({ company, town, postcode }) {
  const where = [town, postcode].filter(Boolean).join(" ");
  if (!company || !where) return null;
  const data = await search({ textQuery: `${company.replace(/\b(ltd|limited)\b\.?/gi, "").trim()} ${where}`, pageSize: 5 });
  if (!data) return undefined; // off or this month's limit reached
  const hit = (data.places || []).find((p) => p.websiteUri && sameCompany(p, company, postcode, town));
  return hit ? { website: hit.websiteUri, phone: hit.nationalPhoneNumber || "" } : null;
}

// ── Companies with no website: look each one up on Google Maps, then search its website for an email.
let run = null; // { total, done, websites, found }
const waitingQuery = () => ({ result: "no_website", googleCheckedAt: null });

async function waitingWebsites() {
  const ColdLeadSource = require("../models/ColdLeadSource");
  return ColdLeadSource.countDocuments(waitingQuery());
}

const websitesStatus = () => (run ? { running: true, ...run } : { running: false });

async function checkOne(src) {
  const ColdLeadSource = require("../models/ColdLeadSource");
  const d = src.details || {};
  let town = d.town || src.area || "";
  let postcode = d.postcode || "";
  if (!postcode && /^[A-Z0-9]{8}$/i.test(src.companyNumber)) {
    const o = await require("./companiesHouse").office(src.companyNumber);
    if (o) { postcode = o.postcode; town = town || o.town; }
  }
  const hit = await findWebsite({ company: src.company, town, postcode });
  if (hit === undefined) return "stop";
  await ColdLeadSource.updateOne({ _id: src._id }, { $set: { googleCheckedAt: new Date() } });
  if (!hit) return "none";
  const details = { ...d, ...(town && !d.town ? { town } : {}), ...(postcode && !d.postcode ? { postcode } : {}), ...(hit.phone && !d.phone ? { phone: hit.phone } : {}) };
  await ColdLeadSource.updateOne({ _id: src._id }, { $set: { website: hit.website, result: "no_email", details } });
  const fresh = await ColdLeadSource.findById(src._id).lean();
  const found = await require("./lookAgain").checkOne(fresh, Boolean(run?.toBank), `Google Maps ${new Date().toISOString().slice(0, 10)}`);
  return found ? "email" : "website";
}

/** Look up to `limit` no-website companies on Google Maps (newest first), in the background. */
async function startWebsites({ limit = 300, toBank = false } = {}) {
  if (run) return { started: false, ...websitesStatus() };
  const s = await status();
  if (!s.keySet) return { started: false, running: false, message: "Google Maps isn't set up: GOOGLE_PLACES_API_KEY is missing in server/.env." };
  if (s.left <= 0) return { started: false, running: false, message: s.limit ? "This month's Google Maps limit is used up. Raise it to look up more." : "Set a monthly Google Maps limit first (it's 0 = off)." };
  const ColdLeadSource = require("../models/ColdLeadSource");
  const list = await ColdLeadSource.find(waitingQuery()).sort({ checkedAt: -1 }).limit(Math.min(s.left, limit, 1000)).lean();
  if (!list.length) return { started: false, running: false, total: 0 };
  run = { total: list.length, done: 0, websites: 0, found: 0, toBank };
  (async () => {
    try {
      let i = 0;
      const worker = async () => {
        while (i < list.length && run) {
          const src = list[i++];
          try {
            const r = await checkOne(src);
            if (r === "stop") { i = list.length; break; }
            if (r === "website" || r === "email") run.websites++;
            if (r === "email") run.found++;
          } catch (err) {
            console.error("google websites:", err.message);
          }
          run.done++;
        }
      };
      await Promise.all([worker(), worker()]);
      console.log(`[google maps] ${run.websites} websites and ${run.found} emails from ${run.done} companies`);
    } finally {
      run = null;
    }
  })();
  return { started: true, ...websitesStatus() };
}

module.exports = { status, setLimit, searchBusinesses, findWebsite, sameCompany, startWebsites, websitesStatus, waitingWebsites, QUERIES, lib };
