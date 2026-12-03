// Cleaner pay addresses: the admin parts need an admin login; a cleaner only sees their own pay.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY || "sk_test_x";
require("../../utils/emailService").sendEmail = async () => true;
const Worker = require("../../models/Worker");
let mongod, server, base, admin, kemi, joe, kemiToken, joeToken;
const call = async (method, path, token, body) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.status;
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqpay");
  const a = await require("../../models/Admin").collection.insertOne({ username: "boss" });
  admin = jwt.sign({ id: a.insertedId.toString() }, process.env.JWT_SECRET);
  kemi = await Worker.create({ workerId: "W-1", firstName: "Kemi", lastName: "S", email: "k@example.org", phone: "1", region: "UK" });
  joe = await Worker.create({ workerId: "W-2", firstName: "Joe", lastName: "S", email: "j@example.org", phone: "2", region: "UK" });
  kemiToken = jwt.sign({ workerId: kemi._id, email: kemi.email }, process.env.JWT_SECRET);
  joeToken = jwt.sign({ workerId: joe._id, email: joe.email }, process.env.JWT_SECRET);
  const app = express();
  app.use(express.json());
  app.use("/api/workers", require("../../routes/workers"));
  app.use("/api/payments", require("../../routes/payments"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/payments`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("admin payout pages and test earnings need an admin login", async () => {
  for (const [m, p] of [["GET", "/admin/withdrawals/all"], ["GET", "/admin/withdrawals/pending"], ["PUT", `/admin/withdrawals/${kemi._id}/approve`], ["POST", `/wallet/${kemi._id}/add-test-earnings`], ["POST", `/create-payout/${kemi._id}`], ["POST", "/send-additional-hours-email"]]) {
    assert.equal(await call(m, p), 401, `${m} ${p} without login`);
    assert.equal(await call(m, p, kemiToken), 401, `${m} ${p} with a cleaner login`);
  }
  assert.equal(await call("GET", "/admin/withdrawals/all", admin), 200);
});

test("a cleaner sees their own pay, never another cleaner's", async () => {
  assert.equal(await call("GET", `/wallet/${kemi._id}`, kemiToken), 200);
  assert.equal(await call("GET", `/withdrawals/${kemi._id}`, kemiToken), 200);
  for (const p of [`/wallet/${kemi._id}`, `/upcoming-payments/${kemi._id}`, `/withdrawal-history/${kemi._id}`, `/received/${kemi._id}`, `/withdrawals/${kemi._id}`]) {
    assert.equal(await call("GET", p, joeToken), 403, p);
  }
  assert.equal(await call("POST", `/withdraw/${kemi._id}`, joeToken, { amount: 10 }), 403);
  assert.equal(await call("GET", `/wallet/${kemi._id}`, admin), 200, "admin can look");
});
