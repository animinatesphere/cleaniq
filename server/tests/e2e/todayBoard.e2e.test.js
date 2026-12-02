// Admin → Today: today's jobs with their step, warnings when a cleaner is late or not on the way,
// and paid jobs in the next 48 hours with no cleaner. Admin only.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const Booking = require("../../models/Booking");
const { boardFor } = require("../../utils/todayBoard");
let mongod, server, base, auth;

// A fixed "now": Wed 2 Dec 2026, 10:00 in the UK (GMT, so 10:00Z).
const NOW = new Date("2026-12-02T10:00:00Z");
const day = (iso) => new Date(`${iso}T00:00:00Z`);
let n = 0;
const make = (o) => Booking.collection.insertOne({
  bookingId: `BK-${++n}`, service: "Regular House Cleaning", status: "Confirmed", isShift: false,
  customer: { firstName: "Ann", lastName: "S", phone: "1" }, details: { address: "1 Sample St", duration: 3 },
  schedule: { date: day("2026-12-02"), preferredTime: "12:00", timeSlot: "12:00" }, ...o,
});

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqboard");
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET)}` };
  const w = new mongoose.Types.ObjectId();
  await make({ bookingId: "LATE", status: "Assigned", assignedWorker: w, assignedWorkerName: "Kemi S", schedule: { date: day("2026-12-02"), preferredTime: "09:30" } });
  await make({ bookingId: "SOON", status: "Assigned", assignedWorker: w, assignedWorkerName: "Kemi S", schedule: { date: day("2026-12-02"), preferredTime: "10:20" } });
  await make({ bookingId: "OTW", status: "Assigned", assignedWorker: w, assignedWorkerName: "Joe S", jobOnTheWayTime: NOW, schedule: { date: day("2026-12-02"), preferredTime: "10:15" } });
  await make({ bookingId: "FINE", status: "Assigned", assignedWorker: w, assignedWorkerName: "Joe S", schedule: { date: day("2026-12-02"), preferredTime: "15:00" } });
  await make({ bookingId: "DONE", status: "Completed", assignedWorker: w, schedule: { date: day("2026-12-02"), preferredTime: "08:00" } });
  await make({ bookingId: "NOBODY-TODAY", status: "Confirmed", schedule: { date: day("2026-12-02"), preferredTime: "16:00" } });
  await make({ bookingId: "NOBODY-TOMORROW", status: "Authorized", schedule: { date: day("2026-12-03"), preferredTime: "09:00" } });
  await make({ bookingId: "NOBODY-LATER", status: "Confirmed", schedule: { date: day("2026-12-06"), preferredTime: "09:00" } });
  await make({ bookingId: "UNPAID", status: "Pending", schedule: { date: day("2026-12-02"), preferredTime: "13:00" } });
  await make({ bookingId: "CANCELLED", status: "Cancelled", schedule: { date: day("2026-12-02"), preferredTime: "13:00" } });
  await make({ bookingId: "SHIFT", status: "Assigned", isShift: true, schedule: { date: day("2026-12-02"), preferredTime: "13:00" } });
  const app = express();
  app.use(express.json());
  app.use("/api/today-board", require("../../routes/todayBoard"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/today-board`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("today's jobs in time order, with the step each is at", async () => {
  const b = await boardFor(NOW);
  assert.equal(b.today, "2026-12-02");
  assert.deepEqual(b.jobs.map((j) => j.bookingId), ["DONE", "LATE", "OTW", "SOON", "FINE", "NOBODY-TODAY"]);
  const by = Object.fromEntries(b.jobs.map((j) => [j.bookingId, j]));
  assert.deepEqual([by.DONE.step, by.OTW.step, by.FINE.step, by["NOBODY-TODAY"].step], ["Done", "On the way", "Assigned", "No cleaner"]);
  assert.equal(by.LATE.time, "09:30");
  assert.deepEqual(b.counts, { jobs: 6, done: 1, active: 1 });
});

test("warnings: late, not on the way close to the start; not for ones on the way or later", async () => {
  const b = await boardFor(NOW);
  const p = Object.fromEntries(b.problems.map((j) => [j.bookingId, j.problem]));
  assert.deepEqual(Object.keys(p).sort(), ["LATE", "SOON"]);
  assert.match(p.LATE, /^Late: not arrived \(30 min/);
  assert.match(p.SOON, /^Not on the way yet \(starts in 20 min\)/);
});

test("paid jobs with no cleaner in the next 48 hours; not unpaid, cancelled or later ones", async () => {
  const b = await boardFor(NOW);
  assert.deepEqual(b.needsCleaner.map((j) => j.bookingId), ["NOBODY-TODAY", "NOBODY-TOMORROW"]);
});

test("admin only", async () => {
  assert.equal((await fetch(base)).status, 401);
  assert.equal((await fetch(base, { headers: auth })).status, 200);
});
