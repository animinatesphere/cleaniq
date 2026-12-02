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
const greeting = (a) => `Hello ${firstName(a)}, thank you for joining. I'm the AI interviewer for Cleaniq Services. This interview is recorded and your camera stays on, and the team will review it afterwards. I'll ask you a few questions about yourself and your work. Take your time with each answer. Are you ready to begin?`;

const speakable = (t) => require("./voice").speakable(t);
const speakingTimeMs = (text) => Math.min(12000, 1500 + String(text).length * 65);

/** Called after the interview: notes for the team, and an email. */
async function finishInterview(id, reason) {
  const iv = await Interview.findOneAndUpdate({ _id: id, status: "in_progress" }, { $set: { status: "finished", endedAt: new Date(), endReason: reason } }, { new: true }).populate("applicant", "fullName email");
  if (!iv) return;
  try {
    const summary = await summarise(iv);
    if (summary) await Interview.updateOne({ _id: id }, { $set: { summary } });
  } catch (e) { console.error("[interview] summary failed:", e.message); }
  try {
    const { sendEmail } = require("./emailService");
    const site = (process.env.FRONTEND_URL || "https://www.cleaniqservices.com").replace(/\/+$/, "");
    await sendEmail({
      to: process.env.EMAIL_USER,
      subject: `AI interview finished: ${iv.applicant?.fullName || "applicant"}`,
      html: `<p><strong>${iv.applicant?.fullName || "An applicant"}</strong> finished their AI interview (${reason}).</p><p><a href="${site}/admin/applicants?id=${iv.applicant?._id}">Listen to it and read the notes</a></p>`,
    });
  } catch {}
}

function handleInterviewSession(ws, firstRaw, deps = {}) {
  const ai = deps.ai || ((...a) => require("./aiProvider").generateReply(...a));
  const speakDelay = deps.speakDelay || speakingTimeMs;
  const state = { iv: null, applicant: null, history: [], turns: 0, ending: false, partial: "", queue: Promise.resolve(), system: "", startedAt: Date.now(), maxMinutes: 15 };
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
    if (state.iv) finishInterview(state.iv._id, reason).catch(() => {});
  };

  async function onSetup(msg) {
    const tok = consumeRelayToken(msg.customParameters?.interview, msg.callSid);
    if (!tok) { ws.close(1008, "Unauthorized"); return; }
    const iv = await Interview.findById(tok.interviewId).populate("applicant", "fullName");
    if (!iv) { ws.close(1008, "Unknown interview"); return; }
    const settings = await require("../models/InterviewSettings").get();
    state.iv = iv;
    state.maxMinutes = Math.min(15, settings.maxMinutes || 15);
    state.system = interviewInstructions({ firstName: firstName(iv.applicant), questions: iv.questions, lookFor: settings.lookFor, maxMinutes: state.maxMinutes });
    await Interview.updateOne({ _id: iv._id }, { $set: { callSid: msg.callSid, status: "in_progress", startedAt: new Date() } });
    await addTurn("ai", greeting(iv.applicant)); // spoken by Twilio from welcomeGreeting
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
    if (reply) { say(reply); await addTurn("ai", reply); }
    if (stop) setTimeout(() => end(stop), reply ? speakDelay(reply) : 0);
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
  ws.on("close", () => { if (state.iv && !state.ending) { state.ending = true; finishInterview(state.iv._id, "applicant left the call").catch(() => {}); } });
  onMessage(firstRaw);
  return state;
}

module.exports = { handleInterviewSession, issueRelayToken, consumeRelayToken, greeting, finishInterview };
