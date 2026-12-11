// AI job interviews: admin sets questions and sends a link; the applicant agrees and starts; the
// browser call reaches the AI interviewer (same relay path as the phone receptionist, which still
// works); camera checks and leaving the page are noted; the recording and the AI's notes are saved.
// Fake AI, fake Twilio signatures, throwaway MongoDB. Nothing calls Twilio or an AI provider.
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const express = require("express");
const jwt = require("jsonwebtoken");
const twilio = require("twilio");
const { WebSocket } = require("ws");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.TWILIO_ACCOUNT_SID = "ACtest";
process.env.TWILIO_AUTH_TOKEN = "tok123";
const emails = [];
require("../../utils/emailService").sendEmail = async (m) => { emails.push(m); return true; };
const aiProvider = require("../../utils/aiProvider");
let fakeAi = async () => "Hello";
aiProvider.generateReply = (...a) => fakeAi(...a);
const Interview = require("../../models/Interview");
const Applicant = require("../../models/Applicant");
const routes = require("../../routes/interviews");
const recordings = [];
routes.startRecording = async (callSid, id) => { recordings.push(callSid); };
const { RELAY_PATH, attachVoiceRelay } = require("../../utils/voice");

let mongod, server, base, auth, applicant, link, startToken;
const call = async (method, path, body, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => ({})), text: "" };
};
const twilioPost = async (path, params) => {
  const url = base + path;
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": twilio.getExpectedTwilioSignature("tok123", url, params) }, body: new URLSearchParams(params) });
  return { status: r.status, body: await r.text() };
};
const waitFor = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error("timed out"); };

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "cleaniqinterviews");
  const admin = await require("../../models/Admin").collection.insertOne({ username: "boss" });
  auth = { Authorization: `Bearer ${jwt.sign({ id: admin.insertedId.toString() }, process.env.JWT_SECRET)}` };
  applicant = await Applicant.create({ fullName: "Tola Example", email: "tola@example.org", phone: "07700900111" });
  const app = express();
  app.use(express.json({ limit: "5mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use("/api/interviews", routes);
  app.locals.interviewDeps = { check: async (jpeg) => (jpeg === "TWO" ? { people: 2, lookingAtScreen: true, concern: "More than one person visible" } : { people: 1, lookingAtScreen: true, concern: null }) };
  server = http.createServer(app);
  attachVoiceRelay(server);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  process.env.PUBLIC_API_URL = base;
});
test.after(async () => { server.close(); await mongoose.disconnect(); await mongod.stop(); });

test("admin sets questions and sends a link; nobody else can", async () => {
  assert.equal((await call("PUT", "/api/interviews/settings", { questions: ["x"] })).status, 401);
  assert.equal((await call("POST", `/api/interviews/applicant/${applicant._id}`, {}, auth)).status, 400, "no questions yet");
  const s = await call("PUT", "/api/interviews/settings", { questions: [" Tell me about your cleaning experience. ", "", "Why do you want to work with us?"], maxMinutes: 15, lookFor: "Reliability" }, auth);
  assert.deepEqual(s.data.questions, ["Tell me about your cleaning experience.", "Why do you want to work with us?"]);
  assert.equal(s.data.ready, false);
  const r = await call("POST", `/api/interviews/applicant/${applicant._id}`, {}, auth);
  assert.equal(r.data.sent, true);
  link = r.data.link.split("/interview/")[1];
  assert.ok(link.length > 20);
  const mail = emails.find((e) => e.to === "tola@example.org");
  assert.match(mail.html, /Start my interview/);
  assert.match(mail.html, /recorded/);
  assert.equal((await call("GET", `/api/interviews/applicant/${applicant._id}`)).status, 401);
  const list = await call("GET", `/api/interviews/applicant/${applicant._id}`, null, auth);
  assert.equal(list.data.length, 1);
  assert.equal(list.data[0].linkHash, undefined);
});

test("the applicant's page: agree first; needs the Twilio set-up; then a browser call token", async () => {
  const info = await call("GET", `/api/interviews/link/${link}`);
  assert.deepEqual([info.data.firstName, info.data.questions, info.data.minutes], ["Tola", 2, 15]);
  assert.equal(info.data.email, undefined);
  assert.equal((await call("GET", "/api/interviews/link/not-a-real-link-1234567890")).status, 404);
  assert.equal((await call("POST", `/api/interviews/link/${link}/start`, {})).status, 400);
  assert.equal((await call("POST", `/api/interviews/link/${link}/start`, { consent: true })).status, 503);
  Object.assign(process.env, { TWILIO_API_KEY_SID: "SKtest", TWILIO_API_KEY_SECRET: "secret", TWILIO_INTERVIEW_APP_SID: "APtest" });
  const r = await call("POST", `/api/interviews/link/${link}/start`, { consent: true });
  assert.equal(r.status, 200);
  const grant = jwt.decode(r.data.token).grants;
  assert.equal(grant.voice.outgoing.application_sid, "APtest");
  startToken = r.data.start;
  assert.ok((await Interview.findOne()).consentAt);
});

test("the call reaches the AI interviewer, which asks the questions and ends; notes and email follow", async () => {
  assert.equal((await twilioPost("/api/interviews/voice", { CallSid: "CA1", start: "wrong" })).body.includes("expired"), true);
  const v = await twilioPost("/api/interviews/voice", { CallSid: "CA1", start: startToken });
  assert.match(v.body, /<ConversationRelay url="ws:\/\/127\.0\.0\.1:\d+\/api\/voice\/relay" language="en-GB"/);
  assert.match(v.body, /AI interviewer for Cleaniq Services\. This interview is recorded/);
  const relayToken = v.body.match(/name="interview" value="([0-9a-f]+)"/)[1];
  assert.match((await twilioPost("/api/interviews/voice", { CallSid: "CA1", start: startToken })).body, /expired/, "start token is single use");

  const ws = new WebSocket(base.replace("http", "ws") + RELAY_PATH);
  const got = [];
  ws.on("message", (m) => got.push(JSON.parse(String(m))));
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "setup", callSid: "CA1", customParameters: { interview: relayToken } }));
  await waitFor(async () => (await Interview.findOne()).status === "in_progress");
  assert.deepEqual(recordings, ["CA1"]);

  let seenSystem = "";
  fakeAi = async ({ system, runTool }) => {
    if (/notes for a cleaning company's hiring team/.test(system)) return JSON.stringify({ overall: "Experienced and keen.", answers: [{ question: "Tell me about your cleaning experience.", notes: "Three years in homes." }], concerns: [] });
    seenSystem = system;
    return "Great. Tell me about your cleaning experience.";
  };
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: "Yes I'm ready", last: true }));
  await waitFor(() => got.some((m) => m.type === "text" && /cleaning experience/.test(m.token)));
  assert.match(seenSystem, /1\. Tell me about your cleaning experience\.\n2\. Why do you want to work with us\?/);
  assert.match(seenSystem, /Reliability/);
  assert.match(seenSystem, /honest that you are an AI interviewer/);

  // camera checks and leaving the page, while it's on
  assert.equal((await call("POST", `/api/interviews/link/${link}/frame`, { jpeg: "TWO" })).status, 200);
  assert.equal((await call("POST", `/api/interviews/link/${link}/frame`, { jpeg: "ONE" })).data.skipped, true, "one check per 20 seconds");
  assert.equal((await call("POST", `/api/interviews/link/${link}/event`, { type: "left_tab" })).status, 200);
  await waitFor(async () => (await Interview.findOne()).checks.length === 1);

  fakeAi = async ({ system, runTool }) => {
    if (/notes for a cleaning company's hiring team/.test(system)) return JSON.stringify({ overall: "Experienced and keen.", answers: [{ question: "Tell me about your cleaning experience.", notes: "Three years in homes." }], concerns: ["Check references"] });
    await runTool("end_interview", { reason: "finished" });
    return "Thank you, the team will be in touch. Goodbye.";
  };
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: "Three years cleaning homes", last: true }));
  await waitFor(() => got.some((m) => m.type === "end"), 10000); // after the goodbye is spoken
  const done = await waitFor(async () => { const iv = await Interview.findOne().select("+flaggedFrames"); return iv.summary?.overall ? iv : null; }, 10000);
  assert.equal(done.status, "finished");
  assert.equal(done.summary.answers[0].notes, "Three years in homes.");
  assert.ok(done.summary.concerns.includes("Left the interview page 1 time"));
  assert.equal(done.checks[0].concern, "More than one person visible");
  assert.equal(done.flaggedFrames.length, 1);
  assert.deepEqual(done.transcript.map((t) => t.role), ["ai", "applicant", "ai", "applicant", "ai"]);
  assert.ok(emails.some((e) => /AI interview finished: Tola Example/.test(e.subject)));
  ws.close();
  assert.equal((await call("POST", `/api/interviews/link/${link}/start`, { consent: true })).status, 400, "can't redo a finished interview");
});

