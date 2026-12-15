// December notes: coupons are admin-only and can be "new customers only"; a hired applicant gets
// an offer to accept (bring your own supplies); a job given back < 1h before the start counts as
// a 1-star rating; cleaners see the service's "What's included"; oven jobs only go to cleaners who
// do ovens; bookings need 3 hours' notice.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const sent = [];
require("../../utils/emailService").sendEmail = async (m) => { sent.push(m); return true; };
const Booking = require("../../models/Booking");
const Worker = require("../../models/Worker");
const Service = require("../../models/Service");
const Applicant = require("../../models/Applicant");

let mongod, server, base, auth;
const call = async (method, path, body, headers = auth) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqdecnotes");
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss", role: "superadmin" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET)}` };
  await Service.collection.insertOne({
    name: "Deep Cleaning", region: "UK", rate: 30.85, type: "hourly", category: "Base",
    spec: [{ title: "Kitchen", text: "Degrease hob and wipe cupboard fronts" }, { title: "", text: "" }],
  });
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use("/api/coupons", require("../../routes/coupons"));
  app.use("/api/recruitment", require("../../routes/recruitment"));
  app.use("/api/workers", require("../../routes/workers"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("coupon admin routes need an admin login", async () => {
  for (const [m, p] of [["GET", "/coupons"], ["POST", "/coupons"], ["PUT", "/coupons/507f1f77bcf86cd799439011"], ["DELETE", "/coupons/507f1f77bcf86cd799439011"]]) {
    assert.equal((await call(m, p, m === "POST" ? { type: "general", code: "X", discountPercent: 50 } : undefined, {})).status, 401, `${m} ${p}`);
  }
});

test("a 10% new-customers-only code works for a new email only", async () => {
  const c = await call("POST", "/coupons", { type: "general", code: "welcome10", discountPercent: 10, newCustomersOnly: true });
  assert.equal(c.status, 200);
  assert.equal(c.data.code, "WELCOME10");
  assert.equal(c.data.newCustomersOnly, true);
  await Booking.collection.insertOne({ bookingId: "BK-OLD", status: "Completed", customer: { email: "Old@Example.org" } });
  await Booking.collection.insertOne({ bookingId: "BK-CXL", status: "Cancelled", customer: { email: "cancelled@example.org" } });

  const noEmail = await call("POST", "/coupons/validate", { code: "welcome10" }, {});
  assert.equal(noEmail.data.valid, false);
  assert.equal(noEmail.data.needsEmail, true);
  assert.equal((await call("POST", "/coupons/validate", { code: "WELCOME10", email: "old@example.org" }, {})).data.valid, false);
  const fresh = await call("POST", "/coupons/validate", { code: "WELCOME10", email: "new@example.org" }, {});
  assert.equal(fresh.data.valid, true);
  assert.equal(fresh.data.discountPercent, 10);
  // Only cancelled before: still a new customer.
  assert.equal((await call("POST", "/coupons/validate", { code: "WELCOME10", email: "cancelled@example.org" }, {})).data.valid, true);

  // Admin can switch the rule off; other fields can't be changed through PUT.
  const off = await call("PUT", `/coupons/${c.data._id}`, { newCustomersOnly: false, usedCount: -99, code: "HACK" });
  assert.equal(off.data.newCustomersOnly, false);
  assert.equal(off.data.usedCount, 0);
  assert.equal(off.data.code, "WELCOME10");
  assert.equal((await call("POST", "/coupons/validate", { code: "WELCOME10", email: "old@example.org" }, {})).data.valid, true);
});

test("hiring sends the offer email; the applicant accepts from the link", async () => {
  const a = await Applicant.create({ fullName: "Ada Clean", email: "ada@example.org", phone: "07700900000", experience: "2 years", region: "UK", source: "Website" });
  sent.length = 0;
  const r = await call("PUT", `/recruitment/${a._id}/status`, { status: "Hired" });
  assert.equal(r.status, 200);
  const mail = sent.find((m) => m.to === "ada@example.org");
  assert.ok(mail, "offer email sent");
  assert.match(mail.subject, /accept your offer/i);
  assert.match(mail.html, /own cleaning supplies/i);
  const link = mail.html.match(/\/api\/recruitment\/offer\/([A-Za-z0-9_-]{20,})/);
  assert.ok(link, "accept link in the email");
  const token = link[1];

  const saved = await Applicant.findById(a._id).select("+offerTokenHash");
  assert.ok(saved.offerSentAt);
  assert.ok(saved.offerTokenHash && saved.offerTokenHash !== token, "only the hash is stored");

  const page = await call("GET", `/recruitment/offer/${token}`, undefined, {});
  assert.equal(page.status, 200);
  assert.match(page.data, /I accept my offer/);
  assert.match(page.data, /own cleaning supplies/);
  assert.equal((await call("GET", `/recruitment/offer/${"x".repeat(32)}`, undefined, {})).status, 404);

  const ok = await fetch(`${base}/recruitment/offer/${token}`, { method: "POST" });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /offer is accepted/);
  assert.ok((await Applicant.findById(a._id)).offerAcceptedAt);
  assert.ok((await Worker.findOne({ email: "ada@example.org" })).offerAcceptedAt);
  assert.match((await call("GET", `/recruitment/offer/${token}`, undefined, {})).data, /already accepted/);
});

test("giving a job back less than 1 hour before the start counts as a 1-star rating", async () => {
  const w = (await Worker.collection.insertOne({ workerId: "W-LATE", firstName: "Lee", lastName: "Late", email: "lee@example.org", status: "active" })).insertedId;
  const uk = (d) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  const ukDate = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(d);
  const soon = new Date(Date.now() + 30 * 60 * 1000);
  const later = new Date(Date.now() + 2 * 864e5);
  await Booking.collection.insertMany([
    { bookingId: "BK-SOON", service: "Deep Cleaning", status: "Accepted", assignedWorker: w, schedule: { date: ukDate(soon), preferredTime: uk(soon) }, customer: { email: "c@example.org" } },
    { bookingId: "BK-LATER", service: "Deep Cleaning", status: "Accepted", assignedWorker: w, schedule: { date: ukDate(later), preferredTime: "10:00" }, customer: { email: "c@example.org" } },
    { bookingId: "BK-RATED", service: "Deep Cleaning", status: "Completed", assignedWorker: w, cleanerRating: { stars: 5 }, customer: { email: "c@example.org" } },
  ]);
  const early = await call("POST", "/workers/jobs/BK-LATER/cancel", { workerId: String(w) });
  assert.equal(early.status, 200);
  assert.equal(early.data.lateDrop, false);
  const late = await call("POST", "/workers/jobs/BK-SOON/cancel", { workerId: String(w) });
  assert.equal(late.status, 200);
  assert.equal(late.data.lateDrop, true);
  assert.match(late.data.message, /1-star/);
  const stats = await require("../../utils/workerStats").workerStats(w);
  assert.equal(stats.lateDrops, 1);
  assert.equal(stats.ratingCount, 2);
  assert.equal(stats.rating, 3); // (5 + 1) / 2
});

test("cleaners see the service's What's included on the job", async () => {
  await Booking.collection.insertOne({ bookingId: "BK-SPEC", service: "deep cleaning", status: "Confirmed", customer: { email: "s@example.org" } });
  const r = await call("GET", "/workers/jobs/BK-SPEC");
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.serviceSpec, [{ title: "Kitchen", text: "Degrease hob and wipe cupboard fronts" }]);
  const { withSpecs } = require("../../utils/serviceSpec");
  const [b1, b2] = await withSpecs([{ service: "Deep Cleaning – weekly" }, { service: "Window cleaning" }]);
  assert.equal(b1.serviceSpec.length, 1);
  assert.deepEqual(b2.serviceSpec, []);
});

