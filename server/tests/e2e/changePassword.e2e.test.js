// Account → Password in the customer app: needs the right current password, saves a new hash
// (never the password itself), and the new password then works for log in. Throwaway MongoDB.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
require("../../utils/emailService").sendEmail = async () => true;
const Customer = require("../../models/Customer");
let mongod, server, base, token, id;
const call = async (method, path, tok, body) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json() };
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqpw");
  const c = await Customer.create({ firstName: "Jane", lastName: "Smith", email: "jane@example.com", phone: "07700900123", passwordHash: await bcrypt.hash("oldpass1", 12) });
  id = c._id;
  token = jwt.sign({ id: c._id.toString(), email: c.email, role: "customer" }, process.env.JWT_SECRET);
  const app = express();
  app.use(express.json());
  app.use("/api/customer-auth", require("../../routes/customer-auth"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("needs a log in", async () => {
  const r = await call("PATCH", "/customer-auth/change-password", null, { currentPassword: "oldpass1", newPassword: "newpass22" });
  assert.equal(r.status, 401);
});

test("wrong current password is refused and nothing changes", async () => {
  const r = await call("PATCH", "/customer-auth/change-password", token, { currentPassword: "nope", newPassword: "newpass22" });
  assert.equal(r.status, 400);
  assert.match(r.data.message, /current password is not right/);
  const c = await Customer.findById(id);
  assert.ok(await bcrypt.compare("oldpass1", c.passwordHash));
});

test("too short is refused", async () => {
  const r = await call("PATCH", "/customer-auth/change-password", token, { currentPassword: "oldpass1", newPassword: "abc" });
  assert.equal(r.status, 400);
});

test("right current password saves a hash, and the new password logs in", async () => {
  const r = await call("PATCH", "/customer-auth/change-password", token, { currentPassword: "oldpass1", newPassword: "newpass22" });
  assert.equal(r.status, 200);
  const c = await Customer.findById(id).lean();
  assert.notEqual(c.passwordHash, "newpass22");
  assert.ok(!JSON.stringify(c).includes("newpass22"));
  assert.equal((await call("POST", "/customer-auth/login", null, { email: "jane@example.com", password: "oldpass1" })).status, 401);
  assert.equal((await call("POST", "/customer-auth/login", null, { email: "jane@example.com", password: "newpass22" })).status, 200);
});
