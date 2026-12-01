// Deleting a customer account stops their regular clean (no more bookings or charges) and removes
// their details; and cleaner pay is never in the public services list. Fake Stripe, throwaway MongoDB.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
require("../../utils/geo").setGeoFetcherForTests(async (url, body) => (body ? { result: [] } : { result: null }));
require("../../utils/emailService").sendEmail = async () => true;
const sms = require("../../utils/smsService");
for (const k of Object.keys(sms)) if (typeof sms[k] === "function") sms[k] = async () => {};
const charges = [], refunds = [];
const subs = require("../../utils/subscriptions");
subs.setStripeForTests({
  customers: { list: async () => ({ data: [] }), create: async () => ({ id: "cus_1" }) },
  paymentIntents: {
    retrieve: async (id) => ({ id, status: "succeeded", amount: 4100, customer: "cus_1", payment_method: "pm_1" }),
    create: async (a) => { charges.push(a); return { id: `pi_${charges.length}`, status: "succeeded" }; },
  },
  checkout: { sessions: { create: async () => ({ id: "cs_1", url: "https://checkout.test/1" }), expire: async (id) => ({ id }) } },
  refunds: { create: async (a) => { refunds.push(a); return { id: "re_1", status: "succeeded" }; } },
});
const M = (n) => require(`../../models/${n}`);
const HOUR = 3600000, DAY = 24 * HOUR;
let mongod, server, base, adminToken;
const call = async (method, path, token, body) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
};
async function customerWithRegularClean(email, firstIn) {
  const c = await M("Customer").create({ firstName: "Jane", lastName: "Smith", email, phone: "07700900123", passwordHash: "x" });
  const when = new Date(Date.now() + firstIn);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hour12: false }).format(when);
  const r = await call("POST", "/customer-bookings", null, {
    bookingId: `BK-${Math.floor(1000 + Math.random() * 9000)}`, customer: { firstName: "Jane", lastName: "Smith", email, phone: "07700900123" },
    service: "Regular House Cleaning", details: { address: "1 Oak Rd, M14 5TQ", frequency: "Weekly", duration: 2, extras: [] },
    schedule: { date: when, timeSlot: time, preferredTime: time }, region: "UK", subscribe: true, subscription: { visitPrice: 41 },
    payment: { amount: 41, currency: "GBP", method: "Stripe", status: "Completed", stripePaymentIntentId: `pi_${email}` },
  });
  assert.equal(r.data.subscription.status, "active");
  const sub = await M("Subscription").findOne({ subscriptionRef: r.data.subscription.subscriptionRef });
  return { c, sub, token: jwt.sign({ id: c._id.toString(), email, role: "customer" }, process.env.JWT_SECRET) };
}

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqdelete");
  await M("Service").create({ name: "Regular House Cleaning", region: "UK", rate: 20.5, type: "hourly", category: "Base", weeklyRate: 20.5, workerHourlyRate: 13, workerFollowingRate: 15 });
  const admin = await M("Admin").collection.insertOne({ username: "boss", password: "x", role: "superadmin" });
  adminToken = jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" });
  const app = express();
  app.use(express.json());
  app.use("/api/customer-auth", require("../../routes/customer-auth"));
  app.use("/api/customer-bookings", require("../../routes/customer-bookings"));
  app.use("/api/services", require("../../routes/services"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("deleting the account cancels the regular clean: nothing more booked or charged, details removed", async () => {
  const { c, sub, token } = await customerWithRegularClean("jane@test.com", 3 * DAY);
  const other = await customerWithRegularClean("other@test.com", 3 * DAY);
  assert.equal((await call("DELETE", "/customer-auth/account", token)).status, 200);
  assert.equal(await M("Customer").findById(c._id), null);
  const after = await M("Subscription").findById(sub._id).lean();
  assert.equal(after.status, "cancelled");
  assert.equal(after.stripePaymentMethodId, "", "saved card forgotten");
  assert.doesNotMatch(JSON.stringify(after), /jane@test\.com|07700900123|Smith/);
  const visits = await M("Booking").find({ "meta.subscriptionId": sub._id }).lean();
  assert.ok(visits.length > 1);
  assert.ok(visits.every((v) => v.status === "Cancelled"), JSON.stringify(visits.map((v) => v.status)));
  assert.ok(visits.every((v) => v.customer.email !== "jane@test.com"));
  assert.equal(refunds.length, 1, "the paid first clean is refunded in full");
  assert.equal(refunds[0].amount, 4100);

  const before = charges.length;
  await subs.topUpAll(new Date(Date.now() + 20 * DAY));
  await subs.processDueCharges(new Date(Date.now() + 9 * DAY));
  const mine = await M("Booking").find({ "meta.subscriptionId": sub._id, status: { $ne: "Cancelled" } });
  assert.equal(mine.length, 0, "no new visits");
  assert.ok(charges.slice(before).every((x) => !JSON.stringify(x).includes(after.subscriptionRef) && !visits.some((v) => JSON.stringify(x).includes(v.bookingId))), "never charged again");
  assert.equal((await M("Subscription").findById(other.sub._id)).status, "active", "other customers untouched");
});

test("a regular clean under 24 hours away must be cancelled first (fee shown); the account stays", async () => {
  const { c, sub, token } = await customerWithRegularClean("soon@test.com", 10 * HOUR);
  const r = await call("DELETE", "/customer-auth/account", token);
  assert.equal(r.status, 409);
  assert.match(r.data.message, /Regular cleans first/);
  assert.ok(await M("Customer").findById(c._id));
  assert.equal((await M("Subscription").findById(sub._id)).status, "active");
});

test("cleaner pay is only in the services list for admins", async () => {
  const customer = jwt.sign({ id: new mongoose.Types.ObjectId().toString(), email: "x@test.com", role: "customer" }, process.env.JWT_SECRET);
  for (const [path, token] of [["/services", null], ["/services?booking=1", null], ["/services?booking=1", "rubbish"], ["/services", customer]]) {
    const { status, data } = await call("GET", path, token);
    assert.equal(status, 200);
    assert.equal(data[0].rate, 20.5, "prices still shown");
    assert.doesNotMatch(JSON.stringify(data), /worker\w+Rate/, `${path} ${token}`);
  }
  const { data } = await call("GET", "/services", adminToken);
  assert.equal(data[0].workerHourlyRate, 13);
});
