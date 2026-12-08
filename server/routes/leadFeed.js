// Lead feed for n8n (n8n/cleaniq-lead-finder.json): n8n finds companies on Companies House and
// sends them here. Every call needs the header "x-api-key: <LEAD_FEED_KEY>" (set in server/.env).
//   POST /api/lead-feed/new-companies  { numbers: [...] }            → numbers not looked at in 90 days
//   POST /api/lead-feed/find-email     { companyNumber, company, town, postcode, website?, people? }
//                                       → { website, email, emails, source }
//   POST /api/lead-feed/contacts       { contacts: [...], campaignId?, batch? }
//                                       → adds them to Cold email → Contacts (and the campaign, if given)
const express = require("express");
const crypto = require("crypto");
const ColdContact = require("../models/ColdContact");
const ColdSuppressionList = require("../models/ColdSuppressionList");
const ColdCampaign = require("../models/ColdCampaign");
const ColdSend = require("../models/ColdSend");
const ColdLeadSource = require("../models/ColdLeadSource");
const leadFinder = require("../utils/leadFinder");

const router = express.Router();
const RECHECK_DAYS = 90;

router.use((req, res, next) => {
  const key = process.env.LEAD_FEED_KEY || "";
  const given = String(req.get("x-api-key") || "");
  if (key.length < 24) return res.status(503).json({ error: "Lead feed is off: set LEAD_FEED_KEY (at least 24 characters) in server/.env" });
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(key).digest();
  if (!given || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ error: "Wrong or missing x-api-key" });
  next();
});

const clean = (v, n = 200) => String(v ?? "").trim().slice(0, n);
const titleCase = (s) => clean(s, 60).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const validEmail = (e) => /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e);

router.post("/new-companies", async (req, res) => {
  const numbers = [...new Set((req.body?.numbers || []).map((n) => clean(n, 40)).filter(Boolean))].slice(0, 5000);
  const since = new Date(Date.now() - RECHECK_DAYS * 864e5);
  const done = new Set(await ColdLeadSource.find({ companyNumber: { $in: numbers }, checkedAt: { $gte: since } }).distinct("companyNumber"));
  res.json({ numbers: numbers.filter((n) => !done.has(n)), skipped: done.size });
});