test("the recording is saved from Twilio's message; the phone receptionist still uses the same path", async () => {
  assert.equal((await twilioPost("/api/interviews/recording", { CallSid: "CA1", RecordingSid: "RE1", RecordingDuration: "312" })).status, 204);
  assert.equal((await Interview.findOne()).recordingSid, "RE1");
  const unsigned = await fetch(`${base}/api/interviews/recording`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "CallSid=CA1&RecordingSid=RE2" });
  assert.equal(unsigned.status, 403);
  // A phone call setup with a made-up token is still turned away by the receptionist.
  const ws = new WebSocket(base.replace("http", "ws") + RELAY_PATH);
  await new Promise((r) => ws.on("open", r));
  const closed = new Promise((r) => ws.on("close", (code) => r(code)));
  ws.send(JSON.stringify({ type: "setup", callSid: "CA9", customParameters: { token: "made-up" } }));
  assert.equal(await closed, 1008);
});

test("a cut-off call: the applicant is emailed a link, carries on where they left off, and gets a thank-you email at the end", async () => {
  const sam = await Applicant.create({ fullName: "Sam Cutoff", email: "sam@example.org", phone: "07700900222" });
  const r = await call("POST", `/api/interviews/applicant/${sam._id}`, { email: false }, auth);
  const first = r.data.link.split("/interview/")[1];
  const id = r.data.interview._id;
  // One call part: connect, answer once, then the connection drops.
  const part = async (token, callSid, answer, ai, { drop = true, endFirst = false } = {}) => {
    const st = await call("POST", `/api/interviews/link/${token}/start`, { consent: true });
    assert.equal(st.status, 200);
    const v = await twilioPost("/api/interviews/voice", { CallSid: callSid, start: st.data.start });
    const relay = v.body.match(/name="interview" value="([0-9a-f]+)"/)[1];
    const ws = new WebSocket(base.replace("http", "ws") + RELAY_PATH);
    const got = [];
    ws.on("message", (m) => got.push(JSON.parse(String(m))));
    await new Promise((res) => ws.on("open", res));
    ws.send(JSON.stringify({ type: "setup", callSid, customParameters: { interview: relay } }));
    await waitFor(async () => (await Interview.findById(id)).callSid === callSid);
    fakeAi = ai;
    ws.send(JSON.stringify({ type: "prompt", voicePrompt: answer, last: true }));
    await waitFor(() => got.some((m) => m.type === "text" || m.type === "end"));
    if (endFirst) assert.equal((await call("POST", `/api/interviews/link/${token}/event`, { type: "ended" })).status, 200);
    if (drop) ws.close();
    return { v, got, ws };
  };
  const notes = (system) => /notes for a cleaning company's hiring team/.test(system);
  const summary = JSON.stringify({ overall: "Keen.", answers: [], concerns: [] });

  const one = await part(first, "CA20", "Yes I'm ready", async ({ system }) => (notes(system) ? summary : "Tell me about your cleaning experience."));
  assert.match(one.v.body, /This interview is recorded/);
  const cut = await waitFor(async () => { const iv = await Interview.findById(id); return iv.status === "interrupted" ? iv : null; });
  assert.equal(cut.endReason, "applicant left the call");
  const mail = await waitFor(() => emails.find((e) => e.to === "sam@example.org" && /cut off/.test(e.subject)));
  assert.match(mail.html, /Carry on with my interview/);
  assert.ok(emails.some((e) => /AI interview cut off: Sam Cutoff/.test(e.subject)), "admin told it was cut off");
  const fresh = mail.html.match(/\/interview\/([A-Za-z0-9_-]+)/)[1];
  assert.notEqual(fresh, first);
  for (const t of [first, fresh]) assert.equal((await call("GET", `/api/interviews/link/${t}`)).data.resumable, true, "old and new links both work");

  // Part two: welcomed back, the AI sees the earlier answers; it finishes properly.
  let seen = null;
  const two = await part(fresh, "CA21", "Yes, carry on", async ({ system, history, runTool }) => {
    if (notes(system)) return summary;
    seen = { system, history };
    await runTool("end_interview", { reason: "finished" });
    return "Thank you. Goodbye.";
  }, { drop: false });
  assert.match(two.v.body, /Welcome back Sam\. We got cut off/);
  assert.match(seen.system, /cut off and the applicant has just rejoined/);
  assert.ok(seen.history.some((h) => h.text === "Yes I'm ready"), "earlier answers kept");
  const done = await waitFor(async () => { const iv = await Interview.findById(id); return iv.status === "finished" ? iv : null; }, 10000);
  assert.equal(done.endReason, "finished");
  assert.equal(done.resumes, 1);
  two.ws.close();
  assert.ok(await waitFor(() => emails.find((e) => e.to === "sam@example.org" && /Thank you for your interview/.test(e.subject))));
  assert.equal((await call("POST", `/api/interviews/link/${fresh}/start`, { consent: true })).status, 400, "finished: can't start again");

  // Two recordings (one per part) are both kept.
  await twilioPost("/api/interviews/recording", { CallSid: "CA20", RecordingSid: "RE20", RecordingDuration: "60" });
  await twilioPost("/api/interviews/recording", { CallSid: "CA21", RecordingSid: "RE21", RecordingDuration: "120" });
  await twilioPost("/api/interviews/recording", { CallSid: "CA21", RecordingSid: "RE21", RecordingDuration: "120" }); // Twilio retry
  const rec = await Interview.findById(id);
  assert.deepEqual(rec.recordings.map((x) => x.sid), ["RE20", "RE21"]);
  assert.equal(rec.recordingSeconds, 180);
});

