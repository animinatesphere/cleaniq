// Cleaner passwords are never stored as text (old ones still work and get scrambled on login);
// deleting a customer in admin stops their regular clean; Email History needs an admin login.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
require("../../utils/emailService").sendEmail = async () => true;
const Worker = require("../../models/Worker");
const Subscription = require("../../models/Subscription");
let mongod, server, base, auth;
const call = async (method, path, body, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqadminfix");
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss", role: "superadmin" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET)}` };
  const app = express();
  app.use(express.json());
  app.use("/api/workers", require("../../routes/workers"));
  app.use("/api/customers", require("../../routes/customers"));
  app.use("/api/email-logs", require("../../routes/emailLogs"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("new cleaner passwords are scrambled; the welcome copy still has it once; login works", async () => {
  const w = new Worker({ workerId: "W-1", firstName: "Kemi", lastName: "S", email: "kemi@example.org", phone: "1", region: "UK", status: "Active", appAccessGranted: true, tempPassword: "Secret-1" });
  await w.save();
  assert.equal(w.tempPassword, "Secret-1", "kept on this copy for the welcome email");
  const raw = await Worker.collection.findOne({ _id: w._id });
  assert.equal(raw.tempPassword, undefined);
  assert.ok(raw.passwordHash && raw.passwordHash !== "Secret-1");
  assert.equal(JSON.stringify(w.toJSON()).includes(raw.passwordHash), false);
  assert.equal((await call("POST", "/workers/login", { email: "kemi@example.org", password: "wrong" })).status, 401);
  assert.equal((await call("POST", "/workers/login", { email: "kemi@example.org", password: "Secret-1" })).status, 200);
  const list = await call("GET", "/workers", null, auth);
  assert.ok(list.data.every((x) => x.tempPassword === undefined && x.passwordHash === undefined));
});

test("an old readable password still works once, then is scrambled; admin sets a new one", async () => {
  const { insertedId } = await Worker.collection.insertOne({ workerId: "W-2", firstName: "Old", lastName: "P", email: "old@example.org", phone: "2", region: "UK", status: "Active", appAccessGranted: true, tempPassword: "plain123" });
  assert.equal((await call("POST", "/workers/login", { email: "old@example.org", password: "plain123" })).status, 200);
  let raw = await Worker.collection.findOne({ _id: insertedId });
  assert.equal(raw.tempPassword, undefined);
  assert.ok(raw.passwordHash);
  assert.equal((await call("POST", "/workers/login", { email: "old@example.org", password: "plain123" })).status, 200, "same password after scrambling");

  assert.equal((await call("PUT", `/workers/${insertedId}`, { tempPassword: "New-pass-9" })).status, 401);
  assert.equal((await call("PUT", `/workers/${insertedId}`, { tempPassword: "abc" }, auth)).status, 400);
  const r = await call("PUT", `/workers/${insertedId}`, { tempPassword: " New-pass-9 ", passwordHash: "x" }, auth);
  assert.equal(r.status, 200);
  assert.equal(r.data.passwordChanged, true);
  assert.equal(r.data.passwordHash, undefined);
  raw = await Worker.collection.findOne({ _id: insertedId });
  assert.notEqual(raw.passwordHash, "x");
  assert.equal(raw.tempPassword, undefined);
  assert.equal((await call("POST", "/workers/login", { email: "old@example.org", password: "plain123" })).status, 401);
  assert.equal((await call("POST", "/workers/login", { email: "old@example.org", password: "New-pass-9" })).status, 200);
});

test("deleting a customer in admin cancels their regular clean", async () => {
  await Subscription.collection.insertOne({ subscriptionRef: "RC-1", service: "Regular House Cleaning", status: "active", frequency: "Weekly", customer: { email: "Ann@Example.org", firstName: "Ann" }, pricePerVisit: 41, startDate: new Date() });
  const r = await call("DELETE", "/customers/ann%40example.org", null, auth);
  assert.equal(r.status, 200);
  assert.equal((await Subscription.collection.findOne({ subscriptionRef: "RC-1" })).status, "cancelled");
});

test("Email History needs an admin login", async () => {
  for (const [m, p, b] of [["GET", "/email-logs"], ["POST", "/email-logs/send", { to: "a@b.c", subject: "x", html: "x" }]]) {
    assert.equal((await call(m, p, b)).status, 401);
  }
  assert.equal((await call("GET", "/email-logs", null, auth)).status, 200);
});
