// n8n lead feed: key check, finding a company's website + email (fake internet), skipping
// companies already looked at, adding contacts (suppressed ones blocked) and queuing them in a campaign.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.LEAD_FEED_KEY = "k".repeat(32);
delete process.env.BRAVE_SEARCH_KEY;
const leadFinder = require("../../utils/leadFinder");
const ColdContact = require("../../models/ColdContact");
const ColdCampaign = require("../../models/ColdCampaign");
const ColdSend = require("../../models/ColdSend");
const ColdSuppressionList = require("../../models/ColdSuppressionList");

// A tiny fake internet: smithlettings.co.uk is the company's site, with a contact page.
const SITES = {
  "https://smithlettings.co.uk/": `<html><title>Smith Lettings Manchester</title><body>Smith Lettings, letting agents in Salford M5 4AA. <a href="/get-in-touch">Get in touch</a> <img src="logo@2x.png"></body></html>`,
  "https://smithlettings.co.uk/get-in-touch": `<p>Email <a href="mailto:info@smithlettings.co.uk">info@smithlettings.co.uk</a> or Sarah: sarah&#64;smithlettings.co.uk. Website by <a href="mailto:hi@webagency.com">us</a>. noreply@smithlettings.co.uk</p>`,
  "https://hidden.co.uk/": `<p>Hidden Cleaning Ltd</p><a href="/cdn-cgi/l/email-protection" class="__cf_email__" data-cfemail="${cf("office@hidden.co.uk")}">[email protected]</a>`,
};
function cf(email) {
  const k = 0x42;
  return k.toString(16).padStart(2, "0") + [...email].map((c) => (c.charCodeAt(0) ^ k).toString(16).padStart(2, "0")).join("");
}
const fetched = [];
leadFinder.lib.lookup = async (host) => (host === "internal.example" ? [{ address: "10.0.0.5" }] : [{ address: "93.184.216.34" }]);
leadFinder.lib.fetch = async (url) => {
  fetched.push(url);
  const html = SITES[url];
  return {
    ok: !!html, status: html ? 200 : 404,
    headers: { get: (h) => (h.toLowerCase() === "content-type" ? "text/html; charset=utf-8" : null) },
    text: async () => html || "",
  };
};