test("pressing End interview really ends it (no carry-on link), and they get the thank-you email", async () => {
  const kim = await Applicant.create({ fullName: "Kim Ender", email: "kim@example.org" });
  const r = await call("POST", `/api/interviews/applicant/${kim._id}`, { email: false }, auth);
  const token = r.data.link.split("/interview/")[1];
  const st = await call("POST", `/api/interviews/link/${token}/start`, { consent: true });
  const v = await twilioPost("/api/interviews/voice", { CallSid: "CA30", start: st.data.start });
  const relay = v.body.match(/name="interview" value="([0-9a-f]+)"/)[1];
  const ws = new WebSocket(base.replace("http", "ws") + RELAY_PATH);
  await new Promise((res) => ws.on("open", res));
  ws.send(JSON.stringify({ type: "setup", callSid: "CA30", customParameters: { interview: relay } }));
  await waitFor(async () => (await Interview.findById(r.data.interview._id)).status === "in_progress");
  fakeAi = async () => JSON.stringify({ overall: "Short.", answers: [], concerns: [] });
  assert.equal((await call("POST", `/api/interviews/link/${token}/event`, { type: "ended" })).status, 200);
  ws.close();
  const iv = await waitFor(async () => { const x = await Interview.findById(r.data.interview._id); return x.status === "finished" ? x : null; });
  assert.equal(iv.endReason, "applicant ended");
  assert.ok(await waitFor(() => emails.find((e) => e.to === "kim@example.org" && /Thank you for your interview/.test(e.subject))));
  assert.ok(!emails.some((e) => e.to === "kim@example.org" && /cut off/.test(e.subject)));
});

