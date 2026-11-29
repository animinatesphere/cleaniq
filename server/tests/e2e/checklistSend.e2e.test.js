// Admin sends the same checklist to the customer and the cleaner(s); the cleaners list is admin-only.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
delete process.env.RESEND_API_KEY;

let mongod, server, base, auth;
const M = (n) => require(`../../models/${n}`);

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqchecklist");
  const admin = await M("Admin").collection.insertOne({ username: "boss", password: "x", role: "superadmin" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" })}` };
  const app = express();
  app.use(express.json());
  app.use("/api/bookings", require("../../routes/bookings"));
  app.use("/api/workers", require("../../routes/workers"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

const post = (path, body, headers = auth) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

test("same checklist to customer and cleaner: saved on the job, emails + app notification", async () => {
  const w = await M("Worker").create({ workerId: "W-C1", firstName: "Kemi", lastName: "Clean", email: "kemi@example.org", phone: "1", region: "UK", status: "Active" });
  const b = await M("Booking").create({
    bookingId: "BK-CHK1", service: "Deep Cleaning", status: "Confirmed", region: "UK",
    customer: { firstName: "Ann", lastName: "Lee", email: "ann@example.org" },
    details: { postcode: "M5 4WT", duration: 3 }, schedule: { date: new Date("2030-06-06T00:00:00Z"), preferredTime: "10:00" },
    assignedWorker: w._id,
  });
  const tasks = [{ task: "Kitchen <b>surfaces</b>", done: true }, { task: "Bathroom", done: false }, { task: "  ", done: false }];

  assert.equal((await post(`/bookings/${b._id}/checklist/send`, { tasks, to: ["customer"] }, {})).status, 401, "admin only");
  assert.equal((await post(`/bookings/${b._id}/checklist/send`, { tasks, to: [] })).status, 400);

  const r = await post(`/bookings/${b._id}/checklist/send`, { tasks, to: ["customer", "cleaner"] });
  assert.equal(r.status, 200);
  const data = await r.json();
  assert.deepEqual(data.booking.checklist.map((t) => t.task), ["Kitchen <b>surfaces</b>", "Bathroom"], "saved, blanks dropped");
  assert.equal(data.sent.cleaners[0].name, "Kemi Clean");

  // The email record is written just after sending; wait for both.
  let logs = [];
  for (let i = 0; i < 40 && logs.length < 2; i++) {
    await new Promise((res) => setTimeout(res, 100));
    logs = await M("EmailLog").find({ subject: /checklist/i }).lean();
  }
  const toCustomer = logs.find((l) => l.to === "ann@example.org");
  const toCleaner = logs.find((l) => l.to === "kemi@example.org");
  assert.ok(toCustomer && toCleaner, "both were emailed the checklist");
  for (const l of [toCustomer, toCleaner]) {
    assert.match(l.html, /Kitchen &lt;b&gt;surfaces&lt;\/b&gt;/, "task text is escaped");
    assert.match(l.html, /Bathroom/);
  }
  assert.match(toCleaner.html, /same list the customer has/);
  const note = await M("Notification").findOne({ workerId: w._id, title: "Cleaning checklist" }).lean();
  assert.equal(note.bookingId, "BK-CHK1");

  // No cleaner assigned → told so; customer still gets it.
  const b2 = await M("Booking").create({ bookingId: "BK-CHK2", service: "Regular", status: "Confirmed", region: "UK", customer: { firstName: "Bo", email: "bo@example.org" }, schedule: { date: new Date() } });
  const d2 = await (await post(`/bookings/${b2._id}/checklist/send`, { tasks, to: ["customer", "cleaner"] })).json();
  assert.match(d2.problems.join(" "), /No cleaner is assigned/);
});

test("the cleaners list (bank details) needs the admin login", async () => {
  assert.equal((await fetch(`${base}/workers`)).status, 401);
  assert.equal((await fetch(`${base}/workers`, { headers: auth })).status, 200);
  assert.equal((await post("/workers", { firstName: "X", lastName: "Y", email: "x@example.org" }, {})).status, 401);
});
