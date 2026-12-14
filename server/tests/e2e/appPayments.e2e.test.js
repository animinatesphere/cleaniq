// Paying in the customer app: a one-off booking comes back with Stripe's secure page (the card is
// held), the same page is emailed, "Pay now" reopens it (never a second hold), only the owner can
// pay, and paid or regular bookings can't be paid again. Fake Stripe, throwaway MongoDB.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.PUBLIC_API_URL = "https://api.test";
require("../../utils/geo").setGeoFetcherForTests(async (url, body) => (body ? { result: [] } : { result: null }));
const emails = [];
require("../../utils/emailService").sendEmail = async (m) => { emails.push(m); return true; };
const sms = require("../../utils/smsService");
for (const k of Object.keys(sms)) if (typeof sms[k] === "function") sms[k] = async () => {};
const sessions = new Map();
const created = [];
require("../../utils/bookingCheckout").setStripeForTests({
  checkout: {
    sessions: {
      create: async (a) => {
        const id = `cs_${created.length + 1}`;
        const s = { id, url: `https://checkout.test/${id}`, status: "open", amount_total: a.line_items[0].price_data.unit_amount, args: a };
        created.push(s); sessions.set(id, s); return s;
      },
      retrieve: async (id) => sessions.get(id),
    },
  },
});
const M = (n) => require(`../../models/${n}`);
let mongod, server, base;
const call = async (method, path, token, body) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
};
const tokenFor = (email) => jwt.sign({ id: new mongoose.Types.ObjectId().toString(), email, role: "customer" }, process.env.JWT_SECRET);
const book = (email) => call("POST", "/customer-bookings", null, {
  bookingId: `BK-${Math.floor(1000 + Math.random() * 9000)}`, customer: { firstName: "Ann", lastName: "Lee", email, phone: "07700900123" },
  service: "Deep Cleaning", details: { address: "1 Oak Rd, M14 5TQ", frequency: "Once", duration: 3, extras: [] },
  schedule: { date: new Date(Date.now() + 5 * 864e5), timeSlot: "10:00", preferredTime: "10:00" }, region: "UK", status: "Pending",
  payment: { amount: 92.55, currency: "GBP", method: "Invoice", status: "Pending" },
});

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqapppay");
  await M("Service").create({ name: "Deep Cleaning", region: "UK", rate: 30.85, type: "hourly", category: "Base", workerHourlyRate: 13 });
  const app = express();
  app.use(express.json());
  app.use("/api/customer-bookings", require("../../routes/customer-bookings"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("booking in the app returns the secure payment page (card held), and the same page is emailed", async () => {
  const r = await book("ann@test.com");
  assert.equal(r.status, 201);
  assert.equal(r.data.checkoutUrl, "https://checkout.test/cs_1");
  const s = created[0].args;
  assert.equal(s.payment_intent_data.capture_method, "manual");
  assert.equal(s.line_items[0].price_data.unit_amount, 9255);
  assert.equal(s.metadata.bookingId, String(r.data._id), "the webhook finds the booking");
  assert.match(s.success_url, /^https:\/\/api\.test\/api\/customer-bookings\/app-return\?paid=1/);
  const mail = await (async () => { for (let i = 0; i < 40; i++) { const m = emails.find((e) => e.to === "ann@test.com" && /Payment Required/.test(e.subject)); if (m) return m; await new Promise((res) => setTimeout(res, 25)); } })();
  assert.ok(mail.html.includes("https://checkout.test/cs_1"), "email has the same page");
  assert.equal(created.length, 1, "only one payment page made");
});

test("Pay now: only the owner, reuses the open page, a new one once it's closed; not for paid bookings", async () => {
  const r = await book("bo@test.com");
  const id = r.data._id;
  assert.equal((await call("POST", `/customer-bookings/${id}/pay`)).status, 401);
  assert.equal((await call("POST", `/customer-bookings/${id}/pay`, tokenFor("someone@else.com"))).status, 404);
  const mine = tokenFor("bo@test.com");
  const again = await call("POST", `/customer-bookings/${id}/pay`, mine);
  assert.equal(again.status, 200);
  assert.equal(again.data.url, r.data.checkoutUrl, "same open page: never two holds");
  sessions.get(r.data.checkoutUrl.split("/").pop()).status = "expired";
  const fresh = await call("POST", `/customer-bookings/${id}/pay`, mine);
  assert.notEqual(fresh.data.url, r.data.checkoutUrl);
  assert.equal((await M("Booking").findById(id)).meta.lastPaymentLinkUrl, fresh.data.url);

  await M("Booking").updateOne({ _id: id }, { $set: { status: "Confirmed", "payment.status": "Authorized" } });
  const paid = await call("POST", `/customer-bookings/${id}/pay`, mine);
  assert.equal(paid.status, 400);
  assert.match(paid.data.message, /doesn't need paying|already paid/);

  const regular = await M("Booking").create({ bookingId: "BK-REG1", service: "Deep Cleaning", status: "Pending", customer: { firstName: "Bo", email: "bo@test.com" }, payment: { amount: 40, status: "Pending" }, meta: { subscriptionId: new mongoose.Types.ObjectId() } });
  assert.match((await call("POST", `/customer-bookings/${regular._id}/pay`, mine)).data.message, /charged automatically/);
});

test("the page Stripe returns to sends the customer back to the app", async () => {
  const ok = await call("GET", "/customer-bookings/app-return?paid=1&booking=BK-1234");
  assert.equal(ok.status, 200);
  assert.match(ok.data, /Payment received/);
  assert.match(ok.data, /cleaniqcustomer:\/\/payment\?paid=1&booking=BK-1234/);
  const no = await call("GET", "/customer-bookings/app-return?paid=0&booking=<script>");
  assert.match(no.data, /haven't been charged/);
  assert.ok(!no.data.includes("<script>alert"), "booking ref is escaped");
  assert.ok(!/booking=<script>/.test(no.data));
});
