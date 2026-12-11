// Cleaner pay by Stripe Connect: the cleaner links Stripe in the app; 8 days after a job the
// money is sent to their Stripe account once; admin can see and trace it. Fake Stripe, throwaway MongoDB.
//
//   node --test tests/e2e/workerStripePayouts.e2e.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_fake";
const emails = [];
require("../../utils/emailService").sendEmail = async (m) => { emails.push(m); return true; };

// ── Fake Stripe ──
const calls = [];
let accountReady = false;
let nextTransfer = () => ({});
const seenKeys = new Map();
const fakeStripe = {
  accounts: {
    create: async (a) => { calls.push(["accounts.create", a]); return { id: "acct_cleaner1" }; },
    retrieve: async (id) => ({ id, payouts_enabled: accountReady, details_submitted: accountReady, capabilities: { transfers: accountReady ? "active" : "inactive" }, requirements: { currently_due: accountReady ? [] : ["external_account"] } }),
    createLoginLink: async (id) => ({ url: `https://connect.stripe.test/${id}` }),
  },
  accountLinks: { create: async (a) => { calls.push(["accountLinks.create", a]); return { url: "https://connect.stripe.test/onboard" }; } },
  transfers: {
    create: async (a, opts) => {
      calls.push(["transfers.create", a, opts]);
      const r = nextTransfer(a);
      if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.code });
      if (seenKeys.has(opts.idempotencyKey)) return seenKeys.get(opts.idempotencyKey);
      const t = { id: `tr_${calls.length}`, amount: a.amount };
      seenKeys.set(opts.idempotencyKey, t);
      return t;
    },
  },
};
const payouts = require("../../utils/workerPayouts");
payouts.setStripeForTests(fakeStripe);

const Worker = require("../../models/Worker");
const Withdrawal = require("../../models/Withdrawal");

