// The AI interviewer's side of the call. The applicant talks in their browser (Twilio Voice SDK);
// Twilio ConversationRelay turns speech into text and our replies into speech, over the same
// WebSocket path as the phone receptionist (utils/voice.js passes interview sessions here).
const crypto = require("crypto");
const Interview = require("../models/Interview");
const { interviewInstructions, summarise, END_TOOL } = require("./interviewBrain");

const TOKEN_TTL_MS = 2 * 60 * 1000;
const MAX_TURNS = 80;
const relayTokens = new Map(); // token -> { interviewId, callSid, expires }

function issueRelayToken(interviewId, callSid) {
  const now = Date.now();
  for (const [t, v] of relayTokens) if (v.expires < now) relayTokens.delete(t);
  const token = crypto.randomBytes(24).toString("hex");
  relayTokens.set(token, { interviewId: String(interviewId), callSid, expires: now + TOKEN_TTL_MS });
  return token;
}
function consumeRelayToken(token, callSid) {
  const e = token && relayTokens.get(token);
  if (!e) return null;
  relayTokens.delete(token);
  return e.expires >= Date.now() && e.callSid === callSid ? e : null;
}

const firstName = (a) => String(a?.fullName || "").split(" ")[0] || "there";
const welcomeBack = (a) => `Welcome back ${firstName(a)}. We got cut off, so let's carry on where we left off. Are you ready?`;
const greeting = (a) => `Hello ${firstName(a)}, thank you for joining. I'm the AI interviewer for Cleaniq Services. This interview is recorded and your camera stays on, and the team will review it afterwards. I'll ask you a few questions about yourself and your work. Take your time with each answer. Are you ready to begin?`;

const speakable = (t) => require("./voice").speakable(t);
// How long the voice takes to say something, generously, so the call never hangs up mid-sentence.
const speakingTimeMs = (text) => Math.min(25000, 3000 + String(text).length * 80);
// The interview always ends with a thank-you and goodbye, even if the AI didn't say one.
const farewell = (a) => `Thank you very much, ${firstName(a)}. That's the end of the interview. The team will review it and be in touch soon. Goodbye.`;
const saysGoodbye = (t) => /\b(goodbye|bye)\b/i.test(String(t || ""));

const MAX_RESUMES = 3;
// Endings that weren't meant: they can carry on with their link (time and tries allowing).
const CUT_OFF = new Set(["applicant left the call", "ai error"]);
const REASON_WORDS = {
  finished: "the interviewer finished all the questions",
  "time limit": "it reached the time limit",
  "applicant left the call": "the call was cut off (connection lost or the page was closed)",
  "applicant ended": "the applicant pressed End interview",
  "ai error": "the AI interviewer had a technical problem",
};
const reasonWords = (r) => REASON_WORDS[r] || r;
const linkHash = (t) => crypto.createHash("sha256").update(String(t)).digest("hex");
const siteUrl = () => (process.env.FRONTEND_URL || "https://www.cleaniqservices.com").replace(/\/+$/, "");

