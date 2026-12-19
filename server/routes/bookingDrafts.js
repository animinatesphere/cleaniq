// Unfinished website bookings ("Finish your booking" reminder).
//
// The booking page saves what the customer has filled in once they type a valid email.
// If they leave without booking, one reminder email goes out about 30 minutes later with
// a link (/booking?resume=<token>) that puts their answers back on the booking page.
const express = require("express");
const crypto = require("crypto");
const BookingDraft = require("../models/BookingDraft");

const router = express.Router();

const REMIND_AFTER_MIN = 30; // wait this long after the last change
const GIVE_UP_AFTER_HOURS = 48; // older than this: don't email
const ONE_REMINDER_PER_DAYS = 7; // at most one reminder per email address in this time
const MAX_FORM_BYTES = 20000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Simple per-IP limit so nobody can use this to send lots of emails.
const hits = new Map();
const tooMany = (ip) => {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || h.reset < now) {
    hits.set(ip, { count: 1, reset: now + 10 * 60 * 1000 });
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    return false;
  }
  h.count += 1;
  return h.count > 60;
};

const clip = (v, n = 120) => String(v || "").trim().slice(0, n);

// POST /api/booking-drafts — save or update what's been filled in. Body: { token?, step, form }
router.post("/", async (req, res) => {
  try {
    const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || "";
    if (tooMany(ip)) return res.status(429).json({ message: "Too many requests" });
    const { token, step, form } = req.body || {};
    if (!form || typeof form !== "object" || Array.isArray(form)) return res.status(400).json({ message: "Missing form" });
    if (JSON.stringify(form).length > MAX_FORM_BYTES) return res.status(413).json({ message: "Too large" });
    const email = clip(form.email, 200).toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(400).json({ message: "A valid email is needed" });

    const fields = {
      email,
      firstName: clip(form.firstName, 60),
      service: clip(form.serviceType),
      frequency: clip(form.frequency, 20),
      step: Math.min(Math.max(parseInt(step, 10) || 2, 1), 3),
      form,
      ip,
    };

    if (typeof token === "string" && /^[a-f0-9]{48}$/.test(token)) {
      // Only update a draft that hasn't been reminded or finished yet.
      const draft = await BookingDraft.findOneAndUpdate(
        { token, remindedAt: null, completedAt: null },
        { $set: fields },
        { new: true },
      );
      if (draft) return res.json({ token });
    }
    const fresh = await BookingDraft.create({ ...fields, token: crypto.randomBytes(24).toString("hex") });
    res.json({ token: fresh.token });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/booking-drafts/:token — the link in the email: give back what was filled in.
router.get("/:token", async (req, res) => {
  try {
    if (!/^[a-f0-9]{48}$/.test(req.params.token)) return res.status(404).json({ message: "Not found" });
    const draft = await BookingDraft.findOne({ token: req.params.token }).lean();
    if (!draft || draft.completedAt) return res.status(404).json({ message: "This booking link has expired." });
    res.json({ step: draft.step, form: draft.form });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/booking-drafts/:token/done — the customer booked: never remind.
router.post("/:token/done", async (req, res) => {
  try {
    if (/^[a-f0-9]{48}$/.test(req.params.token)) {
      await BookingDraft.updateOne({ token: req.params.token, completedAt: null }, { $set: { completedAt: new Date() } });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const whenText = (form = {}) => {
  let day = "";
  if (form.date) {
    const d = new Date(form.date);
    if (!Number.isNaN(d.getTime()))
      day = d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });
  }
  return [day, form.timeSlot].filter(Boolean).join(", ");
};

async function sendDueReminders() {
  const Booking = require("../models/Booking");
  const { sendEmail } = require("../utils/emailService");
  const t = require("../utils/cleaniqEmailTemplates");
  const now = Date.now();
  const due = await BookingDraft.find({
    remindedAt: null,
    completedAt: null,
    skippedReason: null,
    updatedAt: { $lte: new Date(now - REMIND_AFTER_MIN * 60 * 1000), $gte: new Date(now - GIVE_UP_AFTER_HOURS * 3600 * 1000) },
  }).limit(50);

  for (const draft of due) {
    const emailRe = new RegExp(`^${escRe(draft.email)}$`, "i");
    // Booked anyway (another tab, the app, or by phone)? Then no reminder.
    const booked = await Booking.exists({ "customer.email": emailRe, createdAt: { $gte: new Date(draft.createdAt.getTime() - 60 * 60 * 1000) } });
    if (booked) {
      await BookingDraft.updateOne({ _id: draft._id }, { $set: { completedAt: new Date() } });
      continue;
    }
    const recent = await BookingDraft.exists({
      email: draft.email,
      remindedAt: { $gte: new Date(now - ONE_REMINDER_PER_DAYS * 86400 * 1000) },
    });
    if (recent) {
      await BookingDraft.updateOne({ _id: draft._id }, { $set: { skippedReason: "already reminded this week" } });
      continue;
    }
    // Mark first so a slow send can never email twice.
    const claimed = await BookingDraft.updateOne({ _id: draft._id, remindedAt: null }, { $set: { remindedAt: new Date() } });
    if (!claimed.modifiedCount) continue;
    const site = process.env.FRONTEND_URL || "https://cleaniqservices.com";
    const regular = !!draft.frequency && draft.frequency !== "Once";
    const sent = await sendEmail({
      to: draft.email,
      subject: "Finish your Cleaniq booking",
      replyTo: "info@cleaniqservices.com",
      html: t.bookingReminder({
        name: draft.firstName,
        service: [draft.service, regular ? draft.frequency.toLowerCase() : ""].filter(Boolean).join(", "),
        regular,
        when: whenText(draft.form),
        link: `${site}/booking?resume=${draft.token}`,
      }),
    });
    if (!sent) await BookingDraft.updateOne({ _id: draft._id }, { $set: { skippedReason: "email failed to send" } });
  }
}

function startBookingReminderSweeper() {
  const run = () => sendDueReminders().catch((e) => console.warn("[booking-reminder]", e.message));
  setTimeout(run, 60 * 1000);
  setInterval(run, 5 * 60 * 1000);
}

module.exports = router;
module.exports.startBookingReminderSweeper = startBookingReminderSweeper;
module.exports.sendDueReminders = sendDueReminders;
