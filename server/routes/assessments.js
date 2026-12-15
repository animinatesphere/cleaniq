// CBT assessments for job applicants (instead of the AI interview, which cost too much per call).
// Admin writes multiple-choice questions and a pass mark → sends an applicant a private link (7 days)
// → they do the timed test in their browser → it's scored here, straight away. Those who pass get an
// email inviting them to a face-to-face interview; admin sees every score on the applicant.
const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const adminAuth = require("../middleware/adminAuth");
const Assessment = require("../models/Assessment");
const AssessmentSettings = require("../models/AssessmentSettings");
const Applicant = require("../models/Applicant");

const LINK_DAYS = 7;
const GRACE_MS = 60 * 1000; // a little slack for slow connections when the time runs out
const SITE = () => (process.env.FRONTEND_URL || "https://www.cleaniqservices.com").replace(/\/+$/, "");
const hash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const firstName = (n) => String(n || "").trim().split(/\s+/)[0] || "there";
const deadlineOf = (a) => (a.startedAt ? new Date(a.startedAt.getTime() + a.minutes * 60000) : null);
const shuffled = (list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};

/** Cleans the admin's questions; returns { questions } or { error } naming the question to fix. */
function cleanQuestions(raw) {
  if (!Array.isArray(raw)) return { error: "Questions are missing." };
  const questions = [];
  for (let i = 0; i < raw.length && questions.length < 100; i++) {
    const q = String(raw[i]?.q || "").trim().slice(0, 600);
    const options = (Array.isArray(raw[i]?.options) ? raw[i].options : []).map((o) => String(o || "").trim().slice(0, 300));
    const answer = Number(raw[i]?.answer);
    if (!q && options.every((o) => !o)) continue; // an empty row, just skip it
    const n = i + 1;
    if (!q) return { error: `Question ${n} has no question text.` };
    const filled = options.filter(Boolean);
    if (filled.length < 2) return { error: `Question ${n} needs at least 2 answers to choose from.` };
    if (filled.length > 6) return { error: `Question ${n} can have up to 6 answers.` };
    if (!Number.isInteger(answer) || !options[answer]) return { error: `Question ${n}: tick the right answer.` };
    // Drop blank options but keep the right answer pointing at the same text.
    questions.push({ q, options: filled, answer: filled.indexOf(options[answer]) });
  }
  return { questions };
}

const settingsOut = (s) => ({ questions: s.questions, passMark: s.passMark, minutes: s.minutes, shuffle: s.shuffle, nextSteps: s.nextSteps, emailFailed: s.emailFailed });

/** Scores a test once (safe to call twice: only the first call marks it and sends the email). */
async function finish(id, { timedOut = false } = {}) {
  const a = await Assessment.findById(id);
  if (!a || a.status !== "in_progress") return a;
  const score = a.questions.reduce((n, q, i) => n + (a.answers[i] === q.answer ? 1 : 0), 0);
  const percent = a.questions.length ? Math.round((score / a.questions.length) * 100) : 0;
  const passed = percent >= a.passMark;
  const done = await Assessment.findOneAndUpdate(
    { _id: a._id, status: "in_progress" },
    { $set: { status: "finished", finishedAt: new Date(), timedOut, score, percent, passed } },
    { new: true },
  );
  if (!done) return Assessment.findById(id); // someone else finished it a moment ago
  try {
    const ap = await Applicant.findById(done.applicant);
    if (ap && passed && ["Applied", "Pending"].includes(ap.status || "Applied")) {
      await Applicant.updateOne({ _id: ap._id }, { $set: { status: "Interviewing" } });
    }
    const s = await AssessmentSettings.get();
    if (ap?.email && (passed || s.emailFailed)) {
      const { sendEmail } = require("../utils/emailService");
      const t = require("../utils/cleaniqEmailTemplates");
      const sent = passed
        ? await sendEmail({ to: ap.email, subject: "Well done, you passed your Cleaniq assessment", html: t.applicantAssessmentPassed({ name: ap.fullName, nextSteps: s.nextSteps }) })
        : await sendEmail({ to: ap.email, subject: "Your Cleaniq Services assessment", html: t.applicantAssessmentNotPassed({ name: ap.fullName }) });
      if (sent) await Assessment.updateOne({ _id: done._id }, { $set: { resultEmailedAt: new Date() } });
    }
    // Tell the office someone passed, so the face-to-face interview can be arranged.
    if (ap && passed && process.env.EMAIL_USER) {
      const { sendEmail } = require("../utils/emailService");
      const t = require("../utils/cleaniqEmailTemplates");
      await sendEmail({
        to: process.env.EMAIL_USER,
        subject: `${ap.fullName} passed the assessment: arrange their interview`,
        html: t.adminAssessmentPassedAlert({ applicant: ap, percent, score, total: done.questions.length, timedOut }),
      }).catch(() => {});
    }
  } catch (e) { console.warn("[assessment] after-test step failed:", e.message); }
  return Assessment.findById(id);
}

