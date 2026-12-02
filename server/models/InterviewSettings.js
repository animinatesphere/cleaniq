const mongoose = require("mongoose");

// The questions the AI interviewer asks, set in Admin → Team → Applicants → Interview questions.
const interviewSettingsSchema = new mongoose.Schema(
  {
    questions: { type: [String], default: [] },
    lookFor: { type: String, default: "" }, // what the team wants to learn (guides follow-ups)
    maxMinutes: { type: Number, default: 20, min: 5, max: 45 },
  },
  { timestamps: true },
);

interviewSettingsSchema.statics.get = async function () {
  return (await this.findOne()) || this.create({});
};

module.exports = mongoose.model("InterviewSettings", interviewSettingsSchema);