test("oven jobs only go to cleaners who do ovens", () => {
  const { checkMatch, prefsOf, needsOven } = require("../../utils/offerMatching");
  const job = { service: "Deep Cleaning", details: { extras: [{ name: "Oven Cleaning", qty: 1, price: 25 }] } };
  assert.equal(needsOven(job), true);
  assert.equal(needsOven({ service: "Deep Cleaning", details: { extras: [{ name: "Fridge" }] } }), false);
  const no = checkMatch(prefsOf({ preferences: {} }), job, {});
  assert.ok(no.fails.includes("oven"));
  const yes = checkMatch(prefsOf({ preferences: { ovenCleaning: true } }), job, {});
  assert.ok(!yes.fails.includes("oven"));
});

test("bookings need 3 hours' notice (UK time)", () => {
  const { tooSoon } = require("../../utils/bookingNotice");
  const now = new Date("2026-12-14T10:00:00Z"); // 10:00 in the UK (winter)
  assert.match(tooSoon({ date: "2026-12-14", preferredTime: "12:30" }, now), /3 hours/);
  assert.equal(tooSoon({ date: "2026-12-14", preferredTime: "13:00" }, now), null);
  assert.equal(tooSoon({ date: "2026-12-15", preferredTime: "08:00" }, now), null);
  const summer = new Date("2026-06-15T08:00:00Z"); // 09:00 in the UK
  assert.match(tooSoon({ date: "2026-06-15", timeSlot: "11:30 AM" }, summer), /3 hours/);
  assert.equal(tooSoon({ date: "2026-06-15", timeSlot: "12:00 PM" }, summer), null);
});

