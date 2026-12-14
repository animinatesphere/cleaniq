// Wecasa-style offer matching: cleaners only see offers that suit their services, working hours,
// travel area (distance from home, extra/blocked postcode districts) and pets setting; offers show
// distance, travel time and pay (first vs following sessions). Fake postcode lookups; throwaway MongoDB.
//
//   node --test tests/e2e/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
require("../../utils/emailService").sendEmail = async () => true;
const geo = require("../../utils/geo");
// Ramsbottom (home), Bury (~4 mi), Salford (~11 mi), Wigan (~15 mi)
const POINTS = {
  BL00HL: { lat: 53.647, lng: -2.316 }, BL90AA: { lat: 53.593, lng: -2.298 }, M54WT: { lat: 53.483, lng: -2.293, area: "Salford" }, WN11AA: { lat: 53.545, lng: -2.632 },
  // borough tests: a Salford home, Salford Quays (~2 mi) and Manchester city centre (~2 mi, other borough)
  M65AA: { lat: 53.487, lng: -2.27, area: "Salford" }, M501AA: { lat: 53.472, lng: -2.29, area: "Salford" }, M11AA: { lat: 53.48, lng: -2.24, area: "Manchester" },
};
geo.setGeoFetcherForTests(async (url, body) => {
  if (body) return { result: body.postcodes.map((q) => ({ query: q, result: POINTS[q] ? { latitude: POINTS[q].lat, longitude: POINTS[q].lng, admin_district: POINTS[q].area } : null })) };
  // "Where am I": the nearest known postcode to the point.
  const at = String(url).match(/lon=([-\d.]+)&lat=([-\d.]+)/);
  if (at) {
    const near = Object.entries(POINTS).filter(([, p]) => p.area).map(([pc, p]) => ({ pc, p, d: geo.milesBetween(p, { lat: Number(at[2]), lng: Number(at[1]) }) })).sort((x, y) => x.d - y.d)[0];
    return { result: near && near.d < 3 ? [{ postcode: near.pc, admin_district: near.p.area, outcode: near.pc.slice(0, -3) }] : null };
  }
  return { result: null };
});

const Booking = require("../../models/Booking");
const Service = require("../../models/Service");
const Worker = require("../../models/Worker");
const Notification = require("../../models/Notification");
const WorkerCustomerMessage = require("../../models/WorkerCustomerMessage");

