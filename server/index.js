// Connect over IPv4 first. On the VPS, connections to some hosts (e.g. Microsoft Graph for cold
// email) hung until ETIMEDOUT when Node picked an IPv6 address the network can't route.
require("dns").setDefaultResultOrder("ipv4first");
try {
  const net = require("net");
  net.setDefaultAutoSelectFamily(true); // fall back to the other family if one hangs
  // Node's default is to give each address only 250ms before trying the next one. Microsoft
  // sometimes takes longer than that to answer from the VPS, and the VPS has no IPv6, so every
  // attempt was abandoned and fetch failed with ETIMEDOUT. Give each address 3 seconds.
  net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
} catch {
  /* older Node */
}

const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const path = require("path");
require("dotenv").config();
const sms = require("./utils/smsService");

const app = express();
const PORT = process.env.PORT || 5000;
const allowedOrigins = [
  "https://www.cleaniqservices.com",
  "https://cleaniqservices.com",
  "http://localhost:5173",
  "http://localhost:3000",
  "http://localhost:8081",
  "http://localhost:8082",
  "http://localhost:19006",
  process.env.FRONTEND_URL,
].filter(Boolean);

app.disable("x-powered-by");
const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (
      allowedOrigins.includes(origin) ||
      origin.endsWith("cleaniqservices.com")
    ) {
      return callback(null, true);
    }
    return callback(Object.assign(new Error("Not allowed by CORS"), { isCorsError: true, status: 403 }));
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  credentials: true,
  preflightContinue: false,
  optionsSuccessStatus: 204,
  exposedHeaders: ["Content-Type", "Authorization"],
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-XSS-Protection", "1; mode=block");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  if (process.env.NODE_ENV === "production") {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=63072000; includeSubDomains; preload",
    );
  }
  next();
});

// Enforce canonical host (www) in production to avoid www vs non-www split
app.use((req, res, next) => {
  try {
    const host = (req.headers.host || "").toLowerCase();
    if (
      process.env.NODE_ENV === "production" &&
      host.includes("cleaniqservices.com") &&
      !host.startsWith("www.") &&
      !host.startsWith("api.")
    ) {
      return res.redirect(
        301,
        `https://www.cleaniqservices.com${req.originalUrl}`,
      );
    }
  } catch (e) {
    // noop
  }
  next();
});

// Middleware

// Stripe's webhook must receive the request exactly as sent (its signature check needs the raw
// body), so it's skipped here; that route reads the raw body itself.
const isStripeWebhook = (req) => req.originalUrl.startsWith("/webhooks/stripe");
const jsonBody = express.json({ limit: "50mb" });
const formBody = express.urlencoded({ limit: "50mb", extended: true });
app.use((req, res, next) => (isStripeWebhook(req) ? next() : jsonBody(req, res, next)));
app.use((req, res, next) => (isStripeWebhook(req) ? next() : formBody(req, res, next)));
app.use("/uploads", (req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
}, express.static(path.join(__dirname, "uploads")));
// Our own job photos (website repo), so Instagram/Facebook can fetch them for social posts.
app.use("/social-library/our-work", (req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
}, express.static(path.join(__dirname, "..", "src", "assets", "our-work"), { index: false, dotfiles: "deny" }));
app.use("/public", (req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  next();
}, express.static(path.join(__dirname, "public")));

// MongoDB Connection
const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://localhost:27017/cleaniq";
mongoose
  .connect(MONGODB_URI)
  .then(() => {
    console.log("✅ Connected to MongoDB");
    const { startAutomationEngine } = require("./utils/automationEngine");
    startAutomationEngine();
    require("./utils/subscriptions").startSubscriptionScheduler();
    require("./utils/creators").startCreatorScheduler();
    require("./utils/workerPayouts").startPayoutScheduler();
    require("./utils/blogAutopilot").startBlogAutopilot();
    require("./utils/socialScheduler").startSocialScheduler();
    require("./routes/bookingDrafts").startBookingReminderSweeper(); // one "Finish your booking" email, 30 min after leaving
    require("./routes/assessments").startAssessmentSweeper(); // finish tests left open, send result emails
    require("./utils/lookAgain").startNightly(); // websites with no email → real browser, 1am–6am
  })
  .catch((err) => console.error("❌ MongoDB connection error:", err));

