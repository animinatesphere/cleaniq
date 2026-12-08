// More emails: "[at] [dot]" addresses, privacy pages, and "Look again" — websites with no email
// opened in a real browser (fake browser here) that may only reach public addresses.
const test = require("node:test");
const assert = require("node:assert/strict");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const lf = require("../../utils/leadFinder");
const browserLook = require("../../utils/browserLook");
lf.lib.lookup = async (host) => [{ address: host.endsWith(".internal-test") ? "10.0.0.5" : "93.184.216.34" }];

let mongod;
test.before(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri() + "lookagain"); });
test.after(async () => { await mongoose.disconnect(); await mongod.stop(); });

test("reads 'info [at] firm [dot] co [dot] uk' and '(at)' forms", () => {
  assert.deepEqual(lf.emailsIn("Email: info [at] brightsmile [dot] co [dot] uk"), ["info@brightsmile.co.uk"]);
  assert.deepEqual(lf.emailsIn("hello(at)sparkle(dot)com"), ["hello@sparkle.com"]);
  assert.deepEqual(lf.emailsIn("we are at the shop (at) 9am"), [], "ordinary words aren't turned into emails");
});

test("contact pages first, then one privacy/terms page", () => {
  const html = '<a href="/privacy-policy">Privacy</a><a href="/about">About us</a><a href="https://other.com/contact">x</a><a href="/terms">Terms</a>';
  assert.deepEqual(lf.contactLinks(html, "https://firm.co.uk/"), ["https://firm.co.uk/about", "https://firm.co.uk/contact", "https://firm.co.uk/contact-us", "https://firm.co.uk/privacy-policy"]);
});

test("the browser only reaches public websites (never the server, n8n or the private network)", async () => {
  const seen = { aborted: [], continued: [] };
  browserLook.lib.launch = async () => ({
    connected: true,
    close: async () => {},
    newPage: async () => {
      const handlers = {};
      let at = "";
      return {
        setRequestInterception: async () => {},
        on: (ev, fn) => { handlers[ev] = fn; },
        goto: async (url) => {
          at = url;
          const req = (u, type = "script") => new Promise((done) => handlers.request({
            url: () => u, resourceType: () => type,
            abort: async () => { seen.aborted.push(u); done(); }, continue: async () => { seen.continued.push(u); done(); },
          }));
          await req("http://127.0.0.1:5678/webhook/x");
          await req("http://localhost:5000/api/admin");
          await req("https://db.internal-test/secret");
          await req("https://firm.co.uk:8443/x.js");
          await req("https://firm.co.uk/photo.jpg", "image");
          await req("https://cdn.firm.co.uk/app.js");
        },
        content: async () => '<div id="app"><a href="mailto:office@firm.co.uk">Email us</a></div>',
        url: () => at,
        close: async () => {},
      };
    },
  });
  const r = await browserLook.emailsFromSite("firm.co.uk");
  assert.deepEqual(r.emails, ["office@firm.co.uk"]);
  assert.deepEqual(seen.continued, ["https://cdn.firm.co.uk/app.js"]);
  assert.equal(seen.aborted.length, 5);
  assert.equal(await browserLook.render("http://10.1.2.3/"), null, "a private address isn't even opened");
});

test("Look again: emails found in the browser go to Contacts with the business's details, each site once", async () => {
  const ColdLeadSource = require("../../models/ColdLeadSource");
  const ColdContact = require("../../models/ColdContact");
  const la = require("../../utils/lookAgain");
  const real = browserLook.emailsFromSite;
  browserLook.emailsFromSite = async (site) => (site.includes("greenleaf")
    ? { emails: ["hello@greenleaf.co.uk"], phone: "0161 496 0101", website: "https://greenleaf.co.uk" }
    : { emails: [], phone: null, website: null });
  try {
    await ColdLeadSource.create([
      { companyNumber: "osm-node-1", company: "Greenleaf Nursery", website: "https://greenleaf.co.uk", result: "no_email", area: "Wigan", details: { businessType: "Nurseries", source: "OpenStreetMap", town: "Wigan" } },
      { companyNumber: "osm-node-2", company: "Quiet Shop", website: "https://quiet.co.uk", result: "no_email" },
      { companyNumber: "osm-node-3", company: "No Site", website: "", result: "no_website" },
    ]);
    assert.equal(await la.waiting(), 2);
    const r = await la.start({});
    assert.equal(r.started, true);
    assert.equal(r.total, 2);
    for (let i = 0; i < 50 && la.status().running; i++) await new Promise((x) => setTimeout(x, 50));
    const c = await ColdContact.findOne({ email: "hello@greenleaf.co.uk" });
    assert.ok(c, "added to Contacts");
    assert.equal(c.company, "Greenleaf Nursery");
    assert.equal(c.extraFields.get("businessType"), "Nurseries");
    assert.equal(c.extraFields.get("phone"), "0161 496 0101");
    assert.equal((await ColdLeadSource.findOne({ companyNumber: "osm-node-1" })).result, "found");
    // quiet.co.uk didn't open: one more try on a later run, then it's left alone.
    assert.equal(await la.waiting(), 1);
    await la.start({});
    for (let i = 0; i < 50 && la.status().running; i++) await new Promise((x) => setTimeout(x, 50));
    assert.equal(await la.waiting(), 0, "each website is looked at once (a site that won't open: twice)");
    assert.equal((await la.start({})).started, false);

    // Overnight: into the lead bank instead.
    await ColdLeadSource.create({ companyNumber: "osm-node-4", company: "Greenleaf Two", website: "https://greenleaf2.co.uk", result: "no_email", area: "Bolton", details: { businessType: "Nurseries" } });
    browserLook.emailsFromSite = async () => ({ emails: ["info@greenleaf2.co.uk"], phone: null, website: "https://greenleaf2.co.uk" });
    await la.start({ toBank: true });
    for (let i = 0; i < 50 && la.status().running; i++) await new Promise((x) => setTimeout(x, 50));
    const banked = await require("../../models/ColdLeadBank").findOne({ key: "osm-node-4" });
    assert.equal(banked.email, "info@greenleaf2.co.uk");
    assert.equal(banked.area, "bolton");
    assert.equal(await ColdContact.countDocuments({ email: "info@greenleaf2.co.uk" }), 0);
  } finally {
    browserLook.emailsFromSite = real;
  }
});