let mongod, server, base, worker;
const job = (over = {}) => Booking.create({
  bookingId: `BK-${Math.floor(Math.random() * 1e6)}`, service: "Regular House Cleaning", status: "Confirmed", region: "UK",
  customer: { firstName: "Ann", lastName: "Skinner", email: "ann@test.com" },
  details: { postcode: "BL9 0AA", duration: 3, frequency: "Fortnightly", hasPet: "No" },
  schedule: { date: new Date("2030-06-06T00:00:00Z"), preferredTime: "10:00", timeSlot: "10:00" }, // a Thursday
  workerRate: 13,
  ...over,
});

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniq");
  await Service.create({ name: "Regular House Cleaning", region: "UK", rate: 20.9, type: "hourly", category: "Base", workerHourlyRate: 13, workerFollowingRate: 15 });
  await Service.create({ name: "Deep Cleaning", region: "UK", rate: 30.85, type: "hourly", category: "Base", workerHourlyRate: 14 });
  worker = await Worker.create({ workerId: "W-1", firstName: "Kelvin", lastName: "Obi", email: "k@test.com", phone: "1", region: "UK", status: "Active", postcode: "BL0 0HL" });
  const app = express();
  app.use(express.json());
  app.use("/api/workers", require("../../routes/workers"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/workers`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

const jwt = require("jsonwebtoken");
let adminTok;
const adminLogin = async () => {
  if (!adminTok) {
    const a = await require("../../models/Admin").collection.insertOne({ username: "feed-admin", password: "x", role: "superadmin" });
    adminTok = jwt.sign({ id: a.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" });
  }
  return adminTok;
};
const workerLogin = (w) => jwt.sign({ workerId: String(w._id) }, process.env.JWT_SECRET);
const call = async (method, path, body, token) => {
  const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
};
const feed = async () => (await call("GET", `/jobs?region=UK&workerId=${worker._id}`)).data;

test("defaults: home postcode from profile, 10 miles, all services, 08:00–20:00 every day", async () => {
  const r = await call("GET", `/${worker._id}/preferences`);
  assert.equal(r.status, 200);
  assert.equal(r.data.preferences.travel.homePostcode, "BL0 0HL");
  assert.equal(r.data.preferences.travel.radiusMiles, 10);
  assert.deepEqual(r.data.preferences.workingHours.thursday, { on: true, start: "08:00", end: "20:00" });
  assert.ok(r.data.services.some((s) => s.name === "Regular House Cleaning"));
});

test("feed only shows offers that suit the cleaner, with distance, travel time and pay", async () => {
  const near = await job();
  const far = await job({ details: { postcode: "M5 4WT", duration: 3, frequency: "Once" } });
  let offers = await feed();
  const ids = offers.map((o) => o.bookingId);
  assert.ok(ids.includes(near.bookingId), "Bury is within 10 miles");
  assert.ok(!ids.includes(far.bookingId), "Salford is ~11 miles away");
  const o = offers.find((x) => x.bookingId === near.bookingId).offer;
  assert.ok(o.distanceMiles > 2 && o.distanceMiles < 6);
  assert.ok(o.travelMinutes >= 5);
  assert.deepEqual({ first: o.pay.firstRate, following: o.pay.followingRate, hours: o.pay.hours }, { first: 13, following: 15, hours: 3 });
  assert.equal(o.pay.monthlyEstimate, 97.5, "£15 × 3h × 26/12 visits");
  // For the map: roughly where the job is (2 decimal places, about 1 km), and where they start from.
  for (const pt of [o.point, o.from]) {
    assert.ok(pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
    assert.equal(Math.round(pt.lat * 100) / 100, pt.lat, "rounded, never the exact house");
    assert.equal(Math.round(pt.lng * 100) / 100, pt.lng);
  }

  // Add Salford's district → offered despite the distance; block Bury's → hidden.
  await call("PUT", `/${worker._id}/preferences`, { travel: { addPostcodes: ["M5"], removePostcodes: ["BL9 0AA"] } });
  offers = (await feed()).map((x) => x.bookingId);
  assert.ok(offers.includes(far.bookingId));
  assert.ok(!offers.includes(near.bookingId));
  await call("PUT", `/${worker._id}/preferences`, { travel: { addPostcodes: [], removePostcodes: [] } });
});

test("services, working hours and pets filter offers", async () => {
  const deep = await job({ service: "Deep Cleaning", details: { postcode: "BL9 0AA", duration: 2, hasPet: "Yes" } });
  const late = await job({ schedule: { date: new Date("2030-06-06T00:00:00Z"), preferredTime: "18:30", timeSlot: "18:30" } });
  let ids = (await feed()).map((x) => x.bookingId);
  assert.ok(ids.includes(deep.bookingId), "deep clean with pets is offered by default");
  assert.ok(!ids.includes(late.bookingId), "18:30 + 3h ends 21:30, after the default 20:00 finish");

  await call("PUT", `/${worker._id}/preferences`, { services: ["Regular House Cleaning"] });
  assert.ok(!(await feed()).map((x) => x.bookingId).includes(deep.bookingId), "service not chosen");
  await call("PUT", `/${worker._id}/preferences`, { services: [], refusePets: true });
  assert.ok(!(await feed()).map((x) => x.bookingId).includes(deep.bookingId), "has pets");

  // 18:30 for 3 hours ends 21:30 — after 20:00.
  assert.ok(!(await feed()).map((x) => x.bookingId).includes(late.bookingId), "outside working hours");
  await call("PUT", `/${worker._id}/preferences`, { workingHours: { thursday: { on: true, start: "08:00", end: "22:00" } } });
  assert.ok((await feed()).map((x) => x.bookingId).includes(late.bookingId));
  await call("PUT", `/${worker._id}/preferences`, { workingHours: { thursday: { on: false, start: "08:00", end: "22:00" } } });
  assert.ok(!(await feed()).map((x) => x.bookingId).includes(late.bookingId), "Thursday off");
  await call("PUT", `/${worker._id}/preferences`, { refusePets: false, workingHours: { thursday: { on: true, start: "08:00", end: "20:00" } } });
});

test("bad input is rejected; an unknown home postcode is refused", async () => {
  assert.equal((await call("PUT", `/${worker._id}/preferences`, { travel: { radiusMiles: 500 } })).status, 400);
  assert.equal((await call("PUT", `/${worker._id}/preferences`, { workingHours: { monday: { start: "18:00", end: "09:00" } } })).status, 400);
  assert.equal((await call("PUT", `/${worker._id}/preferences`, { travel: { homePostcode: "ZZ9 9ZZ" } })).status, 400);
});

test("offer page: open, taken by another cleaner, or mine", async () => {
  const b = await job();
  let r = await call("GET", `/jobs/${b._id}?workerId=${worker._id}`);
  assert.equal(r.data.offer.availability, "open");
  assert.equal(r.data.offer.customerName, "Ann S.");
  const other = await Worker.create({ workerId: "W-2", firstName: "Bo", lastName: "B", email: "b@test.com", phone: "2", region: "UK", status: "Active" });
  await Booking.updateOne({ _id: b._id }, { $set: { assignedWorker: other._id, status: "Assigned" } });
  r = await call("GET", `/jobs/${b._id}?workerId=${worker._id}`);
  assert.equal(r.data.offer.availability, "taken");
  r = await call("GET", `/jobs/${b._id}?workerId=${other._id}`);
  assert.equal(r.data.offer.availability, "mine");
});

test("accepting sends the cleaner's automatic intro message (once), unless switched off", async () => {
  const b = await job();
  await call("POST", `/jobs/${b._id}/accept`, { workerId: String(worker._id), workerName: "Kelvin Obi" });
  // Sent in the background: wait up to 4s for it.
  let msgs = [];
  for (let i = 0; i < 40 && !msgs.length; i++) {
    msgs = await WorkerCustomerMessage.find({ bookingId: b.bookingId }).lean();
    if (!msgs.length) await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(msgs.length, 1);
  assert.match(msgs[0].text, /^Hello, I'm Kelvin, your cleaner from Cleaniq\. Our clean is booked for Thursday 6 June at 10:00/);

  await call("PUT", `/${worker._id}/preferences`, { autoIntro: { enabled: false } });
  const b2 = await job();
  await call("POST", `/jobs/${b2._id}/accept`, { workerId: String(worker._id), workerName: "Kelvin Obi" });
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(await WorkerCustomerMessage.countDocuments({ bookingId: b2.bookingId }), 0);
});

test("job moves to another cleaner: they send their own intro, and only see their own messages", async () => {
  const first = await Worker.create({ workerId: "W-HX", firstName: "Hex", lastName: "Sean", email: "hx@test.com", phone: "5", region: "UK", status: "Active", postcode: "BL0 0HL" });
  const second = await Worker.create({ workerId: "W-SO", firstName: "Solomon", lastName: "Okoro", email: "so@test.com", phone: "6", region: "UK", status: "Active", postcode: "BL0 0HL" });
  const b = await job();
  const waitMsgs = async (n) => {
    for (let i = 0; i < 40; i++) {
      const m = await WorkerCustomerMessage.find({ bookingId: b.bookingId, senderType: "Worker" }).sort({ createdAt: 1 }).lean();
      if (m.length >= n) return m;
      await new Promise((r) => setTimeout(r, 100));
    }
    return [];
  };
  await call("POST", `/jobs/${b._id}/accept`, { workerId: String(first._id), workerName: "Hex Sean" });
  assert.match((await waitMsgs(1))[0].text, /^Hello, I'm Hex,/);
  await call("POST", `/jobs/${b._id}/cancel`, { workerId: String(first._id) });
  await WorkerCustomerMessage.create({ bookingId: b.bookingId, workerId: first._id, customerEmail: "ann@test.com", senderType: "Customer", senderName: "Ann", text: "Key is under the mat" });

  await call("POST", `/jobs/${b._id}/accept`, { workerId: String(second._id), workerName: "Solomon Okoro" });
  const msgs = await waitMsgs(2);
  assert.equal(msgs.length, 2);
  assert.match(msgs[1].text, /^Hello, I'm Solomon,/);

  // Solomon's chat: his intro and the customer's message — not Hex's intro shown as his.
  const chat = express();
  chat.use(express.json());
  chat.use("/api/worker-chat", require("../../routes/worker-chat"));
  const srv = chat.listen(0);
  const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/worker-chat/${b.bookingId}?workerId=${second._id}`);
  const thread = await res.json();
  srv.close();
  assert.equal(thread.length, 2);
  assert.ok(thread.some((m) => /^Hello, I'm Solomon/.test(m.text)));
  assert.ok(thread.some((m) => m.text === "Key is under the mat"));
  assert.ok(!thread.some((m) => /Hex/.test(m.text)), "no previous cleaner's messages");
});

test("schedule (calendar): the cleaner's jobs with pay, no cancelled ones, never the customer's email or phone", async () => {
  const w = await Worker.create({ workerId: "W-CAL", firstName: "Cal", lastName: "Endar", email: "cal@test.com", phone: "7", region: "UK", status: "Active" });
  await job({ assignedWorker: w._id, status: "Assigned", customer: { firstName: "Ann", lastName: "Skinner", email: "ann@test.com", phone: "07700900111" } });
  await job({ assignedWorker: w._id, status: "Cancelled" });
  const r = await call("GET", `/${w._id}/schedule`);
  assert.equal(r.status, 200);
  assert.equal(r.data.length, 1);
  const j = r.data[0];
  assert.equal(j.workerRate, 13);
  assert.equal(j.details.duration, 3);
  assert.equal(j.customer.firstName, "Ann");
  assert.equal(j.customer.email, undefined);
  assert.equal(j.customer.phone, undefined);
  assert.equal(JSON.stringify(r.data).includes("ann@test.com"), false);
});

test("a quote booking with several items (carpet bedrooms, receptions, stairs) reaches carpet cleaners", async () => {
  const carpet = await Worker.create({ workerId: "W-CP", firstName: "Cara", lastName: "Pet", email: "cp@test.com", phone: "8", region: "UK", status: "Active", postcode: "BL0 0HL",
    preferences: { services: ["Carpet Cleaning"] } });
  const deep = await Worker.create({ workerId: "W-DP", firstName: "Dee", lastName: "P", email: "dp@test.com", phone: "9", region: "UK", status: "Active", postcode: "BL0 0HL",
    preferences: { services: ["Deep Cleaning"] } });
  const b = await job({ service: "Carpet Deep Clean Bedrooms, Carpet Deep Clean Receptions, Carpet Deep Clean Stairs and landing" });
  const ids = async (w) => (await call("GET", `/jobs?region=UK&workerId=${w._id}`)).data.map((j) => j.bookingId);
  assert.ok((await ids(carpet)).includes(b.bookingId), "carpet cleaner sees it");
  assert.ok(!(await ids(deep)).includes(b.bookingId), "deep-clean-only cleaner doesn't");
});

test("My offers lists recent suitable jobs with their status", async () => {
  const r = await call("GET", `/${worker._id}/offers-history`);
  assert.equal(r.status, 200);
  assert.ok(r.data.some((o) => o.status === "Accepted by you"));
  assert.ok(r.data.some((o) => o.status === "Available"));
  assert.ok(r.data.every((o) => o.pay && o.customerName));
});

test("new-job alerts only go to cleaners the job suits", async () => {
  const { notifyWorkersNewJob } = require("../../utils/companyJobs");
  await call("PUT", `/${worker._id}/preferences`, { services: ["Deep Cleaning"] });
  const b = await job();
  await notifyWorkersNewJob(b);
  assert.equal(await Notification.countDocuments({ workerId: worker._id, bookingId: b.bookingId }), 0, "Kelvin only does deep cleans");
  await call("PUT", `/${worker._id}/preferences`, { services: [] });
  await notifyWorkersNewJob(b);
  assert.equal(await Notification.countDocuments({ workerId: worker._id, bookingId: b.bookingId }), 1);
});

test("cleaners never receive the customer's phone or email; admin's all-jobs list still does", async () => {
  const b = await job({ customer: { firstName: "Ann", lastName: "Skinner", email: "ann@test.com", phone: "07700900111" } });
  const inFeed = (await feed()).find((x) => x.bookingId === b.bookingId);
  assert.ok(inFeed);
  assert.equal(inFeed.customer.phone, undefined);
  assert.equal(inFeed.customer.email, undefined);
  assert.equal(inFeed.customer.firstName, "Ann");
  const detail = (await call("GET", `/jobs/${b._id}`)).data;
  assert.equal(detail.customer.phone, undefined);
  await call("POST", `/jobs/${b._id}/accept`, { workerId: String(worker._id), workerName: "Kelvin Obi" });
  for (const path of [`/jobs/my-jobs/${worker._id}`, `/${worker._id}/schedule`]) {
    const mine = (await call("GET", path)).data.find((x) => x.bookingId === b.bookingId);
    assert.ok(mine, path);
    assert.equal(mine.customer.phone, undefined, path);
    assert.equal(mine.customer.email, undefined, path);
  }
  const admin = (await call("GET", "/jobs?all=1", null, await adminLogin())).data;
  assert.ok(Array.isArray(admin));
});

test("Personal information and My documents for the cleaner", async () => {
  const Applicant = require("../../models/Applicant");
  const profile = await call("GET", `/${worker._id}/profile`);
  assert.equal(profile.status, 200);
  assert.equal(profile.data.firstName, "Kelvin");
  assert.equal(profile.data.bankDetails, undefined);
  assert.equal(profile.data.tempPassword, undefined);

  let docs = (await call("GET", `/${worker._id}/documents`)).data;
  assert.equal(docs.documents.length, 4);
  assert.ok(docs.documents.every((d) => d.path === null));

  await Applicant.create({ fullName: "Kelvin Obi", email: "K@Test.com", idPath: "uploads\\idDocument-1.jpg", dbsCheckPath: "uploads/dbsCheck-2.pdf", rightToWorkCode: "W12 345 678" });
  docs = (await call("GET", `/${worker._id}/documents`)).data;
  const by = Object.fromEntries(docs.documents.map((d) => [d.key, d.path]));
  assert.equal(by.idPath, "uploads/idDocument-1.jpg");
  assert.equal(by.dbsCheckPath, "uploads/dbsCheck-2.pdf");
  assert.equal(by.cvPath, null);
  assert.equal(docs.rightToWorkCode, "W12 345 678");
});

test("admin switches a job off: gone from the feed, can't be accepted; back on: shows again", async () => {
  const jwt = require("jsonwebtoken");
  const Admin = require("../../models/Admin");
  const admin = await Admin.collection.insertOne({ username: "vis-admin", password: "x", role: "superadmin" });
  const token = jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" });
  const b = await job();
  const put = (hidden, auth = true) => fetch(`${base}/jobs/${b._id}/hidden`, {
    method: "PUT", headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ hidden }),
  });
  assert.ok((await feed()).some((x) => x.bookingId === b.bookingId));
  assert.equal((await put(true, false)).status, 401); // admins only
  assert.equal((await put(true)).status, 200);
  assert.ok(!(await feed()).some((x) => x.bookingId === b.bookingId));
  assert.equal((await call("GET", `/jobs/${b._id}?workerId=${worker._id}`)).data.offer.availability, "unavailable");
  assert.equal((await call("POST", `/jobs/${b._id}/accept`, { workerId: String(worker._id), workerName: "Kelvin Obi" })).status, 403);
  // Admin's own list still shows it.
  assert.ok((await call("GET", "/jobs?all=1", null, await adminLogin())).data.some((x) => x.bookingId === b.bookingId));
  assert.equal((await put(false)).status, 200);
  assert.ok((await feed()).some((x) => x.bookingId === b.bookingId));
});

