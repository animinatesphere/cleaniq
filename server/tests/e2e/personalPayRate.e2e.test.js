// A cleaner's personal pay rate (e.g. a younger cleaner on £10/hr): set in admin on the staff
// page; every job they take pays it instead of the service rate or bonus; their open jobs update
// straight away; a job given to someone else goes back to its normal rate; finished jobs and
// service-rate changes don't touch it; clearing it puts them back on normal rates.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
require("../../utils/emailService").sendEmail = async () => true;
const Booking = require("../../models/Booking");
const Worker = require("../../models/Worker");
const Service = require("../../models/Service");
const SystemSetting = require("../../models/SystemSetting");
const { payFor } = require("../../utils/offerMatching");

let mongod, server, base, auth, young, other;
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...auth }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const job = async (bookingId, extra = {}) => {
  await Booking.collection.insertOne({
    bookingId, service: "Standard House Clean", status: "Confirmed", workerRate: 15, workerRateBonus: 0,
    schedule: { date: new Date(Date.now() + 3 * 864e5), preferredTime: "10:00", duration: 3 },
    customer: { firstName: "Sam", lastName: "Lee", email: "sam@example.org" }, ...extra,
  });
  return Booking.findOne({ bookingId });
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqpersonal");
  await Service.collection.insertOne({ name: "Standard House Clean", region: "UK", rate: 25, type: "hourly", category: "Base", workerHourlyRate: 15, workerFollowingRate: 16 });
  // Everyone else gets a top-rated bonus; the personal rate replaces it.
  await SystemSetting.create({ key: "topRatedBonus", value: { amount: 0 } });
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss", role: "superadmin" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET)}` };
  young = (await Worker.collection.insertOne({ workerId: "W-JO", firstName: "Jo", lastName: "Young", email: "jo@example.org", status: "active" })).insertedId;
  other = (await Worker.collection.insertOne({ workerId: "W-PAT", firstName: "Pat", lastName: "Other", email: "pat@example.org", status: "active" })).insertedId;
  const app = express();
  app.use(express.json());
  app.use("/api/workers", require("../../routes/workers"));
  app.use("/api/services", require("../../routes/services"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("personal rate: admin only, checked, can't be set through the general profile update", async () => {
  const r = await fetch(`${base}/workers/${young}/pay-rate`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payRate: 10 }) });
  assert.equal(r.status, 401);
  assert.equal((await call("PUT", `/workers/${young}/pay-rate`, { payRate: -3 })).status, 400);
  assert.equal((await call("PUT", `/workers/${young}/pay-rate`, { payRate: 500 })).status, 400);
  await call("PUT", `/workers/${young}`, { payRate: 2 });
  assert.equal((await Worker.findById(young)).payRate, null);
});

test("setting it updates their open jobs, not finished ones; assigning uses it; unassigning puts the normal rate back", async () => {
  const open = await job("BK-P1", { assignedWorker: young, status: "Assigned" });
  await job("BK-P2", { assignedWorker: young, status: "Completed", workerRate: 15 });
  const set = await call("PUT", `/workers/${young}/pay-rate`, { payRate: 10 });
  assert.equal(set.status, 200);
  assert.equal(set.data.payRate, 10);
  assert.equal(set.data.jobsUpdated, 1);
  const o = await Booking.findById(open._id);
  assert.equal(o.workerRate, 10);
  assert.equal(o.workerRatePersonal, true);
  assert.equal(o.workerRateBase, 15);
  assert.equal((await Booking.findOne({ bookingId: "BK-P2" })).workerRate, 15, "finished jobs keep their pay");

  // Admin gives a new job to Jo: £10, not the service's £15.
  const fresh = await job("BK-P3");
  assert.equal((await call("PUT", `/workers/jobs/BK-P3/assign`, { workerId: String(young) })).status, 200);
  assert.equal((await Booking.findById(fresh._id)).workerRate, 10);

  // Taken off Jo and given to Pat: back to £15.
  await call("PUT", `/workers/jobs/BK-P3/unassign`);
  let b = await Booking.findById(fresh._id);
  assert.equal(b.workerRate, 15);
  assert.equal(b.workerRatePersonal, false);
  await call("PUT", `/workers/jobs/BK-P3/assign`, { workerId: String(other) });
  assert.equal((await Booking.findById(fresh._id)).workerRate, 15);
});

test("the job feed shows Jo £10 an hour, also for regular cleans", async () => {
  const b = await job("BK-P4", { details: { frequency: "Weekly", duration: 3 } });
  const pay = await payFor(b, {}, { bonus: 0, personal: 10 });
  assert.equal(pay.firstRate, 10);
  assert.equal(pay.followingRate, 10);
  assert.equal(pay.total, 30);
  const normal = await payFor(b, {}, { bonus: 0 });
  assert.equal(normal.firstRate, 15);
  assert.equal(normal.followingRate, 16);
});

test("changing the service rate leaves Jo's jobs at £10 but keeps their normal rate up to date", async () => {
  const svc = await Service.findOne({ name: "Standard House Clean" });
  assert.equal((await call("PUT", `/services/${svc._id}`, { workerHourlyRate: 17 })).status, 200);
  const jo = await Booking.findOne({ bookingId: "BK-P1" });
  assert.equal(jo.workerRate, 10);
  assert.equal(jo.workerRateBase, 17);
  assert.equal((await Booking.findOne({ bookingId: "BK-P3" })).workerRate, 17, "Pat's job follows the service rate");
});

test("an exact rate typed on one job wins; clearing the personal rate puts Jo back on normal rates", async () => {
  await call("PUT", `/workers/jobs/BK-P1/pay`, { workerRate: 12 });
  let b = await Booking.findOne({ bookingId: "BK-P1" });
  assert.equal(b.workerRate, 12);
  assert.equal(b.workerRatePersonal, false);
  await Booking.updateOne({ bookingId: "BK-P1" }, { $set: { workerRate: 10, workerRatePersonal: true, workerRateBase: 17 } });
  const cleared = await call("PUT", `/workers/${young}/pay-rate`, { payRate: null });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.payRate, null);
  b = await Booking.findOne({ bookingId: "BK-P1" });
  assert.equal(b.workerRate, 17);
  assert.equal(b.workerRatePersonal, false);
});
