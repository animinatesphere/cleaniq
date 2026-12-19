const mongoose = require("mongoose");
const express = require("express");
const { tokensOf } = require("../utils/pushNotifications");
const router = express.Router();
const Booking = require("../models/Booking");
const Worker = require("../models/Worker");
const Lead = require("../models/Lead");
const {
  sendEmail,
  templates,
  buildBookingStatusUpdateEmail,
} = require("../utils/emailService");
const { moveToTrash } = require("../utils/trash");
const { scheduleTask } = require("../utils/automationEngine");
const { buildBookingDateTime } = require("../utils/bookingDateTime");
const adminAuth = require("../middleware/adminAuth");
const sms = require("../utils/smsService");
const { sendWorkersPush } = require("../utils/pushNotifications");
const { syncCompanyJob } = require("../utils/companyJobs");
const { workerRateFor } = require("../utils/workerRate");
const Notification = require("../models/Notification");

// PDF invoice attachment and the once-per-booking completion invoice (utils/bookingInvoice.js).
const { buildInvoiceAttachment, sendCompletionInvoice } = require("../utils/bookingInvoice");

// POST /api/bookings/dev-test — admin-only TEST booking from the website's booking page, with no
// payment taken. Marked clearly (payment method "Dev Mode", £0 charged, BK-TEST-…) and switched
// off for cleaners (no job alerts) unless notifyCleaners is set.
router.post("/dev-test", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const b = req.body || {};
    if (!b.service) return res.status(400).json({ message: "Choose a service first." });
    const amount = Math.max(0, Number(b.payment?.amount) || 0);
    const payload = {
      ...b,
      bookingId: `BK-TEST-${Math.floor(100000 + Math.random() * 900000)}`,
      status: "Confirmed",
      noPaymentRequired: true,
      leadSource: "Dev Test",
      createdByAdmin: req.admin?.username || "admin",
      hiddenFromWorkers: !b.notifyCleaners,
      payment: { amount, currency: "GBP", method: "Dev Mode", status: "Completed", transactionId: "DEV-TEST-NO-PAYMENT" },
      meta: { ...(b.meta || {}), devTest: true, source: "website-dev-test" },
    };
    delete payload._id;
    delete payload.notifyCleaners;
    const booking = await createBooking(payload);
    console.log(`🧪 Test booking ${booking.bookingId} created by ${payload.createdByAdmin} (no payment)`);
    res.status(201).json({ bookingId: booking.bookingId, _id: booking._id });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Public booking creation endpoint (no admin auth) - used by frontend
// Creates a booking record from client POST and returns the saved booking.
// WARNING: This endpoint is intentionally minimal to unblock customer flow.
// In production please add validation, rate-limiting and anti-fraud checks.
router.post("/public", async (req, res) => {
  try {
    const booking = new Booking(req.body);

    // Ensure Mixed fields are stored
    booking.set("details", req.body.details);
    booking.set("property", req.body.property);
    booking.set("meta", req.body.meta);

    // Cleaner's hourly pay: the service's Staff Pay rate, else the standard rate
    if (booking.workerRate == null) booking.workerRate = await workerRateFor(booking.service);

    // Prevent accidental admin-only flags from client
    booking.createdByAdmin = null;

    const newBooking = await booking.save();

    // Try to capture lead info (best-effort)
    try {
      const email = (newBooking.customer?.email || "").trim().toLowerCase();
      if (email) {
        const existingLead = await Lead.findOne({ email });
        if (!existingLead) {
          await Lead.create({
            name: `${newBooking.customer?.firstName || ""} ${newBooking.customer?.lastName || ""}`.trim(),
            email,
            phone: newBooking.customer?.phone || "",
            source: "Booking",
            acknowledged: true,
          });
        }
      }
    } catch (leadErr) {
      console.error(
        "⚠️ Failed to capture booking lead (public):",
        leadErr.message,
      );
    }

    // Send emails and notifications similar to admin-created booking flow
    try {
      const isDevMode =
        newBooking.payment && newBooking.payment.method === "Dev Mode";

      const isPaymentCompleted =
        newBooking.payment &&
        (newBooking.payment.status === "Completed" ||
          newBooking.payment.status === "Confirmed" ||
          newBooking.payment.method === "Card");

      const isFlatRate = newBooking.payment?.billingType === "flat";

      if (!isDevMode) {
        if (isFlatRate) {
          // No automatic customer email for flat-rate bookings
          console.log(
            `🔇 Flat-rate public booking ${newBooking.bookingId} created — no automatic customer email sent.`,
          );
        } else if (
          !newBooking.noPaymentRequired &&
          newBooking.payment &&
          newBooking.payment.status === "Pending" &&
          !isPaymentCompleted
        ) {
          try {
            const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
            const session = await stripe.checkout.sessions.create({
              payment_method_types: ["card"],
              mode: "payment",
              customer_email: newBooking.customer.email,
              payment_intent_data: {
                capture_method: "manual",
                metadata: {
                  bookingId: newBooking._id.toString(),
                  bookingRef: newBooking.bookingId,
                  company: "Cleaniq Services",
                },
              },
              line_items: [
                {
                  price_data: {
                    currency: (newBooking.payment?.currency || "GBP").toLowerCase(),
                    product_data: {
                      name: `Cleaniq - ${newBooking.service}`,
                      description: `Booking Reference: ${newBooking.bookingId}`,
                    },
                    unit_amount: Math.round(newBooking.payment.amount * 100),
                  },
                  quantity: 1,
                },
              ],
              metadata: {
                bookingId: newBooking._id.toString(),
                company: "Cleaniq Services",
              },
              success_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/payment/success?bookingId=${newBooking._id}`,
              cancel_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/`,
            });

            await sendEmail({
              to: newBooking.customer.email,
              subject: `Payment Required: Cleaniq Booking ${newBooking.bookingId}`,
              html: templates.paymentRequired(newBooking, session.url),
            });

            console.log(
              `✅ Payment email sent to ${newBooking.customer.email} with checkout link (public)`,
            );
          } catch (paymentEmailErr) {
            console.error("❌ Failed to send payment email (public):", paymentEmailErr.message);
            // Fallback: send plain confirmation so the customer always gets something
            if (!newBooking.skipConfirmationEmail) {
              await sendEmail({
                to: newBooking.customer.email,
                subject: `✓ Booking Received - ${newBooking.bookingId}`,
                html: templates.adminBookingCreatedEmail2(newBooking),
              }).catch(() => {});
            }
          }
        } else if (!newBooking.skipConfirmationEmail) {
          // Send Success Confirmation Email
          await sendEmail({
            to: newBooking.customer.email,
            subject: `✓ Booking Successful - ${newBooking.bookingId}`,
            html: newBooking.noPaymentRequired
              ? templates.adminBookingCreatedEmail2(newBooking)
              : templates.adminBookingCreatedEmail1(newBooking),
          });
          console.log(
            `✅ Email sent to ${newBooking.customer.email} - Booking confirmation (public)`,
          );
        } else {
          console.log(
            `🔇 Confirmation email skipped for public booking ${newBooking.bookingId}`,
          );
        }
      } else {
        // DEV MODE: send dev mode success confirmation
        try {
          await sendEmail({
            to: newBooking.customer.email,
            subject: `✓ Booking Confirmed - ${newBooking.bookingId}`,
            html: templates.devModeBookingSuccess(newBooking),
          });
          console.log(`🧪 [DEV MODE] Public booking ${newBooking.bookingId} created - Success email sent`);
        } catch (devEmailErr) {
          console.error(`❌ Failed to send dev mode confirmation email (public):`, devEmailErr.message);
        }
      }

      // Send admin alert
      try {
        await sendEmail({
          to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
          subject: `🚨 New Booking: ${newBooking.bookingId}`,
          html: templates.adminNewBookingAlert(newBooking),
        });
      } catch (adminAlertErr) {
        console.error("⚠️ Failed to send admin alert (public):", adminAlertErr.message);
      }

      // Cleaners are told about the job once it's confirmed (paid) — never while unpaid.
      require("../utils/jobAnnounce").announceNewJob(newBooking);

      // Schedule reminders if booking is confirmed or payment authorized
      try {
        const isConfirmed =
          newBooking.noPaymentRequired || ["Confirmed", "Authorized"].includes(newBooking.status);
        const bookingDate = newBooking.schedule?.date
          ? buildBookingDateTime(
              newBooking.schedule.date,
              newBooking.schedule.timeSlot,
              newBooking.schedule?.preferredTime,
            )
          : null;
        if (isConfirmed && bookingDate && bookingDate > new Date()) {
          const payload = {
            bookingId: newBooking._id.toString(),
            bookingRef: newBooking.bookingId,
            email: newBooking.customer?.email,
            firstName: newBooking.customer?.firstName,
            service: newBooking.service,
            date: bookingDate.toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
            }),
            time: bookingDate.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }),
            bookingDateTime: bookingDate.toISOString(),
            amount: newBooking.payment?.amount,
          };
          const ms24h    = 24 * 60 * 60 * 1000;
          const ms3h     =  3 * 60 * 60 * 1000;
          const ms1h     =  1 * 60 * 60 * 1000;
          const MIN_LEAD = 15 * 60 * 1000; // skip if trigger is < 15 min away
          const now      = Date.now();
          const t24h     = bookingDate.getTime() - ms24h;
          const t3h      = bookingDate.getTime() - ms3h;
          const t1h      = bookingDate.getTime() - ms1h;
          if (t24h > now + MIN_LEAD) {
            await scheduleTask("booking_reminder_24h", new Date(t24h), payload);
          }
          if (t3h > now + MIN_LEAD) {
            await scheduleTask("booking_reminder_3h", new Date(t3h), payload);
          }
          if (t1h > now + MIN_LEAD) {
            await scheduleTask("booking_reminder_1h", new Date(t1h), payload);
          }
        }
      } catch (schedErr) {
        console.error("⚠️ Failed to schedule public booking reminders:", schedErr.message);
      }
    } catch (notifyErr) {
      console.error("⚠️ Public booking post-save notification error:", notifyErr.message);
    }

    res.status(201).json(newBooking);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// GET availability for a specific date (public — no admin auth needed)