test("borough: a cleaner living in Salford gets Salford jobs (feed + alerts), not other boroughs unless added", async () => {
  const { workersForJob } = require("../../utils/offerMatching");
  const sal = await Worker.create({ workerId: "W-SAL", firstName: "Sam", lastName: "Salford", email: "sam@test.com", phone: "2", region: "UK", status: "Active", postcode: "M6 5AA" });
  const prefs = await call("GET", `/${sal._id}/preferences`);
  assert.deepEqual(prefs.data.homeAreas, ["Salford"], "the app can show 'Your area: Salford'");
  assert.ok(prefs.data.nearbyAreas.includes("Trafford"));

  const quays = await job({ details: { postcode: "M50 1AA", duration: 3, frequency: "Once" } });
  const city = await job({ details: { postcode: "M1 1AA", duration: 3, frequency: "Once" } });
  const salFeed = async () => (await call("GET", `/jobs?region=UK&workerId=${sal._id}`)).data;
  let offers = await salFeed();
  let ids = offers.map((o) => o.bookingId);
  assert.ok(ids.includes(quays.bookingId), "Salford job shown");
  assert.equal(offers.find((o) => o.bookingId === quays.bookingId).offer.area, "Salford");
  assert.ok(!ids.includes(city.bookingId), "Manchester job hidden even though it's only ~2 miles away");
  assert.deepEqual((await workersForJob(quays, [{ _id: sal._id }])).map((w) => String(w._id)), [String(sal._id)], "notified about the Salford job");
  assert.deepEqual(await workersForJob(city, [{ _id: sal._id }]), [], "not notified about the Manchester job");

  // "Also get jobs in Manchester"
  const put = await call("PUT", `/${sal._id}/preferences`, { travel: { addAreas: ["Manchester", "Manchester", ""] } });
  assert.deepEqual(put.data.preferences.travel.addAreas, ["Manchester"]);
  ids = (await salFeed()).map((o) => o.bookingId);
  assert.ok(ids.includes(city.bookingId));
  assert.equal((await workersForJob(city, [{ _id: sal._id }])).length, 1);

  // Blocking a district still wins.
  await call("PUT", `/${sal._id}/preferences`, { travel: { addAreas: [], removePostcodes: ["M50"] } });
  assert.ok(!(await salFeed()).map((o) => o.bookingId).includes(quays.bookingId));
});

