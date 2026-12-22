// One-off standard cleans are saved and shown as "Standard One-off Cleaning", while prices,
// cleaner pay and "What's included" still come from the standard service in admin.
const test = require("node:test");
const assert = require("node:assert/strict");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

const Booking = require("../../models/Booking");
const Service = require("../../models/Service");
const { serviceNameFor } = require("../../utils/oneOffName");

let mongod;
const make = (service, frequency, extra = {}) => Booking.create({
  bookingId: "BK-" + Math.random().toString(36).slice(2, 8), service, region: "UK", details: { frequency, duration: 3 }, customer: { firstName: "Sam", email: "sam@example.org" },
  schedule: { date: new Date(Date.now() + 86400000), preferredTime: "10:00" }, payment: { amount: 82.8, status: "Pending" }, ...extra,
});

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqoneoff");
  await Service.collection.insertMany([
    { name: "Standard Regular Cleaning", region: "UK", rate: 20.5, weeklyRate: 18.5, type: "hourly", category: "Base", workerHourlyRate: 13, spec: [{ title: "Kitchen & bathroom", text: "Clean sink" }] },
    { name: "Deep Cleaning", region: "UK", rate: 30.85, type: "hourly", category: "Base" },
  ]);
});
test.after(async () => { await mongoose.disconnect(); await mongod?.stop(); });

test("the naming rule", () => {
  assert.equal(serviceNameFor("Standard Regular Cleaning", "Once"), "Standard One-off Cleaning");
  assert.equal(serviceNameFor("Standard House Cleaning", "once"), "Standard One-off Cleaning");
  assert.equal(serviceNameFor("Standard Regular Cleaning", "Weekly"), "Standard Regular Cleaning");
  assert.equal(serviceNameFor("Standard Regular Cleaning", ""), "Standard Regular Cleaning", "no frequency: left alone");
  assert.equal(serviceNameFor("Deep Cleaning", "Once"), "Deep Cleaning");
  assert.equal(serviceNameFor("Standard One-off Cleaning", "Fortnightly"), "Standard Regular Cleaning");
});

test("a new one-off standard booking is saved as Standard One-off Cleaning; regular ones are not", async () => {
  assert.equal((await make("Standard Regular Cleaning", "Once")).service, "Standard One-off Cleaning");
  assert.equal((await make("Standard Regular Cleaning", "Weekly")).service, "Standard Regular Cleaning");
  assert.equal((await make("Deep Cleaning", "Once")).service, "Deep Cleaning");
  assert.equal((await make("Standard Regular Cleaning", "Weekly", { isShift: true, details: { frequency: "Once" } })).service, "Standard Regular Cleaning", "shifts untouched");
});

test("admin edits keep the name right", async () => {
  const b = await make("Standard Regular Cleaning", "Once");
  const weekly = await Booking.findByIdAndUpdate(b._id, { $set: { "details.frequency": "Weekly" } }, { new: true });
  assert.equal(weekly.service, "Standard Regular Cleaning");
  assert.equal((await Booking.findById(b._id).lean()).service, "Standard Regular Cleaning");
  await Booking.findByIdAndUpdate(b._id, { $set: { "details.frequency": "Once" } });
  assert.equal((await Booking.findById(b._id).lean()).service, "Standard One-off Cleaning");
});

test("prices, cleaner pay and What's included still use the standard service", async () => {
  const { findServiceByName } = require("../../utils/serviceByName");
  assert.equal((await findServiceByName("Standard One-off Cleaning")).name, "Standard Regular Cleaning");
  const { minimumVisitPrice } = require("../../utils/subscriptions");
  assert.ok(await minimumVisitPrice("Standard One-off Cleaning", 3, "Once") >= 61.5);
  const { payFor } = require("../../utils/offerMatching");
  const pay = await payFor({ service: "Standard One-off Cleaning", details: { frequency: "Once", duration: 3 } });
  assert.equal(pay.total, 39);
  require("../../utils/serviceSpec")._reset();
  const spec = await require("../../utils/serviceSpec").specFor("Standard One-off Cleaning");
  assert.equal(spec[0]?.title, "Kitchen & bathroom");
  const { serviceMatches } = require("../../utils/offerMatching");
  assert.equal(serviceMatches(["Standard Regular Cleaning"], "Standard One-off Cleaning"), true, "cleaners who take standard cleans get it");
  assert.equal(serviceMatches(["Deep Cleaning"], "Standard One-off Cleaning"), false);
});

test("a real 'Standard One-off Cleaning' service in admin wins", async () => {
  await Service.collection.insertOne({ name: "Standard One-off Cleaning", region: "UK", rate: 22, type: "hourly", category: "Base" });
  const { findServiceByName } = require("../../utils/serviceByName");
  assert.equal((await findServiceByName("Standard One-off Cleaning")).rate, 22);
});
