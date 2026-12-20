// A service renamed in admin (Standard House Cleaning → Standard Regular Cleaning): bookings and
// regular cleans saved with the old name still find it, for cleaner pay, charges, the set-up fee
// and "What's included". Other services are not matched by mistake.
const test = require("node:test");
const assert = require("node:assert/strict");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const Service = require("../../models/Service");
const { findServiceByName } = require("../../utils/serviceByName");
const { workerRateFor } = require("../../utils/workerRate");
const { specFor } = require("../../utils/serviceSpec");

let mongod;
test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Service.create([
    { name: "Standard Regular Cleaning", region: "UK", category: "Base", type: "hourly", rate: 20.5, weeklyRate: 18.5, workerHourlyRate: 13, spec: [{ title: "Kitchen", text: "Wipe tops" }] },
    { name: "Deep Cleaning", region: "UK", category: "Base", type: "hourly", rate: 30.85, workerHourlyRate: 15 },
  ]);
});
test.after(async () => { await mongoose.disconnect(); await mongod.stop(); });

test("old Standard names find the renamed service", async () => {
  for (const old of ["Standard House Cleaning", "standard house clean", " Standard House Cleaning "]) {
    assert.equal((await findServiceByName(old))?.name, "Standard Regular Cleaning", old);
  }
  assert.equal(await workerRateFor("Standard House Cleaning"), 13);
  assert.deepEqual(await specFor("Standard House Cleaning"), [{ title: "Kitchen", text: "Wipe tops" }]);
});

test("new names and other services still match exactly", async () => {
  assert.equal((await findServiceByName("Standard Regular Cleaning"))?.name, "Standard Regular Cleaning");
  assert.equal((await findServiceByName("Deep Cleaning"))?.name, "Deep Cleaning");
  assert.equal(await findServiceByName("Office Cleaning"), null);
  assert.equal(await findServiceByName("House Cleaning"), null);
});