test("miles: the cleaner sets how far; 'near me now' looks from where they are; nothing is stored", async () => {
  const { workersForJob } = require("../../utils/offerMatching");
  const w = await Worker.create({ workerId: "W-MI", firstName: "Mia", lastName: "Miles", email: "mia@test.com", phone: "3", region: "UK", status: "Active", postcode: "M6 5AA" });
  const city = await job({ details: { postcode: "M1 1AA", duration: 3, frequency: "Once" } }); // Manchester, ~1.4 mi
  const bury = await job({ details: { postcode: "BL9 0AA", duration: 3, frequency: "Once" } }); // ~7.4 mi
  const ids = async (qs = "") => (await call("GET", `/jobs?region=UK&workerId=${w._id}${qs}`)).data.map((o) => o.bookingId);
  assert.ok(!(await ids()).includes(city.bookingId), "starts with their own borough");

  await call("PUT", `/${w._id}/preferences`, { travel: { matchBy: "miles", radiusMiles: 3 } });
  let mine = await ids();
  assert.ok(mine.includes(city.bookingId), "within 3 miles, other borough");
  assert.ok(!mine.includes(bury.bookingId));
  assert.equal((await workersForJob(city, [{ _id: w._id }])).length, 1, "alerts follow the miles too");
  assert.equal((await workersForJob(bury, [{ _id: w._id }])).length, 0);
  await call("PUT", `/${w._id}/preferences`, { travel: { radiusMiles: 10 } });
  assert.ok((await ids()).includes(bury.bookingId), "10 miles reaches Bury");
  await call("PUT", `/${w._id}/preferences`, { travel: { radiusMiles: 1, matchBy: "nonsense" } });
  assert.ok(!(await ids()).includes(city.bookingId), "1 mile doesn't; unknown setting ignored");

  // Standing in Manchester city centre, within 1 mile.
  const here = "&lat=53.48&lng=-2.24";
  assert.ok((await ids(here)).includes(city.bookingId));
  assert.ok(!(await ids()).includes(city.bookingId), "home again when the location isn't sent");
  await call("PUT", `/${w._id}/preferences`, { travel: { matchBy: "area" } });
  assert.ok((await ids(here)).includes(city.bookingId), "by area: the area they're in now");
  assert.deepEqual((await call("GET", "/where?lat=53.48&lng=-2.24")).data, { area: "Manchester", district: "M1" });
  assert.equal((await call("GET", "/where?lat=abc&lng=1")).status, 400);
  assert.equal((await call("GET", "/where?lat=6.5&lng=3.4")).status, 400, "not in the UK");
  assert.doesNotMatch(JSON.stringify(await Worker.findById(w._id).lean()), /-2\.24\b/, "where they are isn't saved");
});