/** Called when a call ends: either it's finished, or (cut off) they can carry on. Notes and emails. */
async function finishInterview(id, reason, { seconds = 0 } = {}) {
  const cur = await Interview.findOne({ _id: id, status: "in_progress" });
  if (!cur) return;
  const settings = await require("../models/InterviewSettings").get();
  const used = (cur.secondsUsed || 0) + Math.max(0, Math.round(seconds));
  const canContinue = CUT_OFF.has(reason) && !cur.applicantEnded && used < (settings.maxMinutes || 15) * 60 - 60
    && (cur.resumes || 0) < MAX_RESUMES && cur.expires > new Date();
  let token = null;
  const set = { status: canContinue ? "interrupted" : "finished", endedAt: new Date(), endReason: cur.applicantEnded ? "applicant ended" : reason, secondsUsed: used };
  const update = { $set: set };
  if (canContinue) { token = crypto.randomBytes(24).toString("base64url"); update.$push = { extraLinkHashes: { $each: [linkHash(token)], $slice: -5 } }; }
  const iv = await Interview.findOneAndUpdate({ _id: id, status: "in_progress" }, update, { new: true }).populate("applicant", "fullName email");
  if (!iv) return;
  try {
    const summary = await summarise(iv);
    if (summary) await Interview.updateOne({ _id: id }, { $set: { summary } });
  } catch (e) { console.error("[interview] summary failed:", e.message); }
  const { sendEmail } = require("./emailService");
  const t = require("./cleaniqEmailTemplates");
  const name = iv.applicant?.fullName || "applicant";
  const mins = Math.max(1, Math.round(used / 60));
  try {
    await sendEmail({
      to: process.env.EMAIL_USER,
      subject: canContinue ? `AI interview cut off: ${name}` : `AI interview finished: ${name}`,
      html: `<p><strong>${name}</strong>'s AI interview ${canContinue ? "was cut off" : "has ended"} after about ${mins} minute${mins === 1 ? "" : "s"}: ${reasonWords(set.endReason)}.</p>` +
        (canContinue ? "<p>We've emailed them a link to carry on where they left off.</p>" : "") +
        `<p><a href="${siteUrl()}/admin/applicants?id=${iv.applicant?._id}">Listen to it and read the notes</a></p>`,
    });
  } catch (e) { console.error("[interview] admin email failed:", e.message); }
  if (iv.applicant?.email) {
    try {
      await sendEmail(canContinue
        ? { to: iv.applicant.email, subject: "Your interview was cut off – carry on here", html: t.applicantInterviewCutOff({ name: iv.applicant.fullName, link: `${siteUrl()}/interview/${token}` }) }
        : { to: iv.applicant.email, subject: "Thank you for your interview – Cleaniq Services", html: t.applicantInterviewDone({ name: iv.applicant.fullName }) });
    } catch (e) { console.error("[interview] applicant email failed:", e.message); }
  }
}

