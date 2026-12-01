// The customers list, password resets and deletions need an admin login, and editing a customer
// changes both their bookings and their account.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
require("../../utils/emailService").sendEmail = async () => true;
const Customer = require("../../models/Customer");
const Booking = require("../../models/Booking");
const Admin = require("../../models/Admin");
let mongod, server, base, token;
const call = async (method, path, body, auth) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const app = express();
  app.use(express.json());
  app.use("/customers", require("../../routes/customers"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const adminId = new mongoose.Types.ObjectId();
  await Admin.collection.insertOne({ _id: adminId, email: "admin@example.com" });
  token = jwt.sign({ id: adminId.toString() }, process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET);
  await Customer.create({ firstName: "Ann", lastName: "Old", email: "ann@example.com", phone: "1", passwordHash: "secret-hash" });
  await Booking.collection.insertOne({ bookingId: "BK-1", service: "Deep Cleaning", customer: { firstName: "Ann", lastName: "Old", email: "Ann@Example.com", phone: "1" }, createdAt: new Date() });
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("nobody without an admin login can list, reset, edit or delete customers", async () => {
  const customerToken = jwt.sign({ id: new mongoose.Types.ObjectId().toString(), role: "customer" }, process.env.JWT_SECRET);
  for (const auth of [null, customerToken]) {
    for (const [m, p] of [["GET", "/customers"], ["GET", "/customers/ann@example.com/bookings"], ["POST", "/customers/ann@example.com/reset-password"], ["PUT", "/customers/ann@example.com"], ["DELETE", "/customers/ann@example.com"]]) {
      assert.equal((await call(m, p, m === "GET" ? null : {}, auth)).status, 401, `${m} ${p}`);
    }
  }
  assert.equal((await Customer.findOne({ email: "ann@example.com" })).passwordHash, "secret-hash");
  assert.equal(await Booking.countDocuments(), 1);
});

test("an admin sees their bookings whatever the capitals, and an edit saves to account and bookings", async () => {
  const list = await call("GET", "/customers", null, token);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].passwordHash, undefined);
  assert.equal((await call("GET", "/customers/ann%40example.com/bookings", null, token)).data.length, 1);
  assert.equal((await call("PUT", "/customers/ann%40example.com", { firstName: "Anna", lastName: "New", phone: "2" }, token)).status, 200);
  const c = await Customer.findOne({ email: "ann@example.com" });
  assert.deepEqual([c.firstName, c.lastName, c.phone, c.passwordHash], ["Anna", "New", "2", "secret-hash"]);
  const b = await Booking.findOne({ bookingId: "BK-1" });
  assert.deepEqual([b.customer.firstName, b.customer.lastName, b.customer.phone], ["Anna", "New", "2"]);
});
