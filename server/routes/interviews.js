// AI job interviews. Admin picks an applicant → they get a private link (7 days) → in their
// browser they agree, turn on camera and microphone, and talk to the AI interviewer. The call is
// recorded by Twilio; admin listens, reads the transcript and the AI's notes. Admin decides.
//
// Needs in server/.env (Twilio console → API keys, and a TwiML App whose Voice URL is
// https://<API domain>/api/interviews/voice):
//   TWILIO_API_KEY_SID=SK...   TWILIO_API_KEY_SECRET=...   TWILIO_INTERVIEW_APP_SID=AP...
const express = require("express");
const crypto = require("crypto");
const twilio = require("twilio");
const router = express.Router();
const adminAuth = require("../middleware/adminAuth");
const Interview = require("../models/Interview");
const InterviewSettings = require("../models/InterviewSettings");
const Applicant = require("../models/Applicant");
const { getTwilioCredentials } = require("../utils/whatsapp");
const { checkFrame } = require("../utils/interviewBrain");
const { issueRelayToken, greeting, welcomeBack } = require("../utils/interviewVoice");

const LINK_DAYS = 7;
const START_TTL_MS = 10 * 60 * 1000;
const FRAME_EVERY_MS = 20 * 1000; // at most one camera check this often
const SITE = () => (process.env.FRONTEND_URL || "https://www.cleaniqservices.com").replace(/\/+$/, "");
const publicBase = (req) => (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
const hash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const twiml = (res, body) => res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`);
const env = (k) => String(process.env[k] || "").trim().replace(/^["']|["']$/g, "");
const ready = () => !!(env("TWILIO_API_KEY_SID") && env("TWILIO_API_KEY_SECRET") && env("TWILIO_INTERVIEW_APP_SID"));

// Admin check of the Twilio set-up, in plain words (cached for a minute).
let lastCheck = null;
async function checkSetup() {
  if (lastCheck && Date.now() - lastCheck.at < 60000) return lastCheck.result;
  const problems = [];
  const keySid = env("TWILIO_API_KEY_SID"), secret = env("TWILIO_API_KEY_SECRET"), appSid = env("TWILIO_INTERVIEW_APP_SID");
  const { sid } = await getTwilioCredentials();
  if (!keySid || !secret || !appSid) problems.push("One of TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET or TWILIO_INTERVIEW_APP_SID is missing from server/.env.");
  if (keySid && !/^SK[0-9a-f]{32}$/i.test(keySid)) problems.push("TWILIO_API_KEY_SID should start with SK and be 34 characters. Check you copied the key's SID, not its name.");
  if (appSid && !/^AP[0-9a-f]{32}$/i.test(appSid)) problems.push("TWILIO_INTERVIEW_APP_SID should start with AP and be 34 characters (the TwiML App's SID).");
  if (!sid) problems.push("The Twilio Account SID isn't set.");
  if (!problems.length) {
    try {
      const client = twilio(keySid, secret, { accountSid: sid });
      await client.api.v2010.accounts(sid).fetch();
      try {
        const app = await client.applications(appSid).fetch();
        if (!/\/api\/interviews\/voice$/.test(app.voiceUrl || "")) problems.push(`The TwiML App's Voice Request URL is "${app.voiceUrl || "empty"}". Set it to https://api.cleaniqservices.com/api/interviews/voice (HTTP POST).`);
      } catch { problems.push("The TwiML App SID wasn't found in this Twilio account. Copy the SID (AP...) of the app you made under Voice → TwiML apps."); }
    } catch (e) {
      problems.push(`Twilio didn't accept the API key (${e.status || e.code || "error"}). Either the secret is wrong, or the key was made in a different Twilio account or region than ${sid.slice(0, 6)}…. Make a new Standard key in this account (region United States), and paste its SID and secret again.`);
    }
  }
  const result = { ok: problems.length === 0, problems };
  lastCheck = { at: Date.now(), result };
  return result;
}