function handleInterviewSession(ws, firstRaw, deps = {}) {
  const ai = deps.ai || ((...a) => require("./aiProvider").generateReply(...a));
  const speakDelay = deps.speakDelay || speakingTimeMs;
  const state = { iv: null, applicant: null, history: [], turns: 0, ending: false, partial: "", queue: Promise.resolve(), system: "", startedAt: Date.now(), sessionStart: Date.now(), maxMinutes: 15 };
  const send = (msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
  const say = (text) => send({ type: "text", token: speakable(text), last: true });

  const addTurn = async (role, text) => {
    state.history.push({ role: role === "applicant" ? "customer" : "ai", text });
    if (state.iv) await Interview.updateOne({ _id: state.iv._id }, { $push: { transcript: { role, text, at: new Date() } } });
  };
  const end = (reason) => {
    if (state.ending) return;
    state.ending = true;
    send({ type: "end", handoffData: JSON.stringify({ reason }) });
    if (state.iv) finishInterview(state.iv._id, reason, { seconds: (Date.now() - state.sessionStart) / 1000 }).catch((e) => console.error("[interview] finish failed:", e));
  };
  // Keeps the connection alive through proxies during long answers.
  const keepAlive = setInterval(() => { try { if (ws.readyState === ws.OPEN && ws.ping) ws.ping(); } catch { /* closing */ } }, 20000);
  keepAlive.unref?.();

  async function onSetup(msg) {
    const tok = consumeRelayToken(msg.customParameters?.interview, msg.callSid);
    if (!tok) { ws.close(1008, "Unauthorized"); return; }
    const iv = await Interview.findById(tok.interviewId).populate("applicant", "fullName");
    if (!iv) { ws.close(1008, "Unknown interview"); return; }
    const settings = await require("../models/InterviewSettings").get();
    state.iv = iv;
    state.maxMinutes = Math.min(15, settings.maxMinutes || 15);
    state.system = interviewInstructions({ firstName: firstName(iv.applicant), questions: iv.questions, lookFor: settings.lookFor, maxMinutes: state.maxMinutes });
    const resuming = iv.status === "interrupted";
    if (resuming) {
      // Carry on: the AI sees the conversation so far, and the time already used counts.
      state.history = (iv.transcript || []).map((x) => ({ role: x.role === "applicant" ? "customer" : "ai", text: x.text }));
      state.startedAt = Date.now() - (iv.secondsUsed || 0) * 1000;
      state.system += "\n\nThe call was cut off and the applicant has just rejoined. Carry on from where you stopped: don't repeat questions they've already answered, and don't introduce yourself again.";
    }
    const update = { $set: { callSid: msg.callSid, status: "in_progress" }, $addToSet: { callSids: msg.callSid } };
    if (!iv.startedAt) update.$set.startedAt = new Date();
    if (resuming) update.$inc = { resumes: 1 };
    await Interview.updateOne({ _id: iv._id }, update);
    await addTurn("ai", resuming ? welcomeBack(iv.applicant) : greeting(iv.applicant)); // spoken by Twilio from welcomeGreeting
    if (deps.startRecording) deps.startRecording(msg.callSid, iv._id).catch((e) => console.error("[interview] recording failed:", e.message));
    console.log(`[interview] ${iv._id} connected (call ${msg.callSid})`);
  }

  async function respond(text) {
    if (state.ending) return;
    await addTurn("applicant", text);
    state.turns += 1;
    let stop = null;
    // Hard stop at the limit; from 2 minutes before, the AI is told to wrap up.
    const overTime = Date.now() - state.startedAt > state.maxMinutes * 60000;
    if (state.turns > MAX_TURNS || overTime) {
      const bye = "We've reached the end of our time. Thank you very much for your answers. The team will review your interview and be in touch. Goodbye.";
      say(bye); await addTurn("ai", bye);
      setTimeout(() => end("time limit"), speakDelay(bye));
      return;
    }
    const nearEnd = Date.now() - state.startedAt > (state.maxMinutes - 2) * 60000 ? "\n\nTime is nearly up: finish the question you're on, then thank them and end." : "";
    let reply = null;
    try {
      reply = await ai({
        system: state.system + nearEnd,
        history: state.history.slice(-60),
        tools: [END_TOOL],
        runTool: async (name, args) => { if (name === "end_interview") { stop = args?.reason || "finished"; return { ok: true }; } return { error: "unknown tool" }; },
      });
    } catch (e) { console.error("[interview] AI failed:", e.message); }
    if (!reply && !stop) {
      reply = "Sorry, I'm having a technical problem. The team will be in touch to finish your interview. Thank you, and goodbye.";
      stop = "ai error";
    }
    // Ending: if the AI's last words weren't a goodbye, add a proper thank-you and goodbye.
    if (stop && !saysGoodbye(reply)) reply = reply ? `${reply} ${farewell(state.iv?.applicant)}` : farewell(state.iv?.applicant);
    if (reply) { say(reply); await addTurn("ai", reply); }
    if (stop) setTimeout(() => end(stop), speakDelay(reply));
  }

  const onMessage = (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return; }
    if (msg.type === "setup") { state.queue = state.queue.then(() => onSetup(msg)).catch((e) => { console.error("[interview] setup failed:", e); ws.close(1011); }); return; }
    if (!state.iv && msg.type !== "setup") return;
    if (msg.type === "prompt") {
      state.partial += `${state.partial ? " " : ""}${msg.voicePrompt || ""}`;
      if (msg.last === false) return;
      const text = state.partial.trim(); state.partial = "";
      if (text) state.queue = state.queue.then(() => respond(text)).catch((e) => console.error("[interview] respond failed:", e));
    }
  };
  ws.on("message", onMessage);
  ws.on("close", () => {
    clearInterval(keepAlive);
    if (state.iv && !state.ending) { state.ending = true; finishInterview(state.iv._id, "applicant left the call", { seconds: (Date.now() - state.sessionStart) / 1000 }).catch((e) => console.error("[interview] finish failed:", e)); }
  });
  onMessage(firstRaw);
  return state;
}

module.exports = { farewell, speakingTimeMs, handleInterviewSession, issueRelayToken, consumeRelayToken, greeting, welcomeBack, finishInterview, reasonWords };
