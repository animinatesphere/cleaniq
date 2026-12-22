// Admin → Customers: "Send app download email" only for customers without the app, with the
// app download coupon when it is set, and the date it was last sent.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const sent = [];
require("../../utils/emailService").sendEmail = async (m) => {
  sent.push(m);
  await require("../../models/EmailLog").create({ to: m.to, subject: m.subject, html: m.html, success: true });
  return true;
};
const Customer = require("../../models/Customer");
const Booking = require("../../models/Booking");

let mongod, server, base, auth;
const call = async (method, path, headers = auth) => {
  const r = await fetch(base + path, { method, headers });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqappinvite");
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss", role: "superadmin" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET)}` };
  await Customer.collection.insertMany([
    { email: "hasapp@example.org", firstName: "Ann", pushTokens: [{ token: "ExponentPushToken[x]", platform: "ios" }] },
    { email: "noapp@example.org", firstName: "Ben", pushTokens: [] },
  ]);
  await Booking.collection.insertOne({ customer: { email: "Guest@Example.org", firstName: "Gina" }, service: "Deep Cleaning", createdAt: new Date() });
  await require("../../models/Coupon").collection.insertOne({ code: "APP10", discountPercent: 10, isActive: true, usedCount: 0, usedBy: [] });
  await require("../../models/SystemSetting").collection.insertOne({ key: "appPromo", value: { code: "APP10" } });
  const app = express();
  app.use(express.json());
  app.use("/api/customers", require("../../routes/customers"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server?.close(); await mongoose.disconnect(); await mongod?.stop(); });

test("needs the admin login", async () => {
  assert.equal((await call("GET", "/customers/noapp%40example.org/app-status", {})).status, 401);
  assert.equal((await call("POST", "/customers/noapp%40example.org/app-invite", {})).status, 401);
});

test("customer with the app: shown as having it, no email", async () => {
  const s = await call("GET", "/customers/hasapp%40example.org/app-status");
  assert.equal(s.data.hasApp, true);
  assert.deepEqual(s.data.phones, ["ios"]);
  const r = await call("POST", "/customers/hasapp%40example.org/app-invite");
  assert.equal(r.status, 409);
  assert.equal(sent.length, 0);
});

test("customer without the app gets the email with the coupon, and the date is remembered", async () => {
  const before = await call("GET", "/customers/noapp%40example.org/app-status");
  assert.equal(before.data.hasApp, false);
  assert.equal(before.data.lastInviteAt, null);
  const r = await call("POST", "/customers/noapp%40example.org/app-invite");
  assert.equal(r.status, 200);
  assert.equal(r.data.offer, "10% off with APP10");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, "noapp@example.org");
  assert.equal(sent[0].subject, "Get the Cleaniq Services app");
  assert.match(sent[0].html, /Hi Ben,/);
  assert.match(sent[0].html, /APP10/);
  assert.match(sent[0].html, /apps\.apple\.com\/gb\/app\/cleaniq-services/);
  assert.match(sent[0].html, /play\.google\.com\/store\/apps\/details\?id=com\.cleaniq\.customer/);
  const after = await call("GET", "/customers/noapp%40example.org/app-status");
  assert.ok(after.data.lastInviteAt);
});

test("guest (no account) gets it too, with the name from their booking", async () => {
  const r = await call("POST", "/customers/guest%40example.org/app-invite");
  assert.equal(r.status, 200);
  assert.match(sent.at(-1).html, /Hi Gina,/);
});

test("bad email address is refused", async () => {
  const r = await call("POST", "/customers/not-an-email/app-invite");
  assert.equal(r.status, 400);
});
