// CBT assessments: admin sets multiple-choice questions and a pass mark, sends a link; the applicant
// starts, answers save as they go, submit scores it; a pass emails them about the face-to-face
// interview and moves them to Interviewing; the browser never sees the right answers; time runs out.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const express = require("express");
const jwt = require("jsonwebtoken");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
const emails = [];
require("../../utils/emailService").sendEmail = async (m) => { emails.push(m); return true; };
const Assessment = require("../../models/Assessment");
const Applicant = require("../../models/Applicant");
const routes = require("../../routes/assessments");

let mongod, server, base, auth;
const call = async (method, path, body, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})) };
};
const tokenOf = (link) => link.split("/assessment/")[1];
const QUESTIONS = [
  { q: "Which two products must never be mixed?", options: ["Bleach and ammonia", "Soap and water", "Vinegar and water"], answer: 0 },
  { q: "Where do you start dusting a room?", options: ["Floor", "Top", "Middle"], answer: 1 },
  { q: "You break a vase. What do you do?", options: ["Hide it", "Tell the customer and the office", "Nothing"], answer: 1 },
  { q: "Which cloth colour is usually for toilets?", options: ["Red", "Blue", "Green", "Yellow"], answer: 0 },
];

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqassessments");
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET)}` };
  const app = express();
  app.use(express.json());
  app.use("/api/assessments", routes);
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("settings: admin only, incomplete questions are refused with the question number", async () => {
  assert.equal((await call("GET", "/api/assessments/settings")).status, 401);
  const bad = await call("PUT", "/api/assessments/settings", { questions: [QUESTIONS[0], { q: "No answer ticked", options: ["a", "b"] }] }, auth);
  assert.equal(bad.status, 400);
  assert.match(bad.data.message, /Question 2/);
  const ok = await call("PUT", "/api/assessments/settings", { questions: [...QUESTIONS, { q: "", options: ["", ""] }], passMark: 75, minutes: 15, shuffle: false, nextSteps: "Bring photo ID <b>please</b>." }, auth);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.questions.length, 4, "empty rows are dropped");
  assert.equal(ok.data.passMark, 75);
  assert.equal(ok.data.minutes, 15);
});

test("pass: answers save as they go, score on submit, pass email, status Interviewing, answers never sent", async () => {
  const ap = await Applicant.create({ fullName: "Ada Clean", email: "ada@example.org" });
  emails.length = 0;
  const sent = await call("POST", `/api/assessments/applicant/${ap._id}`, {}, auth);
  assert.equal(sent.status, 200);
  assert.equal(sent.data.sent, true);
  assert.match(emails[0].html, /Start my assessment/);
  assert.match(emails[0].html, /4 multiple-choice questions/);
  const token = tokenOf(sent.data.link);

  const info = await call("GET", `/api/assessments/link/${token}`);
  assert.equal(info.data.status, "sent");
  assert.equal(info.data.firstName, "Ada");
  assert.equal(info.data.questions, undefined, "no questions before Start");

  const started = await call("POST", `/api/assessments/link/${token}/start`);
  assert.equal(started.data.status, "in_progress");
  assert.equal(started.data.questions.length, 4);
  assert.ok(started.data.deadline);
  assert.ok(!JSON.stringify(started.data).includes('"answer"'), "the right answers never reach the browser");

  for (const [i, c] of [[0, 0], [1, 1], [2, 1]]) assert.equal((await call("POST", `/api/assessments/link/${token}/answer`, { i, choice: c })).status, 200);
  assert.equal((await call("POST", `/api/assessments/link/${token}/answer`, { i: 9, choice: 0 })).status, 400);
  assert.equal((await call("POST", `/api/assessments/link/${token}/answer`, { i: 0, choice: 7 })).status, 400);
  const back = await call("GET", `/api/assessments/link/${token}`);
  assert.deepEqual(back.data.answers, [0, 1, 1, -1], "saved answers come back after a reload");
  await call("POST", `/api/assessments/link/${token}/event`, { type: "left_tab" });

  emails.length = 0;
  const done = await call("POST", `/api/assessments/link/${token}/submit`, { answers: [0, 1, 1, 0] });
  assert.equal(done.data.status, "finished");
  assert.equal(done.data.passed, true);
  assert.equal(done.data.percent, undefined, "the applicant isn't shown the score");
  assert.equal(emails.length, 1);
  assert.match(emails[0].subject, /passed/);
  assert.match(emails[0].html, /face-to-face interview/);
  assert.match(emails[0].html, /Bring photo ID &lt;b&gt;please&lt;\/b&gt;\./, "admin's next steps are shown, escaped");
  assert.equal((await Applicant.findById(ap._id)).status, "Interviewing");

  // Submitting again changes nothing and sends no second email.
  await call("POST", `/api/assessments/link/${token}/submit`, { answers: [1, 0, 0, 1] });
  assert.equal(emails.length, 1);
  const list = await call("GET", `/api/assessments/applicant/${ap._id}`, null, auth);
  assert.equal(list.data[0].score, 4);
  assert.equal(list.data[0].percent, 100);
  assert.equal(list.data[0].events.length, 1);
  assert.ok(list.data[0].resultEmailedAt);
  assert.equal(list.data[0].linkHash, undefined);
});

test("fail: no email unless admin turns it on; status unchanged", async () => {
  const ap = await Applicant.create({ fullName: "Ben Low", email: "ben@example.org" });
  const t1 = tokenOf((await call("POST", `/api/assessments/applicant/${ap._id}`, { email: false }, auth)).data.link);
  await call("POST", `/api/assessments/link/${t1}/start`);
  emails.length = 0;
  const done = await call("POST", `/api/assessments/link/${t1}/submit`, { answers: [0, 1, 0, 1] }); // 2 of 4 = 50%
  assert.equal(done.data.passed, false);
  assert.equal(emails.length, 0);
  assert.equal((await Applicant.findById(ap._id)).status, "Applied");

  await call("PUT", "/api/assessments/settings", { emailFailed: true }, auth);
  const t2 = tokenOf((await call("POST", `/api/assessments/applicant/${ap._id}`, { email: false }, auth)).data.link);
  await call("POST", `/api/assessments/link/${t2}/start`);
  await call("POST", `/api/assessments/link/${t2}/submit`, { answers: [] });
  assert.equal(emails.length, 1);
  assert.match(emails[0].html, /didn't reach the score/);
  await call("PUT", "/api/assessments/settings", { emailFailed: false }, auth);
});

test("time runs out: saved answers are marked; late answers are refused; cancelled and bad links", async () => {
  const ap = await Applicant.create({ fullName: "Cara Late", email: "cara@example.org" });
  const t = tokenOf((await call("POST", `/api/assessments/applicant/${ap._id}`, { email: false }, auth)).data.link);
  await call("POST", `/api/assessments/link/${t}/start`);
  // Order isn't shuffled (shuffle off), so question 0's right answer is option 0.
  await call("POST", `/api/assessments/link/${t}/answer`, { i: 0, choice: 0 });
  await Assessment.updateOne({ applicant: ap._id }, { $set: { startedAt: new Date(Date.now() - 20 * 60000) } }); // 15 min test, 20 min ago
  const late = await call("POST", `/api/assessments/link/${t}/answer`, { i: 1, choice: 1 });
  assert.equal(late.status, 409);
  const a = await Assessment.findOne({ applicant: ap._id });
  assert.equal(a.status, "finished");
  assert.equal(a.timedOut, true);
  assert.equal(a.score, 1);

  const t2 = tokenOf((await call("POST", `/api/assessments/applicant/${ap._id}`, { email: false }, auth)).data.link);
  const id = (await Assessment.findOne({ applicant: ap._id, status: "sent" }))._id;
  assert.equal((await call("POST", `/api/assessments/${id}/cancel`, {}, auth)).status, 200);
  assert.equal((await call("GET", `/api/assessments/link/${t2}`)).status, 404);
  assert.equal((await call("GET", `/api/assessments/link/not-a-real-token-at-all-123`)).status, 404);
});

test("no questions yet: sending a link explains what to do", async () => {
  await call("PUT", "/api/assessments/settings", { questions: [] }, auth);
  const ap = await Applicant.create({ fullName: "Dee", email: "dee@example.org" });
  const r = await call("POST", `/api/assessments/applicant/${ap._id}`, {}, auth);
  assert.equal(r.status, 400);
  assert.match(r.data.message, /Add your assessment questions/);
});

test("a test left open (page closed, time ran out) is finished in the background, the result email goes, and the office is told about a pass", async () => {
  process.env.EMAIL_USER = "office@example.org";
  const ap = await Applicant.create({ fullName: "Lena Left", email: "lena@example.org", phone: "07700900123", experience: "1 year", region: "UK", source: "Website" });
  const qs = QUESTIONS.map((q) => ({ q: q.q, options: q.options, answer: q.answer }));
  const a = await Assessment.create({
    applicant: ap._id, expires: new Date(Date.now() + 864e5), status: "in_progress", minutes: 10, passMark: 50,
    startedAt: new Date(Date.now() - 60 * 60000), questions: qs, answers: qs.map((q) => q.answer),
  });
  await Assessment.create({ applicant: ap._id, expires: new Date(Date.now() + 864e5), status: "in_progress", minutes: 30, passMark: 50, startedAt: new Date(), questions: qs, answers: qs.map(() => -1) });
  emails.length = 0;
  assert.equal(await routes.finishOverdue(), 1, "only the one whose time is up");
  const done = await Assessment.findById(a._id);
  assert.equal(done.status, "finished");
  assert.equal(done.passed, true);
  assert.ok(done.resultEmailedAt);
  assert.ok(emails.some((m) => m.to === "lena@example.org" && /passed/i.test(m.subject)));
  const office = emails.find((m) => m.to === "office@example.org");
  assert.ok(office, "office told");
  assert.match(office.subject, /Lena Left passed/);
  assert.match(office.html, /07700900123/);

  // Admin can send the result email again.
  emails.length = 0;
  assert.equal((await call("POST", `/api/assessments/${a._id}/resend-result`, {})).status, 401);
  const again = await call("POST", `/api/assessments/${a._id}/resend-result`, {}, auth);
  assert.equal(again.status, 200);
  assert.equal(emails.filter((m) => m.to === "lena@example.org").length, 1);
});