test("only the cleaner or an admin can delete an account; cleaners can't open each other's account", async () => {
  const mk = (n) => Worker.create({ workerId: `W-${n}`, firstName: n, lastName: "X", email: `${n}@test.com`, phone: "4", region: "UK", status: "Active" });
  const [a, b, c] = [await mk("Ava"), await mk("Ben"), await mk("Cal")];
  for (const path of [`/${a._id}/delete-account`, `/${a._id}`]) {
    assert.equal((await call("DELETE", path)).status, 401, "no login");
    assert.ok([401, 403].includes((await call("DELETE", path, null, workerLogin(b))).status), "another cleaner");
  }
  assert.ok([401, 403].includes((await call("DELETE", `/${a._id}`, null, workerLogin(a))).status), "staff delete is for admins");
  assert.equal((await call("PUT", `/${a._id}`, { status: "Inactive" })).status, 401);
  assert.equal((await call("GET", "/active-locations")).status, 401);
  assert.equal((await call("GET", "/jobs?all=1")).status, 401);
  assert.ok(await Worker.findById(a._id));

  assert.equal((await call("GET", `/${a._id}/profile`, null, workerLogin(b))).status, 403);
  assert.equal((await call("GET", `/${a._id}/profile`, null, workerLogin(a))).status, 200);
  assert.equal((await call("GET", `/${a._id}/profile`)).status, 200, "older apps still work for now");
  process.env.WORKER_AUTH_STRICT = "true";
  assert.equal((await call("GET", `/${a._id}/profile`)).status, 401, "strict mode");
  assert.equal((await call("GET", `/${a._id}/profile`, null, workerLogin(a))).status, 200);
  assert.equal((await call("GET", `/${a._id}/profile`, null, await adminLogin())).status, 200);
  delete process.env.WORKER_AUTH_STRICT;

  assert.equal((await call("DELETE", `/${a._id}/delete-account`, null, workerLogin(a))).status, 200);
  assert.equal(await Worker.findById(a._id), null);
  assert.equal((await call("DELETE", `/${c._id}`, null, await adminLogin())).status, 200);
});
