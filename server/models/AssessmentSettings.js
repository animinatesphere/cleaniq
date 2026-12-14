const mongoose = require("mongoose");

// The CBT test for applicants, set in Admin → Team → Applicants → Assessment.
const assessmentSettingsSchema = new mongoose.Schema(
  {
    questions: { type: [{ _id: false, q: String, options: [String], answer: Number }], default: [] },
    passMark: { type: Number, default: 70, min: 1, max: 100 }, // percent needed to pass
    minutes: { type: Number, default: 20, min: 5, max: 120 },
    shuffle: { type: Boolean, default: true }, // each applicant gets the questions in a different order
    nextSteps: { type: String, default: "" }, // extra words for the "you passed" email
    emailFailed: { type: Boolean, default: false }, // also send a polite email to those who don't pass
  },
  { timestamps: true },
);

assessmentSettingsSchema.statics.get = async function () {
  return (await this.findOne()) || this.create({});
};

module.exports = mongoose.model("AssessmentSettings", assessmentSettingsSchema);
