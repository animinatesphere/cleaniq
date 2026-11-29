// Staffing tools: best cleaner for a job (area, services, hours, distance, rating, history with the
// customer, clashes, workload) and the forecast (shortages by day/borough, regular cleans projected,
// home vs commercial balance). Fake postcode lookups; throwaway MongoDB.
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
delete process.env.RESEND_API_KEY;
const geo = require("../../utils/geo");
const P = {
  M65AA: { lat: 53.487, lng: -2.27, area: "Salford" }, M501AA: { lat: 53.472, lng: -2.29, area: "Salford" }, M74AA: { lat: 53.5, lng: -2.26, area: "Salford" },
  M11AA: { lat: 53.48, lng: -2.24, area: "Manchester" }, SK11AA: { lat: 53.41, lng: -2.16, area: "Stockport" },
};
geo.setGeoFetcherForTests(async (url, body) => {
  if (body) return { result: body.postcodes.map((q) => ({ query: q, result: P[q] ? { latitude: P[q].lat, longitude: P[q].lng, admin_district: P[q].area } : null })) };
  return { result: null };
});

let mongod, server, base, auth;
const M = (n) => require(`../../models/${n}`);
const day = (n) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + n); return d; };
const nextWeekday = (wd) => { for (let i = 2; i < 10; i++) if (day(i).getUTCDay() === wd) return day(i); };
let seq = 0;
const job = (over = {}) => M("Booking").create({
  bookingId: `BK-S${++seq}`, service: "Regular House Cleaning", status: "Confirmed", region: "UK",
  customer: { firstName: "Ann", lastName: "Lee", email: "ann@example.org" },
  details: { postcode: "M50 1AA", duration: 3 }, schedule: { date: nextWeekday(3), preferredTime: "10:00", timeSlot: "10:00" },
  ...over,
});
const get = async (p) => { const r = await fetch(base + p, { headers: auth }); return { status: r.status, data: await r.json() }; };

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqstaff");
  const admin = await M("Admin").collection.insertOne({ username: "boss", password: "x", role: "superadmin" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" })}` };
  const app = express();
  app.use(express.json());
  app.use("/api/staffing", require("../../routes/staffing"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/staffing`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("best cleaner for a job: fits first, history with the customer and rating lift, clashes and other areas don't fit", async () => {
  const W = M("Worker");
  const sam = await W.create({ workerId: "W1", firstName: "Sam", lastName: "Near", email: "s@x.org", phone: "1", region: "UK", status: "Active", postcode: "M6 5AA", rating: 4.2 });
  const kemi = await W.create({ workerId: "W2", firstName: "Kemi", lastName: "Regular", email: "k@x.org", phone: "2", region: "UK", status: "Active", postcode: "M7 4AA", rating: 4.9 });
  const busy = await W.create({ workerId: "W3", firstName: "Bo", lastName: "Busy", email: "b@x.org", phone: "3", region: "UK", status: "Active", postcode: "M6 5AA", rating: 5 });
  const city = await W.create({ workerId: "W4", firstName: "Cy", lastName: "City", email: "c@x.org", phone: "4", region: "UK", status: "Active", postcode: "M1 1AA", rating: 5 });
  // Kemi has cleaned for Ann twice; Bo already has a 10:00 job that day.
  for (let i = 0; i < 2; i++) await job({ status: "Completed", assignedWorker: kemi._id, schedule: { date: day(-10 - i) } });
  await job({ assignedWorker: busy._id, customer: { email: "other@example.org" } });
  const target = await job();

  assert.equal((await fetch(`${base}/rank/${target._id}`)).status, 401, "admin only");
  const { data } = await get(`/rank/${target._id}`);
  const names = data.cleaners.map((c) => c.name);
  assert.equal(names[0], "Kemi Regular", "cleaned for this customer before + best rating");
  const k = data.cleaners[0];
  assert.ok(k.fits && k.reasons.some((r) => /Cleaned for this customer 2/.test(r)) && k.reasons.includes("Covers Salford"));
  const b = data.cleaners.find((c) => c.name === "Bo Busy");
  assert.equal(b.fits, false);
  assert.ok(b.warnings.some((w) => /Clashes with/.test(w)));
  const c = data.cleaners.find((x) => x.name === "Cy City");
  assert.equal(c.fits, false);
  assert.ok(c.notFit.includes("Job is outside their area"));
  assert.ok(data.cleaners.find((x) => x.name === "Sam Near").fits);
  assert.ok(names.indexOf("Sam Near") < names.indexOf("Bo Busy"), "everyone who fits comes before those who don't");
});

test("forecast: shortages by day and borough, regular cleans projected, home vs commercial balance", async () => {
  // Stockport: three jobs on one day and no cleaner covers it → short.
  const sat = nextWeekday(6);
  for (let i = 0; i < 3; i++) await job({ details: { postcode: "SK1 1AA", duration: 4 }, schedule: { date: sat, preferredTime: "09:00" }, customer: { email: `sk${i}@example.org` } });
  // A commercial (office) job in Salford.
  await job({ service: "Office Cleaning", details: { postcode: "M50 1AA", duration: 5 }, schedule: { date: nextWeekday(2), preferredTime: "18:00" }, customer: { email: "office@example.org" } });
  // A weekly regular clean in Salford: future visits count even before they're booked.
  await M("Subscription").create({ subscriptionRef: "SUB-T1", status: "active", frequency: "Weekly", service: "Regular House Cleaning", pricePerVisit: 60, startDate: day(-7), lastVisitDate: day(-7), customer: { email: "reg@example.org" }, template: { details: { postcode: "M7 4AA", duration: 2 } } });

  const { status, data } = await get("/forecast?days=28");
  assert.equal(status, 200);
  const sk = data.rows.find((r) => r.area === "Stockport");
  assert.equal(sk.risk, "short");
  assert.equal(sk.cleanersCovering, 0);
  assert.equal(sk.jobs, 3);
  assert.ok(data.suggestions.some((s) => /^Stockport: 1 day at risk/.test(s) && /No cleaner covers it/.test(s)));
  assert.ok(data.summary.projectedRegularVisits >= 3, "weekly visits for the next 4 weeks");
  assert.ok(data.rows.some((r) => r.area === "Salford" && r.projected > 0));
  const totalCommercial = data.balance.reduce((n, w) => n + w.commercial, 0);
  const totalHome = data.balance.reduce((n, w) => n + w.home, 0);
  assert.equal(totalCommercial, 5);
  assert.ok(totalHome > totalCommercial);
  const sal = data.rows.find((r) => r.area === "Salford");
  assert.ok(sal.cleanersCovering >= 3, "Salford cleaners counted");
});
