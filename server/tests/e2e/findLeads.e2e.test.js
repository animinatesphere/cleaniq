// "Find new contacts" button: admin only, starts the n8n lead finder (fake n8n here) with the chosen
// areas/types, explains when n8n is off or the workflow isn't switched on, and reports progress.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.LEAD_FEED_KEY = "f".repeat(40);
let mongod, server, n8n, base, auth, n8nUp = 200;
const hits = [];

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "findleads");
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss", password: "x", role: "superadmin" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" })}` };
  const fake = express();
  fake.use(express.json());
  fake.post("/webhook/cleaniq-find-leads", (req, res) => { hits.push({ key: req.get("x-api-key"), body: req.body }); res.status(n8nUp).json({ message: "Workflow was started" }); });
  n8n = fake.listen(0);
  process.env.N8N_URL = `http://127.0.0.1:${n8n.address().port}`;
  const app = express();
  app.use(express.json());
  app.use("/api/cold-email", require("../../routes/cold-email"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/cold-email`;
});
test.after(async () => { server.close(); n8n.close(); await mongoose.disconnect(); await mongod.stop(); });

const post = (body, headers = auth) => fetch(`${base}/find-leads`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

test("needs an admin login", async () => {
  n8nUp = 404; // so this login check doesn't start a search
  assert.equal((await post({})).status === 401, false);
  assert.equal((await post({}, {})).status, 401);
  hits.length = 0;
});

test("workflow not switched on in n8n → a clear message", async () => {
  n8nUp = 404;
  const r = await post({ areas: "Bolton", types: ["68310"] });
  n8nUp = 200;
  assert.equal(r.status, 409);
  assert.match((await r.json()).message, /Publish|Active/);
});

test("starts n8n with the choices, cleaned up, and the key", async () => {
  hits.length = 0;
  // (the first test's call started a run; wait out the 2-minute guard by resetting the module state)
  delete require.cache[require.resolve("../../routes/cold-email")];
  const app = express();
  app.use(express.json());
  app.use("/api/cold-email", require("../../routes/cold-email"));
  const s2 = app.listen(0);
  const url = `http://127.0.0.1:${s2.address().port}/api/cold-email/find-leads`;
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ areas: " Bolton , Wigan ,,", types: ["68310", "bad", "86230"], max: 5000 }) });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.started, true);
  assert.deepEqual(hits[0].body, { areas: ["Bolton", "Wigan"], types: ["68310", "86230"], max: 1000, campaignId: "", sources: ["ch", "map"] });
  assert.equal(hits[0].key, process.env.LEAD_FEED_KEY);
  const again = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: "{}" });
  assert.equal(again.status, 429, "not twice within 2 minutes");
  s2.close();
});

test("n8n not running → a clear message", async () => {
  delete require.cache[require.resolve("../../routes/cold-email")];
  const saved = process.env.N8N_URL;
  process.env.N8N_URL = "http://127.0.0.1:9"; // nothing listens there
  const app = express();
  app.use(express.json());
  app.use("/api/cold-email", require("../../routes/cold-email"));
  const s3 = app.listen(0);
  const r = await fetch(`http://127.0.0.1:${s3.address().port}/api/cold-email/find-leads`, { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: "{}" });
  assert.equal(r.status, 502);
  assert.match((await r.json()).message, /docker ps/);
  process.env.N8N_URL = saved;
  s3.close();
});

test("progress: checked, found and added since the start", async () => {
  const since = new Date(Date.now() - 1000);
  await require("../../models/ColdLeadSource").create([
    { companyNumber: "1", result: "found", email: "a@x.co.uk" },
    { companyNumber: "2", result: "no_email" },
    { companyNumber: "3", result: "no_website", checkedAt: new Date(Date.now() - 864e5) },
    { companyNumber: "osm-node-1234567890123", result: "found", email: "b@y.co.uk" },
  ]);
  await require("../../models/ColdContact").create({ email: "a@x.co.uk" });
  const r = await fetch(`${base}/find-leads/status?since=${since.toISOString()}`, { headers: auth });
  const d = await r.json();
  assert.equal(d.checked, 3);
  assert.equal(d.found, 2);
  assert.equal(d.added, 1);
  assert.deepEqual(d.map, { checked: 1, found: 1 }, "map places counted on their own");
  assert.deepEqual(d.ch, { checked: 2, found: 1 });
  assert.ok(d.lastAt);
});

