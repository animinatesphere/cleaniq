// Google Maps as a lead source: off until admin sets a monthly limit, never more searches than the
// limit, only matching companies, and websites found for companies that had none.
const test = require("node:test");
const assert = require("node:assert/strict");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.GOOGLE_PLACES_API_KEY = "test-key";
const gm = require("../../utils/googleMaps");
const lf = require("../../utils/leadFinder");
lf.lib.lookup = async () => [{ address: "93.184.216.34" }];
const SITES = { "https://brightsmile.co.uk/": '<p>Bright Smile Dental</p><a href="mailto:hello@brightsmile.co.uk">Email</a>' };
lf.lib.fetch = async (url) => {
  const html = SITES[url];
  return { ok: !!html, status: html ? 200 : 404, headers: { get: (h) => (h === "content-type" ? "text/html" : null) }, text: async () => html || "" };
};
require("../../utils/mailboxCheck").lib.resolveMx = async () => { throw Object.assign(new Error("none"), { code: "ENODATA" }); };
require("../../utils/browserLook").emailsFromSite = async () => null;

const calls = [];
const place = (id, name, address, website) => ({ id, displayName: { text: name }, formattedAddress: address, websiteUri: website, businessStatus: "OPERATIONAL" });
gm.lib.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  calls.push(body);
  let places = [];
  if (/^dentists in/.test(body.textQuery)) {
    places = body.pageToken
      ? [place("p3", "Hale Dental", "3 Hale Rd, Altrincham WA14 2EF, UK", "https://haledental.co.uk")]
      : [place("p1", "Bright Smile Dental", "1 King St, Manchester M2 4LQ, UK", "https://brightsmile.co.uk/"), place("p2", "No Site Dental", "2 Deansgate, Manchester M3 1AA, UK", "")];
    return { ok: true, json: async () => ({ places, ...(body.pageToken ? {} : { nextPageToken: "next" }) }) };
  }
  if (/^Bright Smile Dental/.test(body.textQuery)) places = [place("p9", "Bright Smile Dental Care", "1 King St, Manchester M2 4LQ, UK", "https://brightsmile.co.uk/")];
  if (/^Smith Holdings/.test(body.textQuery)) places = [place("p8", "Smith Holdings", "9 High St, Leeds LS1 1AA, UK", "https://smith-leeds.co.uk")];
  return { ok: true, json: async () => ({ places }) };
};

let mongod;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri() + "googlemaps"); });
test.after(async () => { await mongoose.disconnect(); await mongod.stop(); });

test("off by default: no Google search is made until a monthly limit is set", async () => {
  const s = await gm.status();
  assert.equal(s.limit, 0);
  assert.deepEqual(await gm.searchBusinesses("Manchester", ["86230"]), []);
  assert.equal(calls.length, 0);
});

test("searches up to the limit only, keeps businesses with a website, and doesn't repeat a search", async () => {
  await gm.setLimit(1);
  const one = await gm.searchBusinesses("Manchester", ["86230"]);
  assert.deepEqual(one.map((b) => b.name), ["Bright Smile Dental"], "the second page would go over the limit");
  assert.equal(one[0].postcode, "M2 4LQ");
  assert.equal(one[0].source, "Google Maps");
  assert.equal((await gm.status()).used, 1);

  await gm.setLimit(10);
  calls.length = 0;
  assert.deepEqual(await gm.searchBusinesses("Manchester", ["86230"]), [], "the same search isn't paid for twice in 30 days");
  assert.equal(calls.length, 0);
});

test("finds the website of a company that had none, only when the name and area match, then its email", async () => {
  const ColdLeadSource = require("../../models/ColdLeadSource");
  const ColdContact = require("../../models/ColdContact");
  await ColdLeadSource.create([
    { companyNumber: "11111111", company: "Bright Smile Dental Ltd", result: "no_website", details: { town: "Manchester", postcode: "M2 4LQ", source: "Companies House" } },
    { companyNumber: "22222222", company: "Smith Holdings Ltd", result: "no_website", details: { town: "Manchester", postcode: "M1 1AA" } },
  ]);
  const r = await gm.startWebsites({ limit: 10 });
  assert.equal(r.started, true);
  for (let i = 0; i < 100 && gm.websitesStatus().running; i++) await new Promise((ok) => setTimeout(ok, 20));

  const bright = await ColdLeadSource.findOne({ companyNumber: "11111111" }).lean();
  assert.equal(bright.result, "found");
  assert.equal(bright.email, "hello@brightsmile.co.uk");
  const smith = await ColdLeadSource.findOne({ companyNumber: "22222222" }).lean();
  assert.equal(smith.result, "no_website", "a same-name company in Leeds isn't taken");
  assert.ok(smith.googleCheckedAt, "and it isn't looked up again");
  const c = await ColdContact.findOne({ email: "hello@brightsmile.co.uk" }).lean();
  assert.ok(c);
  assert.equal(c.extraFields.website, "https://brightsmile.co.uk");
  assert.equal(await gm.waitingWebsites(), 0);
});

test("the monthly limit stops the website job", async () => {
  const ColdLeadSource = require("../../models/ColdLeadSource");
  const s = await gm.status();
  await gm.setLimit(s.used);
  await ColdLeadSource.create({ companyNumber: "33333333", company: "Other Firm Ltd", result: "no_website", details: { town: "Salford" } });
  const r = await gm.startWebsites();
  assert.equal(r.started, false);
  assert.match(r.message, /limit/);
});