test("if the AI ends without saying goodbye, the interviewer still thanks them and says goodbye before hanging up", async () => {
  const lee = await Applicant.create({ fullName: "Lee Quiet", email: "lee@example.org" });
  const r = await call("POST", `/api/interviews/applicant/${lee._id}`, { email: false }, auth);
  const token = r.data.link.split("/interview/")[1];
  const st = await call("POST", `/api/interviews/link/${token}/start`, { consent: true });
  const v = await twilioPost("/api/interviews/voice", { CallSid: "CA40", start: st.data.start });
  const relay = v.body.match(/name="interview" value="([0-9a-f]+)"/)[1];
  const ws = new WebSocket(base.replace("http", "ws") + RELAY_PATH);
  const got = [];
  ws.on("message", (m) => got.push({ at: Date.now(), ...JSON.parse(String(m)) }));
  await new Promise((res) => ws.on("open", res));
  ws.send(JSON.stringify({ type: "setup", callSid: "CA40", customParameters: { interview: relay } }));
  await waitFor(async () => (await Interview.findById(r.data.interview._id)).status === "in_progress");
  fakeAi = async ({ system, runTool }) => {
    if (/notes for a cleaning company's hiring team/.test(system)) return JSON.stringify({ overall: "Ok.", answers: [], concerns: [] });
    await runTool("end_interview", { reason: "finished" });
    return null; // the AI called the tool but said nothing
  };
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: "That's my last answer", last: true }));
  const end = await waitFor(() => got.find((m) => m.type === "end"), 25000);
  const bye = got.find((m) => m.type === "text");
  assert.match(bye.token, /Thank you very much, Lee\..*Goodbye\./);
  assert.ok(end.at - bye.at >= 5000, "waits for the goodbye to be spoken before hanging up");
  const iv = await Interview.findById(r.data.interview._id);
  assert.match(iv.transcript.at(-1).text, /Goodbye/);
  ws.close();
});