test("contacts: filter by email check and type of business, with counts; job title and phone shown and editable", async () => {
  const ColdContact = require("../../models/ColdContact");
  await ColdContact.deleteMany({});
  await ColdContact.create([
    { email: "a@lettings.co.uk", firstName: "Amy", company: "A Lettings", verification: { status: "valid" }, extraFields: { businessType: "Estate and letting agents", source: "Companies House" } },
    { email: "info@dental.co.uk", company: "B Dental", verification: { status: "risky" }, extraFields: { businessType: "Dentists", phone: "0161 496 0000", source: "OpenStreetMap" } },
    { email: "c@gone.co.uk", company: "C Ltd", verification: { status: "invalid" }, extraFields: { businessType: "Dentists" } },
    { email: "d@new.co.uk", company: "D Ltd (x)" },
  ]);
  const get = async (q) => (await fetch(`${base}/contacts?${new URLSearchParams(q)}`, { headers: auth })).json();
  const all = await get({});
  assert.equal(all.total, 4);
  assert.deepEqual(all.facets.verify, { valid: 1, risky: 1, invalid: 1, unknown: 1 });
  assert.deepEqual(all.facets.types, [{ type: "Dentists", count: 2 }, { type: "Estate and letting agents", count: 1 }]);
  assert.equal(all.facets.noType, 1);
  assert.deepEqual((await get({ verify: "risky" })).contacts.map((c) => c.email), ["info@dental.co.uk"]);
  assert.deepEqual((await get({ verify: "unknown" })).contacts.map((c) => c.email), ["d@new.co.uk"]);
  assert.equal((await get({ type: "Dentists" })).total, 2);
  assert.deepEqual((await get({ type: "Dentists", verify: "invalid" })).contacts.map((c) => c.email), ["c@gone.co.uk"]);
  assert.deepEqual((await get({ type: "none" })).contacts.map((c) => c.email), ["d@new.co.uk"]);
  assert.equal((await get({ search: "(x)" })).total, 1, "search text with brackets is fine");
  const amy = all.contacts.find((c) => c.email === "a@lettings.co.uk");
  assert.equal(amy.jobTitle, "Director", "names from Companies House are directors");
  assert.equal(all.contacts.find((c) => c.company === "B Dental").phone, "0161 496 0000");
  const put = await fetch(`${base}/contacts/${amy._id}`, { method: "PUT", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ email: amy.email, firstName: "Amy", company: "A Lettings", jobTitle: "Office manager", phone: "0161 000 1111" }) });
  assert.equal(put.status, 200);
  const after = (await get({ search: "Office manager" })).contacts[0];
  assert.equal(after.jobTitle, "Office manager");
  assert.equal(after.phone, "0161 000 1111");
});

test("find phone numbers: looks at each contact's website in the background and fills the gaps", async () => {
  const ColdContact = require("../../models/ColdContact");
  const leadFinder = require("../../utils/leadFinder");
  leadFinder.lib.lookup = async () => [{ address: "93.184.216.34" }];
  leadFinder.lib.fetch = async (url) => {
    const html = url === "https://new.co.uk/" ? '<p>Telephone: 0161 555 0101</p>' : null;
    return { ok: !!html, status: html ? 200 : 404, headers: { get: () => "text/html" }, text: async () => html || "" };
  };
  const r = await (await fetch(`${base}/contacts/find-phones`, { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: "{}" })).json();
  assert.equal(r.started, true);
  assert.ok(r.total >= 2, "contacts with a website and no phone");
  for (let i = 0; i < 50; i++) {
    const st = await (await fetch(`${base}/contacts/find-phones`, { headers: auth })).json();
    if (!st.running) break;
    await new Promise((x) => setTimeout(x, 100));
  }
  const d = await ColdContact.findOne({ email: "d@new.co.uk" });
  assert.equal(d.extraFields.get("phone"), "0161 555 0101");
  const b = await ColdContact.findOne({ email: "info@dental.co.uk" });
  assert.equal(b.extraFields.get("phone"), "0161 496 0000", "existing numbers are kept");
});

test("lead bank: Find new contacts adds ready emails in seconds, matching the types and areas, then searches live only for the rest", async () => {
  const lb = require("../../utils/leadBank");
  const ColdContact = require("../../models/ColdContact");
  const ColdLeadBank = require("../../models/ColdLeadBank");
  await ColdLeadBank.deleteMany({});
  await ColdContact.deleteMany({});
  await ColdContact.create({ email: "taken@already.co.uk" });
  for (let i = 0; i < 12; i++) await lb.put({ key: `osm-node-${i}`, email: `d${i}@dental${i}.co.uk`, company: `Dental ${i}`, area: "Bury", extra: { businessType: "Dentists", source: "OpenStreetMap", phone: "0161 496 00" + String(i).padStart(2, "0") } });
  await lb.put({ key: "12345678", email: "amy@lettings.co.uk", firstName: "Amy", lastName: "Shaw", company: "Shaw Lettings", area: "Bolton", extra: { businessType: "Estate and letting agents", jobTitle: "Director", source: "Companies House" } });
  assert.deepEqual(await lb.put({ key: "x1", email: "taken@already.co.uk", area: "Bury" }), { banked: false, reason: "already a contact" });

  const bank = await (await fetch(`${base}/lead-bank?types=86230&areas=Bury`, { headers: auth })).json();
  assert.equal(bank.waiting, 13);
  assert.equal(bank.matching, 12, "only Bury dentists");
  assert.deepEqual(bank.types.map((t) => t.type), ["Dentists", "Estate and letting agents"]);

  // Enough in the bank: added at once, n8n not called.
  hits.length = 0;
  let r = await post({ areas: ["Bury"], types: ["86230"], max: 10 });
  let d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.started, false);
  assert.equal(d.fromBank.added, 10);
  assert.equal(hits.length, 0, "no live search needed");
  assert.equal(await ColdContact.countDocuments({ email: /@dental/ }), 10);
  const c = await ColdContact.findOne({ email: /@dental/ });
  assert.equal(c.extraFields.get("businessType"), "Dentists");
  assert.ok(c.extraFields.get("phone"));

  // Not enough: the last 2 dentists now, and a live search for the rest.
  r = await post({ areas: ["Bury"], types: ["86230"], max: 50 });
  d = await r.json();
  assert.equal(d.fromBank.added, 2);
  assert.equal(d.started, true);
  assert.equal(hits.at(-1).body.max, 48, "live search only for what's still missing");
  assert.equal((await (await fetch(`${base}/lead-bank?types=86230&areas=Bury`, { headers: auth })).json()).matching, 0);

  // n8n off, but the bank still helped: shown as done with a note, not an error.
  await new Promise((x) => setTimeout(x, 10));
  n8nUp = 404;
  const realNow = Date.now;
  Date.now = () => realNow() + 3 * 60000; // past the 2-minute guard
  try {
    r = await post({ areas: ["Bolton"], types: ["68310"], max: 20 });
    d = await r.json();
    assert.equal(r.status, 200);
    assert.equal(d.fromBank.added, 1);
    assert.match(d.note, /Publish/);
    const amy = await ColdContact.findOne({ email: "amy@lettings.co.uk" });
    assert.equal(amy.firstName, "Amy");
    assert.equal(amy.extraFields.get("jobTitle"), "Director");
  } finally {
    Date.now = realNow;
    n8nUp = 200;
  }
});

