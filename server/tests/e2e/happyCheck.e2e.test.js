// "Is everything fine with your clean?": scheduled once after a clean, email + app notification,
// signed links; "all good" → review page; "not right" → complaint, team email, no review request.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const emails = [];
require("../../utils/emailService").sendEmail = async (m) => { emails.push(m); return true; };
const pushes = [];
require("../../utils/pushNotifications").pushToBookingCustomer = async (b, title, body, data) => { pushes.push({ title, data }); return { sent: 1 }; };

const Booking = require("../../models/Booking");
const ScheduledTask = require("../../models/ScheduledTask");
const Complaint = require("../../models/Complaint");
const hc = require("../../utils/happyCheck");
const engine = require("../../utils/automationEngine");

let mongod, server, base;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "happy");
  const app = express();
  app.use("/api/happy-check", require("../../routes/happyCheck"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

const mk = (ref) => Booking.collection.insertOne({ bookingId: ref, service: "Regular House Cleaning", status: "Completed", customer: { firstName: "Ada", lastName: "Lane", email: `${ref}@example.co.uk`, phone: "07700900000" }, assignedWorkerName: "Kelvin O" })
  .then((r) => Booking.findById(r.insertedId));
const path = (url) => url.replace(/^https:\/\/api\.cleaniqservices\.com/, "");

test("scheduled once, 1 hour after the clean; sends an email with both answers and an app notification", async () => {
  const b = await mk("BK-1");
  assert.equal(await hc.schedule(b), true);
  assert.equal(await hc.schedule(b), false, "not twice");
  const task = await ScheduledTask.findOne({ type: "happy_check_1h", "payload.bookingId": String(b._id) });
  const mins = (task.runAt - Date.now()) / 60000;
  assert.ok(mins > 55 && mins <= 60);
  emails.length = 0; pushes.length = 0;
  await hc.send(task);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, "BK-1@example.co.uk");
  assert.match(emails[0].subject, /Is everything fine/);
  assert.ok(emails[0].html.includes(hc.link(String(b._id), "yes")) && emails[0].html.includes(hc.link(String(b._id), "no")));
  assert.equal(pushes[0].data.type, "happy_check");
  assert.equal(pushes[0].data.url, hc.link(String(b._id)));
});

test("a wrong link shows 'not valid'", async () => {
  const b = await mk("BK-2");
  const r = await fetch(`${base}/api/happy-check/${b._id}/${"0".repeat(32)}?a=yes`);
  assert.equal(r.status, 404);
  assert.equal((await Booking.findById(b._id)).meta?.happyCheck, undefined);
});

test("'Yes, all good' is saved and shows the Google review button; no second email after", async () => {
  const b = await mk("BK-3");
  const r = await fetch(base + path(hc.link(String(b._id), "yes")));
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Leave a Google review/);
  assert.equal((await Booking.findById(b._id).lean()).meta.happyCheck.answer, "yes");
  emails.length = 0;
  await hc.send({ payload: { bookingId: String(b._id) } });
  assert.equal(emails.length, 0, "already answered");
});

test("'Something's not right' → form → complaint, email to the team, review request cancelled", async () => {
  const b = await mk("BK-4");
  await engine.scheduleTask("review_request_2h", new Date(Date.now() + 7200000), { bookingId: String(b._id), email: "BK-4@example.co.uk" });
  const form = await (await fetch(base + path(hc.link(String(b._id), "no")))).text();
  assert.match(form, /What wasn't right/);
  emails.length = 0;
  const r = await fetch(base + path(hc.link(String(b._id))), { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ type: "damage", what: "A vase was <b>broken</b>" }) });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Thank you for telling us/);
  const c = await Complaint.findOne({ bookingRef: "BK-4" });
  assert.equal(c.type, "damage");
  assert.equal(c.severity, "high");
  assert.equal(c.customerEmail, "BK-4@example.co.uk");
  assert.equal((await Booking.findById(b._id).lean()).meta.happyCheck.answer, "no");
  assert.equal(emails.length, 1);
  assert.match(emails[0].subject, /not happy.*BK-4/);
  assert.ok(emails[0].html.includes("&lt;b&gt;broken&lt;/b&gt;"), "customer text is escaped");
  assert.equal((await ScheduledTask.findOne({ type: "review_request_2h", "payload.bookingId": String(b._id) })).status, "cancelled");
  // A later "yes" tap doesn't hide the problem.
  await fetch(base + path(hc.link(String(b._id), "yes")));
  assert.equal((await Booking.findById(b._id).lean()).meta.happyCheck.answer, "no");
});