async function byLink(token) {
  if (!token || String(token).length < 20) return null;
  let a = await Assessment.findOne({ linkHash: hash(token), status: { $ne: "cancelled" } }).populate("applicant", "fullName");
  if (!a) return null;
  // Time ran out while they were away: mark what they saved.
  if (a.status === "in_progress" && Date.now() > deadlineOf(a).getTime() + GRACE_MS) {
    await finish(a._id, { timedOut: true });
    a = await Assessment.findById(a._id).populate("applicant", "fullName");
  }
  if (a.status === "sent" && a.expires < new Date()) return null;
  return a;
}

// What the applicant's browser sees: never the right answers or the score.
function publicView(a) {
  const out = {
    firstName: firstName(a.applicant?.fullName),
    status: a.status,
    minutes: a.minutes,
    count: a.questions.length,
    expires: a.expires,
  };
  if (a.status === "in_progress") {
    out.deadline = deadlineOf(a);
    out.now = new Date();
    out.questions = a.questions.map((q) => ({ q: q.q, options: q.options }));
    out.answers = a.questions.map((_, i) => (Number.isInteger(a.answers[i]) ? a.answers[i] : -1));
  }
  if (a.status === "finished") out.passed = !!a.passed;
  return out;
}

// ── Admin ────────────────────────────────────────────────────────────────────────────
router.get("/settings", adminAuth, async (req, res) => {
  res.json(settingsOut(await AssessmentSettings.get()));
});

router.put("/settings", adminAuth, async (req, res) => {
  const s = await AssessmentSettings.get();
  if (req.body.questions !== undefined) {
    const { questions, error } = cleanQuestions(req.body.questions);
    if (error) return res.status(400).json({ message: error });
    s.questions = questions;
  }
  if (req.body.passMark !== undefined) s.passMark = Math.min(100, Math.max(1, Math.round(Number(req.body.passMark) || 70)));
  if (req.body.minutes !== undefined) s.minutes = Math.min(120, Math.max(5, Math.round(Number(req.body.minutes) || 20)));
  if (typeof req.body.shuffle === "boolean") s.shuffle = req.body.shuffle;
  if (typeof req.body.emailFailed === "boolean") s.emailFailed = req.body.emailFailed;
  if (typeof req.body.nextSteps === "string") s.nextSteps = req.body.nextSteps.trim().slice(0, 1500);
  await s.save();
  res.json(settingsOut(s));
});