let mongod, server, base, worker, other, workerToken, adminToken;
const DAY = 86400000;
const transfers = () => calls.filter((c) => c[0] === "transfers.create");

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniq");
  worker = await Worker.create({ workerId: "W-STR", firstName: "Sam", lastName: "Pay", email: "sam@test", phone: "07700900004", region: "UK", status: "Active", wallet: { totalEarned: 100, onHold: 100 } });
  other = await Worker.create({ workerId: "W-BANK", firstName: "Bo", lastName: "Bank", email: "bo@test", phone: "07700900005", region: "UK", status: "Active" });
  workerToken = jwt.sign({ workerId: String(worker._id) }, process.env.JWT_SECRET);
  const admin = await mongoose.connection.db.collection("admins").insertOne({ email: "admin@test", name: "Admin", password: "x" });
  adminToken = jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" });
  const app = express();
  app.use(express.json());
  app.use("/api/workers", require("../../routes/workers"));
  app.use("/api/payments", require("../../routes/payments"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

const payout = (w, days, amount, bookingId) => Withdrawal.create({
  workerId: w._id, workerName: `${w.firstName} ${w.lastName}`, amount,
  completedJobs: [{ bookingId, service: "Standard House Clean", amount, completedDate: new Date() }],
  status: "pending", payoutType: "fixed_8days", expectedPayoutDate: new Date(Date.now() + days * DAY),
});
const asWorker = (path, method = "GET") => fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${workerToken}` } });

test("only the cleaner can link their own Stripe; it makes one Express account in the UK", async () => {
  assert.equal((await fetch(`${base}/workers/me/stripe/link`, { method: "POST" })).status, 401);
  const r = await asWorker("/workers/me/stripe/link", "POST");
  assert.equal(r.status, 200);
  assert.equal((await r.json()).url, "https://connect.stripe.test/onboard");
  const made = calls.find((c) => c[0] === "accounts.create")[1];
  assert.equal(made.type, "express");
  assert.equal(made.country, "GB");
  assert.equal((await Worker.findById(worker._id)).stripeAccountId, "acct_cleaner1");

  await asWorker("/workers/me/stripe/link", "POST"); // again: same account, new link only
  assert.equal(calls.filter((c) => c[0] === "accounts.create").length, 1);

  const st = await (await asWorker("/workers/me/stripe")).json();
  assert.deepEqual([st.linked, st.payoutsEnabled], [true, false]);
});

test("nothing is sent before the 8 days, or before Stripe is ready; then it's sent once and traced", async () => {
  const early = await payout(worker, 3, 40, "BK-EARLY");
  const due = await payout(worker, -1, 60, "BK-DUE");
  const bankOnly = await payout(other, -1, 25, "BK-BANK");

  accountReady = false;
  await payouts.payDue();
  assert.equal(transfers().length, 0, "not ready: nothing sent");
  assert.match((await Withdrawal.findById(due._id)).lastPayoutError, /isn't ready/);

  accountReady = true;
  const r = await payouts.payDue();
  assert.deepEqual(r, { sent: 1, failed: 0 });
  const [, t, opts] = transfers()[0];
  assert.equal(t.amount, 6000);
  assert.equal(t.currency, "gbp");
  assert.equal(t.destination, "acct_cleaner1");
  assert.equal(t.metadata.bookingIds, "BK-DUE");
  assert.equal(opts.idempotencyKey, `worker-payout-${due._id}`);

  const paid = await Withdrawal.findById(due._id);
  assert.equal(paid.status, "completed");
  assert.equal(paid.paidVia, "stripe");
  assert.match(paid.stripeTransferId, /^tr_/);
  assert.equal(paid.transactionRef, paid.stripeTransferId);
  assert.equal((await Withdrawal.findById(early._id)).status, "pending", "3 days left: still waiting");
  assert.equal((await Withdrawal.findById(bankOnly._id)).status, "pending", "no Stripe: left for admin to pay by bank");

  const w = await Worker.findById(worker._id);
  assert.equal(w.wallet.onHold, 40);
  assert.equal(w.wallet.withdrawn, 60);
  assert.ok(emails.some((m) => m.to === "sam@test" && /£60\.00/.test(m.subject)));

  await payouts.payDue();
  assert.equal(transfers().length, 1, "never sent twice");
});

test("not enough money in Stripe yet: kept waiting with the reason, sent on a later run", async () => {
  const p = await payout(worker, -2, 30, "BK-LOW");
  nextTransfer = () => ({ error: { code: "balance_insufficient", message: "Insufficient funds" } });
  await payouts.payDue();
  let rec = await Withdrawal.findById(p._id);
  assert.equal(rec.status, "pending");
  assert.match(rec.lastPayoutError, /Not enough available money/);
  assert.equal(rec.payoutAttempts, 1);
  assert.equal(rec.payoutLockedAt, null);

  nextTransfer = () => ({});
  await payouts.payDue();
  rec = await Withdrawal.findById(p._id);
  assert.equal(rec.status, "completed");
});

test("admin sees Stripe on every payout, can send one early, and can't mark a Stripe-paid one again", async () => {
  const p = await payout(worker, 5, 40, "BK-EARLY2");
  const list = await (await fetch(`${base}/payments/admin/withdrawals/all`, { headers: { Authorization: `Bearer ${adminToken}` } })).json();
  const row = list.find((x) => String(x._id) === String(p._id));
  assert.deepEqual([row.workerStripeLinked, row.workerStripeReady], [true, true]);

  assert.equal((await fetch(`${base}/payments/admin/withdrawals/${p._id}/pay-stripe`, { method: "POST" })).status, 401);
  const sent = await fetch(`${base}/payments/admin/withdrawals/${p._id}/pay-stripe`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` } });
  assert.equal(sent.status, 200);
  const rec = await Withdrawal.findById(p._id);
  assert.equal(rec.paidVia, "stripe");
  assert.equal(rec.stripeTransferId ? transfers().at(-1)[1].metadata.sentBy : "", "admin");

  const again = await fetch(`${base}/payments/admin/withdrawals/${p._id}/pay-stripe`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` } });
  assert.equal(again.status, 400);
  const approve = await fetch(`${base}/payments/admin/withdrawals/${p._id}/approve`, { method: "PUT", headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: "{}" });
  assert.equal(approve.status, 409);
});

test("cleaners are paid 48 hours after the job; older payouts with an 8-day date are paid at 48 hours too", async () => {
  const done = new Date("2026-12-10T15:30:00Z");
  assert.equal(payouts.payoutDueDate(done).toISOString(), "2026-12-12T15:30:00.000Z");

  // Made before the change: due date 6 days away, but the job finished 3 days ago.
  const old = await Withdrawal.create({
    workerId: worker._id, workerName: "Sam Pay", amount: 22,
    completedJobs: [{ bookingId: "BK-OLD", service: "Deep Clean", amount: 22, completedDate: new Date(Date.now() - 3 * DAY) }],
    status: "upcoming", payoutType: "fixed_8days", expectedPayoutDate: new Date(Date.now() + 6 * DAY),
  });
  // Finished 47 hours ago: not yet.
  const notYet = await Withdrawal.create({
    workerId: worker._id, workerName: "Sam Pay", amount: 18,
    completedJobs: [{ bookingId: "BK-47H", service: "Standard House Clean", amount: 18, completedDate: new Date(Date.now() - 47 * 3600 * 1000) }],
    status: "pending", payoutType: "fixed_8days", expectedPayoutDate: payouts.payoutDueDate(new Date(Date.now() - 47 * 3600 * 1000)),
  });
  await payouts.payDue();
  assert.equal((await Withdrawal.findById(old._id)).status, "completed");
  assert.equal((await Withdrawal.findById(notYet._id)).status, "pending");
});

test("a cleaner's login is renewed while valid; an expired one isn't", async () => {
  const r = await fetch(`${base}/workers/me/token`, { method: "POST", headers: { Authorization: `Bearer ${workerToken}` } });
  assert.equal(r.status, 200);
  const { token } = await r.json();
  assert.equal(String(jwt.verify(token, process.env.JWT_SECRET).workerId), String(worker._id));
  const old = jwt.sign({ workerId: String(worker._id) }, process.env.JWT_SECRET, { expiresIn: -10 });
  assert.equal((await fetch(`${base}/workers/me/token`, { method: "POST", headers: { Authorization: `Bearer ${old}` } })).status, 401);
});
