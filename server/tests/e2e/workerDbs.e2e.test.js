// Admin → Workers: admin uploads a cleaner's DBS certificate; the cleaner sees it in "My documents".
// Throwaway MongoDB.
//
//   node --test tests/e2e/workerDbs.e2e.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const Worker = require("../../models/Worker");

let mongod, server, base, worker, adminToken;

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniq");
  worker = await Worker.create({
    workerId: "W-DBS", firstName: "Dee", lastName: "Bee", email: "dee@test", phone: "07700900003",
    region: "UK", status: "Active", appAccessGranted: true, tempPassword: "pw123",
  });
  const admin = await mongoose.connection.db.collection("admins").insertOne({ email: "admin@test", name: "Admin", password: "x" });
  adminToken = jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" });
  const app = express();
  app.use(express.json());
  app.use("/api/workers", require("../../routes/workers"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

const pdf = () => {
  const form = new FormData();
  form.append("file", new Blob([Buffer.from("%PDF-1.4 test")], { type: "application/pdf" }), "dbs.pdf");
  return form;
};

test("only admin can upload a DBS certificate", async () => {
  const anon = await fetch(`${base}/workers/${worker._id}/documents/dbs`, { method: "POST", body: pdf() });
  assert.equal(anon.status, 401);
  const cleanerToken = jwt.sign({ workerId: String(worker._id) }, process.env.JWT_SECRET);
  const cleaner = await fetch(`${base}/workers/${worker._id}/documents/dbs`, { method: "POST", headers: { Authorization: `Bearer ${cleanerToken}` }, body: pdf() });
  assert.notEqual(cleaner.status, 200);
});

test("admin uploads a DBS; it shows in the cleaner's documents; admin can remove it", async () => {
  const bad = new FormData();
  bad.append("file", new Blob(["x"]), "dbs.exe");
  const refused = await fetch(`${base}/workers/${worker._id}/documents/dbs`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` }, body: bad });
  assert.equal(refused.status, 400);

  const up = await fetch(`${base}/workers/${worker._id}/documents/dbs`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` }, body: pdf() });
  assert.equal(up.status, 200);
  const saved = await up.json();
  assert.match(saved.path, /^uploads\/dbs-\d+-[0-9a-f]{24}\.pdf$/);
  const file = path.join(__dirname, "../..", saved.path);
  assert.ok(fs.existsSync(file));

  const docs = await (await fetch(`${base}/workers/${worker._id}/documents`)).json();
  const dbs = docs.documents.find((d) => d.key === "dbsCheckPath");
  assert.equal(dbs.path, saved.path);
  assert.ok(dbs.uploadedAt);

  const del = await fetch(`${base}/workers/${worker._id}/documents/dbs`, { method: "DELETE", headers: { Authorization: `Bearer ${adminToken}` } });
  assert.equal(del.status, 200);
  const after = await (await fetch(`${base}/workers/${worker._id}/documents`)).json();
  assert.equal(after.documents.find((d) => d.key === "dbsCheckPath").path, null);
  fs.rmSync(file, { force: true });
});

test("admin sends a DBS upload link; the cleaner uploads with it; the link then can't be reused after it expires", async () => {
  const emails = [];
  require("../../utils/emailService").sendEmail = async (m) => { emails.push(m); return true; };
  require("../../utils/smsService").sendSms = async () => ({ success: true });
  const cleaner = await Worker.create({ workerId: "W-NODBS", firstName: "Nia", lastName: "Link", email: "nia@test", phone: "07700900009", region: "UK", status: "Active" });

  const missing = await (await fetch(`${base}/workers/dbs/missing`, { headers: { Authorization: `Bearer ${adminToken}` } })).json();
  assert.ok(missing.some((m) => String(m._id) === String(cleaner._id)));
  assert.equal((await fetch(`${base}/workers/dbs/missing`)).status, 401);

  assert.equal((await fetch(`${base}/workers/${cleaner._id}/documents/dbs/request`, { method: "POST" })).status, 401);
  const r = await (await fetch(`${base}/workers/${cleaner._id}/documents/dbs/request`, { method: "POST", headers: { Authorization: `Bearer ${adminToken}` } })).json();
  assert.equal(r.sent.email, true);
  assert.equal(r.sent.sms, true);
  const token = r.link.split("/dbs/")[1];
  assert.match(token, /^[a-f0-9]{48}$/);
  assert.ok(emails.some((m) => m.to === "nia@test" && m.html.includes(r.link)));
  assert.equal((await Worker.findById(cleaner._id).select("+dbsRequestTokenHash")).dbsRequestTokenHash.includes(token), false, "only a scrambled copy is stored");

  const info = await (await fetch(`${base}/workers/dbs-upload/${token}`)).json();
  assert.deepEqual([info.firstName, info.uploaded], ["Nia", false]);
  assert.equal((await fetch(`${base}/workers/dbs-upload/${"0".repeat(48)}`)).status, 404);

  const up = await fetch(`${base}/workers/dbs-upload/${token}`, { method: "POST", body: pdf() });
  assert.equal(up.status, 200);
  const saved = await Worker.findById(cleaner._id);
  assert.equal(saved.dbsUploadedBy, "cleaner");
  assert.match(saved.dbsCheckPath, /^uploads\/dbs-/);
  fs.rmSync(path.join(__dirname, "../..", saved.dbsCheckPath), { force: true });

  const after = await (await fetch(`${base}/workers/dbs/missing`, { headers: { Authorization: `Bearer ${adminToken}` } })).json();
  assert.ok(!after.some((m) => String(m._id) === String(cleaner._id)), "no longer missing");

  await Worker.updateOne({ _id: cleaner._id }, { dbsRequestExpires: new Date(Date.now() - 1000) });
  assert.equal((await fetch(`${base}/workers/dbs-upload/${token}`)).status, 404, "expired link");
});
