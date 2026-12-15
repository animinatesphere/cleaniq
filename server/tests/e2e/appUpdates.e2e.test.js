// Admin tells app users to update from the store: push to every phone with the app, and the
// "latest version" the apps compare themselves with. Fake Expo push, throwaway MongoDB.
//
//   node --test tests/e2e/appUpdates.e2e.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const push = require("../../utils/pushNotifications");
let sent = [];
push.setExpoForTests({
  chunkPushNotifications: (m) => [m],
  chunkPushNotificationReceiptIds: (ids) => [ids],
  sendPushNotificationsAsync: async (chunk) => { sent.push(...chunk); return chunk.map(() => ({ status: "ok", id: `t-${Math.random()}` })); },
  getPushNotificationReceiptsAsync: async () => ({}),
});
const emails = [];
require("../../utils/emailService").sendEmail = async (m) => { emails.push(m); return true; };
const Worker = require("../../models/Worker");
const Customer = require("../../models/Customer");
const Notification = require("../../models/Notification");
const T = (n) => `ExponentPushToken[dev-${n}]`;

let mongod, server, base, adminToken;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniq");
  await Worker.create({ workerId: "W-1", firstName: "A", lastName: "One", email: "a@t", phone: "1", region: "UK", status: "Active", pushTokens: [{ token: T("w-ios"), platform: "ios" }, { token: T("w-and"), platform: "android" }] });
  await Worker.create({ workerId: "W-2", firstName: "B", lastName: "Two", email: "b@t", phone: "2", region: "UK", status: "Active", expoPushToken: T("w-old") });
  await Customer.collection.insertOne({ firstName: "C", lastName: "Cust", email: "c@t", pushTokens: [{ token: T("c-ios"), platform: "ios" }] });
  const admin = await mongoose.connection.db.collection("admins").insertOne({ email: "admin@test", name: "Admin", password: "x" });
  adminToken = jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" });
  const app = express();
  app.use(express.json());
  app.use("/api/app-updates", require("../../routes/appUpdates"));
  app.use("/api/workers", require("../../routes/workers"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/app-updates`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

const admin = (path, method = "GET", body) => fetch(`${base}${path}`, { method, headers: { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });

test("only admin can send or change anything", async () => {
  assert.equal((await fetch(`${base}/admin/notify`, { method: "POST" })).status, 401);
  assert.equal((await fetch(`${base}/admin/worker`, { method: "PUT" })).status, 401);
});

test("iPhone-only message reaches the worker app iPhones with the App Store link; cleaners see it in the app", async () => {
  sent = [];
  const r = await admin("/admin/notify", "POST", { app: "worker", platform: "ios", title: "Update the app", message: "Please update Cleaniq Service Pro from the App Store." });
  assert.equal(r.status, 200);
  assert.deepEqual(sent.map((m) => m.to), [T("w-ios")]);
  assert.equal(sent[0].data.type, "app_update");
  assert.match(sent[0].data.url, /apps\.apple\.com/);
  assert.equal(await Notification.countDocuments({ title: "Update the app" }), 1);
});

test("both apps, all phones: every phone once, each with its own store link; history is kept", async () => {
  sent = [];
  const r = await (await admin("/admin/notify", "POST", { app: "both", platform: "all", message: "New version out" })).json();
  assert.equal(r.sent, 4);
  const byTo = Object.fromEntries(sent.map((m) => [m.to, m.data.url]));
  assert.match(byTo[T("w-and")], /\/api\/app\/worker\/android$/);
  assert.match(byTo[T("w-old")], /cleaner-app/);
  assert.match(byTo[T("c-ios")], /cleaniq-services/);
  const info = await (await admin("/admin")).json();
  assert.equal(info.history.length, 2);
  assert.deepEqual(info.apps.worker.devices, { ios: 1, android: 1, unknown: 1 });
});

test("latest version for the in-app banner", async () => {
  assert.equal((await admin("/admin/worker", "PUT", { latestVersion: "one.two" })).status, 400);
  assert.equal((await admin("/admin/worker", "PUT", { latestVersion: "1.5.0", mustUpdate: true, message: "Update please" })).status, 200);
  const l = await (await fetch(`${base}/latest/worker`)).json();
  assert.deepEqual([l.latestVersion, l.mustUpdate, l.message], ["1.5.0", true, "Update please"]);
  assert.match(l.iosUrl, /cleaniq-service-pro/);
  const c = await (await fetch(`${base}/latest/customer`)).json();
  assert.equal(c.latestVersion, "");
});


test("cleaners list: who has updated, who has an old app, location on/off; message the ticked ones", async () => {
  const mk = (n, extra) => Worker.create({ workerId: `W-L${n}`, firstName: `L${n}`, lastName: "Clean", email: `l${n}@t`, phone: `9${n}`, region: "UK", status: "Active", appAccessGranted: true, ...extra });
  const fresh = await mk(1, { pushTokens: [{ token: T("l1"), platform: "ios" }] });
  const old = await mk(2, { lastLoginAt: new Date(), expoPushToken: T("l2") });
  const never = await mk(3, {});
  await mk(4, { status: "Suspended", lastLoginAt: new Date() });

  // The new app reports itself (as the cleaner); an admin "log in as" session is ignored.
  const tok = (w, extra = {}) => jwt.sign({ workerId: w._id, email: w.email, region: "UK", ...extra }, process.env.JWT_SECRET);
  const report = (w, body, extra) => fetch(`http://127.0.0.1:${server.address().port}/api/workers/me/device`, { method: "POST", headers: { Authorization: `Bearer ${tok(w, extra)}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  assert.equal((await report(fresh, { version: "1.5.0", platform: "ios", location: "on", precise: false })).status, 200);
  await report(never, { version: "1.5.0", platform: "android", location: "off" }, { imp: "admin1" });
  assert.equal((await Worker.findById(never._id).lean()).appInfo?.version || "", "", "admin session not recorded");

  const r = await admin("/admin/workers");
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.latest, "1.5.0", "newest version seen");
  const by = Object.fromEntries(d.workers.map((w) => [w.name, w]));
  assert.equal(by["L4 Clean"], undefined, "suspended cleaners are left out");
  assert.equal(by["L1 Clean"].app, "updated");
  assert.equal(by["L1 Clean"].location, "on");
  assert.equal(by["L1 Clean"].precise, false);
  assert.equal(by["L1 Clean"].phone, "ios");
  assert.equal(by["L2 Clean"].app, "old");
  assert.equal(by["L2 Clean"].location, "");
  assert.equal(by["L3 Clean"].app, "never");

  // Admin sets a newer store version: the 1.5.0 phone is now "old".
  await admin("/admin/worker", "PUT", { latestVersion: "1.6.0" });
  const d2 = await (await admin("/admin/workers")).json();
  assert.equal(d2.workers.find((w) => w.name === "L1 Clean").app, "old");
  await admin("/admin/worker", "PUT", { latestVersion: "" });

  sent = []; emails.length = 0;
  const m = await admin("/admin/message-workers", "POST", { workerIds: [String(fresh._id), String(old._id), String(never._id)], title: "Turn on location", message: "Please <b>allow</b> location.\nThanks" });
  assert.equal(m.status, 200);
  assert.deepEqual(sent.map((x) => x.to).sort(), [T("l1"), T("l2")].sort());
  assert.equal(emails.length, 3);
  assert.match(emails[0].html, /&lt;b&gt;allow&lt;\/b&gt;/, "message is shown as text");
  assert.equal(await Notification.countDocuments({ title: "Turn on location" }), 3);
  assert.equal((await admin("/admin/message-workers", "POST", { workerIds: [], message: "x" })).status, 400);
  assert.equal((await fetch(`${base}/admin/workers`)).status, 401);
});