let mongod, server, base;
const call = async (path, body, key = process.env.LEAD_FEED_KEY) => {
  const r = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(key ? { "x-api-key": key } : {}) }, body: JSON.stringify(body || {}) });
  return { status: r.status, body: await r.json() };
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "leadfeed");
  const app = express();
  app.use(express.json());
  app.use("/api/lead-feed", require("../../routes/leadFeed"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/lead-feed`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("needs the right key", async () => {
  assert.equal((await call("/find-email", { company: "X" }, null)).status, 401);
  assert.equal((await call("/find-email", { company: "X" }, "wrong")).status, 401);
});

test("finds the website from the name and prefers the director's email on the company domain", async () => {
  const r = await call("/find-email", { companyNumber: "01234567", company: "SMITH LETTINGS LTD", town: "Salford", postcode: "M5 4AA", people: ["Sarah Smith"] });
  assert.equal(r.status, 200);
  assert.equal(r.body.website, "https://smithlettings.co.uk");
  assert.equal(r.body.source, "guess");
  assert.equal(r.body.email, "sarah@smithlettings.co.uk");
  assert.ok(r.body.emails.includes("info@smithlettings.co.uk"));
  assert.ok(!r.body.emails.some((e) => /noreply|png/.test(e)), "no-reply and image names are dropped");
  assert.equal(r.body.emails.at(-1), "hi@webagency.com", "other domains come last");
});

test("reads Cloudflare-hidden addresses; nothing found means no_website", async () => {
  assert.equal((await call("/find-email", { company: "Hidden Cleaning Ltd" })).body.email, "office@hidden.co.uk");
  const none = await call("/find-email", { companyNumber: "09999999", company: "Nowhere Widgets Limited" });
  assert.equal(none.body.result, "no_website");
  assert.equal(none.body.email, null);
});

test("never fetches private network addresses", async () => {
  fetched.length = 0;
  const r = await call("/find-email", { company: "Internal", website: "http://internal.example/" });
  assert.equal(r.body.website === "http://internal.example" || r.body.website === "https://internal.example", false);
  assert.ok(!fetched.some((u) => u.includes("internal.example")));
  assert.equal(leadFinder.isPrivateIp("192.168.1.4"), true);
  assert.equal(leadFinder.isPrivateIp("8.8.8.8"), false);
});

test("companies already looked at are skipped", async () => {
  const r = await call("/new-companies", { numbers: ["01234567", "09999999", "05555555"] });
  assert.deepEqual(r.body.numbers, ["05555555"]);
  assert.equal(r.body.skipped, 2);
});

test("adds contacts, keeps blocked ones out, fills gaps only, and queues them in a running campaign", async () => {
  await ColdSuppressionList.create({ email: "gone@blocked.co.uk", reason: "unsubscribed" }).catch(() => ColdSuppressionList.collection.insertOne({ email: "gone@blocked.co.uk" }));
  const existing = await ColdContact.create({ email: "info@old.co.uk", company: "", stage: "replied", notes: "called them" });
  const campaign = await ColdCampaign.create({ name: "Letting agents", status: "active", steps: [{ order: 0, subject: "Hi", body: "Hello", delayDays: 0 }] });
  const r = await call("/contacts", {
    campaignId: String(campaign._id),
    contacts: [
      { email: "Sarah@SmithLettings.co.uk", firstName: "SARAH", lastName: "SMITH", company: "Smith Lettings Ltd", extra: { companyNumber: "01234567", town: "Salford", "bad key!": "x" } },
      { email: "gone@blocked.co.uk", company: "Blocked Ltd" },
      { email: "not-an-email", company: "Broken" },
      { email: "info@old.co.uk", company: "Old Co Ltd", firstName: "Tom" },
    ],
  });
  assert.equal(r.status, 200);
  assert.deepEqual({ ...r.body }, { added: 1, updated: 1, skipped: 1, suppressed: 1, addedToCampaign: 2 });
  const sarah = await ColdContact.findOne({ email: "sarah@smithlettings.co.uk" });
  assert.equal(sarah.firstName, "Sarah");
  assert.equal(sarah.extraFields.get("companyNumber"), "01234567");
  assert.equal(sarah.extraFields.get("bad key!"), undefined);
  const old = await ColdContact.findById(existing._id);
  assert.equal(old.stage, "replied", "stage untouched");
  assert.equal(old.notes, "called them");
  assert.equal(old.company, "Old Co Ltd", "empty company filled in");
  assert.equal(await ColdSend.countDocuments({ campaignId: campaign._id, stepIndex: 0, status: "pending" }), 2);
  assert.equal(await ColdContact.countDocuments({ email: "gone@blocked.co.uk" }), 0);
  // Sending the same people again doesn't queue them twice.
  const again = await call("/contacts", { campaignId: String(campaign._id), contacts: [{ email: "sarah@smithlettings.co.uk" }] });
  assert.equal(again.body.addedToCampaign, 0);
});

test("domain guesses from a company name", () => {
  const g = leadFinder.guessDomains("THE SMITH & JONES CLEANING SERVICES LIMITED");
  assert.ok(g.includes("smithandjonescleaningservices.co.uk"));
  assert.ok(g.includes("smithjones.co.uk") || g.includes("smithjones.com"));
});

test("save: true adds the contact as soon as its email is found, named after the matching director", async () => {
  await require("../../models/ColdLeadSource").deleteMany({});
  await ColdContact.deleteMany({ email: "sarah@smithlettings.co.uk" });
  const r = await call("/find-email", { companyNumber: "07777777", company: "Smith Lettings Ltd", town: "Salford", people: ["Tom Smith", "Sarah Jones"], save: true, batch: "Companies House test", contact: { extra: { companyNumber: "07777777", town: "Salford" } } });
  assert.equal(r.body.email, "sarah@smithlettings.co.uk");
  assert.equal(r.body.saved.added, 1);
  const c = await ColdContact.findOne({ email: "sarah@smithlettings.co.uk" });
  assert.equal(c.firstName, "Sarah");
  assert.equal(c.lastName, "Jones");
  assert.equal(c.importBatch, "Companies House test");
  assert.equal(c.extraFields.get("website"), "https://smithlettings.co.uk");
  assert.equal(c.extraFields.get("companyNumber"), "07777777");
  assert.equal(c.extraFields.get("jobTitle"), "Director", "directors from Companies House");
  // The end-of-run batch then finds it already there.
  const again = await call("/contacts", { contacts: [{ email: "sarah@smithlettings.co.uk", company: "Smith Lettings Ltd" }] });
  assert.equal(again.body.updated, 1);
});

test("map source: businesses from OpenStreetMap (one search per type, busy server skipped), listed email used straight away", async () => {
  const mapSource = require("../../utils/mapSource");
  const queries = [];
  mapSource.lib.fetch = async (url, opts) => {
    const q = decodeURIComponent(opts.body.slice(5));
    queries.push({ url, q });
    if (url.includes("overpass-api.de")) return { ok: false, status: 504, text: async () => "" }; // first server busy
    const elements = q.includes('"amenity"="dentist"')
      ? [{ type: "node", id: 1, tags: { name: "Bright Smile Dental", amenity: "dentist", website: "https://brightsmile.example", email: "hello@brightsmile.example", "addr:postcode": "M5 4AA" } }, { type: "node", id: 2, tags: { amenity: "dentist", email: "x@noname.example" } }]
      : [{ type: "way", id: 3, tags: { name: "Smith Lettings", office: "estate_agent", "contact:website": "smithlettings.co.uk" } }];
    return { ok: true, status: 200, text: async () => JSON.stringify({ elements }) };
  };
  const r = await call("/map-businesses", { area: "Salford", types: ["86230", "68310", "nope"] });
  assert.equal(r.status, 200);
  assert.equal(queries.filter((x) => x.url.includes("kumi")).length, 2, "one search per type, on the backup server");
  assert.ok(queries[0].q.includes('["email"]') && queries[0].q.includes("Salford"));
  const names = r.body.businesses.map((b) => b.name).sort();
  assert.deepEqual(names, ["Bright Smile Dental", "Smith Lettings"], "places without a name are skipped");
  const dental = r.body.businesses.find((b) => b.name === "Bright Smile Dental");
  assert.equal(dental.email, "hello@brightsmile.example");
  assert.equal(dental.kind, "Dentists");
  // Same search again within a week: answered from memory, no new map search.
  const before = queries.length;
  await call("/map-businesses", { area: "Salford", types: ["86230", "68310"] });
  assert.equal(queries.length, before);
  // A listed email is used even when the website can't be read.
  const f = await call("/find-email", { companyNumber: dental.id, company: dental.name, website: dental.website, email: dental.email, save: true });
  assert.equal(f.body.email, "hello@brightsmile.example");
  assert.equal(f.body.saved.added, 1);
});

test("phone numbers: tel links and written numbers, UK only; partner job title for LLP members", async () => {
  const { phonesIn } = require("../../utils/leadFinder");
  assert.deepEqual(phonesIn('<a href="tel:+441612345678">Call</a><p>Tel: 020 7946 0018</p><p>Phone: 07700 900123</p><p>Company no. 01234567</p>'), ["0161 234 5678", "020 7946 0018", "07700 900123"]);
  assert.deepEqual(phonesIn("<p>Call 0000 000 0000 or +1 415 555 0100</p>"), []);
  SITES["https://brightdental.co.uk/"] = '<html><title>Bright Dental Ltd</title><a href="mailto:anna@brightdental.co.uk">Email Anna</a> <a href="tel:0161 496 0000">0161 496 0000</a></html>';
  const r = await call("/find-email", { companyNumber: "OC123456", company: "Bright Dental LLP", website: "brightdental.co.uk", people: ["Anna Patel"], roles: ["Partner"], save: true, contact: { extra: { businessType: "Dentists" } } });
  assert.equal(r.body.phone, "0161 496 0000");
  const c = await ColdContact.findOne({ email: "anna@brightdental.co.uk" });
  assert.equal(c.extraFields.get("phone"), "0161 496 0000");
  assert.equal(c.extraFields.get("jobTitle"), "Partner");
  assert.equal(c.extraFields.get("businessType"), "Dentists");
});

test("lookupDirectors: the server gets the directors from Companies House itself (spaced out), names the contact and sets the job title", async () => {
  const ch = require("../../utils/companiesHouse");
  const calls = [];
  process.env.COMPANIES_HOUSE_AUTH = "Basic dGVzdDo=";
  ch.lib.fetch = async (url, opts) => {
    calls.push({ url, at: Date.now(), auth: opts.headers.Authorization });
    return { ok: true, json: async () => ({ items: [
      { name: "OLDHAM, Peter", officer_role: "director", resigned_on: "2020-01-01" },
      { name: "KHAN, Aisha Noor", officer_role: "director" },
      { name: "ACME HOLDINGS LTD", officer_role: "corporate-director" },
    ] }) };
  };
  SITES["https://khanlettings.co.uk/"] = "<html><title>Khan Lettings Ltd</title>Khan Lettings, Salford. <a href=\"mailto:aisha@khanlettings.co.uk\">Aisha</a> Tel: 0161 496 0777</html>";
  const [a, b] = await Promise.all([
    call("/find-email", { companyNumber: "12345678", company: "Khan Lettings Ltd", town: "Salford", lookupDirectors: true, save: true, contact: { extra: { businessType: "Estate and letting agents", source: "Companies House" } } }),
    call("/find-email", { companyNumber: "87654321", company: "Nowhere Ltd", lookupDirectors: true }),
  ]);
  assert.equal(a.body.email, "aisha@khanlettings.co.uk");
  assert.equal(b.body.result, "no_website");
  assert.equal(calls.length, 2);
  assert.ok(calls.every((c) => c.auth === "Basic dGVzdDo=" && /\/company\/\d{8}\/officers/.test(c.url)));
  assert.ok(Math.abs(calls[1].at - calls[0].at) >= 500, "Companies House calls are spaced out");
  const c = await ColdContact.findOne({ email: "aisha@khanlettings.co.uk" });
  assert.equal(c.firstName, "Aisha");
  assert.equal(c.lastName, "Khan");
  assert.equal(c.extraFields.get("jobTitle"), "Director");
  assert.equal(c.extraFields.get("phone"), "0161 496 0777");
  delete process.env.COMPANIES_HOUSE_AUTH;
});

test("website guesses are tried together, so a slow wrong guess doesn't hold up the right one", async () => {
  const leadFinder = require("../../utils/leadFinder");
  leadFinder.hostCache.clear();
  const old = leadFinder.lib.fetch;
  const started = Date.now();
  leadFinder.lib.fetch = async (url, opts) => {
    if (url.startsWith("https://quick-clean.uk")) return { ok: true, status: 200, headers: { get: () => "text/html" }, text: async () => "<p>Quick Clean Ltd, Salford. info@quick-clean.uk</p>" };
    await new Promise((r, j) => { const t = setTimeout(r, 900); opts.signal?.addEventListener("abort", () => { clearTimeout(t); j(new Error("aborted")); }); });
    return { ok: false, status: 404, headers: { get: () => null }, text: async () => "" };
  };
  try {
    const r = await leadFinder.findCompanyEmail({ company: "Quick Clean Ltd", town: "Salford" });
    assert.equal(r.best, "info@quick-clean.uk", "the last guess, found without waiting for the others one by one");
    assert.ok(Date.now() - started < 4000, `took ${Date.now() - started} ms`);
  } finally {
    leadFinder.lib.fetch = old;
  }
});

test("bank: true keeps a found email in the lead bank instead of adding it to Contacts", async () => {
  const ColdLeadBank = require("../../models/ColdLeadBank");
  await require("../../models/ColdLeadSource").deleteMany({});
  SITES["https://greenleafnursery.co.uk/"] = "<html><title>Greenleaf Nursery</title>Greenleaf Nursery, Wigan. hello@greenleafnursery.co.uk</html>";
  const r = await call("/find-email", { companyNumber: "osm-way-77", company: "Greenleaf Nursery", website: "greenleafnursery.co.uk", bank: true, area: "Wigan", contact: { extra: { businessType: "Nurseries", source: "OpenStreetMap" } } });
  assert.equal(r.body.email, "hello@greenleafnursery.co.uk");
  assert.deepEqual(r.body.banked, { banked: true });
  assert.equal(await ColdContact.countDocuments({ email: "hello@greenleafnursery.co.uk" }), 0);
  const b = await ColdLeadBank.findOne({ key: "osm-way-77" });
  assert.equal(b.email, "hello@greenleafnursery.co.uk");
  assert.equal(b.area, "wigan");
  assert.equal(b.businessType, "Nurseries");
  assert.equal(b.extra.get("website"), "https://greenleafnursery.co.uk");
});

test("bank: a map business is matched on Companies House by name + postcode, so its info@ email gets the director's name and job title", async () => {
  const ch = require("../../utils/companiesHouse");
  const ColdLeadBank = require("../../models/ColdLeadBank");
  process.env.COMPANIES_HOUSE_AUTH = "Basic dGVzdDo=";
  const old = ch.lib.fetch;
  ch.lib.fetch = async (url) => ({ ok: true, json: async () => (url.includes("/search/companies")
    ? { items: [{ title: "SPARKLE NAILS LTD", company_number: "55556666", company_status: "active", address: { postal_code: "WN1 9ZZ" } }] }
    : { items: [{ name: "PATEL, Priya", officer_role: "director" }] }) });
  try {
    SITES["https://sparklenails.co.uk/"] = "<html><title>Sparkle Nails</title>Sparkle Nails, Wigan. info@sparklenails.co.uk</html>";
    const r = await call("/find-email", { companyNumber: "osm-node-9", company: "Sparkle Nails", postcode: "WN1 1AA", website: "sparklenails.co.uk", bank: true, area: "Wigan", contact: { extra: { businessType: "Hair and beauty salons", source: "OpenStreetMap" } } });
    assert.deepEqual(r.body.banked, { banked: true });
    const b = await ColdLeadBank.findOne({ key: "osm-node-9" });
    assert.equal(b.firstName, "Priya");
    assert.equal(b.lastName, "Patel");
    assert.equal(b.extra.get("jobTitle"), "Director");
    assert.equal(b.extra.get("companyNumber"), "55556666");
  } finally {
    ch.lib.fetch = old;
    delete process.env.COMPANIES_HOUSE_AUTH;
  }
});