// Free second source: businesses on OpenStreetMap that list a website or email.
//   POST /api/lead-feed/map-businesses { area, types: [...] } → { businesses: [...] }
router.post("/map-businesses", async (req, res) => {
  const area = clean(req.body?.area, 40);
  const types = (Array.isArray(req.body?.types) ? req.body.types : []).map(String).filter((t) => require("../utils/mapSource").KINDS[t]).slice(0, 20);
  if (!area || !types.length) return res.status(400).json({ error: "area and types are required" });
  try {
    // OpenStreetMap (free) and Google Maps (only when admin has set a monthly limit) together.
    const [osm, google] = await Promise.allSettled([
      require("../utils/mapSource").searchMap(area, types),
      googleBusinesses(area, types),
    ]);
    if (osm.status === "rejected" && !(google.value || []).length) throw osm.reason;
    res.json({ businesses: mergeBusinesses(osm.value || [], google.value || []) });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

const domainOf = (url) => { try { return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

/** Google Maps businesses, minus websites the lead finder has already looked at. [] when Google is off. */
async function googleBusinesses(area, types) {
  const gm = require("../utils/googleMaps");
  if ((await gm.status()).left <= 0) return [];
  const list = await gm.searchBusinesses(area, types).catch((err) => { console.error("google maps:", err.message); return []; });
  if (!list.length) return [];
  const sites = list.map((b) => `https://${domainOf(b.website)}`);
  const known = new Set((await ColdLeadSource.find({ website: { $in: sites } }).distinct("website")).map(domainOf));
  return list.filter((b) => !known.has(domainOf(b.website)));
}

/** One entry per website: OpenStreetMap first (it may list an email), then Google's extra ones. */
function mergeBusinesses(osm, google) {
  const seen = new Set(osm.map((b) => domainOf(b.website)).filter(Boolean));
  return osm.concat(google.filter((b) => { const d = domainOf(b.website); if (!d || seen.has(d)) return false; seen.add(d); return true; }));
}

router.post("/find-email", async (req, res) => {
  const b = req.body || {};
  const company = clean(b.company, 160);
  if (!company) return res.status(400).json({ error: "company is required" });
  let people = (Array.isArray(b.people) ? b.people : []).map((p) => clean(p, 80)).filter(Boolean).slice(0, 5);
  let rolesIn = Array.isArray(b.roles) ? b.roles : [];
  try {
    // lookupDirectors: the server gets the company's directors itself (n8n doesn't wait for them first).
    if (b.lookupDirectors && !people.length && b.companyNumber) {
      const found = await require("../utils/companiesHouse").directors(clean(b.companyNumber, 12));
      people = found.map((p) => p.name);
      rolesIn = found.map((p) => p.role);
    }
    // Map businesses (overnight lead bank only, so the button stays fast): find them on Companies House
    // by name and postcode, to get a director's name and job title for info@-style emails.
    let matchedNumber = "";
    if (b.bank && b.lookupDirectors !== false && !people.length && !/^[A-Z0-9]{8}$/i.test(String(b.companyNumber || ""))) {
      const ch = require("../utils/companiesHouse");
      matchedNumber = (await ch.findCompany(company, clean(b.postcode, 12))) || "";
      if (matchedNumber) {
        const found = await ch.directors(matchedNumber);
        people = found.map((p) => p.name);
        rolesIn = found.map((p) => p.role);
      }
    }
    const r = await leadFinder.findCompanyEmail({ company, town: clean(b.town, 80), postcode: clean(b.postcode, 12), website: clean(b.website, 200), people, knownEmails: b.email ? [clean(b.email, 120)] : [] });
    const result = r.best ? "found" : r.website ? "no_email" : "no_website";
    if (b.companyNumber) {
      await ColdLeadSource.updateOne(
        { companyNumber: clean(b.companyNumber, 40) },
        {
          $set: {
            company, website: r.website || "", email: r.best || "", result, checkedAt: new Date(),
            // Kept so "Look again" can add the business properly if the browser finds its email.
            details: { ...((b.contact && b.contact.extra) || {}), ...(r.phone ? { phone: r.phone } : {}), ...(/^g-/.test(String(b.companyNumber)) ? { source: "Google Maps" } : {}) },
            area: clean(b.area, 40),
          },
        },
        { upsert: true },
      );
    }
    // save: true → add the contact now (with the details n8n sent), instead of waiting for the end.
    // bank: true → keep it in the lead bank (overnight runs) instead of adding it to Contacts now.
    let saved = null;
    let banked = null;
    if ((b.save || b.bank) && r.best) {
      const c = b.contact || {};
      const extra = { ...(c.extra || {}), website: r.website || "" };
      if (/^g-/.test(String(b.companyNumber || ""))) { extra.source = "Google Maps"; delete extra.osmId; }
      if (!extra.phone && r.phone) extra.phone = r.phone;
      if (matchedNumber && !extra.companyNumber) extra.companyNumber = matchedNumber;
      // The director whose name is in the address (sarah@… → Sarah Jones), else the first director.
      const local = r.best.split("@")[0];
      const person = people.find((p) => local.includes(p.split(" ")[0].toLowerCase())) || people[0] || "";
      const roles = rolesIn.map((x) => clean(x, 40));
      if (person && !extra.jobTitle) extra.jobTitle = roles[people.indexOf(person)] || "Director";
      const [firstName = "", ...rest] = person.split(" ");
      const lead = { email: r.best, firstName: c.firstName || firstName, lastName: c.lastName || rest.join(" "), company, extra };
      if (b.bank) banked = await require("../utils/leadBank").put({ key: clean(b.companyNumber, 40) || r.best, ...lead, area: clean(b.area, 40) });
      else saved = (await saveContacts([lead], b.campaignId, b.batch)).body;
    }
    res.json({ website: r.website, email: r.best, emails: r.emails, phone: r.phone || null, source: r.source, result, ...(saved ? { saved } : {}), ...(banked ? { banked } : {}) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Saves contacts (fills gaps on existing ones) and optionally queues them in a campaign. → { status, body } */
async function saveContacts(input, campaignIdRaw, batchRaw) {
  const list = Array.isArray(input) ? input.slice(0, 1000) : [];
  const batch = clean(batchRaw, 80) || `n8n ${new Date().toISOString().slice(0, 10)}`;
  const out = { added: 0, updated: 0, skipped: 0, suppressed: 0, addedToCampaign: 0 };
  const emails = list.map((c) => clean(c.email, 120).toLowerCase());
  const blocked = new Set(await ColdSuppressionList.find({ email: { $in: emails } }).distinct("email"));
  const ids = [];
  for (const c of list) {
    const email = clean(c.email, 120).toLowerCase();
    if (!validEmail(email)) { out.skipped++; continue; }
    if (blocked.has(email)) { out.suppressed++; continue; }
    const extra = {};
    for (const [k, v] of Object.entries(c.extra || {})) if (/^[a-zA-Z][\w]{0,30}$/.test(k) && v != null && v !== "") extra[k] = clean(v, 300);
    const existing = await ColdContact.findOne({ email });
    if (existing) {
      // Fill gaps only; never change stage, notes or status that the team or the engine set.
      for (const f of ["firstName", "lastName", "company"]) if (!existing[f] && c[f]) existing[f] = f === "company" ? clean(c[f], 160) : titleCase(c[f]);
      for (const [k, v] of Object.entries(extra)) if (!existing.extraFields.get(k)) existing.extraFields.set(k, v);
      await existing.save();
      out.updated++;
      if (existing.status === "active") ids.push(existing._id);
      continue;
    }
    const doc = await ColdContact.create({
      email,
      firstName: titleCase(c.firstName),
      lastName: titleCase(c.lastName),
      company: clean(c.company, 160),
      domain: email.split("@")[1],
      extraFields: extra,
      importBatch: batch,
    });
    out.added++;
    ids.push(doc._id);
  }

  // Optionally straight into a running campaign: first email queued, paced by the engine.
  const campaignId = clean(campaignIdRaw, 40);
  if (campaignId && ids.length) {
    const campaign = /^[a-f0-9]{24}$/i.test(campaignId) ? await ColdCampaign.findById(campaignId) : null;
    if (!campaign) return { status: 404, body: { ...out, error: "campaign not found" } };
    if (["active", "scheduled", "paused"].includes(campaign.status)) {
      await ColdCampaign.updateOne({ _id: campaign._id }, { $addToSet: { contactIds: { $each: ids } } });
      const already = new Set((await ColdSend.find({ campaignId: campaign._id, contactId: { $in: ids }, stepIndex: 0 }).distinct("contactId")).map(String));
      const contacts = await ColdContact.find({ _id: { $in: ids.filter((id) => !already.has(String(id))) } }).select("email").lean();
      const now = Date.now();
      const docs = contacts.map((c, i) => ({ campaignId: campaign._id, contactId: c._id, contactEmail: c.email, stepIndex: 0, status: "pending", scheduledAt: new Date(now + i * 10000) }));
      if (docs.length) await ColdSend.insertMany(docs, { ordered: false });
      out.addedToCampaign = docs.length;
    } else {
      out.campaignNote = `campaign is ${campaign.status}: contacts saved but not queued`;
    }
  }

  // Check the new addresses (does the domain take email?) in the background.
  setImmediate(async () => {
    try {
      await require("./cold-email").verifyUnchecked(500);
    } catch (err) {
      console.error("[lead feed] email check:", err.message);
    }
  });
  return { status: 200, body: out };
}

router.post("/contacts", async (req, res) => {
  const r = await saveContacts(req.body?.contacts, req.body?.campaignId, req.body?.batch);
  res.status(r.status).json(r.body);
});

module.exports = router;
module.exports.saveContacts = saveContacts;