async function verifyTwilio(req, res) {
  const { token } = await getTwilioCredentials();
  const url = publicBase(req) + req.originalUrl;
  if (!token || !twilio.validateRequest(token, req.get("X-Twilio-Signature") || "", url, req.body || {})) {
    console.warn(`[interview] Twilio webhook rejected: ${token ? "bad signature" : "no Twilio auth token"} (url used: ${url}). Check the TwiML App's Voice URL matches exactly.`);
    res.status(403).send("Invalid signature");
    return false;
  }
  return true;
}

async function byLink(token) {
  if (!token || String(token).length < 20) return null;
  const h = hash(token);
  return Interview.findOne({ $or: [{ linkHash: h }, { extraLinkHashes: h }], expires: { $gt: new Date() }, status: { $ne: "cancelled" } }).populate("applicant", "fullName email phone");
}

// One-time "start" secrets: made when the applicant presses Start, used by the TwiML webhook.
const startTokens = new Map(); // token -> { interviewId, expires }
const issueStart = (id) => {
  const now = Date.now();
  for (const [t, v] of startTokens) if (v.expires < now) startTokens.delete(t);
  const t = crypto.randomBytes(24).toString("hex");
  startTokens.set(t, { interviewId: String(id), expires: now + START_TTL_MS });
  return t;
};

/** Record the whole call (both sides). Called once the AI session is connected. */
async function startRecording(callSid, interviewId) {
  const { sid, token } = await getTwilioCredentials();
  if (!sid || !token || !callSid) return;
  const base = (process.env.PUBLIC_API_URL || "https://api.cleaniqservices.com").replace(/\/+$/, "");
  await twilio(sid, token).calls(callSid).recordings.create({ recordingChannels: "dual", recordingStatusCallback: `${base}/api/interviews/recording`, recordingStatusCallbackEvent: ["completed"] });
  console.log(`[interview] recording started for ${interviewId}`);
}

// ── Admin ────────────────────────────────────────────────────────────────────────────
router.get("/settings", adminAuth, async (req, res) => {
  const s = await InterviewSettings.get();
  const setup = ready() ? await checkSetup().catch((e) => ({ ok: false, problems: [e.message] })) : null;
  res.json({ questions: s.questions, lookFor: s.lookFor, maxMinutes: s.maxMinutes, ready: ready(), setup });
});
router.put("/settings", adminAuth, async (req, res) => {
  const s = await InterviewSettings.get();
  if (Array.isArray(req.body.questions)) s.questions = req.body.questions.map((q) => String(q || "").trim().slice(0, 500)).filter(Boolean).slice(0, 30);
  if (typeof req.body.lookFor === "string") s.lookFor = req.body.lookFor.trim().slice(0, 2000);
  if (req.body.maxMinutes !== undefined) s.maxMinutes = Math.min(15, Math.max(5, Number(req.body.maxMinutes) || 15));
  await s.save();
  res.json({ questions: s.questions, lookFor: s.lookFor, maxMinutes: s.maxMinutes, ready: ready() });
});

