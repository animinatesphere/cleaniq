const mongoose = require("mongoose");

// One CBT (computer-based test) for a job applicant: the private link, the questions as they were
// when it was sent (with the right answers, never sent to the browser), their answers and the score.
const assessmentSchema = new mongoose.Schema(
  {
    applicant: { type: mongoose.Schema.Types.ObjectId, ref: "Applicant", required: true, index: true },
    linkHash: { type: String, index: true, select: false },
    expires: { type: Date, required: true },
    status: { type: String, enum: ["sent", "in_progress", "finished", "cancelled"], default: "sent" },
    sentBy: { type: String, default: "" },
    emailedAt: Date,
    minutes: { type: Number, default: 20 },
    passMark: { type: Number, default: 70 }, // percent
    questions: [{ _id: false, q: String, options: [String], answer: Number }],
    answers: { type: [Number], default: [] }, // index of the chosen option per question, -1 = not answered
    startedAt: Date,
    finishedAt: Date,
    timedOut: { type: Boolean, default: false },
    score: Number, // number right
    percent: Number,
    passed: Boolean,
    resultEmailedAt: Date,
    events: [{ _id: false, at: Date, type: { type: String } }], // e.g. left the test tab
  },
  { timestamps: true },
);

module.exports = mongoose.model("Assessment", assessmentSchema);