test("find names & job titles: director from Companies House, by company number or by map name + postcode", async () => {
  const ColdContact = require("../../models/ColdContact");
  const ch = require("../../utils/companiesHouse");
  await ColdContact.deleteMany({});
  const noKey = await fetch(`${base}/contacts/find-names`, { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: "{}" });
  assert.equal(noKey.status, 400, "explains the key is missing");
  process.env.COMPANIES_HOUSE_AUTH = "Basic dGVzdDo=";
  const old = ch.lib.fetch;
  ch.lib.fetch = async (url) => {
    const json = (d) => ({ ok: true, json: async () => d });
    if (url.includes("/search/companies")) {
      if (url.includes("Bright")) return json({ items: [{ title: "BRIGHT SMILE DENTAL LIMITED", company_number: "11112222", company_status: "active", address: { postal_code: "M14 6XY" } }] });
      if (url.includes("Barbers")) return json({ items: [{ title: "JOES BARBERS LTD", company_number: "33334444", company_status: "active", address: { postal_code: "BL1 1AA" } }] });
      return json({ items: [] });
    }
    if (url.includes("/company/11112222/officers")) return json({ items: [{ name: "SMITH, Sarah Jane", officer_role: "director" }] });
    if (url.includes("/company/22223333/officers")) return json({ items: [{ name: "KHAN, Ali", officer_role: "director" }, { name: "JONES, Tom", officer_role: "llp-member" }] });
    return { ok: false, json: async () => ({}) };
  };
  try {
    await ColdContact.create([
      { email: "info@brightsmile.co.uk", company: "Bright Smile Dental", extraFields: { postcode: "M14 5AB", source: "OpenStreetMap" } },
      { email: "tom@jonesandco.co.uk", firstName: "Tom", company: "Jones & Co LLP", extraFields: { companyNumber: "22223333", source: "Companies House" } },
      { email: "hello@joesbarbers.co.uk", company: "Joe's Barbers", extraFields: { postcode: "M20 2AB", source: "OpenStreetMap" } },
      { email: "done@x.co.uk", company: "Done Ltd", extraFields: { jobTitle: "Owner" } },
    ]);
    const r = await (await fetch(`${base}/contacts/find-names`, { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: "{}" })).json();
    assert.equal(r.started, true);
    assert.equal(r.total, 3, "only contacts without a job title");
    for (let i = 0; i < 100; i++) {
      const st = await (await fetch(`${base}/contacts/find-names`, { headers: auth })).json();
      if (!st.running) break;
      await new Promise((x) => setTimeout(x, 100));
    }
    const a = await ColdContact.findOne({ email: "info@brightsmile.co.uk" });
    assert.equal(a.firstName, "Sarah");
    assert.equal(a.lastName, "Smith");
    assert.equal(a.extraFields.get("jobTitle"), "Director");
    assert.equal(a.extraFields.get("companyNumber"), "11112222");
    const t = await ColdContact.findOne({ email: "tom@jonesandco.co.uk" });
    assert.equal(t.firstName, "Tom", "own name kept");
    assert.equal(t.extraFields.get("jobTitle"), "Partner", "matched Tom, not the first director");
    const j = await ColdContact.findOne({ email: "hello@joesbarbers.co.uk" });
    assert.equal(j.firstName || "", "", "same name in another town isn't used");
    assert.equal(j.extraFields.get("jobTitle"), undefined);
  } finally {
    ch.lib.fetch = old;
    delete process.env.COMPANIES_HOUSE_AUTH;
  }
});