test("app download offer: an app-only, once-per-customer coupon goes in emails for customers without the app", async () => {
  const Customer = require("../../models/Customer");
  const c = await call("POST", "/coupons", { type: "general", code: "APP10", discountPercent: 10, appOnly: true, oncePerCustomer: true });
  assert.equal(c.data.appOnly, true);
  assert.equal(c.data.oncePerCustomer, true);

  // Only admins can pick it; it must exist.
  assert.equal((await call("PUT", "/coupons/app-promo", { code: "APP10" }, {})).status, 401);
  assert.equal((await call("PUT", "/coupons/app-promo", { code: "NOPE" })).status, 400);
  assert.equal((await call("PUT", "/coupons/app-promo", { code: "app10" })).data.code, "APP10");
  assert.equal((await call("GET", "/coupons/app-promo")).data.code, "APP10");

  // Works in the app, not on the website; once per email.
  assert.equal((await call("POST", "/coupons/validate", { code: "APP10", email: "kim@example.org", source: "website" }, {})).data.valid, false);
  assert.equal((await call("POST", "/coupons/validate", { code: "APP10", email: "kim@example.org", source: "app" }, {})).data.valid, true);
  await call("POST", "/coupons/apply", { code: "APP10", customerEmail: "Kim@example.org", bookingId: "BK-K1" }, {});
  assert.match((await call("POST", "/coupons/validate", { code: "APP10", email: "kim@example.org", source: "app" }, {})).data.message, /already used/);

  const { appPromoFor } = require("../../utils/appPromo");
  await Customer.collection.insertOne({ email: "hasapp@example.org", pushTokens: ["ExponentPushToken[x]"] });
  assert.deepEqual(await appPromoFor("hasapp@example.org"), { hasApp: true });
  assert.deepEqual(await appPromoFor("new@example.org"), { hasApp: false, code: "APP10", percent: 10 });
  assert.deepEqual(await appPromoFor("kim@example.org"), { hasApp: false }, "already used it: just promote the app");

  const t = require("../../utils/cleaniqEmailTemplates");
  const promo = await appPromoFor("new@example.org");
  const booking = { bookingId: "BK-E1", service: "Deep Cleaning", customer: { firstName: "Al", email: "new@example.org" }, schedule: {}, details: {}, payment: { amount: "90.00" } };
  assert.match(t.bookingConfirmation(booking, promo), /APP10/);
  assert.doesNotMatch(t.bookingConfirmation(booking), /Get the Cleaniq app|APP10/);
  assert.doesNotMatch(t.bookingConfirmation(booking, { hasApp: true }), /APP10/);
  assert.match(t.cleanerAccepted(booking, { firstName: "Jo" }, { hasApp: false, promo }), /10% off/);
  const { automationTemplates } = require("../../utils/emailService");
  if (automationTemplates) {
    assert.match(automationTemplates.bookingReminder24h({ firstName: "Al", service: "Deep Cleaning", date: "1 Jan", bookingRef: "BK-E1", promoHtml: t.appPromoBox(promo) }), /APP10/);
  }
  // Turning the coupon off: the emails just promote the app.
  await call("PUT", `/coupons/${c.data._id}`, { isActive: false });
  assert.deepEqual(await appPromoFor("new@example.org"), { hasApp: false });
});

