const mongoose = require("mongoose");

// One AI interview with a job applicant: the private link, the conversation, the camera checks,
// the call recording (kept by Twilio, played through our API) and the AI's notes.
const interviewSchema = new mongoose.Schema(
  {
    applicant: { type: mongoose.Schema.Types.ObjectId, ref: "Applicant", required: true, index: true },
    linkHash: { type: String, index: true, select: false },
    expires: { type: Date, required: true },
    status: { type: String, enum: ["sent", "in_progress", "finished", "cancelled"], default: "sent" },
    sentBy: { type: String, default: "" },
    emailedAt: Date,
    consentAt: Date,
    startedAt: Date,
    endedAt: Date,
    endReason: { type: String, default: "" },
    questions: { type: [String], default: [] }, // the admin's questions when it was sent
    callSid: { type: String, default: "" },
    recordingSid: { type: String, default: "" },
    recordingSeconds: { type: Number, default: 0 },
    transcript: [{ _id: false, role: { type: String, enum: ["applicant", "ai"] }, text: String, at: { type: Date, default: Date.now } }],
    // Camera checks (a still picture every so often, looked at by the AI, not kept unless flagged).
    checks: [{ _id: false, at: Date, people: Number, lookingAtScreen: Boolean, concern: String }],
    flaggedFrames: { type: [{ _id: false, at: Date, jpeg: String, concern: String }], select: false, default: undefined },
    events: [{ _id: false, at: Date, type: { type: String }, detail: String }], // e.g. left the interview tab
    summary: {
      overall: String,
      answers: [{ _id: false, question: String, notes: String }],
      concerns: [String],
      generatedAt: Date,
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Interview", interviewSchema);