// Routes (To be added)
app.get("/api/health", (req, res) => {
  res.json({ status: "OK", message: "Cleaniq API is running" });
});

// Import Routes
const bookingRoutes = require("./routes/bookings");
const recruitmentRoutes = require("./routes/recruitment");
const serviceRoutes = require("./routes/services");
const customerRoutes = require("./routes/customers");
const authRoutes = require("./routes/auth");
const paymentRoutes = require("./routes/payments");
const reviewRoutes = require("./routes/reviews");
const marketingRoutes = require("./routes/marketing");
const workerRoutes = require("./routes/workers");
const messageRoutes = require("./routes/messages");
const customerAuthRoutes = require("./routes/customer-auth");
const customerBookingRoutes = require("./routes/customer-bookings");
const customerChatRoutes = require("./routes/customer-chat");
const contactRoutes = require("./routes/contact");
const blogRoutes = require("./routes/blog");
const propertiesRoutes = require("./routes/properties");
const settingsRoutes = require("./routes/settings");
const notificationsRoutes = require("./routes/notifications");
const commentRoutes = require("./routes/comments");
const workerChatRoutes = require("./routes/worker-chat");
const quotesRoutes = require("./routes/quotes");
const orgChartRoutes = require("./routes/orgchart");
const trashRoutes = require("./routes/trash");
const emailLogsRoutes = require("./routes/emailLogs");
const customInvoiceRoutes = require("./routes/customInvoice");
const analyticsRoutes = require("./routes/analytics");
const expensesRoutes = require("./routes/expenses");
const automationsRoutes = require("./routes/automations");
const tasksRoutes = require("./routes/tasks");
const complaintsRoutes = require("./routes/complaints");
const contractsRoutes = require("./routes/contracts");
const referralsRoutes = require("./routes/referrals");
const leadsRoutes = require("./routes/leads");
const smsRoutes = require("./routes/sms");
const jobsRoutes = require("./routes/jobs");
const guidesRoutes = require("./routes/guides");
const coldEmailRoutes = require("./routes/cold-email");
const devpanelRoutes  = require("./routes/devpanel");
const couponRoutes    = require("./routes/coupons");
const aiReceptionistRoutes = require("./routes/aiReceptionist");
const whatsappRoutes = require("./routes/whatsapp");
const voiceRoutes = require("./routes/voice");

// ── Maintenance mode gate (devpanel routes bypass it) ─────────────
app.use((req, res, next) => {
  if (req.path.startsWith("/api/devpanel")) return next();
  if (devpanelRoutes.isMaintenanceMode()) {
    return res.status(503).json({ error: "Server is in maintenance mode", maintenance: true });
  }
  next();
});

// ── Devpanel: capture every request (must be before route mounts) ─
app.use((req, res, next) => {
  if (req.path.startsWith("/api/devpanel")) return next();
  const start = Date.now();
  res.on("finish", () => {
    devpanelRoutes.captureRequest({
      method: req.method,
      url: req.originalUrl,
      status: res.statusCode,
      duration: Date.now() - start,
      ip: req.ip || req.headers["x-forwarded-for"] || "",
    });
  });
  next();
});

