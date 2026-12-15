// Job applications: the website form saves every answer and document; only the admin can see,
// change or delete applicants; the public can't set their own status.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
delete process.env.RESEND_API_KEY;

let mongod, server, base, auth;
const made = [];

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqrecruit");
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss", password: "x", role: "superadmin" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET, { algorithm: "HS256" })}` };
  fs.mkdirSync("uploads", { recursive: true });
  const app = express();
  app.use(express.json());
  app.use("/api/recruitment", require("../../routes/recruitment"));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/recruitment`;
});
test.after(async () => {
  for (const f of made) try { fs.unlinkSync(f); } catch {}
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

function application(extra = {}, files = { cv: ["cv.pdf", "application/pdf"] }) {
  const fd = new FormData();
  for (const [k, [name, type]] of Object.entries(files)) fd.append(k, new Blob([Buffer.from("file")], { type }), name);
  fd.append("data", JSON.stringify({
    fullName: "Ada Clean", email: "ada@example.org", phone: "07123456789", dateOfBirth: "1990-04-02",
    address: "1 High St, Salford", postcode: "M5 4WT", currentlyWorking: "Yes", currentJob: "Office cleaner",
    experience: "3 years homes", selfEmployed: "No, but I'm willing to register", longTerm: "Yes", hoursPerWeek: "25",
    areas: "Salford, Eccles", travel: ["Car", "Public transport", "Rocket"], drives: "Yes", drivingLicence: "Yes",
    availabilityText: "Mon-Fri 9am-3pm", canIron: "Yes", okWithPets: "No",
    languages: "English, Polish", canProvideReferences: "Yes",
    availability: [{ day: "Monday", from: "09:00", to: "17:00" }, { day: "Funday", from: "1", to: "2" }, { day: "Tuesday", from: "", to: "" }],
    jobHistory: "2021-2024 Sparkle Ltd", rightToWorkUK: "Yes", rightToWorkCode: "W12 345 678", nationalInsurance: "QQ123456C", utr: "1234567890",
    heardAboutUs: "Google", additionalNotes: "Hi", consent: true, region: "UK", source: "Website",
    status: "Hired", cvPath: "/etc/passwd", ...extra,
  }));
  return fetch(base, { method: "POST", body: fd });
}

test("the website form saves every answer and document; the public can't set status or file paths", async () => {
  const res = await application({}, { cv: ["cv.pdf", "application/pdf"], photo: ["me.jpg", "image/jpeg"], idDocument: ["id.pdf", "application/pdf"], proofOfAddress: ["bill.png", "image/png"], rightToWork: ["rtw.pdf", "application/pdf"] });
  assert.equal(res.status, 201);
  const a = await require("../../models/Applicant").findOne({ email: "ada@example.org" }).lean();
  made.push(a.cvPath, a.photoPath, a.idPath, a.proofOfAddressPath, a.rightToWorkPath);
  assert.equal(a.status, "Applied", "status is ours to set");
  assert.match(a.cvPath, /^uploads\/cv-/);
  for (const k of ["photoPath", "idPath", "proofOfAddressPath", "rightToWorkPath"]) assert.ok(a[k], k);
  assert.equal(a.postcode, "M5 4WT");
  assert.equal(a.selfEmployed, "No, but I'm willing to register");
  assert.deepEqual(a.travel, ["Car", "Public transport"]);
  assert.equal(a.hasTransport, true);
  assert.deepEqual(a.availability, [{ day: "Monday", from: "09:00", to: "17:00" }]);
  assert.equal(a.nationalInsurance, "QQ123456C");
  assert.equal(a.drives, "Yes");
  assert.equal(a.drivingLicence, "Yes");
  assert.equal(a.availabilityText, "Mon-Fri 9am-3pm");
  const raw = await require("../../models/Applicant").findById(a._id).select("+docsTokenHash +docsTokenExpires").lean();
  assert.match(raw.docsTokenHash, /^[a-f0-9]{64}$/, "a private upload link was made for the email");
  assert.ok(raw.docsTokenExpires > new Date(Date.now() + 29 * 864e5));
  assert.ok(a.consentAt);
  assert.equal(a.source, "Website");
});

test("only the admin can list, change or delete applicants", async () => {
  assert.equal((await fetch(base)).status, 401);
  const list = await (await fetch(base, { headers: auth })).json();
  assert.equal(list.length, 1);
  const id = list[0]._id;
  assert.equal((await fetch(`${base}/${id}/status`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "Rejected" }) })).status, 401);
  assert.equal((await fetch(`${base}/${id}`, { method: "DELETE" })).status, 401);
  assert.equal((await fetch(`${base}/all/delete`, { method: "DELETE" })).status, 401);
  assert.equal((await fetch(`${base}/${id}/status`, { method: "PUT", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify({ status: "Interviewing" }) })).status, 200);
});

test("wrong file types and big files are refused with a clear message", async () => {
  const bad = await application({ email: "x@example.org" }, { cv: ["virus.exe", "application/octet-stream"] });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).message, /PDF, Word document or photo/);
  const fd = new FormData();
  fd.append("cv", new Blob([Buffer.alloc(11 * 1024 * 1024)], { type: "application/pdf" }), "big.pdf");
  fd.append("data", JSON.stringify({ fullName: "B", email: "b@example.org" }));
  const big = await fetch(base, { method: "POST", body: fd });
  assert.equal(big.status, 400);
  assert.match((await big.json()).message, /under 10MB/);
  for (const f of fs.readdirSync("uploads")) if (/^cv-.*\.(exe|pdf)$/.test(f) && fs.statSync(path.join("uploads", f)).size > 10e6) made.push(path.join("uploads", f));
});

test("step two: the private link lets the applicant upload documents; bad or expired links don't", async () => {
  const Applicant = require("../../models/Applicant");
  const res = await application({ email: "bo@example.org", fullName: "Bo Brush" });
  assert.equal(res.status, 201);
  const made1 = await res.json();
  assert.equal(made1.docsTokenHash, undefined, "token never sent back");
  const bo = await Applicant.findOne({ email: "bo@example.org" }).lean();
  made.push(bo.cvPath);
  // admin emails a fresh link (the email itself is skipped in tests)
  assert.equal((await fetch(`${base}/${bo._id}/documents-link`, { method: "POST" })).status, 401);
  const { link } = await (await fetch(`${base}/${bo._id}/documents-link`, { method: "POST", headers: auth })).json();
  const token = link.split("/recruitment/documents/")[1];
  assert.ok(token && token.length >= 30);
  const info = await (await fetch(`${base}/documents/${token}`)).json();
  assert.equal(info.firstName, "Bo");
  assert.deepEqual(info.sent, { photo: false, idDocument: false, proofOfAddress: false, rightToWork: false, dbsCheck: false });
  assert.equal(info.email, undefined, "the link page doesn't show personal details");

  const empty = await fetch(`${base}/documents/${token}`, { method: "POST", body: new FormData() });
  assert.equal(empty.status, 400);
  const fd = new FormData();
  fd.append("idDocument", new Blob([Buffer.from("id")], { type: "application/pdf" }), "passport.pdf");
  fd.append("proofOfAddress", new Blob([Buffer.from("bill")], { type: "image/jpeg" }), "bill.jpg");
  fd.append("dbsCheck", new Blob([Buffer.from("dbs")], { type: "application/pdf" }), "dbs.pdf");
  const up = await fetch(`${base}/documents/${token}`, { method: "POST", body: fd });
  assert.equal(up.status, 200);
  assert.deepEqual((await up.json()).sent, { photo: false, idDocument: true, proofOfAddress: true, rightToWork: false, dbsCheck: true });
  const after = await Applicant.findById(bo._id).lean();
  made.push(after.idPath, after.proofOfAddressPath, after.dbsCheckPath);
  assert.match(after.dbsCheckPath, /^uploads\/dbsCheck-/);
  assert.match(after.idPath, /^uploads\/idDocument-/);
  assert.ok(after.documentsSubmittedAt);
  await new Promise((r) => setTimeout(r, 200));
  const log = await require("../../models/EmailLog").findOne({ to: "bo@example.org", subject: /under review/ }).lean();
  assert.ok(log, "the applicant is told their documents are under review");
  assert.match(log.html, /Proof of identity/);
  assert.match(log.html, /Proof of address/);
  assert.match(log.html, /DBS certificate/);
  const first = await require("../../models/EmailLog").findOne({ to: "bo@example.org", subject: /Application received/ }).lean();
  assert.match(first.html, /recruitment\/documents\//, "first email has the upload link");
  assert.match(first.html, /DBS certificate, if you have one/, "the email asks for a DBS");
  assert.equal(after.cvPath, bo.cvPath, "CV untouched");

  // the old link from the first email no longer works once the admin sends a new one; nor do made-up or expired links
  assert.equal((await fetch(`${base}/documents/not-a-real-token-at-all-123`)).status, 404);
  await Applicant.updateOne({ _id: bo._id }, { docsTokenExpires: new Date(Date.now() - 1000) });
  assert.equal((await fetch(`${base}/documents/${token}`)).status, 404);
  assert.equal((await fetch(`${base}/documents/${token}`, { method: "POST", body: fd })).status, 404);
  // the admin list never includes the link secret
  const list = await (await fetch(base, { headers: auth })).json();
  assert.ok(list.every((x) => x.docsTokenHash === undefined));
});

test("rejecting an applicant emails them once (not again if saved or rejected again)", async () => {
  const Applicant = require("../../models/Applicant");
  const EmailLog = require("../../models/EmailLog");
  const res = await application({ email: "cy@example.org", fullName: "Cy Shine" });
  assert.equal(res.status, 201);
  const cy = await Applicant.findOne({ email: "cy@example.org" }).lean();
  made.push(cy.cvPath);
  const put = (path, body) => fetch(`${base}/${cy._id}${path}`, { method: "PUT", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify(body) });
  assert.equal((await put("/status", { status: "Interviewing" })).status, 200);
  assert.equal(await EmailLog.countDocuments({ to: "cy@example.org", subject: /^Your application to Cleaniq/ }), 0, "no email for other statuses");

  const r1 = await put("/status", { status: "Rejected" });
  assert.equal(r1.status, 200);
  await new Promise((r) => setTimeout(r, 300)); // the email log is written in the background
  const sent = await EmailLog.find({ to: "cy@example.org", subject: /^Your application to Cleaniq/ }).lean();
  assert.equal(sent.length, 1);
  assert.match(sent[0].html, /won.t be taking your application forward/);
  assert.match(sent[0].html, /Hi Cy,/);
  // In tests the email service has no key, so it reports "not sent" and the admin is told.
  assert.equal((await r1.json()).rejectionEmailFailed, true);

  // With a working email service it's marked sent and never repeats.
  await Applicant.updateOne({ _id: cy._id }, { rejectionEmailSentAt: new Date() });
  await put("", { ...cy, status: "Rejected", rejectionEmailSentAt: null });
  await put("/status", { status: "Rejected" });
  assert.equal(await EmailLog.countDocuments({ to: "cy@example.org", subject: /^Your application to Cleaniq/ }), 1, "only one rejection email");
  assert.ok((await Applicant.findById(cy._id).lean()).rejectionEmailSentAt, "an edit can't clear the sent mark");
});

test("step one can't be sent without a CV (nothing is saved)", async () => {
  const Applicant = require("../../models/Applicant");
  const before = fs.readdirSync("uploads").length;
  const noCv = await application({ email: "nocv@example.org" }, { photo: ["me.jpg", "image/jpeg"] });
  assert.equal(noCv.status, 400);
  assert.match((await noCv.json()).message, /upload your CV/);
  assert.equal(await Applicant.countDocuments({ email: "nocv@example.org" }), 0);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(fs.readdirSync("uploads").length, before, "the other file was thrown away");
  const noName = await application({ email: "noname@example.org", fullName: "" });
  assert.equal(noName.status, 400);
  assert.match((await noName.json()).message, /full name/);
});

test("every UK applicant is asked for a right to work document; British/Irish are told their passport is enough", async () => {
  const Applicant = require("../../models/Applicant");
  const EmailLog = require("../../models/EmailLog");
  const brit = await application({ email: "brit@example.org", fullName: "Bea Brit", britishOrIrish: "Yes", rightToWorkUK: "", rightToWorkCode: "" });
  assert.equal(brit.status, 201);
  const b = await Applicant.findOne({ email: "brit@example.org" }).lean();
  made.push(b.cvPath);
  assert.equal(b.britishOrIrish, "Yes");
  await new Promise((r) => setTimeout(r, 200));
  const email = await EmailLog.findOne({ to: "brit@example.org", subject: /Application received/ }).lean();
  assert.match(email.html, /Right to work document/);
  assert.match(email.html, /passport or birth certificate/);
  const token = email.html.match(/recruitment\/documents\/([A-Za-z0-9_-]+)/)[1];
  const page = await (await fetch(`${base}/documents/${token}`)).json();
  assert.equal(page.needsRightToWork, true);
  assert.equal(page.british, true);

  const other = await application({ email: "other@example.org", fullName: "Olu Other", britishOrIrish: "No", rightToWorkUK: "Yes" });
  assert.equal(other.status, 201);
  made.push((await Applicant.findOne({ email: "other@example.org" }).lean()).cvPath);
  await new Promise((r) => setTimeout(r, 200));
  const e2 = await EmailLog.findOne({ to: "other@example.org", subject: /Application received/ }).lean();
  assert.match(e2.html, /Right to work document/);
});

test("old applicants: admin sends a link that asks only what's missing, and it can't change what they already said", async () => {
  const Applicant = require("../../models/Applicant");
  const EmailLog = require("../../models/EmailLog");
  // As saved before the longer form existed.
  const old = await Applicant.create({ fullName: "Old Olga", email: "olga@example.org", phone: "07700900111", experience: "5 years", idPath: "uploads/keep.pdf", region: "UK" });
  const url = `${base}/${old._id}/details-link`;
  const post = (body, headers = {}) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({})).status, 401);
  const row = (await (await fetch(base, { headers: auth })).json()).find((x) => x.email === "olga@example.org");
  assert.ok(row.missing.questions.includes("Driving licence") && row.missing.docs.includes("CV"));
  assert.ok(!row.missing.questions.includes("Cleaning experience") && !row.missing.docs.includes("Proof of identity"));
  assert.equal(row.extraLinks, undefined);

  // The plain documents link shows no questions until admin asks.
  const { link: plain } = await (await fetch(`${base}/${old._id}/documents-link`, { method: "POST", headers: auth })).json();
  const plainToken = plain.split("/documents/")[1];
  assert.deepEqual((await (await fetch(`${base}/documents/${plainToken}`)).json()).questions, []);

  const first = await (await post({ email: false }, auth)).json();
  const second = await (await post({}, auth)).json();
  const [t1, t2] = [first, second].map((x) => x.link.split("/documents/")[1]);
  await new Promise((r) => setTimeout(r, 200));
  const asks = await EmailLog.find({ to: "olga@example.org", subject: /complete your details/ }).lean();
  assert.equal(asks.length, 1, "only the second was emailed");
  assert.match(asks[0].html, /National Insurance number/);
  assert.doesNotMatch(asks[0].html, /Cleaning experience/);
  for (const t of [plainToken, t1, t2]) assert.equal((await fetch(`${base}/documents/${t}`)).status, 200, "all links keep working");
  const info = await (await fetch(`${base}/documents/${t1}`)).json();
  assert.ok(info.questions.includes("drives") && info.questions.includes("availability") && !info.questions.includes("experience"));
  assert.equal(info.needsCv, true);
  assert.equal(info.needsConsent, true);
  assert.equal(info.phone, undefined);

  const send = (data, files = {}) => {
    const fd = new FormData();
    if (data) fd.append("data", JSON.stringify(data));
    for (const [k, name] of Object.entries(files)) fd.append(k, new Blob([Buffer.from("x")]), name);
    return fetch(`${base}/documents/${t1}`, { method: "POST", body: fd });
  };
  assert.equal((await send({ drives: "Yes" })).status, 400, "privacy policy first");
  assert.equal((await send({ consent: true })).status, 400, "nothing filled in");
  const ok = await send({
    consent: true, drives: "Yes", drivingLicence: "Yes", travel: ["Car"], britishOrIrish: "Yes", rightToWorkCode: "W1", availability: [{ day: "Monday", from: "9am", to: "5pm" }],
    fullName: "Hacker", email: "evil@example.org", phone: "1", experience: "none", status: "Hired", idPath: "/etc/passwd", region: "NG", source: "Website",
  }, { cv: "cv.pdf" });
  assert.equal(ok.status, 200);
  const left = await ok.json();
  assert.ok(!left.questions.includes("drives") && left.questions.includes("jobHistory"));
  assert.deepEqual([left.needsCv, left.needsConsent, left.needsRightToWork], [false, false, true], "UK: right to work still asked");
  const a = await Applicant.findById(old._id).lean();
  made.push(a.cvPath);
  assert.deepEqual([a.drives, a.drivingLicence, a.hasTransport, a.britishOrIrish, a.availability[0].from], ["Yes", "Yes", true, "Yes", "9am"]);
  assert.deepEqual([a.fullName, a.email, a.phone, a.experience, a.status, a.idPath, a.region, a.source, a.rightToWorkCode], ["Old Olga", "olga@example.org", "07700900111", "5 years", "Applied", "uploads/keep.pdf", "UK", null, undefined]);
  assert.ok(a.consentAt && a.detailsSubmittedAt && a.documentsSubmittedAt && /^uploads\/cv-/.test(a.cvPath));
  // Answers and the CV can't be changed afterwards with the same link.
  assert.equal((await send({ drives: "No" })).status, 400);
  assert.equal((await send(null, { cv: "other.pdf" })).status, 400);
  assert.equal((await Applicant.findById(old._id).lean()).cvPath, a.cvPath);
  await Applicant.updateOne({ _id: old._id }, { $set: { "extraLinks.0.expires": new Date(Date.now() - 1000) } });
  assert.equal((await fetch(`${base}/documents/${t1}`)).status, 404, "expired");
  assert.equal((await fetch(`${base}/documents/${t2}`)).status, 200);
});
