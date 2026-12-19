const mongoose = require("mongoose");

// A website booking the customer started but hasn't finished yet.
// Saved only once they have typed a valid email, so we can send ONE reminder
// with a link that brings their answers back. Deleted automatically after 30 days.
const bookingDraftSchema = new mongoose.Schema(
  {
    token: { type: String, required: true, unique: true, index: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    firstName: String,
    service: String,
    frequency: String,
    step: { type: Number, default: 2 },
    form: mongoose.Schema.Types.Mixed, // what was filled in on the booking page
    ip: String,
    remindedAt: Date, // reminder email sent
    completedAt: Date, // they booked, so no reminder
    skippedReason: String, // why no reminder was sent (e.g. already reminded this week)
  },
  { timestamps: true },
);

bookingDraftSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

module.exports = mongoose.models.BookingDraft || mongoose.model("BookingDraft", bookingDraftSchema);