// Unsubscribe from marketing/notification emails
app.get("/api/unsubscribe", async (req, res) => {
  const { email } = req.query;
  const sanitised = (email || "").trim().toLowerCase();
  if (sanitised) {
    try {
      const Customer = require("./models/Customer");
      await Customer.findOneAndUpdate({ email: sanitised }, { emailUnsubscribed: true });
    } catch {}
  }
  res.setHeader("Content-Type", "text/html");
  res.send(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Unsubscribed — Cleaniq Services</title>
<style>body{margin:0;font-family:Arial,sans-serif;background:#f1f5f9;display:flex;align-items:center;justify-content:center;min-height:100vh;}</style>
</head>
<body>
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px;">
<table width="500" cellpadding="0" cellspacing="0" style="max-width:500px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,0.09);">
  <tr><td style="background:#0A5C43;padding:32px;text-align:center;">
    <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq" style="height:48px;border-radius:8px;" />
    <p style="color:#fff;font-size:20px;font-weight:800;margin:16px 0 0;">You&#39;ve been unsubscribed</p>
  </td></tr>
  <tr><td style="padding:32px;text-align:center;color:#334155;">
    <p style="font-size:15px;margin:0 0 12px;">You won&#39;t receive marketing emails from Cleaniq Services anymore.</p>
    <p style="font-size:13px;color:#64748b;margin:0;">You will still receive transactional emails about your bookings.<br>If you unsubscribed by mistake, please <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;">contact us</a>.</p>
  </td></tr>
  <tr><td style="background:#f8fafc;padding:16px;text-align:center;border-top:1px solid #e2e8f0;">
    <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; ${new Date().getFullYear()} Cleaniq Services. All rights reserved.</p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`);
});

app.use("/api/bookings", bookingRoutes);
app.use("/api/today-board", require("./routes/todayBoard"));
app.use("/api/recruitment", recruitmentRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/customers", customerRoutes);
app.use("/api/app", require("./routes/appLinks")); // worker app download links (public)
app.use("/api/auth", authRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/blog", blogRoutes);
// Website text edited in Admin → Website Content (read by the website build).
app.use("/api/site-content", require("./routes/siteContent"));
// Content editor logins for /content-admin (accounts are managed by main admins).
app.use("/api/content-editors", require("./routes/contentEditors"));
app.use("/api/social", require("./routes/social")); // social media dashboard (/social)
app.use("/api/comments", commentRoutes);
app.use("/api/properties", propertiesRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/notifications", notificationsRoutes);
app.use("/api/quotes", quotesRoutes);
app.use("/api/automations", automationsRoutes);
app.use("/api/sms", smsRoutes);
app.use("/api/jobs", jobsRoutes);
app.use("/api/guides", guidesRoutes);
app.use("/api/cold-email", coldEmailRoutes);
// n8n lead finder (Companies House → website → email → Cold email contacts), key in LEAD_FEED_KEY.
app.use("/api/lead-feed", require("./routes/leadFeed"));
app.use("/api/devpanel", devpanelRoutes);
app.use("/api/coupons", couponRoutes);
app.use("/api/creators", require("./routes/creators"));
app.use("/api/ai-receptionist", aiReceptionistRoutes);
app.use("/api/whatsapp", whatsappRoutes);
app.use("/api/voice", voiceRoutes);
app.use("/api/interviews", require("./routes/interviews"));
app.use("/api/assessments", require("./routes/assessments"));
app.use("/api/subscriptions", require("./routes/subscriptions"));
app.use("/api/booking-drafts", require("./routes/bookingDrafts")); // "Finish your booking" reminder
app.use("/api/app-updates", require("./routes/appUpdates"));

// Stripe webhook endpoint (raw body required)
const { scheduleTask } = require("./utils/automationEngine");
const { buildBookingDateTime } = require("./utils/bookingDateTime");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY || "");
const Booking = require("./models/Booking");
const { sendEmail, templates } = require("./utils/emailService");
const { sendCapiEvent } = require("./utils/metaCapi");
const { confirmPaidBooking, shouldSendPaymentCaptureEmail, WAITING } = require("./utils/bookingPayments");
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET || "";

const applyAdditionalHoursPayment = async (
  booking,
  { additionalHoursAmount, additionalAmount, paymentIntentId },
) => {
  if (!booking || !additionalHoursAmount || additionalHoursAmount <= 0) {
    return { applied: false };
  }

  if (
    paymentIntentId &&
    booking.payment?.lastAdditionalHoursPaymentIntentId === paymentIntentId
  ) {
    return { applied: false, skipped: true };
  }

  const originalHours = booking.details?.duration || 0;
  const newTotalHours = originalHours + additionalHoursAmount;

  booking.details = booking.details || {};
  booking.details.duration = newTotalHours;
  booking.details.additionalHoursPurchased =
    (booking.details.additionalHoursPurchased || 0) + additionalHoursAmount;

  booking.payment = booking.payment || {};
  booking.payment.amount =
    (booking.payment.amount || 0) + (additionalAmount || 0);
  booking.payment.status = "Completed";
  booking.payment.capturedAt = new Date();
  booking.payment.additionalHoursApplied =
    (booking.payment.additionalHoursApplied || 0) + additionalHoursAmount;
  booking.payment.lastAdditionalHoursPaymentIntentId = paymentIntentId;

  await booking.save();

  return {
    applied: true,
    originalHours,
    newTotalHours,
    additionalAmount: additionalAmount || 0,
  };
};

app.post(
  "/webhooks/stripe",
  express.raw({ type: "application/json" }),
  async (req, res) => {
    const sig = req.headers["stripe-signature"];
    let event;
    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        sig,
        STRIPE_WEBHOOK_SECRET,
      );
    } catch (err) {
      console.error(
        "❌ Stripe webhook signature verification failed:",
        err.message,
      );
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    // Handle the event
    try {
      if (
        event.type === "checkout.session.completed" &&
        ["subscription_first", "visit_payment"].includes(event.data.object?.metadata?.type)
      ) {
        // Regular-clean payment link (first visit from the app, or a failed visit paid later).
        // On error answer 500 so Stripe retries, instead of leaving it unprocessed.
        try {
          await require("./utils/subscriptions").handleCheckoutCompleted(event.data.object);
        } catch (subErr) {
          console.error("❌ Regular clean payment webhook failed:", subErr.message);
          return res.status(500).send("Regular clean payment not processed yet");
        }
      } else if (event.type === "checkout.session.completed") {
        const session = event.data.object;
        const bookingId = session.metadata && session.metadata.bookingId;
        const isAdditionalHours =
          session.metadata && session.metadata.type === "additional_hours";
        const additionalHoursAmount = isAdditionalHours
          ? parseInt(session.metadata.additionalHours || 0)
          : 0;
        console.log(
          "💳 Stripe checkout session completed - payment authorized for bookingId:",
          bookingId,
        );

        if (bookingId && session.payment_intent) {
          const booking = await Booking.findById(bookingId);
          if (booking) {
            if (session.metadata?.type === "reschedule_fee") {
              const pending = booking.meta?.pendingReschedule;
              if (pending) {
                booking.meta = booking.meta || {};
                booking.meta.rescheduleFeePaidAt = new Date();
                booking.meta.rescheduleFeePaymentIntentId = session.payment_intent;
                booking.meta.pendingReschedule = null;
                await booking.save();

                const { rescheduleBooking } = require("./routes/bookings");
                if (pending.date && (pending.time || pending.whenLabel)) {
                  const [date, timeSlot] = [pending.date, pending.time || "09:00"];
                  await rescheduleBooking(booking, { date, timeSlot, preferredTime: pending.time || "" });
                  await sendEmail({
                    to: booking.customer.email,
                    subject: `✅ Reschedule fee paid — booking moved: ${booking.bookingId}`,
                    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;"><h2 style="color:#0A5C43;">✅ Reschedule fee paid</h2><p>Your fee has been paid and your booking has been moved to ${pending.whenLabel || `${date} ${timeSlot}`}. Your updated booking details are in your confirmation email.</p></div>`,
                  }).catch(() => {});
                }
              }
            } else if (isAdditionalHours && additionalHoursAmount > 0) {
              const additionalAmount = session.amount_total
                ? session.amount_total / 100
                : 0;
              const result = await applyAdditionalHoursPayment(booking, {
                additionalHoursAmount,
                additionalAmount,
                paymentIntentId: session.payment_intent,
              });

              if (result.applied) {
                await sendEmail({
                  to: booking.customer.email,
                  subject: `✓ Additional Hours Added: Cleaniq Booking ${booking.bookingId}`,
                  html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
                      <h2 style="color: #0A5C43;">✓ Additional Hours Successfully Added!</h2>
                      <p>Your booking has been updated with additional cleaning hours.</p>
                      <div style="background-color: #f0f0f0; padding: 20px; border-radius: 8px; margin: 20px 0;">
                        <p><strong>Booking Reference:</strong> ${booking.bookingId}</p>
                        <p><strong>Additional Hours Purchased:</strong> ${additionalHoursAmount} hours</p>
                        <p><strong>Original Duration:</strong> ${result.originalHours} hours</p>
                        <p><strong>New Total Duration:</strong> ${result.newTotalHours} hours</p>
                        <p><strong>Amount Paid:</strong> £${result.additionalAmount.toFixed(2)}</p>
                      </div>
                      <p>Your cleaner will spend the additional time to provide thorough cleaning. Thank you for choosing Cleaniq!</p>
                    </div>
                  `,
                });
                console.log(
                  `✅ Additional hours added immediately for booking ${bookingId}: ${additionalHoursAmount}hrs`,
                );
              } else if (!result.skipped) {
                console.log(
                  `⚠️ Additional hours payment was not applied for booking ${bookingId}`,
                );
              }
            } else {
              // Paid (card held until the clean is done): confirm the booking and send the
              // confirmation email straight away — once, whichever Stripe event arrives first.
              await confirmPaidBooking(booking._id, {
                paymentIntentId: session.payment_intent,
                captured: false, // booking payment links hold the card; it's taken when the clean is done
                amount: session.amount_total ? session.amount_total / 100 : undefined,
                currency: session.currency,
              });
            }
          } else {
            console.warn(
              "⚠️ Booking not found for checkout session:",
              bookingId,
            );
          }
        }
      } else if (event.type === "payment_intent.amount_capturable_updated") {
        // The customer's card has been authorised (money held until the clean is done).
        const pi = event.data.object;
        const bookingId = pi.metadata && pi.metadata.bookingId;
        if (bookingId && pi.metadata?.type !== "additional_hours") {
          const r = await confirmPaidBooking(bookingId, { paymentIntentId: pi.id, captured: false, amount: pi.amount / 100, currency: pi.currency });
          if (!r.found) console.warn("⚠️ Booking not found for authorised payment:", bookingId);
        }
      } else if (event.type === "payment_intent.succeeded") {
        const pi = event.data.object;
        const bookingId = pi.metadata && pi.metadata.bookingId;
        const isAdditionalHours =
          pi.metadata && pi.metadata.type === "additional_hours";
        const additionalHoursAmount = isAdditionalHours
          ? parseInt(pi.metadata.additionalHours || 0)
          : 0;

        console.log(
          "🔔 Stripe payment intent succeeded for bookingId:",
          bookingId,
          isAdditionalHours
            ? `(Additional Hours: ${additionalHoursAmount})`
            : "",
        );

        if (bookingId) {
          const booking = await Booking.findById(bookingId);
          if (booking) {
            if (pi.metadata?.type === "reschedule_fee") {
              const pending = booking.meta?.pendingReschedule;
              if (pending) {
                booking.meta = booking.meta || {};
                booking.meta.rescheduleFeePaidAt = new Date();
                booking.meta.rescheduleFeePaymentIntentId = pi.id;
                booking.meta.pendingReschedule = null;
                await booking.save();

                const { rescheduleBooking } = require("./routes/bookings");
                if (pending.date && (pending.time || pending.whenLabel)) {
                  const whenTime = pending.time || "09:00";
                  await rescheduleBooking(booking, { date: pending.date, timeSlot: whenTime, preferredTime: pending.time || "" });
                  await sendEmail({
                    to: booking.customer.email,
                    subject: `✅ Reschedule fee paid — booking moved: ${booking.bookingId}`,
                    html: `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;"><h2 style="color:#0A5C43;">✅ Reschedule fee paid</h2><p>Your fee has been paid and your booking has been moved to ${pending.whenLabel || `${pending.date} ${whenTime}`}. Your updated booking details are in your confirmation email.</p></div>`,
                  }).catch(() => {});
                }
              }
            } else if (isAdditionalHours && additionalHoursAmount > 0) {
              const result = await applyAdditionalHoursPayment(booking, {
                additionalHoursAmount,
                additionalAmount: pi.amount_received / 100,
                paymentIntentId: pi.id,
              });

              if (result.applied) {
                await sendEmail({
                  to: booking.customer.email,
                  subject: `✓ Additional Hours Added: Cleaniq Booking ${booking.bookingId}`,
                  html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto;">
                      <h2 style="color: #0A5C43;">✓ Additional Hours Successfully Added!</h2>
                      <p>Your booking has been updated with additional cleaning hours.</p>
                      <div style="background-color: #f0f0f0; padding: 20px; border-radius: 8px; margin: 20px 0;">
                        <p><strong>Booking Reference:</strong> ${booking.bookingId}</p>
                        <p><strong>Additional Hours Purchased:</strong> ${additionalHoursAmount} hours</p>
                        <p><strong>Original Duration:</strong> ${result.originalHours} hours</p>
                        <p><strong>New Total Duration:</strong> ${result.newTotalHours} hours</p>
                        <p><strong>Amount Paid:</strong> £${result.additionalAmount.toFixed(2)}</p>
                      </div>
                      <p>Your cleaner will spend the additional time to provide thorough cleaning. Thank you for choosing Cleaniq!</p>
                    </div>
                  `,
                });
              }
            } else if (
              WAITING.includes(booking.status) &&
              !pi.metadata?.subscriptionRef &&
              !["subscription_first", "visit_payment", "cancellation_fee", "reschedule_fee"].includes(pi.metadata?.type)
            ) {
              // Paid straight away (no hold) while still waiting for payment: confirm it now.
              await confirmPaidBooking(booking._id, { paymentIntentId: pi.id, captured: true, amount: pi.amount_received / 100, currency: pi.currency });
            } else if (pi.metadata?.subscriptionRef) {
              // A regular-clean visit charged 24h before: utils/subscriptions already confirmed it
              // and sent the "your clean is tomorrow" email — just keep the payment record.
              if (booking.payment?.status !== "Completed") {
                await Booking.updateOne({ _id: booking._id }, { $set: { "payment.status": "Completed", "payment.capturedAt": new Date(), "payment.stripePaymentIntentId": pi.id } });
              }
            } else {
              // An authorized booking already received its confirmation when the card was held.
              // Don't send a second customer email when that hold is captured, or on webhook retries.
              const sendCaptureEmail = shouldSendPaymentCaptureEmail(booking.payment?.status);
              booking.payment = booking.payment || {};
              booking.payment.status = "Completed"; // Payment has been captured
              booking.payment.capturedAt = new Date();
              await booking.save();

              if (sendCaptureEmail && booking.customer?.email) {
                await sendEmail({
                  to: booking.customer.email,
                  subject: `✓ Payment Captured: Cleaniq Booking ${booking.bookingId}`,
                  html: templates.paymentSuccessCustomer(booking),
                });
              }

              console.log(`✅ Payment captured for booking ${bookingId}`);
            }
          }
        }
      }
    } catch (err) {
      console.error("Error handling stripe webhook:", err);
    }

    res.json({ received: true });
  },
);
app.use("/api/reviews", reviewRoutes);
app.use("/api/marketing", marketingRoutes);
app.use("/api/workers", workerRoutes);
app.use("/api/staffing", require("./routes/staffing"));
app.use("/api/messages", messageRoutes);
app.use("/api/customer-auth", customerAuthRoutes);
app.use("/api/customer-bookings", customerBookingRoutes);
app.use("/api/customer-chat", customerChatRoutes);
app.use("/api/worker-chat", workerChatRoutes);
app.use("/api/contact", contactRoutes);
app.use("/api/org-chart", orgChartRoutes);
app.use("/api/trash", trashRoutes);
app.use("/api/email-logs", emailLogsRoutes);
app.use("/api/custom-invoice", customInvoiceRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/expenses", expensesRoutes);
app.use("/api/tasks", tasksRoutes);
app.use("/api/complaints", complaintsRoutes);
app.use("/api/happy-check", require("./routes/happyCheck")); // "is everything fine?" after a clean (public, signed links)
app.use("/api/contracts", contractsRoutes);
app.use("/api/referrals", referralsRoutes);
app.use("/api/leads", leadsRoutes);

// ── Global Express error middleware (must be last, after all routes) ─
app.use((err, req, res, next) => {
  // CORS rejections are expected security behaviour — don't log them as errors
  if (!err.isCorsError) {
    devpanelRoutes.captureExpressError({
      method: req.method,
      url: req.originalUrl,
      message: err.message,
      stack: err.stack,
    });
  }
  res.status(err.status || 500).json({ error: err.message || "Internal server error" });
});

const server = app.listen(PORT, () => {
  console.log(`🚀 Server is running on port ${PORT}`);
});
// Phone calls: Twilio ConversationRelay connects over a WebSocket on the same port.
require("./utils/voice").attachVoiceRelay(server);