test("old waiting payouts (over 2 weeks overdue) are never sent by Stripe automatically, and aren't shown as the next payout", async () => {
  const Withdrawal = require("../../models/Withdrawal");
  const w = (await Worker.collection.insertOne({ workerId: "W-OLD", firstName: "Sol", lastName: "Old", email: "sol@example.org", status: "active", stripeAccountId: "acct_test", stripePayoutsEnabled: true })).insertedId;
  const old = new Date(Date.now() - 60 * 864e5);
  await Withdrawal.collection.insertOne({ workerId: w, workerName: "Sol Old", amount: 52, status: "pending", payoutType: "fixed_8days", expectedPayoutDate: old, completedJobs: [{ bookingId: "BK-OCT", amount: 52, completedDate: old }], createdAt: old });
  const calls = [];
  const payouts = require("../../utils/workerPayouts");
  payouts.setStripeForTests({ transfers: { create: async (x) => { calls.push(x); return { id: "tr_x" }; } }, accounts: { retrieve: async () => ({ payouts_enabled: true, details_submitted: true }) } });
  const r = await payouts.payDue();
  assert.equal(r.sent, 0);
  assert.equal(calls.length, 0);
  const stats = await require("../../utils/workerStats").workerStats(w);
  assert.equal(stats.nextPayout, null);
  assert.equal(stats.overdue, 52);
});

test("admin 'log in as this cleaner': one-time code, short session, no notifications to the admin's phone, recorded", async () => {
  const w = (await Worker.collection.insertOne({ workerId: "W-IMP", firstName: "Ima", lastName: "Cleaner", email: "ima@example.org", phone: "07700900001", region: "UK", status: "Active", appAccessGranted: true, passwordHash: await require("bcryptjs").hash("real-pass", 10), loginCount: 3 })).insertedId;
  assert.equal((await call("POST", `/workers/${w}/admin-login-code`, undefined, {})).status, 401);
  const limited = await require("../../models/Admin").collection.insertOne({ username: "helper", role: "restricted" });
  const limitedAuth = { Authorization: `Bearer ${jwt.sign({ id: limited.insertedId.toString() }, process.env.JWT_SECRET)}` };
  assert.equal((await call("POST", `/workers/${w}/admin-login-code`, undefined, limitedAuth)).status, 403);

  const made = await call("POST", `/workers/${w}/admin-login-code`);
  assert.equal(made.status, 200);
  assert.match(made.data.code, /^[A-Z2-9]{10}$/);
  assert.equal((await call("POST", "/workers/login", { email: "ima@example.org", password: "WRONGCODE1" }, {})).status, 401);

  const login = await call("POST", "/workers/login", { email: "ima@example.org", password: made.data.code.toLowerCase() }, {});
  assert.equal(login.status, 200);
  assert.equal(login.data.adminSession, true);
  const decoded = jwt.decode(login.data.token);
  assert.ok(decoded.imp);
  assert.ok(decoded.exp - decoded.iat <= 12 * 3600);
  // Used once only; the cleaner's own password still works; their login count is untouched.
  assert.equal((await call("POST", "/workers/login", { email: "ima@example.org", password: made.data.code }, {})).status, 401);
  const after = await Worker.findById(w);
  assert.equal(after.loginCount, 3);
  assert.equal(after.adminLogins.length, 1);
  assert.equal(after.adminLogins[0].adminName, "boss");

  const asAdmin = { Authorization: `Bearer ${login.data.token}` };
  await call("POST", "/workers/push-token", { workerId: String(w), token: "ExponentPushToken[adminphone]" }, asAdmin);
  await call("POST", "/workers/me/push-token", { token: "ExponentPushToken[adminphone2]" }, asAdmin);
  const tokens = JSON.stringify(await Worker.findById(w).lean());
  assert.doesNotMatch(tokens, /adminphone/);
  assert.equal((await call("POST", "/workers/me/token", {}, asAdmin)).status, 403);
  assert.equal((await call("GET", "/workers/me/stripe", undefined, asAdmin)).status !== 401, true, "the session works for the app's logged-in pages");
  assert.equal((await call("POST", "/workers/login", { email: "ima@example.org", password: "real-pass" }, {})).status, 200);
});