// Send (or just make) an interview link for an applicant. Body: { email: false } to only get the link.
router.post("/applicant/:id", adminAuth, async (req, res) => {
  try {
    const a = await Applicant.findById(req.params.id);
    if (!a) return res.status(404).json({ message: "Applicant not found" });
    const s = await InterviewSettings.get();
    if (!s.questions.length) return res.status(400).json({ message: "Add your interview questions first (Applicants → Interview questions)." });
    const token = crypto.randomBytes(24).toString("base64url");
    const iv = await Interview.create({ applicant: a._id, linkHash: hash(token), expires: new Date(Date.now() + LINK_DAYS * 864e5), questions: s.questions, sentBy: req.admin?.username || "" });
    const link = `${SITE()}/interview/${token}`;
    let sent = false;
    if (req.body?.email !== false) {
      const { sendEmail } = require("../utils/emailService");
      const t = require("../utils/cleaniqEmailTemplates");
      sent = !!(await sendEmail({ to: a.email, subject: "Your interview with Cleaniq Services", html: t.applicantInterviewLink({ name: a.fullName, link, days: LINK_DAYS, minutes: s.maxMinutes }) }));
      if (sent) await Interview.updateOne({ _id: iv._id }, { $set: { emailedAt: new Date() } });
    }
    res.json({ sent, link, interview: { _id: iv._id, status: iv.status, expires: iv.expires } });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

router.get("/applicant/:id", adminAuth, async (req, res) => {
  const list = await Interview.find({ applicant: req.params.id }).sort({ createdAt: -1 }).lean();
  res.json(list);
});

router.get("/:id/flagged", adminAuth, async (req, res) => {
  const iv = await Interview.findById(req.params.id).select("+flaggedFrames").lean();
  res.json(iv?.flaggedFrames || []);
});

router.post("/:id/cancel", adminAuth, async (req, res) => {
  const r = await Interview.updateOne({ _id: req.params.id, status: "sent" }, { $set: { status: "cancelled" } });
  res.json({ cancelled: r.modifiedCount === 1 });
});

// The recording, played in admin (Twilio needs our login, so it's passed through here).
router.get("/:id/recording", adminAuth, async (req, res) => {
  try {
    const iv = await Interview.findById(req.params.id).lean();
    const part = Number.isInteger(Number(req.query.part)) ? iv?.recordings?.[Number(req.query.part)] : null;
    const recSid = part?.sid || iv?.recordingSid;
    if (!recSid) return res.status(404).json({ message: "No recording yet" });
    const { sid, token } = await getTwilioCredentials();
    const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Recordings/${recSid}.mp3`, { headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` } });
    if (!r.ok) return res.status(502).json({ message: "Couldn't get the recording from Twilio" });
    res.setHeader("Content-Type", "audio/mpeg");
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// ── The applicant's page (/interview/:token on the website) ─────────────────────────
router.get("/link/:token", async (req, res) => {
  const iv = await byLink(req.params.token);
  if (!iv) return res.status(404).json({ message: "This interview link has expired or isn't valid. Please contact us at info@cleaniqservices.com." });
  const s = await InterviewSettings.get();
  res.json({ firstName: String(iv.applicant?.fullName || "").split(" ")[0], status: iv.status, resumable: iv.status === "interrupted", questions: iv.questions.length, minutes: s.maxMinutes, expires: iv.expires, ready: ready() });
});

// They agreed and pressed Start: a browser phone token for this one interview.
router.post("/link/:token/start", async (req, res) => {
  try {
    const iv = await byLink(req.params.token);
    if (!iv) return res.status(404).json({ message: "This interview link has expired or isn't valid." });
    if (iv.status === "finished") return res.status(400).json({ message: "This interview is already finished. Thank you!" });
    if (!req.body?.consent) return res.status(400).json({ message: "Please agree to the interview being recorded first." });
    if (!ready()) return res.status(503).json({ message: "Interviews aren't switched on yet. Please try again later." });
    if (!iv.consentAt) await Interview.updateOne({ _id: iv._id }, { $set: { consentAt: new Date() } });
    const { sid } = await getTwilioCredentials();
    const { AccessToken } = twilio.jwt;
    const at = new AccessToken(sid, env("TWILIO_API_KEY_SID"), env("TWILIO_API_KEY_SECRET"), { identity: `interview-${iv._id}`, ttl: 3600 });
    at.addGrant(new AccessToken.VoiceGrant({ outgoingApplicationSid: env("TWILIO_INTERVIEW_APP_SID"), incomingAllow: false }));
    console.log(`[interview] ${iv._id} starting in the browser`);
    res.json({ token: at.toJwt(), start: issueStart(iv._id) });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

// A camera still (small JPEG, base64). Checked by the AI; only kept if something looks wrong.
const lastFrame = new Map();
router.post("/link/:token/frame", async (req, res) => {
  try {
    const iv = await byLink(req.params.token);
    if (!iv || iv.status !== "in_progress") return res.status(409).json({ message: "Not in an interview" });
    const jpeg = String(req.body?.jpeg || "").replace(/^data:image\/jpeg;base64,/, "");
    if (!jpeg || jpeg.length > 400000) return res.status(400).json({ message: "Bad picture" });
    const key = String(iv._id);
    if (Date.now() - (lastFrame.get(key) || 0) < FRAME_EVERY_MS) return res.json({ skipped: true });
    lastFrame.set(key, Date.now());
    res.json({ ok: true });
    const r = await checkFrame(jpeg, req.app.locals.interviewDeps || {});
    if (!r) return;
    const update = { $push: { checks: { at: new Date(), ...r } } };
    if (r.concern) update.$push.flaggedFrames = { $each: [{ at: new Date(), jpeg, concern: r.concern }], $slice: -10 };
    await Interview.updateOne({ _id: iv._id }, update);
  } catch (err) { if (!res.headersSent) res.status(500).json({ message: err.message }); }
});

// Things the page notices: left the interview tab, camera turned off.
router.post("/link/:token/event", async (req, res) => {
  const iv = await byLink(req.params.token);
  if (!iv || iv.status !== "in_progress") return res.status(409).json({ message: "Not in an interview" });
  const type = ["left_tab", "camera_off", "ended"].includes(req.body?.type) ? req.body.type : null;
  if (!type) return res.status(400).json({ message: "Unknown event" });
  if (type === "ended") { await Interview.updateOne({ _id: iv._id }, { $set: { applicantEnded: true } }); return res.json({ ok: true }); }
  await Interview.updateOne({ _id: iv._id }, { $push: { events: { $each: [{ at: new Date(), type, detail: String(req.body?.detail || "").slice(0, 200) }], $slice: -200 } } });
  res.json({ ok: true });
});

// ── Twilio ───────────────────────────────────────────────────────────────────────────
// The TwiML App's Voice URL: the browser call is connected to the AI interviewer.
router.post("/voice", async (req, res) => {
  try {
    if (!(await verifyTwilio(req, res))) return;
    const start = startTokens.get(req.body.start);
    console.log(`[interview] Twilio connected the browser call ${req.body.CallSid}`);
    if (!start || start.expires < Date.now()) return twiml(res, '<Say language="en-GB">Sorry, this interview link has expired. Please open your interview link again.</Say><Hangup/>');
    startTokens.delete(req.body.start);
    const iv = await Interview.findById(start.interviewId).populate("applicant", "fullName");
    if (!iv || iv.status === "finished") return twiml(res, '<Say language="en-GB">This interview has already finished. Thank you.</Say><Hangup/>');
    const base = publicBase(req);
    const relayUrl = `${base.replace(/^http/, "ws")}${require("../utils/voice").RELAY_PATH}`;
    const voice = process.env.TWILIO_INTERVIEW_VOICE || process.env.TWILIO_TTS_VOICE || "en-GB-Neural2-B";
    twiml(res,
      `<Connect action="${xml(`${base}/api/interviews/after`)}">` +
      `<ConversationRelay url="${xml(relayUrl)}" language="en-GB" ttsProvider="${xml(process.env.TWILIO_TTS_PROVIDER || "Google")}" voice="${xml(voice)}" welcomeGreeting="${xml(iv.status === "interrupted" ? welcomeBack(iv.applicant) : greeting(iv.applicant))}">` +
      `<Parameter name="interview" value="${issueRelayToken(iv._id, req.body.CallSid)}"/>` +
      `</ConversationRelay></Connect>`);
  } catch (err) {
    console.error("[interview] voice webhook failed:", err);
    twiml(res, '<Say language="en-GB">Sorry, something went wrong. Please try again in a few minutes.</Say><Hangup/>');
  }
});

router.post("/after", async (req, res) => {
  if (!(await verifyTwilio(req, res))) return;
  twiml(res, '<Hangup/>');
});

router.post("/recording", async (req, res) => {
  if (!(await verifyTwilio(req, res))) return;
  if (req.body.RecordingSid && req.body.CallSid) {
    const seconds = Number(req.body.RecordingDuration) || 0;
    const iv = await Interview.findOne({ $or: [{ callSid: req.body.CallSid }, { callSids: req.body.CallSid }], "recordings.sid": { $ne: req.body.RecordingSid } }).lean();
    if (iv) {
      // One recording per part (a cut-off call that was carried on has two or more).
      const total = (iv.recordings || []).reduce((n, x) => n + (x.seconds || 0), 0) + seconds;
      await Interview.updateOne({ _id: iv._id }, { $set: { recordingSid: req.body.RecordingSid, recordingSeconds: total }, $push: { recordings: { sid: req.body.RecordingSid, seconds, callSid: req.body.CallSid } } });
    }
  }
  res.sendStatus(204);
});

module.exports = router;
module.exports.startRecording = startRecording;
