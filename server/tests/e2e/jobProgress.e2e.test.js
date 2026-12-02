// The customer is told at every step: on my way (phone + email, once), nearly there (from the
// cleaner's shared location, once), started (email too), and when the cleaner drops the job.
// The customer sees distance and arrival time. Fake postcodes, fake Expo, emails captured.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
// M14 4AA is the customer's home; everything else is 2+ miles away.
require("../../utils/geo").setGeoFetcherForTests(async (url, body) => ({
  result: (body?.postcodes || []).map((q) => ({ query: q, result: { latitude: 53.45, longitude: -2.22, admin_district: "Manchester" } })),
}));
const emails = [];
require("../../utils/emailService").sendEmail = async (m) => { emails.push(m); return true; };
const pushes = [];
require("../../utils/pushNotifications").setExpoForTests({
  chunkPushNotifications: (m) => [m],
  chunkPushNotificationReceiptIds: (ids) => [ids],
  sendPushNotificationsAsync: async (chunk) => { pushes.push(...chunk); return chunk.map(() => ({ status: "ok", id: "t" })); },
  getPushNotificationReceiptsAsync: async () => ({}),
});
const Booking = require("../../models/Booking");
const Customer = require("../../models/Customer");
const Worker = require("../../models/Worker");
let mongod, server, base, worker, other, booking, customerToken;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (method, path, body, token) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
};
const titles = () => pushes.map((p) => p.title);

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqprogress");
  worker = await Worker.create({ workerId: "W-1", firstName: "Kemi", lastName: "Sample", email: "kemi@example.org", phone: "1", region: "UK", status: "Active" });
  other = await Worker.create({ workerId: "W-2", firstName: "Joe", lastName: "Sample", email: "joe@example.org", phone: "2", region: "UK", status: "Active" });
  await Customer.collection.insertOne({ firstName: "Ann", lastName: "Sample", email: "ann@example.org", pushTokens: [{ token: "ExponentPushToken[ann]", platform: "ios" }] });
  customerToken = jwt.sign({ id: "x", email: "ann@example.org" }, require("../../routes/customer-auth").JWT_SECRET);
  booking = await Booking.create({
    bookingId: "BK-77", service: "Deep Cleaning", status: "Assigned", region: "UK", assignedWorker: worker._id, assignedWorkerName: "Kemi Sample",
    customer: { firstName: "Ann", lastName: "Sample", email: "ann@example.org", phone: "07700900123" },
    details: { address: "1 Sample Street, Manchester", postcode: "M14 4AA", duration: 3 }, schedule: { date: new Date(), preferredTime: "10:00" },
    payment: { amount: 60, status: "Completed" },
  });
  const app = express();
  app.use(express.json());
  app.use("/api/workers", require("../../routes/workers"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/workers`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("on my way: customer gets a phone notification and an email once, with the arrival time", async () => {
  assert.equal((await call("POST", `/jobs/${booking._id}/on-the-way`, { workerId: String(other._id) })).status, 403, "not another cleaner's job");
  const r = await call("POST", `/jobs/${booking._id}/on-the-way`, { workerId: String(worker._id), lat: 53.48, lng: -2.24 });
  assert.equal(r.status, 200);
  assert.ok(r.data.eta.miles > 1 && r.data.eta.minutes >= 5);
  await wait(100);
  assert.deepEqual(titles(), ["Kemi is on the way"]);
  assert.match(pushes[0].body, /about \d+ min/);
  assert.equal(pushes[0].data.bookingMongoId, String(booking._id));
  assert.equal(emails.filter((e) => e.to === "ann@example.org" && /on the way/.test(e.subject)).length, 1);
  await call("POST", `/jobs/${booking._id}/on-the-way`, { workerId: String(worker._id) });
  await wait(100);
  assert.equal(titles().length, 1, "not sent twice");
  assert.ok((await Booking.findById(booking._id)).jobOnTheWayTime);
});

test("the customer sees distance and time; nearly there is sent once when close; nobody else sees it", async () => {
  const loc = (lat, lng) => call("PUT", `/${worker._id}/location`, { lat, lng, sharing: true, bookingId: String(booking._id) });
  assert.equal((await loc(53.48, -2.24)).status, 200);
  await wait(200);
  assert.equal(titles().length, 1, "still far away");
  assert.equal((await call("GET", `/jobs/${booking._id}/worker-location`)).status, 401);
  const far = (await call("GET", `/jobs/${booking._id}/worker-location`, null, customerToken)).data;
  assert.deepEqual([far.sharing, far.onTheWay], [true, true]);
  assert.ok(far.milesAway > 1 && far.minutesAway >= 5);
  await loc(53.452, -2.221);
  await wait(300);
  await loc(53.4505, -2.2201);
  await wait(300);
  assert.deepEqual(titles(), ["Kemi is on the way", "Kemi is nearly there"]);
  const near = (await call("GET", `/jobs/${booking._id}/worker-location`, null, customerToken)).data;
  assert.ok(near.milesAway < 0.5);
});

test("started sends an email too; dropping the job tells the customer and resets the steps", async () => {
  await call("POST", `/jobs/${booking._id}/arrive`);
  await call("POST", `/jobs/${booking._id}/start`);
  await wait(150);
  assert.ok(titles().includes("Cleaning Has Started!"));
  assert.equal(emails.filter((e) => e.to === "ann@example.org" && /has started/.test(e.subject)).length, 1);
  assert.equal((await call("POST", `/jobs/${booking._id}/on-the-way`, { workerId: String(worker._id) })).status, 400, "already there");

  assert.equal((await call("POST", `/jobs/${booking._id}/cancel`)).status, 200);
  await wait(150);
  assert.ok(titles().includes("We're finding you a new cleaner"));
  assert.equal(emails.filter((e) => e.to === "ann@example.org" && /new cleaner/.test(e.subject)).length, 1);
  const b = await Booking.findById(booking._id).lean();
  assert.equal(b.jobOnTheWayTime, null);
  assert.equal(b.meta?.nearlyThereAt, undefined);
});
