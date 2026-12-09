// "What's included" (cleaning specification) per service: saved from admin → Services, shown to
// everyone with the service list, only changed by admins; the one-off fill-in picks the right one.
// Throwaway MongoDB.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const Admin = require("../../models/Admin");
const Service = require("../../models/Service");
const { specFor, HOUSE, DEEP, AIRBNB } = require("../../scripts/set-service-specs");
const { defaultFrequencies } = require("../../utils/pricing");

let mongod, server, base, adminToken, house;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniq");
  house = await Service.create({ name: "Standard House Clean", region: "UK", rate: 25, weeklyRate: 18.5, type: "hourly", category: "Base" });
  const admin = await Admin.collection.insertOne({ username: "boss", password: "x", role: "superadmin" });
  adminToken = jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" });
  const app = express();
  app.use(express.json());
  app.use("/api/services", require("../../routes/services"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

const put = (body, token) => fetch(`${base}/services/${house._id}`, {
  method: "PUT",
  headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});

test("admin saves the specification; customers get it with the services; blank rows are dropped", async () => {
  assert.equal((await put({ spec: [{ title: "x", text: "y" }] })).status, 401, "not without the admin login");
  const r = await put({ spec: [{ title: "  Floors ", text: "Vacuum and mop all areas." }, { title: "", text: "  " }, { title: "Dusting", text: "Shelves", extra: "ignored" }] }, adminToken);
  assert.equal(r.status, 200);
  const list = await (await fetch(`${base}/services?region=UK&booking=1`)).json();
  assert.deepEqual(list.find((s) => s.name === "Standard House Clean").spec, [
    { title: "Floors", text: "Vacuum and mop all areas." },
    { title: "Dusting", text: "Shelves" },
  ]);
  // Saving other fields leaves it alone.
  await put({ rate: 26 }, adminToken);
  assert.equal((await Service.findById(house._id)).spec.length, 2);
});

test("the fill-in gives house cleans the standard specification and deep cleans the deep one", () => {
  assert.equal(specFor("Standard House Clean"), HOUSE);
  assert.equal(specFor("One-off House cleaning"), HOUSE);
  assert.equal(specFor("Deep Cleaning"), DEEP);
  assert.equal(specFor("Airbnb Cleaning"), AIRBNB);
  assert.equal(specFor("Office Cleaning"), null);
});

test("a house clean renamed 'Standard…' still offers weekly, every 2 weeks and every month", () => {
  assert.deepEqual(defaultFrequencies("Standard House Clean"), ["Weekly", "Fortnightly", "Monthly"]);
  assert.deepEqual(defaultFrequencies("Deep Cleaning"), ["Monthly", "Quarterly"]);
});
