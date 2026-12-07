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