router.get("/availability/:date/:serviceType", async (req, res) => {
  try {
    const { date } = req.params;
    const selectedDate = new Date(date);
    if (isNaN(selectedDate.getTime())) {
      return res.status(400).json({ message: "Invalid date format. Use YYYY-MM-DD" });
    }
    const dayStart = new Date(selectedDate);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(selectedDate);
    dayEnd.setHours(23, 59, 59, 999);

    const bookingsOnDate = await Booking.find({
      "schedule.date": { $gte: dayStart, $lte: dayEnd },
      status: { $in: ["Confirmed", "Pending", "Accepted", "In Progress"] },
    });

    const bookedSlots = [];
    const bookedHours = new Set();
    for (const booking of bookingsOnDate) {
      if (booking.schedule?.timeSlot) bookedSlots.push(booking.schedule.timeSlot);
      if (booking.details?.duration)  bookedHours.add(booking.details.duration);
    }

    res.json({
      date,
      bookedSlots: [...new Set(bookedSlots)],
      bookedHours: Array.from(bookedHours),
      totalBookingsOnDate: bookingsOnDate.length,
      availableHours: [2, 3, 4, 5, 6, 7].filter((h) => !bookedHours.has(h)),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/bookings/:id/invoice — public, no auth needed (linked from customer emails)
// GET /api/bookings/:id/purchase-summary — for Google Analytics "purchase" on the website's
// payment return pages. Only once the booking is paid, and only what was bought — no personal
// details. :id is the booking's database id or its reference.
router.get("/:id/purchase-summary", async (req, res) => {
  try {
    const ref = String(req.params.id || "");
    const query = mongoose.isValidObjectId(ref) ? { _id: ref } : { bookingId: ref };
    const b = await Booking.findOne(query).select("bookingId service status payment details.duration details.frequency meta.devTest").lean();
    if (!b) return res.status(404).json({ paid: false });
    const p = b.payment || {};
    const paid = ["Completed", "Authorized", "Paid"].includes(p.status) && p.method !== "Dev Mode" && !b.meta?.devTest;
    if (!paid) return res.json({ paid: false });
    res.json({
      paid: true,
      transactionId: b.bookingId,
      service: b.service,
      value: Math.round(Number(p.amount || 0) * 100) / 100,
      tax: Math.round(Number(p.taxAmount || 0) * 100) / 100,
      currency: p.currency === "NGN" ? "NGN" : "GBP",
      hours: Number(b.details?.duration) || null,
      frequency: b.details?.frequency || "Once",
    });
  } catch (err) {
    res.status(500).json({ paid: false });
  }
});

router.get("/:id/invoice", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).send("<!DOCTYPE html><html><body style='font-family:Arial;text-align:center;padding:60px'><h2>Invoice not found</h2></body></html>");

    const { buildBookingInvoiceHtml } = require("../utils/invoiceHtml");
    const html = buildBookingInvoiceHtml(booking, { includeDownloadButton: false });

    // Try PDF first; fall back to HTML-with-print-button so it never breaks
    try {
      const { htmlToPdfBuffer } = require("../utils/pdf");
      const pdf = await htmlToPdfBuffer(html, `Cleaniq Services - Invoice ${booking.bookingId}`);
      res.setHeader("Content-Disposition", `attachment; filename="Cleaniq-Invoice-${booking.bookingId}.pdf"`);
      res.setHeader("Content-Type", "application/pdf");
      return res.send(pdf);
    } catch (pdfErr) {
      console.warn("PDF generation failed, serving HTML fallback:", pdfErr.message);
      res.setHeader("Content-Type", "text/html");
      return res.send(html);
    }
  } catch (err) {
    console.error("Error generating invoice:", err.message);
    res.status(500).send("<!DOCTYPE html><html><body style='font-family:Arial;text-align:center;padding:60px'><h2>Something went wrong</h2><p>Please contact info@cleaniqservices.com</p></body></html>");
  }
});

router.use(adminAuth);

// GET /api/bookings/test-email?to=you@example.com — quick Resend smoke-test (admin only)
router.get("/test-email", async (req, res) => {
  const to = req.query.to || process.env.EMAIL_USER;
  const ok = await sendEmail({
    to,
    subject: "✅ cleaniq email test",
    html: `<p style="font-family:sans-serif">If you can read this, Resend is working correctly for booking status emails.<br><br>Sent at ${new Date().toISOString()}</p>`,
  });
  res.json({
    success: ok,
    sentTo: to,
    message: ok
      ? "Email sent — check inbox"
      : "Email failed — check server console for RESEND ERROR",
  });
});

// GET all bookings (Admin)
router.get("/", async (req, res) => {
  try {
    const bookings = await Booking.find()
      .populate(
        "assignedWorker",
        "firstName lastName email phone region workerId",
      )
      .sort({ createdAt: -1 });
    res.json(bookings);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET a single booking by its human-readable reference (e.g. BK-1234) —
// used by the Invoice Builder's "Load Booking" lookup.
router.get("/by-ref/:bookingId", async (req, res) => {
  try {
    const booking = await Booking.findOne({
      bookingId: new RegExp(`^${req.params.bookingId}$`, "i"),
    });
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    res.json(booking);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET single booking by MongoDB _id (used by Job Detail page)
router.get("/:id", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id).populate(
      "assignedWorker",
      "firstName lastName email phone region workerId hourlyRate",
    );
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    res.json(booking);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE ALL bookings (Admin) - IMPORTANT: Must be above /:id
router.delete("/all/delete", async (req, res) => {
  try {
    console.log("☢️ CLEARING ALL BOOKINGS...");
    const all = await Booking.find({});
    for (const booking of all) {
      await moveToTrash(
        "Booking",
        booking,
        `${booking.bookingId} — ${booking.customer?.firstName || ""} ${booking.customer?.lastName || ""}`.trim(),
      );
    }
    await Booking.deleteMany({});
    res.json({ message: "All bookings cleared successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});


// POST a new booking
// POST a new booking
// Creates a booking exactly as the admin "New booking" form does (save, lead, Stripe link,
// emails, SMS, worker notifications). Shared by POST /api/bookings and the AI receptionist.
async function createBooking(body) {
  const booking = new Booking(body);
  // If postcode is provided separately and not already in address, append it
  if (body.details?.postcode && body.details?.address) {
    const postcode = (body.details.postcode || "").trim();
    const address = (body.details.address || "").trim();
    if (postcode && !address.toLowerCase().includes(postcode.toLowerCase())) {
      body.details.address = `${address}, ${postcode}`;
    }
  }
  // Explicitly set Mixed fields to bypass potential strict schema stripping
  booking.set("details", body.details);
  booking.set("property", body.property);
  booking.set("meta", body.meta);

  // Cleaner's hourly pay: the service's Staff Pay rate, else the standard rate
  if (booking.workerRate == null) booking.workerRate = await workerRateFor(booking.service);

  const newBooking = await booking.save();

  // Capture the customer as a lead (name/email/phone) so they're
  // available for future email marketing campaigns.
  try {
    const email = (newBooking.customer?.email || "").trim().toLowerCase();
    if (email) {
      const existingLead = await Lead.findOne({ email });
      if (!existingLead) {
        await Lead.create({
          name: `${newBooking.customer?.firstName || ""} ${newBooking.customer?.lastName || ""}`.trim(),
          email,
          phone: newBooking.customer?.phone || "",
          source: "Booking",
          acknowledged: true,
        });
      }
    }
  } catch (leadErr) {
    console.error("⚠️ Failed to capture booking lead:", leadErr.message);
  }

  // ── Regular clean with a payment link (weekly / fortnightly / monthly / every 3 months) ──
  // Becomes a regular clean like the website's: the first payment saves the card, each later
  // visit is charged 24 hours before and only then confirmed and shown to cleaners.
  const recurFreq = newBooking.details?.frequency;
  const subscriptions = require("../utils/subscriptions");
  let regularClean = null;
  if (
    subscriptions.isSubscriptionFrequency(recurFreq) &&
    !newBooking.noPaymentRequired &&
    newBooking.payment?.status === "Pending" &&
    newBooking.payment?.billingType !== "flat" &&
    newBooking.payment?.method !== "Dev Mode" &&
    Number(newBooking.payment?.amount) > 0
  ) {
    try {
      const visitPrice = Number(newBooking.payment.amount);
      // The one-off set-up fee (admin → Regular Cleans) is added to the first payment only.
      const fee = await subscriptions.getSetupFeeFor(newBooking.service);
      const feeAmount = subscriptions.setupFeeFor(fee, newBooking.details?.duration);
      if (feeAmount > 0) {
        newBooking.payment.amount = Math.round((visitPrice + feeAmount) * 100) / 100;
        newBooking.meta = { ...(newBooking.meta || {}), setupFee: feeAmount, setupFeeLabel: fee.label };
        newBooking.markModified("meta");
        await newBooking.save();
      }
      regularClean = await subscriptions.createSubscription(newBooking, {
        visitPrice, source: "Admin", trustPrice: true,
      });
    } catch (subErr) {
      console.error(`Regular clean setup (admin) failed for ${newBooking.bookingId}, using a booking series:`, subErr.message);
    }
  }

  // ── Recurring series generation ──────────────────────────────────────────
  // When frequency is not "Once" (and it isn't a regular clean above), stamp a recurringGroup on
  // the first booking and create the future visits silently (no emails, no payment links).
  // Visits that need paying stay Pending — not confirmed, not shown to cleaners.
  if (recurFreq && recurFreq !== "Once" && !regularClean) {
    const groupId = `RG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    // Tag the first booking with the group ID
    await Booking.findByIdAndUpdate(newBooking._id, {
      $set: { meta: { recurringGroup: groupId } },
    });
    newBooking.meta = { recurringGroup: groupId };

    const RECUR_SCHEDULES = {
      Weekly: { type: "days", step: 7, total: 12 },
      Fortnightly: { type: "days", step: 14, total: 12 },
      "Bi-weekly": { type: "days", step: 14, total: 12 },
      Monthly: { type: "months", step: 1, total: 12 },
      Quarterly: { type: "months", step: 3, total: 4 },
      Yearly: { type: "months", step: 12, total: 2 },
    };
    const rule = RECUR_SCHEDULES[recurFreq];

    if (rule) {
      const baseDate = new Date(newBooking.schedule.date);
      const baseData = newBooking.toObject();
      for (let i = 1; i < rule.total; i++) {
        const instanceDate = new Date(baseDate);
        if (rule.type === "days") {
          instanceDate.setDate(instanceDate.getDate() + rule.step * i);
        } else {
          instanceDate.setMonth(instanceDate.getMonth() + rule.step * i);
        }
        try {
          await Booking.create({
            ...baseData,
            _id: undefined,
            bookingId: `BK-R${Math.floor(100000 + Math.random() * 900000)}`,
            schedule: { ...baseData.schedule, date: instanceDate },
            status: baseData.noPaymentRequired ? "Confirmed" : "Pending",
            skipConfirmationEmail: true,
            noPaymentRequired: Boolean(baseData.noPaymentRequired),
            payment: {
              ...baseData.payment,
              status: "Pending",
              stripePaymentIntentId: null,
            },
            meta: { recurringGroup: groupId },
            assignedWorker: null,
            assignedWorkerName: null,
            rejectedBy: [],
            checklist: [],
            jobAcceptedTime: null,
            jobArrivedTime: null,
            jobStartTime: null,
            jobEndTime: null,
            jobDurationActual: 0,
            createdAt: new Date(),
          });
        } catch (recurErr) {
          console.error(
            `⚠️ Recurring instance ${i} failed:`,
            recurErr.message,
          );
        }
      }
      console.log(
        `📅 Created ${rule.total}-booking ${recurFreq} series → group ${groupId}`,
      );
    }
  }
  // ── End recurring ────────────────────────────────────────────────────────

  // ✅ Skip all emails for DEV MODE bookings (testing only)
  const isDevMode =
    newBooking.payment && newBooking.payment.method === "Dev Mode";

  // Check if payment was already completed via Stripe (not pending payment)
  const isPaymentCompleted =
    newBooking.payment &&
    (newBooking.payment.status === "Completed" ||
      newBooking.payment.status === "Confirmed" ||
      newBooking.payment.method === "Card");

  // Flat-rate bookings never get an automatic email at creation time —
  // the admin sends an invoice manually (via CRM actions) whenever it's
  // ready, for both flat-rate and hourly jobs. Admin/staff alerts below
  // still fire as normal.
  const isFlatRate = newBooking.payment?.billingType === "flat";

  if (!isDevMode) {
    // If payment is pending AND not yet paid via Stripe, send payment email with Stripe link
    if (isFlatRate) {
      console.log(
        `🔇 Flat-rate booking ${newBooking.bookingId} created — no automatic customer email sent. Send the invoice manually via CRM actions.`,
      );
    } else if (!String(newBooking.customer?.email || "").trim()) {
      // Phone bookings: the caller WhatsApps/texts their email afterwards. Admin adds it to the
      // booking and presses Resend to send the payment link.
      console.log(`🔇 Booking ${newBooking.bookingId} has no email yet — send the payment link once it's added.`);
    } else if (
      !newBooking.noPaymentRequired &&
      newBooking.payment &&
      newBooking.payment.status === "Pending" &&
      !isPaymentCompleted
    ) {
      try {
        if (regularClean) {
          // Regular clean: first clean paid now and the card saved for the following cleans.
          await subscriptions.sendFirstPaymentLink(newBooking, regularClean);
          console.log(`✅ Regular clean ${regularClean.subscriptionRef}: first payment link sent to ${newBooking.customer.email}`);
        } else {
        // Generate Stripe Checkout Link with manual capture
        const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
        const session = await stripe.checkout.sessions.create({
          payment_method_types: ["card"],
          mode: "payment",
          customer_email: newBooking.customer.email,
          payment_intent_data: {
            capture_method: "manual", // Authorize but don't capture - money held in pending
            metadata: {
              bookingId: newBooking._id.toString(),
              bookingRef: newBooking.bookingId,
              company: "Cleaniq Services",
            },
          },
          line_items: [
            {
              price_data: {
                currency: (
                  newBooking.payment.currency || "GBP"
                ).toLowerCase(),
                product_data: {
                  name: `Cleaniq - ${newBooking.service}`,
                  description: `Booking Reference: ${newBooking.bookingId}`,
                },
                unit_amount: Math.round(newBooking.payment.amount * 100),
              },
              quantity: 1,
            },
          ],
          metadata: {
            bookingId: newBooking._id.toString(),
            company: "Cleaniq Services",
          },
          success_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/payment/success?bookingId=${newBooking._id}`,
          cancel_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/`,
        });

        // Send Payment Required Email to Customer
        await sendEmail({
          to: newBooking.customer.email,
          subject: `Payment Required: Cleaniq Booking ${newBooking.bookingId}`,
          html: templates.paymentRequired(newBooking, session.url),
        });

        console.log(
          `✅ Payment email sent to ${newBooking.customer.email} with checkout link`,
        );
        }
      } catch (paymentEmailErr) {
        console.error(
          "❌ Failed to send payment email:",
          paymentEmailErr.message,
        );
        // Fallback: send plain confirmation so the customer always gets something
        if (!newBooking.skipConfirmationEmail) {
          await sendEmail({
            to: newBooking.customer.email,
            subject: `✓ Booking Received - ${newBooking.bookingId}`,
            html: templates.adminBookingCreatedEmail2(newBooking),
          }).catch(() => {});
        }
      }
    } else if (!newBooking.skipConfirmationEmail) {
      // Send Success Confirmation Email (payment already completed or admin booking).
      // Bookings created via "Create Booking (No Payment)" use a separate
      // template with no Stripe link / bank transfer details, since the
      // admin has already taken payment outside the system.
      await sendEmail({
        to: newBooking.customer.email,
        subject: `✓ Booking Successful - ${newBooking.bookingId}`,
        html: newBooking.noPaymentRequired
          ? templates.adminBookingCreatedEmail2(newBooking)
          : templates.adminBookingCreatedEmail1(newBooking),
      });
      console.log(
        `✅ Email sent to ${newBooking.customer.email} - Booking confirmation`,
      );
    } else {
      console.log(
        `🔇 Confirmation email skipped for booking ${newBooking.bookingId} (admin opted out)`,
      );
    }

    // Send Alert Email to Admin
    await sendEmail({
      to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
      subject: `🚨 New Booking: ${newBooking.bookingId}`,
      html: templates.adminNewBookingAlert(newBooking),
    });

    // Cleaners hear about the job when it's confirmed (see the end of createBooking).
  } else {
    // DEV MODE: Send dev mode success confirmation email to customer (without payment section)
    try {
      await sendEmail({
        to: newBooking.customer.email,
        subject: `✓ Booking Confirmed - ${newBooking.bookingId}`,
        html: templates.devModeBookingSuccess(newBooking),
      });
      console.log(
        `🧪 [DEV MODE] Booking ${newBooking.bookingId} created - Success email sent to customer`,
      );
    } catch (devEmailErr) {
      console.error(
        `❌ Failed to send dev mode confirmation email:`,
        devEmailErr.message,
      );
    }
  }

  // Schedule booking reminders for confirmed bookings (payment done or noPaymentRequired)
  try {
    const isConfirmed =
      newBooking.noPaymentRequired ||
      ["Confirmed", "Authorized"].includes(newBooking.status);
    const bookingDate = newBooking.schedule?.date
      ? buildBookingDateTime(
          newBooking.schedule.date,
          newBooking.schedule.timeSlot,
          newBooking.schedule?.preferredTime,
        )
      : null;
    if (isConfirmed && bookingDate && bookingDate > new Date()) {
      const payload = {
        bookingId: newBooking._id.toString(),
        bookingRef: newBooking.bookingId,
        email: newBooking.customer?.email,
        firstName: newBooking.customer?.firstName,
        service: newBooking.service,
        date: bookingDate.toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
        }),
        time: bookingDate.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }),
        bookingDateTime: bookingDate.toISOString(),
        amount: newBooking.payment?.amount,
      };
      const ms24h    = 24 * 60 * 60 * 1000;
      const ms3h     =  3 * 60 * 60 * 1000;
      const ms1h     =  1 * 60 * 60 * 1000;
      const MIN_LEAD = 15 * 60 * 1000; // skip if trigger is < 15 min away
      const now      = Date.now();
      const t24h     = bookingDate.getTime() - ms24h;
      const t3h      = bookingDate.getTime() - ms3h;
      const t1h      = bookingDate.getTime() - ms1h;
      if (t24h > now + MIN_LEAD) {
        await scheduleTask("booking_reminder_24h", new Date(t24h), payload);
      }
      if (t3h > now + MIN_LEAD) {
        await scheduleTask("booking_reminder_3h", new Date(t3h), payload);
      }
      if (t1h > now + MIN_LEAD) {
        await scheduleTask("booking_reminder_1h", new Date(t1h), payload);
      }
    }
  } catch (schedErr) {
    console.error(
      "⚠️ Failed to schedule booking reminders:",
      schedErr.message,
    );
  }

  // SMS: confirm new booking (fire-and-forget)
  setImmediate(async () => {
    try {
      if (newBooking.status === "Confirmed") {
        await sms.triggerBookingConfirmed(newBooking);
      }
    } catch (smsErr) {
      console.error("SMS create trigger error:", smsErr.message);
    }
  });

  // Tell cleaners about the job — only when it's confirmed or needs no payment. Unpaid jobs are
  // announced when they're paid (Stripe webhook / regular-clean charge) or admin confirms them.
  if (newBooking.status === "Confirmed" || newBooking.noPaymentRequired) {
    require("../utils/jobAnnounce").announceNewJob(newBooking);
  }

  return newBooking;
}

router.post("/", async (req, res) => {
  try {
    // At least 3 hours' notice, so a cleaner has time to get there.
    const soon = require("../utils/bookingNotice").tooSoon(req.body?.schedule);
    if (soon) return res.status(400).json({ message: soon });
    res.status(201).json(await createBooking(req.body));
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// UPDATE a booking (Admin)
// POST /api/bookings/:id/checklist/send — save the checklist and send the same list to the
// customer and/or the cleaner(s) on the job (email + app notification for cleaners).
// body: { tasks: [{task, done}], to: ["customer", "cleaner"] }
router.post("/:id/checklist/send", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    const tasks = (Array.isArray(req.body?.tasks) ? req.body.tasks : booking.checklist || [])
      .map((t) => ({ task: String(t?.task || "").trim().slice(0, 300), done: !!t?.done }))
      .filter((t) => t.task)
      .slice(0, 100);
    if (!tasks.length) return res.status(400).json({ message: "The checklist is empty." });
    const to = new Set(Array.isArray(req.body?.to) ? req.body.to : []);
    if (!to.has("customer") && !to.has("cleaner")) return res.status(400).json({ message: "Choose who to send it to." });

    booking.checklist = tasks;
    await booking.save();
    // Shifts of a split job get the same list.
    await Booking.updateMany({ parentBooking: booking._id, isShift: true }, { $set: { checklist: tasks } });

    const emails = require("../utils/cleaniqEmailTemplates");
    const dateText = booking.schedule?.date
      ? `${new Date(booking.schedule.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" })}${booking.schedule?.preferredTime ? ` at ${booking.schedule.preferredTime}` : ""}`
      : "your booked date";
    const common = { bookingRef: booking.bookingId, service: booking.service, dateText, tasks };
    const sent = { customer: null, cleaners: [] };
    const problems = [];

    if (to.has("customer")) {
      const email = booking.customer?.email;
      if (!email) problems.push("This booking has no customer email.");
      else {
        const ok = await sendEmail({ to: email, subject: `Your cleaning checklist – ${booking.bookingId}`, html: emails.bookingChecklist({ ...common, name: booking.customer?.firstName }) });
        if (ok) sent.customer = email; else problems.push(`The email to ${email} didn't send.`);
      }
    }

    if (to.has("cleaner")) {
      const shiftWorkers = (await Booking.find({ parentBooking: booking._id, isShift: true }).select("assignedWorker").lean()).map((x) => x.assignedWorker);
      const ids = [...new Set([booking.assignedWorker, ...shiftWorkers].filter(Boolean).map(String))];
      if (!ids.length) problems.push("No cleaner is assigned to this job yet.");
      const workers = await Worker.find({ _id: { $in: ids } }).select("firstName lastName email").lean();
      const { sendPushToUser } = require("../utils/pushNotifications");
      for (const w of workers) {
        const message = `The checklist for ${booking.bookingId} (${booking.service}) has been sent to you: ${tasks.length} tasks. Open the job to see it.`;
        await Notification.create({ workerId: w._id, title: "Cleaning checklist", message, type: "job", bookingId: booking.bookingId }).catch(() => {});
        sendPushToUser("worker", w._id, "📋 Cleaning checklist", message, { type: "checklist", bookingId: booking.bookingId }, { channelId: "cleaniq-jobs" }).catch(() => {});
        const ok = w.email ? await sendEmail({ to: w.email, subject: `Checklist for your job ${booking.bookingId}`, html: emails.bookingChecklist({ ...common, name: w.firstName, forCleaner: true }) }) : false;
        sent.cleaners.push({ name: `${w.firstName || ""} ${w.lastName || ""}`.trim(), email: w.email || "", emailed: !!ok });
      }
    }

    res.json({ booking, sent, problems });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const existingBooking = await Booking.findById(req.params.id);
    if (!existingBooking)
      return res.status(404).json({ message: "Booking not found" });

    // A shift of a split job (Rota): status changes run the same steps as the worker app, so the
    // customer only hears about the first arrival and the finished job (on the main booking), and
    // never gets emails, reminders or invoices from the shift itself.
    // Other edits to a shift are saved quietly too (the customer never hears about shifts).
    if (existingBooking.isShift) {
      const { status, _id, isShift, parentBooking, shiftNumber, ...rest } = req.body;
      if (Object.keys(rest).length) await Booking.updateOne({ _id: existingBooking._id }, { $set: rest });
      const shift = await Booking.findById(existingBooking._id);
      if (!status || status === existingBooking.status) return res.json(shift);
      const result = await require("./workers").shiftStatusChange(shift, status);
      return res.json(result.booking || shift);
    }

    const wasCompleted =
      existingBooking.status === "Completed" ||
      existingBooking.status === "Completed - Unpaid";
    const isNowCompleted = req.body.status === "Completed";
    const isNowCompletedUnpaid = req.body.status === "Completed - Unpaid";
    const prevStatus = existingBooking.status;
    const newStatus = req.body.status;
    // assignedWorker can arrive as an id or as the whole worker ({ _id, firstName, … }).
    const idOf = (w) => (w && typeof w === "object" && w._id ? String(w._id) : w ? String(w) : undefined);
    const prevWorker = idOf(existingBooking.assignedWorker);
    const newWorker = idOf(req.body.assignedWorker);

    // If postcode is provided separately and not already in address, append it
    if (req.body.details?.postcode && req.body.details?.address) {
      const postcode = (req.body.details.postcode || "").trim();
      const address = (req.body.details.address || "").trim();
      if (postcode && !address.toLowerCase().includes(postcode.toLowerCase())) {
        req.body.details.address = `${address}, ${postcode}`;
      }
    }
    const updatedBooking = await Booking.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true },
    );

    // Date or time changed in the edit form: replace the "clean coming up" reminders.
    const sched = (b) => `${b?.schedule?.date ? new Date(b.schedule.date).toISOString() : ""}|${b?.schedule?.timeSlot || ""}|${b?.schedule?.preferredTime || ""}`;
    if (req.body.schedule && sched(existingBooking) !== sched(updatedBooking)) {
      await require("../utils/automationEngine").rescheduleBookingReminders(updatedBooking).catch((e) => console.error("Reminder reschedule error:", e.message));
    }

    // Keep the company's job (customer app) in step with admin status changes.
    if (newStatus && newStatus !== prevStatus) await syncCompanyJob(updatedBooking);
    // Regular clean marked Arrived/In Progress/Completed by admin: charge the visit like the
    // worker app does (no-op if it's already been charged).
    if (["Arrived", "In Progress", "Completed", "Completed - Unpaid"].includes(newStatus) && newStatus !== prevStatus) {
      await require("../utils/subscriptions").chargeVisitOnArrival(updatedBooking);
    }

    // Send Invoice Email and update worker wallet if status just changed to Completed
    if (!wasCompleted && isNowCompleted) {
      console.log(
        `✅ Booking ${updatedBooking.bookingId} marked as completed. Sending invoice receipt...`,
      );

      // Update worker wallet with earned amount — isolated so a failure here
      // never prevents the invoice email from being sent below.
      try {
        if (updatedBooking.assignedWorker) {
          const Worker = require("../models/Worker");
          const workerEarnings =
            (updatedBooking.workerRate || 0) *
            (updatedBooking.details?.duration ||
              updatedBooking.workerDuration ||
              updatedBooking.duration ||
              0);

          if (workerEarnings > 0) {
            const worker = await Worker.findById(updatedBooking.assignedWorker);
            if (worker) {
              if (!worker.wallet) {
                worker.wallet = {
                  totalEarned: 0,
                  balance: 0,
                  onHold: 0,
                  withdrawn: 0,
                };
              }
              // Just ensure wallet exists - balance will be calculated on fetch
              worker.wallet.lastUpdated = new Date();
              await worker.save();
              console.log(
                `💰 Booking completed for worker ${updatedBooking.assignedWorkerName}: +£${workerEarnings.toFixed(2)}`,
              );

              // Auto-create scheduled payout if bank details exist
              // (or a linked Stripe account — those are paid automatically by Stripe 48 hours after the job)
              if (
                (worker.bankDetails?.accountName &&
                  worker.bankDetails?.accountNumber) ||
                worker.stripeAccountId
              ) {
                try {
                  const Withdrawal = require("../models/Withdrawal");
                  const Service = require("../models/Service");

                  // Calculate earnings for THIS job (just completed)
                  const service = await Service.findOne({
                    name: updatedBooking.service,
                  });

                  let jobEarnings = 0;

                  if (service?.type === "hourly") {
                    // For hourly services: hourlyRate × duration
                    const duration =
                      updatedBooking.details?.duration ||
                      updatedBooking.workerDuration ||
                      updatedBooking.duration ||
                      0;
                    jobEarnings = (service?.workerHourlyRate || 0) * duration;
                  } else {
                    // For flat-rate services: use workerPaymentRate
                    jobEarnings = service?.workerPaymentRate || 0;
                  }

                  // Fallback to old calculation if no service rate available
                  if (jobEarnings === 0) {
                    jobEarnings =
                      (updatedBooking.workerRate || 0) *
                      (updatedBooking.details?.duration ||
                        updatedBooking.workerDuration ||
                        updatedBooking.duration ||
                        0);
                  }

                  // Skip if no earnings
                  if (jobEarnings > 0) {
                    // Paid on the cleaner's next payday (weekly or monthly), at least 48 hours after the job.
                    const expectedPayoutDate = require("../utils/workerPayouts").payoutDueDate(new Date(), worker);

                    const jobRecord = {
                      bookingId: updatedBooking.bookingId,
                      service: updatedBooking.service,
                      amount: jobEarnings,
                      completedDate: updatedBooking.updatedAt,
                    };

                    // CREATE NEW withdrawal for EACH job (no accumulation)
                    // Each job gets its own separate withdrawal record
                    const withdrawal = new Withdrawal({
                      workerId: updatedBooking.assignedWorker,
                      workerName: `${worker.firstName} ${worker.lastName}`,
                      workerEmail: worker.email,
                      workerPhone: worker.phone,
                      workerAddress: worker.address,
                      workerPostcode: worker.postcode,
                      amount: jobEarnings,
                      completedJobs: [jobRecord],
                      bankDetails: {
                        accountName: worker.bankDetails?.accountName || "",
                        accountNumber: worker.bankDetails?.accountNumber || "",
                        sortCode: worker.bankDetails?.sortCode || "",
                        bankName: worker.bankDetails?.bankName || "",
                      },
                      status: "upcoming",
                      payoutType: "fixed_8days",
                      expectedPayoutDate,
                    });

                    await withdrawal.save();

                    console.log(
                      `✅ Created withdrawal: £${jobEarnings.toFixed(
                        2,
                      )} for ${updatedBooking.service} on ${expectedPayoutDate.toDateString()}`,
                    );

                    // Update worker wallet - add to onHold
                    worker.wallet.onHold =
                      (worker.wallet.onHold || 0) + jobEarnings;
                    await worker.save();

                    console.log(
                      `✅ Payment scheduled: £${jobEarnings.toFixed(
                        2,
                      )} for ${worker.firstName} ${worker.lastName} - Will pay on ${expectedPayoutDate.toDateString()}`,
                    );

                    // Send notification email
                    try {
                      await sendEmail({
                        to: worker.email,
                        subject: "✅ Payment Scheduled - Cleaniq",
                        html: `
                        <h2>Payment Scheduled</h2>
                        <p>Hi ${worker.firstName},</p>
                        <p>Your completed cleaning work has been recorded and a payment of <strong>£${jobEarnings.toFixed(
                          2,
                        )}</strong> is scheduled.</p>
                        <p><strong>Service:</strong> ${updatedBooking.service}</p>
                        <p><strong>Payout Type:</strong> 8-Day Fixed Schedule</p>
                        <p><strong>Expected Payment Date:</strong> ${expectedPayoutDate.toLocaleDateString()}</p>
                        <p>You'll receive another email confirmation when payment has been processed.</p>
                      `,
                      });
                      console.log(
                        `✅ Payment scheduled email sent to: ${worker.email}`,
                      );
                    } catch (err) {
                      console.error(
                        "⚠️ Failed to send payout notification:",
                        err,
                      );
                    }
                  }
                } catch (err) {
                  console.error("⚠️ Error auto-creating payout:", err);
                }
              }
            }
          }
        }
      } catch (walletErr) {
        console.error(
          "⚠️ Worker wallet update failed (invoice will still send):",
          walletErr.message,
        );
      }

      // CAPTURE AUTHORIZED PAYMENT when booking is completed
      if (
        updatedBooking.payment?.stripePaymentIntentId &&
        updatedBooking.payment.status === "Authorized"
      ) {
        try {
          const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
          const capturedPayment = await stripe.paymentIntents.capture(
            updatedBooking.payment.stripePaymentIntentId,
          );

          // Update booking to mark payment as captured
          updatedBooking.payment.status = "Completed";
          updatedBooking.payment.capturedAt = new Date();
          await updatedBooking.save();

          console.log(
            `💳 ✅ Payment captured for booking ${updatedBooking.bookingId} - Status: ${capturedPayment.status}`,
          );

          // The customer gets the Invoice & Receipt email for this (sent once the clean is completed).
        } catch (captureErr) {
          console.error(
            `❌ Failed to capture payment for booking ${updatedBooking.bookingId}:`,
            captureErr.message,
          );
        }
      }

      // Invoice & receipt (once per booking — not again if the cleaner already completed it).
      await sendCompletionInvoice(updatedBooking);

      // "Is everything fine with your clean?" 1 hour after.
      await require("../utils/happyCheck").schedule(updatedBooking);

      // Schedule post-service automation sequence
      try {
        const now = new Date();
        const payload = {
          bookingId: updatedBooking._id.toString(),
          bookingRef: updatedBooking.bookingId,
          email: updatedBooking.customer?.email,
          firstName: updatedBooking.customer?.firstName,
          service: updatedBooking.service,
        };
        await scheduleTask(
          "review_request_2h",
          new Date(now.getTime() + 2 * 60 * 60 * 1000),
          payload,
        );
        await scheduleTask(
          "referral_offer_48h",
          new Date(now.getTime() + 48 * 60 * 60 * 1000),
          payload,
        );
        await scheduleTask(
          "rebooking_discount_3d",
          new Date(now.getTime() + 72 * 60 * 60 * 1000),
          payload,
        );
        await scheduleTask(
          "followup_1w",
          new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000),
          payload,
        );
        await scheduleTask(
          "followup_2w",
          new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
          payload,
        );
        await scheduleTask(
          "followup_1m",
          new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
          payload,
        );
        await scheduleTask(
          "followup_2m",
          new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000),
          payload,
        );
        await scheduleTask(
          "followup_3m",
          new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000),
          payload,
        );
        console.log(
          `⚙️ Post-service automations scheduled for booking ${updatedBooking.bookingId}`,
        );
      } catch (schedErr) {
        console.error(
          "⚠️ Failed to schedule post-service automations:",
          schedErr.message,
        );
      }
    }

    // Completed - Unpaid: send invoice email (no PAID label) + update worker wallet, no Stripe capture
    // Used for corporate/B2B clients that pay on a fortnightly or monthly cycle
    if (!wasCompleted && isNowCompletedUnpaid) {
      console.log(
        `✅ Booking ${updatedBooking.bookingId} marked as Completed - Unpaid. Sending awaiting-payment invoice...`,
      );

      try {
        await sendEmail({
          to: updatedBooking.customer.email,
          subject: `Invoice & Service Completion: ${updatedBooking.bookingId} — Payment Due`,
          html: templates.invoiceAwaitingPayment(updatedBooking),
        });
        console.log(
          `📧 Awaiting-payment invoice sent to ${updatedBooking.customer.email}`,
        );
      } catch (invoiceErr) {
        console.error(
          `❌ Failed to send awaiting-payment invoice for ${updatedBooking.bookingId}:`,
          invoiceErr.message,
        );
      }
      try {
        if (updatedBooking.assignedWorker) {
          const Worker = require("../models/Worker");
          const workerEarnings =
            (updatedBooking.workerRate || 0) *
            (updatedBooking.details?.duration ||
              updatedBooking.workerDuration ||
              updatedBooking.duration ||
              0);

          if (workerEarnings > 0) {
            const worker = await Worker.findById(updatedBooking.assignedWorker);
            if (worker) {
              if (!worker.wallet) {
                worker.wallet = {
                  totalEarned: 0,
                  balance: 0,
                  onHold: 0,
                  withdrawn: 0,
                };
              }
              worker.wallet.lastUpdated = new Date();
              await worker.save();
              console.log(
                `💰 Completed-Unpaid: worker wallet updated for ${updatedBooking.assignedWorkerName}`,
              );
            }
          }
        }
      } catch (walletErr) {
        console.error(
          "⚠️ Worker wallet update failed for Completed-Unpaid:",
          walletErr.message,
        );
      }
    }

    // ── Update linked Job status when company booking is confirmed ──────────
    if (prevStatus !== "Confirmed" && newStatus === "Confirmed" && updatedBooking.meta?.isCompanyJob) {
      try {
        const Job = require("../models/Job");
        await Job.findOneAndUpdate(
          { linkedBookingId: updatedBooking._id },
          { status: "approved" }
        );
      } catch (jobErr) {
        console.error("Failed to update linked job status:", jobErr.message);
      }
    }

    // ── Schedule reminders when admin manually confirms a Pending booking ─────
    if (prevStatus !== "Confirmed" && newStatus === "Confirmed") {
      try {
        const bookingDate = updatedBooking.schedule?.date
          ? buildBookingDateTime(
              updatedBooking.schedule.date,
              updatedBooking.schedule.timeSlot,
              updatedBooking.schedule?.preferredTime,
            )
          : null;
        if (bookingDate && bookingDate > new Date()) {
          const payload = {
            bookingId: updatedBooking._id.toString(),
            bookingRef: updatedBooking.bookingId,
            email: updatedBooking.customer?.email,
            firstName: updatedBooking.customer?.firstName,
            service: updatedBooking.service,
            date: bookingDate.toLocaleDateString("en-GB", {
              weekday: "long",
              day: "numeric",
              month: "long",
            }),
            time: bookingDate.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }),
            bookingDateTime: bookingDate.toISOString(),
            amount: updatedBooking.payment?.amount,
          };
          const ms24h    = 24 * 60 * 60 * 1000;
          const ms3h     =  3 * 60 * 60 * 1000;
          const MIN_LEAD = 15 * 60 * 1000;
          const now      = Date.now();
          const t24h     = bookingDate.getTime() - ms24h;
          const t3h      = bookingDate.getTime() - ms3h;
          if (t24h > now + MIN_LEAD) {
            await scheduleTask("booking_reminder_24h", new Date(t24h), payload);
          }
          if (t3h > now + MIN_LEAD) {
            await scheduleTask("booking_reminder_3h", new Date(t3h), payload);
          }
          console.log(
            `⚙️ Reminders scheduled for manually-confirmed booking ${updatedBooking.bookingId}`,
          );
        }
      } catch (schedErr) {
        console.error(
          "⚠️ Failed to schedule reminders on manual confirmation:",
          schedErr.message,
        );
      }
    }

    // ── Tell cleaners when a booking first becomes Confirmed (once per job) ──
    if (prevStatus !== "Confirmed" && newStatus === "Confirmed" && !updatedBooking.assignedWorker) {
      require("../utils/jobAnnounce").announceNewJob(updatedBooking);
    }

    // ── Status-change phone notification (customer app) ─────────────────────
    // Cleaner actions in the worker app notify the customer themselves; this covers changes admin
    // makes here. Skipped when admin chose not to tell the customer (skipStatusEmail).
    const STATUS_PUSH = {
      Confirmed: ["Booking confirmed ✅", (b) => `Your ${b.service} is confirmed.`],
      Assigned: ["Cleaner assigned", (b) => `${b.assignedWorkerName || "A cleaner"} will do your ${b.service}.`],
      Arrived: ["Your cleaner has arrived", (b) => `${b.assignedWorkerName || "Your cleaner"} is at your property.`],
      "In Progress": ["Cleaning has started", (b) => `Your ${b.service} is under way.`],
      Completed: ["All done — spotless!", (b) => `Your ${b.service} is finished. Tap to see the details and rate your cleaner.`],
      "Completed - Unpaid": ["Your clean is finished", (b) => `Your ${b.service} is done. Your invoice has been emailed to you.`],
      Cancelled: ["Booking cancelled", (b) => `Your ${b.service} (${b.bookingId}) has been cancelled.`],
    };
    if (prevStatus !== newStatus && STATUS_PUSH[newStatus] && !req.body.skipStatusEmail) {
      const [title, body] = STATUS_PUSH[newStatus];
      require("../utils/pushNotifications").pushToBookingCustomer(updatedBooking, title, body(updatedBooking), { type: "status" }).catch(() => {});
    }

    // ── Status-change customer email — fires for every status switch ─────────
    // Completed and Completed-Unpaid are excluded here because they already
    // send a dedicated invoice email in the blocks above.
    // Pass skipStatusEmail:true in the request body to suppress this email.
    const statusEmailExcluded = ["Completed", "Completed - Unpaid"];
    if (
      prevStatus !== newStatus &&
      newStatus &&
      !statusEmailExcluded.includes(newStatus) &&
      updatedBooking.customer?.email &&
      !req.body.skipStatusEmail
    ) {
      setImmediate(async () => {
        try {
          // When status moves to Pending and payment is required, send the
          // payment required email with a fresh Stripe checkout link.
          if (newStatus === "Pending" && !updatedBooking.noPaymentRequired) {
            let paymentUrl = null;
            try {
              const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
              const amount = updatedBooking.payment?.amount || updatedBooking.totalAmount || updatedBooking.price || 0;
              const stripeSession = await stripe.checkout.sessions.create({
                payment_method_types: ["card"],
                mode: "payment",
                customer_email: updatedBooking.customer.email,
                payment_intent_data: {
                  capture_method: "manual",
                  metadata: { bookingId: updatedBooking._id.toString(), bookingRef: updatedBooking.bookingId, company: "Cleaniq Services" },
                },
                line_items: [{
                  price_data: {
                    currency: (updatedBooking.payment?.currency || "GBP").toLowerCase(),
                    product_data: { name: `Cleaniq - ${updatedBooking.service}`, description: `Booking Reference: ${updatedBooking.bookingId}` },
                    unit_amount: Math.round(amount * 100),
                  },
                  quantity: 1,
                }],
                metadata: { bookingId: updatedBooking._id.toString(), company: "Cleaniq Services" },
                success_url: `https://cleaniqservices.com/account/dashboard?payment=success&bookingId=${updatedBooking._id}`,
                cancel_url: `https://cleaniqservices.com/`,
              });
              paymentUrl = stripeSession.url;
              // Store the link so resend can reuse it
              updatedBooking.meta = updatedBooking.meta || {};
              updatedBooking.meta.lastPaymentLinkUrl = paymentUrl;
              await updatedBooking.save();
            } catch (stripeErr) {
              console.error("⚠️ Stripe session error on Pending status change:", stripeErr.message);
            }
            const subject = `Payment Required: Cleaniq Booking ${updatedBooking.bookingId}`;
            console.log(`📧 Pending → sending payment required email to ${updatedBooking.customer.email}`);
            const ok = await sendEmail({ to: updatedBooking.customer.email, subject, html: templates.paymentRequired(updatedBooking, paymentUrl) });
            console.log(`📧 Payment required email ${ok ? "✅ sent" : "❌ failed"} → ${updatedBooking.customer.email}`);
            return;
          }

          const subjectMap = {
            Confirmed: `Booking Confirmed ✅ — ${updatedBooking.bookingId}`,
            Assigned: `Cleaner Assigned — ${updatedBooking.bookingId}`,
            Arrived: `Your Cleaner Has Arrived — ${updatedBooking.bookingId}`,
            "In Progress": `Cleaning In Progress 🧹 — ${updatedBooking.bookingId}`,
            Cancelled: `Booking Cancelled — ${updatedBooking.bookingId}`,
          };
          const subject =
            subjectMap[newStatus] ||
            `Booking Update — ${updatedBooking.bookingId} | Cleaniq Services`;
          console.log(
            `📧 Status changed "${prevStatus}" → "${newStatus}" — sending email to ${updatedBooking.customer.email}`,
          );
          const ok = await sendEmail({
            to: updatedBooking.customer.email,
            subject,
            // Confirmed: the full booking confirmation (same as when a payment confirms it).
            html: newStatus === "Confirmed" ? templates.bookingConfirmation(updatedBooking, await require("../utils/appPromo").appPromoFor(updatedBooking.customer.email)) : buildBookingStatusUpdateEmail(updatedBooking),
          });
          console.log(
            `📧 Status email ${ok ? "✅ sent" : "❌ failed"} → ${updatedBooking.customer.email} [${newStatus}]`,
          );
        } catch (emailErr) {
          console.error("⚠️ Status-change email error:", emailErr.message);
        }
      });
    }

    // ── SMS triggers (fire-and-forget — never block the response) ──────────
    setImmediate(async () => {
      try {
        // Booking confirmed
        if (prevStatus !== "Confirmed" && newStatus === "Confirmed") {
          await sms.triggerBookingConfirmed(updatedBooking);
        }
        // Booking cancelled — push assigned worker if any
        if (prevStatus !== "Cancelled" && newStatus === "Cancelled") {
          await sms.triggerBookingCancelled(updatedBooking);
          if (updatedBooking.assignedWorker) {
            try {
              const w = await Worker.findById(updatedBooking.assignedWorker).select("expoPushToken pushTokens").lean();
              if (tokensOf(w).length) {
                await sendWorkersPush(tokensOf(w), {
                  title: "Booking Cancelled",
                  body: `${updatedBooking.service} on ${updatedBooking.schedule?.timeSlot || ""} has been cancelled.`,
                  data: { type: "cancelled", bookingId: updatedBooking.bookingId },
                });
              }
            } catch (e) {
              console.error("Worker cancel push error:", e.message);
            }
          }
        }
        // Booking completed
        if (!wasCompleted && isNowCompleted) {
          await sms.triggerBookingCompleted(updatedBooking);
        }
        // Worker assigned (new assignment or change)
        if (newWorker && newWorker !== prevWorker) {
          const worker = await Worker.findById(newWorker).select(
            "firstName lastName phone",
          );
          const workerName = worker
            ? `${worker.firstName} ${worker.lastName}`.trim()
            : "your cleaner";
          await sms.triggerWorkerAssigned(updatedBooking, workerName);
          if (worker)
            await sms.triggerWorkerJobAssigned(updatedBooking, worker);
        }
      } catch (smsErr) {
        console.error("SMS trigger error:", smsErr.message);
      }
    });

    res.json(updatedBooking);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT /:id/reschedule — Admin reschedules a booking and emails the customer
// Moves a booking to a new date/time exactly as the admin reschedule does (save, email the
// customer, notify the assigned cleaner). Shared by the admin route and the AI receptionist.
async function rescheduleBooking(booking, { date, timeSlot, preferredTime }) {
  const oldDate = booking.schedule?.date
    ? new Date(booking.schedule.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : "—";
  const oldSlot = booking.schedule?.timeSlot || "—";
  const oldPref = booking.schedule?.preferredTime || "";

  booking.meta = booking.meta || {};
  const nextRescheduleCount = Number(booking.meta.rescheduleCount || 0) + 1;
  booking.meta.rescheduleCount = nextRescheduleCount;
  booking.meta.rescheduleFeePaidAt = booking.meta.rescheduleFeePaidAt || null;
  booking.meta.pendingReschedule = null;

  booking.schedule = {
    ...booking.schedule,
    date:          new Date(date),
    timeSlot,
    preferredTime: preferredTime || "",
  };
  await booking.save();
  // A split job moves with all its shifts (each keeps its gap from the job's start time).
  if (booking.splitIntoShifts) {
    await require("../utils/shifts").moveShifts(booking, { oldSlot: oldPref || oldSlot, newSlot: preferredTime || timeSlot })
      .catch((e) => console.error("Shift move error:", e.message));
  }
  await require("../utils/automationEngine").rescheduleBookingReminders(booking).catch((e) => console.error("Reminder reschedule error:", e.message));
  require("../utils/pushNotifications").pushToBookingCustomer(
    booking,
    "Your booking has been moved",
    `${booking.service} is now on ${new Date(date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${preferredTime || timeSlot ? ` at ${preferredTime || timeSlot}` : ""}.`,
    { type: "rescheduled" },
  ).catch(() => {});

  const newDateFmt = new Date(date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const customerEmail = booking.customer?.email;
  const customerName  = booking.customer?.firstName || "there";

  if (customerEmail) {
    setImmediate(async () => {
      try {
        await sendEmail({
          to: customerEmail,
          subject: `📅 Your booking has been rescheduled – ${booking.bookingId} | Cleaniq Services`,
          html: `
<div style="font-family:'Helvetica Neue',Arial,sans-serif;max-width:580px;margin:auto;background:#f8fafc;padding:32px;border-radius:20px;">
<div style="background:#0F6B4C;border-radius:16px;padding:28px 32px;margin-bottom:24px;">
  <h1 style="color:#fff;font-size:22px;font-weight:800;margin:0 0 4px;">Booking Rescheduled</h1>
  <p style="color:#a7f3d0;font-size:13px;margin:0;font-weight:600;">Ref: ${booking.bookingId}</p>
</div>
<div style="background:#fff;border-radius:16px;padding:28px 32px;margin-bottom:16px;border:1px solid #e2e8f0;">
  <p style="font-size:15px;color:#1e293b;margin:0 0 20px;">Hi <strong>${customerName}</strong>,</p>
  <p style="font-size:14px;color:#475569;margin:0 0 24px;">Your cleaning appointment has been rescheduled by our team. Please see the updated details below.</p>
  <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:8px;">
    <tr style="border-bottom:1px solid #f1f5f9;">
      <td style="font-size:12px;font-weight:700;color:#64748b;padding:10px 0;">Previous Date</td>
      <td align="right" style="font-size:12px;font-weight:700;color:#EF4444;padding:10px 0;">${oldDate}${oldSlot ? " · " + oldSlot : ""}${oldPref ? " (" + oldPref + ")" : ""}</td>
    </tr>
    <tr style="border-bottom:1px solid #f1f5f9;">
      <td style="font-size:12px;font-weight:700;color:#64748b;padding:10px 0;">New Date</td>
      <td align="right" style="font-size:13px;font-weight:800;color:#0F6B4C;padding:10px 0;">${newDateFmt} · ${timeSlot}${preferredTime ? " (" + preferredTime + ")" : ""}</td>
    </tr>
    <tr style="border-bottom:1px solid #f1f5f9;">
      <td style="font-size:12px;font-weight:700;color:#64748b;padding:10px 0;">Service</td>
      <td align="right" style="font-size:12px;font-weight:700;color:#0F172A;padding:10px 0;">${booking.service || "—"}</td>
    </tr>
    ${booking.details?.address ? `<tr><td style="font-size:12px;font-weight:700;color:#64748b;padding:10px 0;">Address</td><td align="right" style="font-size:12px;font-weight:700;color:#0F172A;padding:10px 0;">${booking.details.address}</td></tr>` : ""}
  </table>
</div>
<p style="font-size:13px;color:#64748b;text-align:center;">Questions? Reply to this email or call us at <strong>+44 7846 726428</strong>.</p>
<p style="font-size:11px;color:#94a3b8;text-align:center;margin-top:24px;">Cleaniq Services · cleaniqservices.com</p>
</div>`,
        });
      } catch (e) {
        console.error("Reschedule email error:", e.message);
      }
    });
  }

  // Push assigned worker about the reschedule
  if (booking.assignedWorker) {
    setImmediate(async () => {
      try {
        const w = await Worker.findById(booking.assignedWorker).select("expoPushToken pushTokens").lean();
        if (tokensOf(w).length) {
          const { sendWorkersPush: push } = require("../utils/pushNotifications");
          await push(tokensOf(w), {
            title: "Booking Rescheduled",
            body: `${booking.service} · ${booking.schedule?.timeSlot || ""}`,
            data: { type: "reschedule", bookingId: booking.bookingId },
          });
        }
      } catch (e) {
        console.error("Worker reschedule push error:", e.message);
      }
    });
  }

  return booking;
}

router.put("/:id/reschedule", adminAuth, async (req, res) => {
  try {
    const { date, timeSlot, preferredTime } = req.body;
    if (!date || !timeSlot)
      return res.status(400).json({ message: "date and timeSlot are required." });

    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found." });
    if (booking.isShift)
      return res.status(400).json({ message: "This is one shift of a split job. Reschedule the main booking, or change the split on the Rota." });

    await rescheduleBooking(booking, { date, timeSlot, preferredTime });
    res.json({ message: "Booking rescheduled.", booking });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE a single booking (Admin)
router.delete("/:id", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    await moveToTrash(
      "Booking",
      booking,
      `${booking.bookingId} — ${booking.customer?.firstName || ""} ${booking.customer?.lastName || ""}`.trim(),
    );
    await booking.deleteOne();
    res.json({ message: "Booking deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/bookings/:id/resend  - resend booking confirmation email (Admin)
router.post("/:id/resend", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    const { emailType = "confirmation" } = req.body;
    let subject, html, attachments = [];

    const subjectMap = {
      Confirmed:        `Booking Confirmed ✅ — ${booking.bookingId}`,
      Pending:          `Booking Received — ${booking.bookingId}`,
      Assigned:         `Cleaner Assigned — ${booking.bookingId}`,
      Arrived:          `Your Cleaner Has Arrived — ${booking.bookingId}`,
      "In Progress":    `Cleaning In Progress 🧹 — ${booking.bookingId}`,
      Cancelled:        `Booking Cancelled — ${booking.bookingId}`,
    };

    switch (emailType) {
      case "confirmation": {
        const paymentPending = (booking.status === "Pending" || booking.payment?.status === "Pending") && !booking.noPaymentRequired;
        if (paymentPending) {
          try {
            const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
            const stripeSession = await stripe.checkout.sessions.create({
              payment_method_types: ["card"],
              mode: "payment",
              customer_email: booking.customer.email,
              payment_intent_data: {
                capture_method: "manual",
                metadata: { bookingId: booking._id.toString(), bookingRef: booking.bookingId, company: "Cleaniq Services" },
              },
              line_items: [{
                price_data: {
                  currency: (booking.payment?.currency || "GBP").toLowerCase(),
                  product_data: { name: `Cleaniq - ${booking.service}`, description: `Booking Reference: ${booking.bookingId}` },
                  unit_amount: Math.round((booking.payment?.amount || booking.totalAmount || booking.price || 0) * 100),
                },
                quantity: 1,
              }],
              metadata: { bookingId: booking._id.toString(), company: "Cleaniq Services" },
              success_url: `https://cleaniqservices.com/account/dashboard?payment=success&bookingId=${booking._id}`,
              cancel_url: `https://cleaniqservices.com/`,
            });
            subject = `Payment Required: Cleaniq Booking ${booking.bookingId}`;
            html    = templates.paymentRequired(booking, stripeSession.url);
          } catch {
            subject = `Payment Required: Cleaniq Booking ${booking.bookingId}`;
            html    = templates.paymentRequired(booking, null);
          }
        } else {
          subject = `Your Booking is Confirmed — ${booking.bookingId} | Cleaniq Services`;
          html    = templates.bookingConfirmation(booking, await require("../utils/appPromo").appPromoFor(booking.customer?.email));
        }
        break;
      }
      case "status-update":
        subject = subjectMap[booking.status] || `Booking Update — ${booking.bookingId} | Cleaniq Services`;
        html    = buildBookingStatusUpdateEmail(booking);
        break;
      case "invoice":
        subject = `🧾 Invoice — ${booking.bookingId} | Cleaniq Services`;
        html    = templates.invoiceReceipt(booking);
        attachments = await buildInvoiceAttachment(booking);
        break;
      case "awaiting-payment": {
        // Try to reuse the last stored payment link URL first
        let paymentUrl = booking.meta?.lastPaymentLinkUrl || null;

        // If no stored URL, generate a fresh Stripe checkout session
        if (!paymentUrl) {
          try {
            const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY || "");
            const totalPence = Math.round((Number(booking.payment?.amount || booking.totalAmount || booking.price || 0)) * 100);
            const stripeSession = await stripe.checkout.sessions.create({
              payment_method_types: ["card"],
              line_items: [{
                price_data: {
                  currency: "gbp",
                  product_data: { name: booking.service || "Cleaning Service", description: `Cleaniq Booking ${booking.bookingId}` },
                  unit_amount: totalPence,
                },
                quantity: 1,
              }],
              mode: "payment",
              payment_intent_data: {
                capture_method: "manual",
                metadata: { bookingId: String(booking._id), bookingRef: booking.bookingId, company: "Cleaniq Services" },
              },
              success_url: `https://cleaniqservices.com/account/dashboard?payment=success&booking=${booking.bookingId}`,
              cancel_url: `https://cleaniqservices.com/`,
              customer_email: booking.customer.email,
              metadata: { bookingId: String(booking._id), bookingRef: booking.bookingId, type: "resend-payment-link" },
            });
            paymentUrl = stripeSession.url;
            // Store so it can be reused
            booking.meta = booking.meta || {};
            booking.meta.lastPaymentLinkUrl = paymentUrl;
            await booking.save();
          } catch (stripeErr) {
            console.error("Stripe session error on resend:", stripeErr.message);
            // Fall back to payment email without a link
          }
        }

        subject = `Payment Required: Cleaniq Booking ${booking.bookingId}`;
        html    = templates.paymentRequired(booking, paymentUrl);
        break;
      }
      case "review-request": {
        const reviewUrl = `https://cleaniqservices.com/review?booking=${booking.bookingId}&customer=${encodeURIComponent((booking.customer.firstName || "") + " " + (booking.customer.lastName || ""))}`;
        subject = `How did we do? Leave us a review ⭐ — Cleaniq Services`;
        html    = templates.reviewRequest(booking, reviewUrl);
        break;
      }
      default:
        return res.status(400).json({ message: "Unknown emailType" });
    }

    const ok = await sendEmail({ to: booking.customer.email, subject, html, attachments });
    if (!ok) return res.status(500).json({ message: "Failed to send email" });
    res.json({ message: "Email sent successfully" });
  } catch (err) {
    console.error("Error resending booking email:", err);
    res.status(500).json({ message: err.message });
  }
});

// GET /api/bookings/:id/confirm-payment-sent — public link clicked from the
// bank-transfer email. Flips the booking to Confirmed and alerts admin to
// verify the transfer actually landed.
router.get("/:id/confirm-payment-sent", async (req, res) => {
  const outcomePage = (
    heading,
    message,
    color = "#059669",
    bg = "#d1fae5",
    icon = "✓",
  ) => `
<!DOCTYPE html>
<html>
  <head><meta charset="utf-8" /><title>Cleaniq Services</title></head>
  <body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: Arial, Helvetica, sans-serif;">
    <table width="100%" cellpadding="0" cellspacing="0" style="padding: 48px 16px;">
      <tr>
        <td align="center">
          <table width="520" cellpadding="0" cellspacing="0" style="width: 520px; max-width: 100%; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
            <tr>
              <td style="background-color: #0f172a; padding: 28px; text-align: center;">
                <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" style="height: 40px;" />
              </td>
            </tr>
            <tr>
              <td style="padding: 44px 40px; text-align: center;">
                <span style="display: inline-block; width: 56px; height: 56px; line-height: 56px; border-radius: 50%; background-color: ${bg}; color: ${color}; font-size: 26px; font-weight: bold;">${icon}</span>
                <h1 style="margin: 20px 0 12px; font-size: 22px; color: #0f172a;">${heading}</h1>
                <p style="margin: 0; font-size: 14px; line-height: 1.7; color: #475569;">${message}</p>
                <a href="https://cleaniqservices.com" style="display: inline-block; margin-top: 28px; padding: 12px 28px; background-color: #005B41; color: #ffffff; text-decoration: none; border-radius: 6px; font-size: 13px; font-weight: bold;">Return to Cleaniq Services</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      return res
        .status(404)
        .send(
          outcomePage(
            "Booking not found",
            "We couldn't find that booking. Please contact us directly and we'll help sort it out.",
            "#dc2626",
            "#fee2e2",
            "!",
          ),
        );
    }

    if (booking.status !== "Completed" && booking.status !== "Cancelled") {
      booking.status = "Confirmed";
      booking.meta = booking.meta || {};
      booking.meta.paymentSentReportedAt = new Date();
      await booking.save();

      // SMS: booking confirmed (fire-and-forget)
      setImmediate(() =>
        sms
          .triggerBookingConfirmed(booking)
          .catch((e) =>
            console.error("SMS payment-sent trigger error:", e.message),
          ),
      );

      try {
        await sendEmail({
          to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
          subject: `💷 Customer reports payment sent — Booking ${booking.bookingId}`,
          html: `
            <div style="font-family: Arial, Helvetica, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
              <div style="background-color: #059669; padding: 28px; text-align: center;">
                <h1 style="color: #ffffff; margin: 0; font-size: 20px;">💷 Payment Reported</h1>
              </div>
              <div style="padding: 28px;">
                <p style="margin: 0 0 16px; font-size: 14px; color: #475569;"><strong>${booking.customer.firstName} ${booking.customer.lastName}</strong> says they've sent the bank transfer for booking <strong>${booking.bookingId}</strong>. Please verify it's landed before assigning a cleaner.</p>
                <p style="margin: 0 0 8px; font-size: 13px; color: #64748b;"><strong>Amount:</strong> £${booking.payment?.amount || 0}</p>
                <p style="margin: 0 0 8px; font-size: 13px; color: #64748b;"><strong>Customer Email:</strong> ${booking.customer.email}</p>
                <a href="https://cleaniqservices.com/admin/bookings" style="display: inline-block; margin-top: 16px; background-color: #0f172a; color: #ffffff; padding: 12px 28px; border-radius: 6px; text-decoration: none; font-weight: bold; font-size: 13px;">View in Admin</a>
              </div>
            </div>
          `,
        });
      } catch (emailErr) {
        console.error(
          "⚠️ Failed to send payment-reported alert:",
          emailErr.message,
        );
      }
    }

    res.send(
      outcomePage(
        "Thanks — We've Got It!",
        `We've marked your booking <strong>${booking.bookingId}</strong> as confirmed and our team will verify the transfer shortly.`,
      ),
    );
  } catch (err) {
    console.error("Error confirming payment sent:", err);
    res
      .status(500)
      .send(
        outcomePage(
          "Something went wrong",
          "Please contact us directly so we can confirm your booking.",
          "#dc2626",
          "#fee2e2",
          "!",
        ),
      );
  }
});

// ─── CRM: SEND BOOKING CONFIRMATION ──────────────────────────────────────────
router.post("/:id/send-confirmation", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    let subject, html;
    const isPending =
      booking.payment?.status === "Pending" && !booking.noPaymentRequired;

    if (isPending) {
      // Regenerate a fresh Stripe checkout session so the link works
      try {
        const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
        const session = await stripe.checkout.sessions.create({
          payment_method_types: ["card"],
          mode: "payment",
          customer_email: booking.customer.email,
          payment_intent_data: {
            capture_method: "manual",
            metadata: {
              bookingId: booking._id.toString(),
              bookingRef: booking.bookingId,
              company: "Cleaniq Services",
            },
          },
          line_items: [
            {
              price_data: {
                currency: (booking.payment.currency || "GBP").toLowerCase(),
                product_data: {
                  name: `Cleaniq - ${booking.service}`,
                  description: `Booking Reference: ${booking.bookingId}`,
                },
                unit_amount: Math.round(booking.payment.amount * 100),
              },
              quantity: 1,
            },
          ],
          metadata: {
            bookingId: booking._id.toString(),
            company: "Cleaniq Services",
          },
          success_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/account/dashboard?payment=success&bookingId=${booking._id}`,
          cancel_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/`,
        });
        subject = `Payment Required: Cleaniq Booking ${booking.bookingId}`;
        html = templates.paymentRequired(booking, session.url);
      } catch (stripeErr) {
        // Stripe failed — still send the email but without a payment link
        subject = `Payment Required: Cleaniq Booking ${booking.bookingId}`;
        html = templates.paymentRequired(booking, null);
      }
    } else if (booking.noPaymentRequired) {
      subject = `✓ Booking Confirmed — ${booking.bookingId} | Cleaniq Services`;
      html = templates.adminBookingCreatedEmail2(booking);
    } else {
      subject = `✓ Booking Confirmed — ${booking.bookingId} | Cleaniq Services`;
      html = templates.bookingConfirmation(booking, await require("../utils/appPromo").appPromoFor(booking.customer?.email));
    }

    const ok = await sendEmail({ to: booking.customer.email, subject, html });
    if (!ok) return res.status(500).json({ message: "Failed to send email" });

    booking.meta = booking.meta || {};
    booking.meta.confirmationSentAt = new Date();
    await booking.save();

    res.json({ success: true, message: "Email resent successfully" });
  } catch (err) {
    console.error("CRM send-confirmation error:", err);
    res.status(500).json({ message: err.message });
  }
});

// ─── CRM: SEND INVOICE ────────────────────────────────────────────────────────
router.post("/:id/send-invoice", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    const invoiceAttachments = await buildInvoiceAttachment(booking);
    const ok = await sendEmail({
      to: booking.customer.email,
      subject: `🧾 Invoice — ${booking.bookingId} | Cleaniq Services`,
      html: templates.invoiceReceipt(booking),
      attachments: invoiceAttachments,
    });

    if (!ok)
      return res.status(500).json({ message: "Failed to send invoice email" });

    booking.meta = booking.meta || {};
    booking.meta.invoiceSentAt = new Date();
    await booking.save();

    res.json({
      success: true,
      message: "Invoice sent to customer successfully",
    });
  } catch (err) {
    console.error("CRM send-invoice error:", err);
    res.status(500).json({ message: err.message });
  }
});

// ─── CRM: SEND REVIEW REQUEST ─────────────────────────────────────────────────
router.post("/:id/send-review-request", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    const reviewUrl = `https://cleaniqservices.com/review?booking=${booking.bookingId}&customer=${encodeURIComponent(booking.customer.firstName + " " + booking.customer.lastName)}`;

    const ok = await sendEmail({
      to: booking.customer.email,
      subject: `⭐ How was your clean? Leave us a review — Cleaniq Services`,
      html: templates.reviewRequest(booking, reviewUrl),
    });

    if (!ok)
      return res.status(500).json({ message: "Failed to send review request" });

    booking.meta = booking.meta || {};
    booking.meta.reviewRequestSentAt = new Date();
    await booking.save();

    res.json({
      success: true,
      message: "Review request sent to customer successfully",
    });
  } catch (err) {
    console.error("CRM send-review-request error:", err);
    res.status(500).json({ message: err.message });
  }
});

// ─── CRM: CREATE PAYMENT LINK (Stripe Checkout) ───────────────────────────────
router.post("/:id/create-payment-link", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    const { items } = req.body;
    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "At least one item is required" });
    }

    const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY || "");

    const lineItems = items.map((item) => ({
      price_data: {
        currency: "gbp",
        product_data: {
          name: item.name,
          description: `Cleaniq Service — Booking ${booking.bookingId}`,
        },
        unit_amount: Math.round((item.amount || 0) * 100), // convert to pence
      },
      quantity: item.qty || 1,
    }));

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: lineItems,
      mode: "payment",
      // Authorize but don't capture — money is only deducted from the
      // customer once the admin marks the job as Completed (see the
      // capture-on-complete logic in the PUT /:id route below).
      payment_intent_data: {
        capture_method: "manual",
        metadata: {
          bookingId: String(booking._id),
          bookingRef: booking.bookingId,
          company: "Cleaniq Services",
        },
      },
      success_url: `https://cleaniqservices.com/account/dashboard?payment=success&booking=${booking.bookingId}`,
      cancel_url: `https://cleaniqservices.com/`,
      customer_email: booking.customer.email,
      metadata: {
        bookingId: String(booking._id),
        bookingRef: booking.bookingId,
        type: "crm-payment-link",
      },
    });

    res.json({ url: session.url, sessionId: session.id });
  } catch (err) {
    console.error("CRM create-payment-link error:", err);
    res.status(500).json({ message: err.message });
  }
});

// ─── CRM: SEND PAYMENT LINK VIA EMAIL ────────────────────────────────────────
router.post("/:id/send-payment-link", async (req, res) => {
  try {
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: "Booking not found" });

    const { url, items, totalAmount, note } = req.body;
    if (!url)
      return res.status(400).json({ message: "Payment URL is required" });

    const ok = await sendEmail({
      to: booking.customer.email,
      subject: `💳 Payment Request — £${Number(totalAmount).toFixed(2)} | Cleaniq Services`,
      html: templates.paymentLinkEmail(
        booking,
        items || [],
        totalAmount || 0,
        url,
        note || "",
      ),
    });

    if (!ok)
      return res
        .status(500)
        .json({ message: "Failed to send payment link email" });

    booking.meta = booking.meta || {};
    booking.meta.paymentLinkSentAt = new Date();
    booking.meta.lastPaymentLinkUrl = url;
    await booking.save();

    res.json({
      success: true,
      message: "Payment link sent to customer successfully",
    });
  } catch (err) {
    console.error("CRM send-payment-link error:", err);
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
module.exports.createBooking = createBooking;
module.exports.rescheduleBooking = rescheduleBooking;