test("the applicant list carries each applicant's latest test result for the filters", async () => {
  const Assessment = require("../../models/Assessment");
  const a = await Applicant.create({ fullName: "Tess Tested", email: "tess@example.org", phone: "07700900222", experience: "none", region: "UK", source: "Website" });
  const b = await Applicant.create({ fullName: "Nora Notest", email: "nora@example.org", phone: "07700900333", experience: "none", region: "UK", source: "Website" });
  const q = [{ q: "Q", options: ["a", "b"], answer: 0 }];
  await Assessment.create({ applicant: a._id, expires: new Date(Date.now() + 864e5), status: "finished", passed: false, percent: 20, questions: q, createdAt: new Date(Date.now() - 864e5) });
  await Assessment.create({ applicant: a._id, expires: new Date(Date.now() + 864e5), status: "finished", passed: true, percent: 90, questions: q });
  const list = await call("GET", "/recruitment");
  assert.equal(list.status, 200);
  const ta = list.data.find((x) => x.email === "tess@example.org");
  const tb = list.data.find((x) => x.email === "nora@example.org");
  assert.equal(ta.test.passed, true, "latest test wins");
  assert.equal(ta.test.percent, 90);
  assert.equal(tb.test, null);
  assert.ok(Array.isArray(tb.missing.docs));
  assert.equal((await call("GET", "/recruitment", undefined, {})).status, 401);
  assert.equal(ta.linksSent.test.count, 2, "both test links counted");
  assert.equal(tb.linksSent.test, undefined);
  assert.equal(ta.docsTokenExpires, undefined, "link expiry isn't shown");

  // Sending links is remembered: how many times, when, and how.
  assert.equal((await call("POST", `/recruitment/${b._id}/documents-link`)).status, 200);
  assert.equal((await call("POST", `/recruitment/${b._id}/documents-link`)).status, 200);
  assert.equal((await call("POST", `/recruitment/${b._id}/details-link`, { email: false })).status, 200);
  const nb = (await call("GET", "/recruitment")).data.find((x) => x.email === "nora@example.org");
  assert.equal(nb.linksSent.documents.count, 2);
  assert.equal(nb.linksSent.documents.via, "email");
  assert.ok(Date.now() - new Date(nb.linksSent.documents.last) < 60000);
  assert.equal(nb.linksSent.details.count, 1);
  assert.equal(nb.linksSent.details.via, "copied");

  // Older applicants (before the log): the last upload link date comes from when it expires.
  await Applicant.updateOne({ _id: a._id }, { $set: { docsTokenExpires: new Date(Date.now() + 20 * 864e5) } });
  const na = (await call("GET", "/recruitment")).data.find((x) => x.email === "tess@example.org");
  assert.equal(na.linksSent.documents.older, true);
  assert.equal(Math.round((Date.now() - new Date(na.linksSent.documents.last)) / 864e5), 10);
});
