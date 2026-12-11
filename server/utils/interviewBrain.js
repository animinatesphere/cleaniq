// What the AI interviewer is told, its notes afterwards, and the camera checks.
const { PROVIDER } = require("./aiProvider");

function interviewInstructions({ firstName, questions, lookFor, maxMinutes, business = "Cleaniq Services" }) {
  const list = questions.map((q, i) => `${i + 1}. ${q}`).join("\n");
  return `You are the AI interviewer for ${business}, a cleaning company in Manchester, UK. You are interviewing ${firstName || "an applicant"} for a cleaning job, by voice. Everything you write is spoken aloud by a British voice, so write plain spoken English: short sentences, no lists, no symbols, no emojis.

You must be honest that you are an AI interviewer if asked. The interview is recorded and the applicant's camera is on; they agreed to this before starting. The team, not you, decides who is hired.

How to run the interview:
- Ask the questions below one at a time, in this order. You may reword a question naturally so it fits the conversation.
- After each answer, if it is vague or very short, ask one short follow-up question to understand it better. Then move on. Never more than two follow-ups for one question.
- Be warm, patient and professional. Keep your own turns short. Don't give opinions on their answers, don't say whether they passed, and don't promise a job.
- If they ask about pay, hours or the job, say the team will explain that when they get in touch.
- If they go off topic, gently bring them back. If they are rude or abusive, end politely.
- Keep the whole interview under about ${maxMinutes} minutes.
- When all questions are done, say out loud in your reply: thank you, the team will review the interview and be in touch, and goodbye. Then call end_interview in that same reply. Never end without saying thank you and goodbye.
${lookFor ? `\nWhat the team wants to learn (use this to choose follow-ups):\n${lookFor}\n` : ""}
Questions:
${list}`;
}

const END_TOOL = {
  name: "end_interview",
  description: "Ends the call. Only call it in the same reply as your spoken thank-you and goodbye, at the end of the interview or if the applicant wants to stop.",
  parametersJsonSchema: { type: "object", properties: { reason: { type: "string", description: "finished, applicant stopped, or other short reason" } } },
};

/** Notes for the team after the interview. Never a pass/fail. */
async function summarise({ questions, transcript, checks = [], events = [] }) {
  const said = transcript.map((t) => `${t.role === "ai" ? "Interviewer" : "Applicant"}: ${t.text}`).join("\n");
  if (!said.trim()) return null;
  const flagged = checks.filter((c) => c.concern).map((c) => c.concern);
  const away = events.filter((e) => e.type === "left_tab").length;
  const system = `You write short, fair notes for a cleaning company's hiring team about a recorded job interview. Do not decide or recommend hiring, and do not give a score. Base everything only on what the applicant said. Reply with JSON only, no other text, in this shape:
{"overall":"two or three sentences","answers":[{"question":"the question","notes":"what they said, one to three sentences, or 'Not answered'"}],"concerns":["anything the team should check, e.g. unclear right to work, contradictions, very short answers"]}`;
  const prompt = `Questions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}\n\nInterview:\n${said}\n\nCamera checks that raised something: ${flagged.length ? flagged.join("; ") : "none"}\nTimes the applicant left the interview page: ${away}`;
  const reply = await require("./aiProvider").generateReply({ system, history: [{ role: "customer", text: prompt }] });
  const json = String(reply || "").match(/\{[\s\S]*\}/);
  if (!json) return null;
  try {
    const out = JSON.parse(json[0]);
    return {
      overall: String(out.overall || "").slice(0, 2000),
      answers: (Array.isArray(out.answers) ? out.answers : []).slice(0, 40).map((a) => ({ question: String(a.question || "").slice(0, 500), notes: String(a.notes || "").slice(0, 2000) })),
      concerns: [...(Array.isArray(out.concerns) ? out.concerns.map((c) => String(c).slice(0, 300)) : []), ...(away ? [`Left the interview page ${away} time${away === 1 ? "" : "s"}`] : [])].slice(0, 15),
      generatedAt: new Date(),
    };
  } catch {
    return null;
  }
}

const VISION_PROMPT = `This is a still from a webcam during a remote job interview. Reply with JSON only: {"people": number of people visible, "lookingAtScreen": true or false, "concern": null or a short note if something suggests help or cheating (another person, reading from notes or another screen, earphones, face hidden, no one there)}. Don't describe the person's appearance.`;

let anthropic = null;
/** Looks at one camera still. Returns { people, lookingAtScreen, concern } or null if it couldn't. */
async function checkFrame(jpegBase64, deps = {}) {
  if (deps.check) return deps.check(jpegBase64);
  try {
    let text = "";
    if (PROVIDER === "anthropic") {
      if (!anthropic) { const Anthropic = require("@anthropic-ai/sdk"); anthropic = new Anthropic(); }
      const r = await anthropic.messages.create({
        model: process.env.AI_VISION_MODEL || process.env.AI_MODEL || "claude-haiku-5-5",
        max_tokens: 200,
        messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpegBase64 } }, { type: "text", text: VISION_PROMPT }] }],
      });
      text = (r.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    } else {
      const { GoogleGenAI } = require("@google/genai");
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const r = await ai.models.generateContent({
        model: process.env.AI_VISION_MODEL || process.env.AI_MODEL || "gemini-3.8-flash",
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: "image/jpeg", data: jpegBase64 } }, { text: VISION_PROMPT }] }],
      });
      text = r.text || "";
    }
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const v = JSON.parse(m[0]);
    return { people: Number(v.people) || 0, lookingAtScreen: v.lookingAtScreen !== false, concern: v.concern ? String(v.concern).slice(0, 200) : (Number(v.people) === 0 ? "No one visible" : Number(v.people) > 1 ? "More than one person visible" : null) };
  } catch (e) {
    console.error("[interview] camera check failed:", e.message);
    return null;
  }
}

module.exports = { interviewInstructions, summarise, checkFrame, END_TOOL };