// Send (or just make) a test link. Body: { email: false } to only get the link.
router.post("/applicant/:id", adminAuth, async (req, res) => {
  try {
    const ap = await Applicant.findById(req.params.id);
    if (!ap) return res.status(404).json({ message: "Applicant not found" });
    const s = await AssessmentSettings.get();
    if (!s.questions.length) return res.status(400).json({ message: "Add your assessment questions first (Applicants → Assessment)." });
    const token = crypto.randomBytes(24).toString("base64url");
    const a = await Assessment.create({
      applicant: ap._id, linkHash: hash(token), expires: new Date(Date.now() + LINK_DAYS * 864e5),
      minutes: s.minutes, passMark: s.passMark, sentBy: req.admin?.username || "",
      questions: s.shuffle ? shuffled(s.questions) : s.questions,
    });
    const link = `${SITE()}/assessment/${token}`;
    let sent = false;
    if (req.body?.email !== false) {
      const { sendEmail } = require("../utils/emailService");
      const t = require("../utils/cleaniqEmailTemplates");
      sent = !!(await sendEmail({ to: ap.email, subject: "Your Cleaniq Services assessment", html: t.applicantAssessmentLink({ name: ap.fullName, link, days: LINK_DAYS, minutes: s.minutes, count: s.questions.length }) }));
      if (sent) await Assessment.updateOne({ _id: a._id }, { $set: { emailedAt: new Date() } });
    }
    res.json({ sent, link, assessment: { _id: a._id, status: a.status, expires: a.expires } });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

router.get("/applicant/:id", adminAuth, async (req, res) => {
  const list = await Assessment.find({ applicant: req.params.id }).sort({ createdAt: -1 });
  // A test whose time ran out shows its score without waiting for the applicant to come back.
  for (const a of list) if (a.status === "in_progress" && Date.now() > deadlineOf(a).getTime() + GRACE_MS) await finish(a._id, { timedOut: true });
  res.json(await Assessment.find({ applicant: req.params.id }).sort({ createdAt: -1 }).lean());
});

router.post("/:id/cancel", adminAuth, async (req, res) => {
  const a = await Assessment.findOneAndUpdate({ _id: req.params.id, status: { $in: ["sent", "in_progress"] } }, { $set: { status: "cancelled" } }, { new: true });
  if (!a) return res.status(404).json({ message: "That test can't be cancelled (it's finished or already cancelled)." });
  res.json({ ok: true });
});

// ── Applicant (private link) ─────────────────────────────────────────────────────────
router.get("/link/:token", async (req, res) => {
  const a = await byLink(req.params.token);
  if (!a) return res.status(404).json({ message: "This link isn't valid or has expired. Please contact us for a new one." });
  res.json(publicView(a));
});

router.post("/link/:token/start", async (req, res) => {
  const a = await byLink(req.params.token);
  if (!a) return res.status(404).json({ message: "This link isn't valid or has expired. Please contact us for a new one." });
  if (a.status === "sent") {
    await Assessment.updateOne({ _id: a._id, status: "sent" }, { $set: { status: "in_progress", startedAt: new Date(), answers: a.questions.map(() => -1) } });
  }
  res.json(publicView(await Assessment.findById(a._id).populate("applicant", "fullName")));
});

// Saves one answer as they go, so nothing is lost if the page closes.
router.post("/link/:token/answer", async (req, res) => {
  const a = await byLink(req.params.token);
  if (!a || a.status !== "in_progress") return res.status(409).json({ message: "This test has finished.", status: a?.status });
  const i = Number(req.body?.i), choice = Number(req.body?.choice);
  if (!Number.isInteger(i) || i < 0 || i >= a.questions.length) return res.status(400).json({ message: "Unknown question." });
  if (!Number.isInteger(choice) || choice < -1 || choice >= a.questions[i].options.length) return res.status(400).json({ message: "Unknown answer." });
  await Assessment.updateOne({ _id: a._id, status: "in_progress" }, { $set: { [`answers.${i}`]: choice } });
  res.json({ ok: true });
});

router.post("/link/:token/event", async (req, res) => {
  const a = await byLink(req.params.token);
  if (a && a.status === "in_progress" && req.body?.type === "left_tab" && (a.events || []).length < 200) {
    await Assessment.updateOne({ _id: a._id }, { $push: { events: { at: new Date(), type: "left_tab" } } });
  }
  res.json({ ok: true });
});

router.post("/link/:token/submit", async (req, res) => {
  const a = await byLink(req.params.token);
  if (!a) return res.status(404).json({ message: "This link isn't valid or has expired." });
  if (a.status === "in_progress") {
    // Take the final answers they send too (in case the last save didn't reach us).
    if (Array.isArray(req.body?.answers)) {
      const answers = a.questions.map((q, i) => {
        const c = Number(req.body.answers[i]);
        return Number.isInteger(c) && c >= -1 && c < q.options.length ? c : (Number.isInteger(a.answers[i]) ? a.answers[i] : -1);
      });
      await Assessment.updateOne({ _id: a._id, status: "in_progress" }, { $set: { answers } });
    }
    await finish(a._id, { timedOut: Date.now() > deadlineOf(a).getTime() + GRACE_MS });
  }
  res.json(publicView(await Assessment.findById(a._id).populate("applicant", "fullName")));
});

// Tests left open (the applicant closed the page or ran out of time without pressing Finish) are
// marked every few minutes, so the result email still goes out.
async function finishOverdue() {
  const open = await Assessment.find({ status: "in_progress" }).select("_id startedAt minutes").lean();
  let n = 0;
  for (const a of open) {
    if (a.startedAt && Date.now() > deadlineOf(a).getTime() + GRACE_MS) { await finish(a._id, { timedOut: true }); n++; }
  }
  return n;
}
function startAssessmentSweeper() {
  const run = () => finishOverdue().catch((e) => console.warn("[assessment] sweep:", e.message));
  setTimeout(run, 30 * 1000);
  setInterval(run, 5 * 60 * 1000);
}

// POST /assessments/:id/resend-result — admin: send the result email again (e.g. it went to spam).
router.post("/:id/resend-result", adminAuth, async (req, res) => {
  try {
    const a = await Assessment.findById(req.params.id);
    if (!a || a.status !== "finished") return res.status(400).json({ message: "This test isn't finished yet." });
    const ap = await Applicant.findById(a.applicant);
    if (!ap?.email) return res.status(400).json({ message: "This applicant has no email address." });
    const s = await AssessmentSettings.get();
    const { sendEmail } = require("../utils/emailService");
    const t = require("../utils/cleaniqEmailTemplates");
    const sent = a.passed
      ? await sendEmail({ to: ap.email, subject: "Well done, you passed your Cleaniq assessment", html: t.applicantAssessmentPassed({ name: ap.fullName, nextSteps: s.nextSteps }) })
      : await sendEmail({ to: ap.email, subject: "Your Cleaniq Services assessment", html: t.applicantAssessmentNotPassed({ name: ap.fullName }) });
    if (!sent) return res.status(502).json({ message: "The email didn't send. Please try again." });
    await Assessment.updateOne({ _id: a._id }, { $set: { resultEmailedAt: new Date() } });
    res.json({ message: `Email sent to ${ap.email}`, resultEmailedAt: new Date() });
  } catch (err) { res.status(500).json({ message: err.message }); }
});

module.exports = router;
module.exports.finish = finish;
module.exports.finishOverdue = finishOverdue;
module.exports.startAssessmentSweeper = startAssessmentSweeper;
module.exports.cleanQuestions = cleanQuestions;
