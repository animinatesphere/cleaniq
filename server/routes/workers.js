const express = require("express");
const { tokensOf } = require("../utils/pushNotifications");
const { addToken, removeTokenFromUser } = require("../utils/pushTokens");
const router = express.Router();
const Worker = require("../models/Worker");
const Booking = require("../models/Booking");
const Notification = require("../models/Notification");
const mongoose = require("mongoose");
const { syncCompanyJob } = require("../utils/companyJobs");
const { chargeVisitOnArrival } = require("../utils/subscriptions");
const { offersForWorker, prefsOf, payFor, checkMatch, homeFor, introText, DAYS, TRAVEL_MODES, NEARBY_AREAS } = require("../utils/offerMatching");
const geo = require("../utils/geo");
const WorkerCustomerMessage = require("../models/WorkerCustomerMessage");
const { moveToTrash } = require("../utils/trash");
const jwt = require("jsonwebtoken");
const { sendEmail, templates } = require("../utils/emailService");
const Customer = require("../models/Customer");
const customerEmails = require("../utils/cleaniqEmailTemplates");
const { appPromoFor } = require("../utils/appPromo"); // "get the app" box (with coupon) for customers without it
const Applicant = require("../models/Applicant");
const { applyBonus, bonusFor } = require("../utils/topRatedBonus");
const { sendCustomerPush, sendWorkersPush } = require("../utils/pushNotifications");

const notifyCustomer = async (booking, { title, body, type = "status" }) => {
  try {
    const customer = await Customer.findOne({ email: (booking.customer?.email || "").toLowerCase() });
    // bookingMongoId lets the app open this booking's details when the notification is tapped
    if (tokensOf(customer).length) await sendCustomerPush(tokensOf(customer), { title, body, data: { type, bookingId: booking.bookingId, bookingMongoId: String(booking._id) } });
  } catch (err) { console.error("Customer push error:", err.message); }
};

// The cleaner's automatic intro message to a new client (Messages → Settings), sent once per booking.
async function sendAutoIntro(booking, workerId) {
  try {
    const worker = await Worker.findById(workerId).lean();
    if (!worker || !booking?.customer?.email) return;
    const prefs = prefsOf(worker);
    if (!prefs.autoIntro.enabled) return;
    const ref = booking.bookingId;
    // Once per cleaner per booking: if the job moves to another cleaner, they introduce themselves too.
    if (await WorkerCustomerMessage.exists({ bookingId: ref, senderType: "Worker", workerId: worker._id })) return;
    const text = introText(prefs.autoIntro.text, { workerName: worker.firstName, booking });
    await WorkerCustomerMessage.create({
      bookingId: ref,
      workerId: worker._id,
      customerEmail: booking.customer.email,
      senderType: "Worker",
      senderName: `${worker.firstName} ${worker.lastName}`.trim(),
      text,
    });
    const customer = await Customer.findOne({ email: String(booking.customer.email).toLowerCase() });
    if (tokensOf(customer).length) {
      await sendCustomerPush(tokensOf(customer), {
        title: `Message from ${worker.firstName}`,
        body: text.length > 80 ? text.slice(0, 77) + "…" : text,
        data: { type: "chat", bookingId: ref, bookingMongoId: String(booking._id), senderName: `${worker.firstName} ${worker.lastName}`.trim() },
      });
    }
  } catch (e) {
    console.error("Auto intro message failed:", e.message);
  }
}

const findBookingByIdOrBookingId = async (id) => {
  if (id.match(/^[0-9a-fA-F]{24}$/)) {
    return await Booking.findById(id);
  } else {
    return await Booking.findOne({ bookingId: id });
  }
};

// Cleaners never get a customer's phone number or email: they talk through the in-app chat.
function withoutCustomerContact(body) {
  const strip = (v) => {
    if (Array.isArray(v)) return v.forEach(strip);
    if (!v || typeof v !== "object") return;
    if (v.customer && typeof v.customer === "object") {
      delete v.customer.phone;
      delete v.customer.email;
    }
    Object.values(v).forEach(strip);
  };
  const copy = body === undefined ? body : JSON.parse(JSON.stringify(body));
  strip(copy);
  return copy;
}
const hideCustomerContact = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => json(withoutCustomerContact(body));
  next();
};
// Admin pages use ?all=1, assign and visibility, which keep the full details.
router.use("/jobs", (req, res, next) =>
  req.query.all || /\/(assign|unassign|pay|visibility|shifts)\/?$/.test(req.path) ? next() : hideCustomerContact(req, res, next));
router.use("/:id/schedule", hideCustomerContact);

// Mobile App Login Endpoint
// Marks the worker as using the app now (shown in admin → Staff). At most one write per 5 minutes.
function markActive(workerId) {
  if (!workerId || !mongoose.isValidObjectId(String(workerId))) return;
  const now = new Date();
  Worker.updateOne(
    { _id: workerId, $or: [{ lastActiveAt: null }, { lastActiveAt: { $lt: new Date(now - 5 * 60 * 1000) } }] },
    { $set: { lastActiveAt: now } },
  ).catch(() => {});
}

// "Log in as this cleaner" (admin): one-time codes and the short login they give.
const ADMIN_LOGIN_MINUTES = 10;
const ADMIN_SESSION = "12h";
const codeHash = (c) => require("crypto").createHash("sha256").update(String(c || "").trim().toUpperCase()).digest("hex");
const workerJwtSecret = () => process.env.JWT_SECRET || "cleaniq_super_secret_mobile_key";
// Is this request from an admin logged in as the cleaner? (their phone mustn't take the cleaner's
// notifications, and it doesn't count as the cleaner using the app)
const isAdminSession = (req) => {
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return false;
  try { return !!jwt.verify(auth.slice(7), workerJwtSecret())?.imp; } catch { return false; }
};

router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find worker by email
    const worker = await Worker.findOne({ email }).select("+passwordHash +tempPassword +adminLoginCodeHash +adminLoginCodeExpires +adminLoginCodeBy");
    if (!worker) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    // Check if access is granted and not suspended
    if (!worker.appAccessGranted || worker.status === "Suspended") {
      return res
        .status(403)
        .json({ error: "App access is denied or suspended." });
    }

    // An admin's one-time code: log in as this cleaner (used once, the cleaner's password and
    // login history are untouched, the session lasts 12 hours and is recorded).
    const crypto = require("crypto");
    if (worker.adminLoginCodeHash && worker.adminLoginCodeExpires > new Date() && password &&
        crypto.timingSafeEqual(Buffer.from(codeHash(password)), Buffer.from(worker.adminLoginCodeHash))) {
      const adminId = worker.adminLoginCodeBy || "";
      const admin = adminId && mongoose.isValidObjectId(adminId) ? await require("../models/Admin").findById(adminId).select("username email").lean() : null;
      await Worker.updateOne({ _id: worker._id }, {
        $unset: { adminLoginCodeHash: 1, adminLoginCodeExpires: 1, adminLoginCodeBy: 1 },
        $push: { adminLogins: { $each: [{ adminId, adminName: admin?.username || admin?.email || "Admin", at: new Date() }], $slice: -50 } },
      });
      const token = jwt.sign({ workerId: worker._id, email: worker.email, region: worker.region, imp: adminId || "admin" }, workerJwtSecret(), { expiresIn: ADMIN_SESSION });
      return res.json({
        message: "Logged in as this cleaner (admin)",
        token,
        adminSession: true,
        worker: {
          id: worker._id, workerId: worker.workerId, firstName: worker.firstName, lastName: worker.lastName, email: worker.email,
          phone: worker.phone, status: worker.status, region: worker.region, rating: worker.rating || 5.0, jobsCompleted: worker.jobsCompleted || 0,
          address: worker.address || "", postcode: worker.postcode || "", profileCompleted: worker.profileCompleted || false,
          bankDetails: worker.bankDetails || {}, wallet: worker.wallet || { totalEarned: 0, balance: 0, onHold: 0, withdrawn: 0 },
        },
      });
    }

    if (!(await worker.checkPassword(password))) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    // An old readable password: scramble it now that we know it.
    if (!worker.passwordHash) {
      worker.passwordHash = await require("bcryptjs").hash(String(password), 10);
      worker.tempPassword = undefined;
    }

    // Admin → Staff shows when they last signed in.
    const now = new Date();
    worker.lastLoginAt = now;
    worker.lastActiveAt = now;
    worker.loginCount = (worker.loginCount || 0) + 1;
    await worker.save();

    // Automatically activate the worker if they were Pending and successfully logged in
    if (worker.status === "Pending") {
      worker.status = "Active";
      await worker.save();
    }

    // Workers who already filled in their address/bank details before this
    // flag existed shouldn't be blocked by the "Complete Your Profile" gate.
    const hasCompletedProfileData = Boolean(
      worker.address && worker.postcode && worker.bankDetails?.accountNumber,
    );
    if (hasCompletedProfileData && !worker.profileCompleted) {
      worker.profileCompleted = true;
      await worker.save();
    }

    // Generate JWT token
    const token = jwt.sign(
      { workerId: worker._id, email: worker.email, region: worker.region },
      process.env.JWT_SECRET || "cleaniq_super_secret_mobile_key",
      { expiresIn: "30d" },
    );

    res.json({
      message: "Login successful",
      token,
      worker: {
        id: worker._id,
        workerId: worker.workerId,
        firstName: worker.firstName,
        lastName: worker.lastName,
        email: worker.email,
        phone: worker.phone,
        status: worker.status,
        region: worker.region,
        rating: worker.rating || 5.0,
        jobsCompleted: worker.jobsCompleted || 0,
        address: worker.address || "",
        postcode: worker.postcode || "",
        profileCompleted: worker.profileCompleted || false,
        bankDetails: worker.bankDetails || {},
        wallet: worker.wallet || {
          totalEarned: 0,
          balance: 0,
          onHold: 0,
          withdrawn: 0,
        },
      },
    });
  } catch (error) {
    console.error("Login error detailed:", error);
    res.status(500).json({ error: "Internal server error during login" });
  }
});

// Save worker push token for notifications
// OLD route, kept for workers still on app versions before 1.5: no login check, token in the
// body. Remove it once every worker is on the new app (see /me/push-token below).
router.post("/push-token", async (req, res) => {
  try {
    const { workerId, token, platform } = req.body;
    if (!workerId || !token) return res.status(400).json({ error: "workerId and token required" });
    if (!mongoose.isValidObjectId(workerId)) return res.status(400).json({ error: "Invalid worker" });
    if (isAdminSession(req)) return res.json({ message: "Admin session: notifications stay with the cleaner's own phone." });
    console.log(`[push] worker ${workerId} registered a token via the old route`);
    const ok = await addToken(Worker, workerId, token, platform);
    if (!ok) return res.status(400).json({ error: "Not a valid Expo push token" });
    res.json({ message: "Push token saved." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// The worker from the app's login token (Authorization: Bearer …).
const verifyWorkerToken = (req, res, next) => {
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return res.status(401).json({ error: "Please log in again" });
  try {
    const decoded = jwt.verify(auth.slice(7), process.env.JWT_SECRET || "cleaniq_super_secret_mobile_key");
    if (!decoded?.workerId || !mongoose.isValidObjectId(decoded.workerId)) throw new Error("bad token");
    req.workerId = String(decoded.workerId);
    req.adminSession = !!decoded.imp;
    if (!req.adminSession) markActive(req.workerId);
    next();
  } catch {
    return res.status(401).json({ error: "Please log in again" });
  }
};

// ── Pay schedule: the cleaner chooses weekly or monthly ───────────────────────────────
const payScheduleOut = (worker) => {
  const pay = require("../utils/workerPayouts");
  return {
    schedule: pay.scheduleOf(worker),
    text: pay.scheduleText(worker), // "Every Tuesday" / "The last day of each month"
    weeklyText: `Every ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][pay.weeklyPayday(worker)]}`,
    nextPayday: pay.nextPaydayFrom(worker, new Date()),
    cutoffHours: pay.PAYOUT_DELAY_HOURS,
  };
};
// GET /workers/me/pay-schedule
router.get("/me/pay-schedule", verifyWorkerToken, async (req, res) => {
  const worker = await Worker.findById(req.workerId).select("payoutSchedule createdAt").catch(() => null);
  if (!worker) return res.status(404).json({ error: "Account not found" });
  res.json(payScheduleOut(worker));
});
// PUT /workers/me/pay-schedule { schedule: "weekly" | "monthly" } — unpaid jobs move to the new payday.
router.put("/me/pay-schedule", verifyWorkerToken, async (req, res) => {
  const schedule = req.body?.schedule;
  if (!["weekly", "monthly"].includes(schedule)) return res.status(400).json({ error: "Choose weekly or monthly." });
  const worker = await Worker.findByIdAndUpdate(req.workerId, { $set: { payoutSchedule: schedule } }, { new: true }).select("payoutSchedule createdAt");
  if (!worker) return res.status(404).json({ error: "Account not found" });
  const moved = await require("../utils/workerPayouts").reschedulePayouts(worker);
  res.json({ ...payScheduleOut(worker), moved });
});

// ── Stripe Connect: the cleaner links their own Stripe account to be paid ──────────────
// GET /workers/me/stripe — is Stripe linked and ready to receive money?
router.get("/me/stripe", verifyWorkerToken, async (req, res) => {
  try {
    const worker = await Worker.findById(req.workerId);
    if (!worker) return res.status(404).json({ error: "Account not found" });
    const status = worker.stripeAccountId ? await require("../utils/workerPayouts").refreshStatus(worker) : { linked: false, payoutsEnabled: false, detailsSubmitted: false };
    res.json(status);
  } catch (err) {
    console.error("Stripe status:", err.message);
    res.status(502).json({ error: "Couldn't reach Stripe. Please try again." });
  }
});

// POST /workers/me/stripe/link — a Stripe page to link (or finish linking) their account.
router.post("/me/stripe/link", verifyWorkerToken, async (req, res) => {
  try {
    const worker = await Worker.findById(req.workerId);
    if (!worker) return res.status(404).json({ error: "Account not found" });
    res.json({ url: await require("../utils/workerPayouts").onboardingLink(worker) });
  } catch (err) {
    console.error("Stripe link:", err.message);
    res.status(502).json({ error: "Couldn't open Stripe. Please try again." });
  }
});

// POST /workers/me/stripe/dashboard — their own Stripe page (payouts to their bank).
router.post("/me/stripe/dashboard", verifyWorkerToken, async (req, res) => {
  try {
    const worker = await Worker.findById(req.workerId);
    const url = await require("../utils/workerPayouts").dashboardLink(worker);
    if (!url) return res.status(400).json({ error: "Link your Stripe account first." });
    res.json({ url });
  } catch (err) {
    console.error("Stripe dashboard:", err.message);
    res.status(502).json({ error: "Couldn't open Stripe. Please try again." });
  }
});

// ── DBS upload link: admin sends a private link to cleaners who haven't given us their DBS ──
const DBS_LINK_DAYS = 14;
const dbsAdmin = require("../middleware/adminAuth");
const dbsHash = (t) => require("crypto").createHash("sha256").update(String(t)).digest("hex");
const SITE = () => (process.env.PUBLIC_SITE_URL || "https://www.cleaniqservices.com").replace(/\/+$/, "");
const escHtml = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Cleaners with a DBS: uploaded by admin/cleaner, or sent with their job application.
async function dbsStatusFor(workers) {
  const emails = workers.map((w) => String(w.email || "").trim().toLowerCase()).filter(Boolean);
  const apps = emails.length ? await Applicant.find({ dbsCheckPath: { $nin: [null, ""] } }).select("email dbsCheckPath").lean() : [];
  const fromApplication = new Set(apps.map((a) => String(a.email || "").trim().toLowerCase()).filter((e) => emails.includes(e)));
  return (w) => !!w.dbsCheckPath || fromApplication.has(String(w.email || "").trim().toLowerCase());
}

// Email, text and app notification with the cleaner's own upload link.
async function sendDbsLink(worker) {
  const token = require("crypto").randomBytes(24).toString("hex");
  await Worker.updateOne({ _id: worker._id }, {
    dbsRequestTokenHash: dbsHash(token),
    dbsRequestExpires: new Date(Date.now() + DBS_LINK_DAYS * 864e5),
    dbsRequestedAt: new Date(),
  });
  const link = `${SITE()}/dbs/${token}`;
  const first = worker.firstName || "there";
  const sent = { email: false, sms: false, push: false };
  if (worker.email) {
    sent.email = !!(await require("../utils/emailService").sendEmail({
      to: worker.email,
      subject: "Please upload your DBS certificate - Cleaniq Services",
      html: `<p>Hi ${escHtml(first)},</p><p>We need a copy of your <b>DBS certificate</b> for your Cleaniq Services file. It only takes a minute: open the link below and upload a PDF or a clear photo of it.</p><p><a href="${link}" style="display:inline-block;background:#0A5C43;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:bold">Upload my DBS certificate</a></p><p>The link is just for you and works for ${DBS_LINK_DAYS} days.</p><p>Thank you,<br/>Cleaniq Services</p>`,
    }).catch(() => false));
  }
  if (worker.phone) {
    const r = await require("../utils/smsService").sendSms({ to: worker.phone, body: `Hi ${first}, please upload your DBS certificate for Cleaniq Services here: ${link} (works for ${DBS_LINK_DAYS} days)`, trigger: "dbs_request", recipient: "worker" }).catch(() => null);
    sent.sms = !!r?.success;
  }
  if (tokensOf(worker).length) {
    const r = await sendWorkersPush(tokensOf(worker), { title: "Please upload your DBS", body: "Tap to upload your DBS certificate. It takes a minute.", data: { type: "dbs_request", url: link } }).catch(() => null);
    sent.push = !!r?.sent;
  }
  await Notification.create({ workerId: worker._id, title: "Please upload your DBS", message: `We need your DBS certificate. Upload it here: ${link}`, type: "info" }).catch(() => {});
  return { sent, link };
}

// GET /workers/dbs/missing — active cleaners we have no DBS for (admin).
router.get("/dbs/missing", dbsAdmin, async (req, res) => {
  try {
    const workers = await Worker.find({ status: { $ne: "Suspended" } }).select("firstName lastName email phone status dbsCheckPath dbsRequestedAt").lean();
    const has = await dbsStatusFor(workers);
    res.json(workers.filter((w) => !has(w)).map((w) => ({ _id: w._id, name: `${w.firstName || ""} ${w.lastName || ""}`.trim(), email: w.email, phone: w.phone, status: w.status, requestedAt: w.dbsRequestedAt || null })));
  } catch (e) {
    res.status(500).json({ error: "Couldn't load the list" });
  }
});

// POST /workers/:id/documents/dbs/request — send one cleaner their upload link (admin).
router.post("/:id/documents/dbs/request", dbsAdmin, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid worker" });
    const worker = await Worker.findById(req.params.id);
    if (!worker) return res.status(404).json({ error: "Worker not found" });
    if (!worker.email && !worker.phone && !tokensOf(worker).length) return res.status(400).json({ error: "This cleaner has no email, phone or app to send the link to." });
    const { sent, link } = await sendDbsLink(worker);
    res.json({ sent, link, message: `Link sent to ${worker.firstName || "the cleaner"} by ${[sent.email && "email", sent.sms && "text", sent.push && "app"].filter(Boolean).join(", ") || "nothing (check their details)"}.` });
  } catch (e) {
    console.error("DBS link:", e.message);
    res.status(500).json({ error: "Couldn't send the link" });
  }
});

// POST /workers/dbs/request-missing — send the link to every cleaner without a DBS (admin).
router.post("/dbs/request-missing", dbsAdmin, async (req, res) => {
  try {
    const workers = await Worker.find({ status: { $ne: "Suspended" } });
    const has = await dbsStatusFor(workers);
    const missing = workers.filter((w) => !has(w) && (w.email || w.phone || tokensOf(w).length));
    let count = 0;
    for (const w of missing) { await sendDbsLink(w); count++; }
    res.json({ count, message: `Link sent to ${count} cleaner${count === 1 ? "" : "s"}.` });
  } catch (e) {
    console.error("DBS links:", e.message);
    res.status(500).json({ error: "Couldn't send the links" });
  }
});

// The cleaner's private upload page (/dbs/<link> on the website) uses these two.
async function workerFromDbsToken(token) {
  if (!/^[a-f0-9]{48}$/.test(String(token || ""))) return null;
  return Worker.findOne({ dbsRequestTokenHash: dbsHash(token), dbsRequestExpires: { $gt: new Date() } }).select("+dbsRequestTokenHash");
}
router.get("/dbs-upload/:token", async (req, res) => {
  const w = await workerFromDbsToken(req.params.token);
  if (!w) return res.status(404).json({ message: "This link has expired or isn't valid. Ask Cleaniq Services to send you a new one." });
  res.json({ firstName: w.firstName || "", uploaded: !!w.dbsCheckPath, uploadedAt: w.dbsUploadedAt || null });
});
router.post("/dbs-upload/:token", async (req, res) => {
  const w = await workerFromDbsToken(req.params.token);
  if (!w) return res.status(404).json({ message: "This link has expired or isn't valid. Ask Cleaniq Services to send you a new one." });
  dbsUpload(req, res, async (err) => {
    try {
      if (err) return res.status(400).json({ message: err.code === "LIMIT_FILE_SIZE" ? "That file is too big (10 MB at most)." : err.message });
      if (!req.file) return res.status(400).json({ message: "Please choose your DBS certificate." });
      await Worker.updateOne({ _id: w._id }, { dbsCheckPath: `uploads/${req.file.filename}`, dbsUploadedAt: new Date(), dbsUploadedBy: "cleaner" });
      require("../utils/emailService").sendEmail({
        to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
        subject: `DBS uploaded: ${w.firstName || ""} ${w.lastName || ""}`.trim(),
        html: `<p>${escHtml(`${w.firstName || ""} ${w.lastName || ""}`.trim())} uploaded their DBS certificate. See admin → Workers → ${escHtml(w.firstName || "")} → Documents.</p>`,
      }).catch(() => {});
      res.json({ uploaded: true, uploadedAt: new Date() });
    } catch (e) {
      res.status(500).json({ message: "Couldn't save it. Please try again." });
    }
  });
});

// Pages Stripe sends the cleaner back to after linking (opened in the phone's browser).
const stripeDonePage = (title, text) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head><body style="font-family:-apple-system,system-ui,sans-serif;background:#F2F7F4;color:#06281D;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center"><div><h1 style="font-size:26px">${title}</h1><p style="font-size:17px;line-height:1.5;color:#3E5A50">${text}</p></div></body></html>`;
router.get("/stripe/return", (req, res) => res.type("html").send(stripeDonePage("All done", "Go back to the Cleaniq Worker app. Your Earnings page shows whether Stripe is ready to pay you.")));
router.get("/stripe/refresh", (req, res) => res.type("html").send(stripeDonePage("That link has expired", "Go back to the Cleaniq Worker app and tap <b>Get paid by Stripe</b> again.")));

// POST /workers/me/token — a fresh 30-day login while the current one is still valid, so cleaners
// who use the app stay logged in (the app asks each time it opens).
router.post("/me/token", verifyWorkerToken, async (req, res) => {
  if (req.adminSession) return res.status(403).json({ error: "Admin sessions last 12 hours and aren't renewed." });
  const worker = await Worker.findById(req.workerId).select("email region status").lean();
  if (!worker || worker.status === "Suspended") return res.status(401).json({ error: "Please log in again" });
  const token = jwt.sign({ workerId: worker._id, email: worker.email, region: worker.region }, process.env.JWT_SECRET || "cleaniq_super_secret_mobile_key", { expiresIn: "30d" });
  res.json({ token });
});

// POST /workers/me/push-token — this phone's push token for the logged-in worker.
router.post("/me/push-token", verifyWorkerToken, async (req, res) => {
  try {
    if (req.adminSession) return res.json({ message: "Admin session: notifications stay with the cleaner's own phone." });
    const ok = await addToken(Worker, req.workerId, req.body.token, req.body.platform);
    if (!ok) return res.status(400).json({ error: "Not a valid Expo push token" });
    res.json({ message: "Push token saved." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /workers/me/device — the app's version and location setting, sent each time it's opened.
// Shown in admin → App updates so the office can see who still has to update or turn location on.
router.post("/me/device", verifyWorkerToken, async (req, res) => {
  try {
    if (req.adminSession) return res.json({ message: "Admin session: not recorded." });
    const b = req.body || {};
    const version = /^\d+(\.\d+){0,2}$/.test(String(b.version || "")) ? String(b.version) : "";
    const location = ["on", "off", "not asked"].includes(b.location) ? b.location : "";
    await Worker.updateOne({ _id: req.workerId }, { $set: { appInfo: {
      version,
      updateId: String(b.updateId || "").slice(0, 64),
      platform: ["ios", "android"].includes(b.platform) ? b.platform : "",
      location,
      precise: location === "on" && typeof b.precise === "boolean" ? b.precise : null,
      reportedAt: new Date(),
    } } });
    res.json({ message: "Saved." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /workers/me/push-token — on logout, stop sending to this phone.
router.delete("/me/push-token", verifyWorkerToken, async (req, res) => {
  try {
    if (req.body?.token) await removeTokenFromUser(Worker, req.workerId, req.body.token);
    res.json({ message: "Push token removed." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Who may use a cleaner's own addresses ────────────────────────────────────────────────────
// Admin login, or the cleaner's own login. Use for anything destructive.
const adminOnly = require("../middleware/adminAuth");
const sameWorkerOrAdmin = (req, res, next) => {
  verifyWorkerToken(req, { status: () => ({ json: () => adminOnly(req, {
    status: (code) => ({ json: () => res.status(code).json({ error: "Please log in again, and update the app if this keeps happening." }) }),
  }, next) }) }, () => (req.workerId === String(req.params.id || req.params.workerId)
    ? next()
    : res.status(403).json({ error: "You can only change your own account" })));
};
// Apps before December 2026 send no login, so a missing (or expired) login is still let through
// here until WORKER_AUTH_STRICT=true. Another cleaner's login is always refused.
const ownWorker = (req, res, next) => {
  if (process.env.WORKER_AUTH_STRICT === "true") return sameWorkerOrAdmin(req, res, next);
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return next();
  try {
    const decoded = jwt.verify(auth.slice(7), process.env.JWT_SECRET || "cleaniq_super_secret_mobile_key");
    if (decoded?.workerId && String(decoded.workerId) !== String(req.params.id || req.params.workerId)) {
      return res.status(403).json({ error: "You can only see your own account" });
    }
  } catch { /* expired or an admin login: treated like older apps */ }
  next();
};
for (const p of ["schedule", "conversations", "stats", "profile", "documents", "location", "preferences", "offers-history", "availability", "notifications"]) {
  router.use(`/:id/${p}`, (req, res, next) => (mongoose.isValidObjectId(req.params.id) ? ownWorker(req, res, next) : next()));
}
router.use("/jobs/my-jobs/:workerId", ownWorker);
// Shared with routes/payments.js (a cleaner's own pay screens).
router.ownWorker = ownWorker;
router.sameWorkerOrAdmin = sameWorkerOrAdmin;

// GET /workers/where?lat=&lng= — the area a cleaner is in, shown as "You're in Salford". Not stored.
const pointFrom = (q) => {
  const lat = Number(q.lat), lng = Number(q.lng);
  return q.lat !== undefined && q.lng !== undefined && lat >= 49 && lat <= 61 && lng >= -9 && lng <= 2.5 ? { lat, lng } : null; // UK
};
router.get("/where", async (req, res) => {
  const point = pointFrom(req.query);
  if (!point) return res.status(400).json({ error: "We couldn't use that location" });
  res.json((await geo.placeAt(point.lat, point.lng)) || { area: "", district: "" });
});

// Generate random password
const generateTempPassword = () => {
  return (
    Math.random().toString(36).slice(-8) +
    Math.floor(Math.random() * 10).toString()
  );
};

// GET available jobs — pass ?region=UK or ?region=NG to only see jobs in
// the worker's own area (defaults to all regions if omitted).
// Pass ?workerId=xxx so the visibility filter applies — jobs with a
// non-empty visibleToWorkers list only show to workers in that list.
// "Confirmed"        = paid via Stripe / admin-created / bank transfer confirmed
// "Authorized"       = Stripe authorize-then-capture flow (payment held)
// "Accepted"         = legacy flow
// "Awaiting Payment" = customer submitted but hasn't paid yet — NOT shown to workers
router.get("/jobs", (req, res, next) => (req.query.all ? adminOnly(req, res, next) : next()), async (req, res) => {
  markActive(req.query.workerId);
  try {
    const { region, workerId, all } = req.query;

    const andClauses = [
      { status: { $in: ["Confirmed", "Authorized", "Accepted"] } },
    ];

    // Region filter
    // Workers are "UK" or "NG". Some bookings carry an area ("North West") or "" instead,
    // so UK workers see anything not marked NG.
    if (region === "NG") {
      andClauses.push({ $or: [{ region: "NG" }, { region: null }, { region: "" }] });
    } else if (region) {
      andClauses.push({ region: { $ne: "NG" } });
    }

    // Visibility filter: skip when ?all=1 (admin view sees every job regardless of restriction)
    // Otherwise show if visibleToWorkers is empty/missing (open to all)
    // OR if this specific worker is in the list
    // Without a workerId only open jobs are returned, so a restricted job never leaks to
    // every worker (older app versions called this without one).
    if (!all) {
      const openToAll = [
        { visibleToWorkers: { $exists: false } },
        { visibleToWorkers: null },
        { visibleToWorkers: { $size: 0 } },
      ];
      const forThisWorker = workerId && mongoose.isValidObjectId(workerId) ? [{ visibleToWorkers: workerId }] : [];
      andClauses.push({ $or: [...openToAll, ...forThisWorker] });
      // Switched off on the Job Visibility page: no cleaner sees it.
      andClauses.push({ hiddenFromWorkers: { $ne: true } });
    }

    let jobs = await Booking.find({ $and: andClauses }).sort({ createdAt: -1 });
    // Regular cleans with a regular cleaner aren't offered to anyone else (except a dropped date).
    if (!all) {
      const subIds = [...new Set(jobs.filter((j) => j.meta?.subscriptionId && !j.meta?.regularDropped).map((j) => String(j.meta.subscriptionId)))];
      if (subIds.length) {
        const owned = await require("../models/Subscription").find({ _id: { $in: subIds }, "regularWorker.id": { $ne: null } }).select("regularWorker").lean();
        const ownerOf = new Map(owned.map((x) => [String(x._id), String(x.regularWorker.id)]));
        jobs = jobs.filter((j) => {
          const owner = j.meta?.subscriptionId && !j.meta?.regularDropped ? ownerOf.get(String(j.meta.subscriptionId)) : null;
          return !owner || owner === String(workerId || "");
        });
      }
    }
    // A cleaner only sees offers that suit their services, hours, travel area and pets setting,
    // each with distance, travel time and pay.
    if (!all && workerId && mongoose.isValidObjectId(workerId)) {
      const worker = await Worker.findById(workerId).lean();
      if (worker) return res.json(await offersForWorker(worker, jobs, { near: pointFrom(req.query) }));
    }
    res.json(jobs);
  } catch (error) {
    console.error("Error fetching jobs:", error);
    res.status(500).json({ error: "Internal server error fetching jobs" });
  }
});

// PUT update visibility list for a booking (admin only)
router.put("/jobs/:id/visibility", adminOnly, async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    booking.visibleToWorkers = req.body.visibleToWorkers || [];
    await booking.save();
    res.json(booking);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT admin switches a job on or off for cleaners. Off: it disappears from every cleaner's
// feed and offers, and can't be accepted. Switching it back on alerts the cleaners it suits.
router.put("/jobs/:id/hidden", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    const hide = Boolean(req.body.hidden);
    const was = Boolean(booking.hiddenFromWorkers);
    booking.hiddenFromWorkers = hide;
    await booking.save();
    if (was && !hide && !booking.assignedWorker && ["Confirmed", "Authorized", "Accepted"].includes(booking.status)) {
      const { notifyWorkersNewJob } = require("../utils/companyJobs");
      notifyWorkersNewJob(booking).catch(() => {});
    }
    res.json(booking);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET jobs accepted by a specific worker
router.get("/jobs/my-jobs/:workerId", async (req, res) => {
  markActive(req.params.workerId);
  try {
    const wId = req.params.workerId;
    // Match by string OR ObjectId (so it works regardless of how the ID was stored)
    const jobs = await Booking.find({
      $or: [
        { assignedWorker: wId },
        { assignedWorkerName: { $exists: true }, assignedWorker: wId },
      ],
    }).sort({ createdAt: -1 });
    res.json(jobs);
  } catch (error) {
    console.error("Error fetching my jobs:", error);
    res.status(500).json({ error: "Internal server error fetching my jobs" });
  }
});

// GET a specific job detail
router.get("/jobs/:id", async (req, res) => {
  try {
    const job = await findBookingByIdOrBookingId(req.params.id);

    if (!job) {
      return res.status(404).json({ error: "Job not found" });
    }
    // Offer page for a cleaner (?workerId=…): whether they can still take it, distance and pay.
    const { workerId } = req.query;
    if (workerId && mongoose.isValidObjectId(workerId)) {
      const worker = await Worker.findById(workerId).lean();
      if (worker) {
        const prefs = prefsOf(worker);
        const pc = job.details?.postcode || job.property?.postcode || geo.findPostcode(job.details?.address);
        const [jobPoint, home] = await Promise.all([pc ? geo.pointFor(pc) : null, homeFor(prefs)]);
        const match = checkMatch(prefs, job, { jobPoint, homePoint: home.point, homeAreas: home.areas });
        const mine = job.assignedWorker && String(job.assignedWorker) === String(workerId);
        const restricted = job.hiddenFromWorkers ||
          ((job.visibleToWorkers || []).length && !(job.visibleToWorkers || []).map(String).includes(String(workerId)));
        const availability = mine ? "mine"
          : job.assignedWorker ? "taken"
          : restricted || !["Confirmed", "Authorized", "Accepted"].includes(job.status) ? "unavailable"
          : "open";
        return res.json({
          ...job.toObject(),
          serviceSpec: await require("../utils/serviceSpec").specFor(job.service),
          regular: await require("../utils/regularCleaner").regularInfo(job, workerId),
          offer: {
            availability,
            customerName: `${(job.customer?.firstName || "").trim() || "Customer"} ${(job.customer?.lastName || "").trim().slice(0, 1)}${(job.customer?.lastName || "").trim() ? "." : ""}`.trim(),
            distanceMiles: match.distanceMiles,
            travelMinutes: match.travelMinutes,
            travelMode: prefs.travel.mode,
            pay: await payFor(job, {}, mine ? {} : { bonus: (await bonusFor(workerId)).bonus, personal: await require("../utils/topRatedBonus").personalRateFor(workerId) }),
          },
        });
      }
    }
    // Regular clean: its schedule (dates, which are paid), for the job details screen.
    const regular = await require("../utils/regularCleaner").regularInfo(job, job.assignedWorker);
    // Where the house is (from the postcode), for the map on the cleaner's job page.
    const point = await require("../utils/jobProgress").jobPoint(job).catch(() => null);
    const serviceSpec = await require("../utils/serviceSpec").specFor(job.service);
    res.json({ ...job.toObject(), serviceSpec, ...(regular ? { regular } : {}), ...(point ? { point } : {}) });
  } catch (error) {
    console.error("Error fetching job details:", error);
    res
      .status(500)
      .json({ error: "Internal server error fetching job details" });
  }
});

// POST accept a job
router.post("/jobs/:id/accept", async (req, res) => {
  try {
    const { workerId, workerName } = req.body;

    // Find the booking and make sure it is not already assigned
    const booking = await findBookingByIdOrBookingId(req.params.id);

    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    if (booking.assignedWorker) {
      return res
        .status(400)
        .json({ error: "Job has already been accepted by someone else" });
    }

    // A regular clean belongs to its regular cleaner: other cleaners can only take a date the
    // regular cleaner has dropped.
    if (booking.meta?.subscriptionId && !booking.meta?.regularDropped) {
      const sub = await require("../models/Subscription").findById(booking.meta.subscriptionId).select("regularWorker").lean();
      if (sub?.regularWorker?.id && String(sub.regularWorker.id) !== String(workerId)) {
        return res.status(403).json({ error: `This is ${sub.regularWorker.name || "another cleaner"}'s regular clean.` });
      }
    }

    // Admin can switch a job off, or limit it to chosen workers (Job Visibility page).
    if (booking.hiddenFromWorkers) {
      return res.status(403).json({ error: "This job isn't available right now" });
    }
    const allowed = (booking.visibleToWorkers || []).map(String);
    if (allowed.length && !allowed.includes(String(workerId))) {
      return res.status(403).json({ error: "This job isn't available to you" });
    }

    // Update booking
    booking.assignedWorker = workerId;
    booking.assignedWorkerName = workerName;
    booking.status = "Assigned";
    booking.jobAcceptedTime = new Date();
    await applyBonus(booking, workerId); // top-rated cleaners get the admin's bonus on top

    await booking.save();

    await syncCompanyJob(booking, {
      assignedWorker: workerId,
      assignedWorkerName: workerName,
      jobAcceptedTime: booking.jobAcceptedTime,
    });
    // A visit of a regular clean: this cleaner becomes its regular cleaner (if it has none), so
    // each following paid visit comes straight to them.
    await require("../utils/regularCleaner").claimRegular(booking, workerId, workerName).catch(() => {});
    sendAutoIntro(booking, workerId);

    // Create notification
    await Notification.create({
      workerId: workerId,
      title: "Job Accepted",
      message: `You have successfully accepted the job for ${booking.customer?.firstName} (${booking.service}). Check your schedule.`,
      type: "success",
    });

    // Notify customer
    await notifyCustomer(booking, {
      title: "Cleaner Assigned!",
      body: `${workerName} has accepted your ${booking.service} booking. See you on ${new Date(booking.schedule?.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}.`,
    });

    // Send email log to Admin
    await sendEmail({
      to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
      subject: `Staff Accepted Job: ${booking.bookingId}`,
      html: templates.staffActionAlert(
        booking,
        "Job Accepted",
        `Staff member <strong>${workerName}</strong> has accepted this clean and committed to the schedule.`,
      ),
    });

    // Send customer email — tell them who accepted and all job details
    const workerDoc = await Worker.findById(workerId).catch(() => null);
    if (booking.customer?.email) {
      const promo = await appPromoFor(booking.customer.email);
      const hasApp = promo.hasApp;
      sendEmail({
        to: booking.customer.email,
        subject: `Your cleaner is confirmed – ${String(workerName).split(" ")[0]} · ${booking.bookingId}`,
        html: customerEmails.cleanerAccepted(booking, workerDoc, { hasApp, promo }),
      }).catch(() => {});
    }

    // Send confirmation email to the worker themselves
    if (workerDoc?.email) {
      sendEmail({
        to: workerDoc.email,
        subject: `📋 Job Confirmed — ${booking.bookingId}`,
        html: templates.staffShiftAssigned(booking, workerDoc),
      }).catch(() => {});
    }

    res.json({ message: "Job accepted successfully", booking });
  } catch (error) {
    console.error("Error accepting job:", error);
    res.status(500).json({ error: "Internal server error accepting job" });
  }
});

// PUT admin directly assigns a worker to a booking (rota/shift assignment) —
// distinct from a worker self-accepting from the open jobs feed.
router.put("/jobs/:id/assign", adminOnly, async (req, res) => {
  try {
    const { workerId, workerDuration, workerRate } = req.body;
    if (!workerId) return res.status(400).json({ error: "workerId is required" });

    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    if (booking.splitIntoShifts) {
      return res.status(400).json({ error: "This job is split into shifts. Change the shifts on the Rota (or remove the split) instead." });
    }

    const worker = await Worker.findById(workerId);
    if (!worker) return res.status(404).json({ error: "Worker not found" });

    // A regular clean: this cleaner becomes its regular cleaner (each paid visit goes to them).
    // A visit that isn't paid yet stays Pending — it's given to them when it's paid.
    if (booking.meta?.subscriptionId) {
      await require("../utils/regularCleaner").claimRegular(booking, worker._id, `${worker.firstName} ${worker.lastName}`, { replace: true });
      if (["Pending", "Awaiting Payment"].includes(booking.status)) {
        return res.json({ message: `${worker.firstName} is now the regular cleaner. This visit goes to them once it's paid.`, booking, regularCleaner: true });
      }
    }

    booking.assignedWorker = worker._id;
    booking.assignedWorkerName = `${worker.firstName} ${worker.lastName}`;
    if (workerDuration != null && workerDuration !== "") {
      booking.workerDuration = Number(workerDuration);
    }
    if (workerRate != null && workerRate !== "") {
      // A rate typed in by admin is what the cleaner gets, with no bonus added.
      booking.workerRate = Number(workerRate);
      booking.workerRateBonus = 0;
      booking.workerRatePersonal = false;
      booking.workerRateBase = null;
    } else {
      await applyBonus(booking, worker._id); // top-rated cleaners get the admin's bonus on top
    }
    if (booking.status === "Confirmed" || booking.status === "Pending") {
      booking.status = "Assigned";
    }
    booking.jobAcceptedTime = booking.jobAcceptedTime || new Date();
    await booking.save();

    await syncCompanyJob(booking, {
      assignedWorker: worker._id,
      assignedWorkerName: `${worker.firstName} ${worker.lastName}`,
      jobAcceptedTime: booking.jobAcceptedTime,
    });
    if (!booking.isShift) sendAutoIntro(booking, worker._id); // shifts: the customer isn't messaged per cleaner

    const shiftMsg = `You've been scheduled for ${booking.service} on ${new Date(booking.schedule?.date).toLocaleDateString("en-GB")} (${booking.schedule?.timeSlot || ""}). Check your schedule.`;
    await Notification.create({
      workerId: worker._id,
      title: "New Shift Assigned",
      message: shiftMsg,
      type: "info",
    });
    if (tokensOf(worker).length) {
      sendWorkersPush(tokensOf(worker), {
        title: "New job assigned to you",
        body: shiftMsg,
        data: { type: "job_assigned", bookingId: booking.bookingId },
      }).catch(() => {});
    }
    if (!booking.isShift) notifyCustomer(booking, {
      title: "Cleaner Assigned!",
      body: `${worker.firstName} will be cleaning for you on ${new Date(booking.schedule?.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}.`,
      type: "status",
    }).catch(() => {});

    try {
      await sendEmail({
        to: worker.email,
        subject: `📅 New Shift Assigned — ${booking.bookingId}`,
        html: templates.staffShiftAssigned(booking, worker),
      });
    } catch (emailErr) {
      console.error("⚠️ Failed to send shift assignment email:", emailErr.message);
    }

    res.json({ message: "Worker assigned to shift", booking });
  } catch (error) {
    console.error("Error assigning worker to shift:", error);
    res.status(500).json({ error: "Internal server error assigning shift" });
  }
});

// POST cancel accepted job
// The regular cleaner stops looking after a regular clean: their future dates go to other cleaners.
router.post("/jobs/:id/drop-regular", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    const r = await require("../utils/regularCleaner").dropRegular(booking, req.body?.workerId);
    if (r.error) return res.status(400).json({ error: r.error });
    sendEmail({
      to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
      subject: `Regular cleaner stopped: ${booking.meta?.subscriptionRef || booking.bookingId}`,
      html: templates.staffActionAlert(booking, "Stopped being the regular cleaner", `<strong>${booking.assignedWorkerName || "The cleaner"}</strong> is no longer the regular cleaner for this regular clean. ${r.released} upcoming date(s) were offered to other cleaners.`),
    }).catch(() => {});
    res.json({ message: "You're no longer the regular cleaner. Upcoming dates go to other cleaners.", released: r.released });
  } catch (error) {
    console.error("Error dropping regular clean:", error);
    res.status(500).json({ error: "Couldn't update the regular clean" });
  }
});

router.post("/jobs/:id/cancel", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    const previousWorkerName = booking.assignedWorkerName || "Staff";
    // Given back less than 1 hour before the start: counts as a 1-star rating (owner's rule).
    let lateDrop = false;
    const startsAt = require("../utils/bookingNotice").startOf(booking.schedule);
    if (booking.assignedWorker && startsAt && !booking.isShift && Date.now() > startsAt.getTime() - 3600 * 1000) {
      lateDrop = true;
      await Worker.updateOne({ _id: booking.assignedWorker }, { $push: { lateDrops: { bookingId: booking.bookingId, at: new Date(), startsAt } } });
    }

    // Revert status to Confirmed (so it becomes available on the job feed again)
    booking.assignedWorker = null;
    booking.assignedWorkerName = null;
    booking.status = "Confirmed";
    booking.jobAcceptedTime = null;
    booking.jobOnTheWayTime = null;
    booking.jobArrivedTime = null;
    if (booking.meta?.nearlyThereAt) { delete booking.meta.nearlyThereAt; booking.markModified("meta"); }
    booking.jobStartTime = null;
    booking.jobEndTime = null;
    booking.jobDurationActual = 0;
    await applyBonus(booking, null); // back to the job's base rate for the next cleaner
    // A regular clean's date dropped by its cleaner: offer this one date to other cleaners (it
    // isn't given back to the regular cleaner, who keeps the following dates).
    const regularVisit = Boolean(booking.meta?.subscriptionId);
    if (regularVisit) {
      booking.meta = { ...(booking.meta || {}), regularDropped: true };
      booking.markModified("meta");
      booking.jobAnnouncedAt = null;
    }

    await booking.save();
    await syncCompanyJob(booking, { assignedWorker: null, assignedWorkerName: null, jobAcceptedTime: null, jobArrivedTime: null, jobStartTime: null });
    if (regularVisit) require("../utils/jobAnnounce").announceNewJob(booking);
    if (!booking.isShift) require("../utils/jobProgress").cleanerDropped(booking, previousWorkerName).catch(() => {});

    // Send email log to Admin
    await sendEmail({
      to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
      subject: `Staff Cancelled Job: ${booking.bookingId} ❌`,
      html: templates.staffActionAlert(
        booking,
        "Job Cancelled",
        `Staff member <strong>${previousWorkerName}</strong> has CANCELLED their acceptance of this clean. The job is back on the feed and available for other staff.`,
      ),
    });

    res.json({ message: lateDrop ? "Job given back. Because it was less than 1 hour before the start, it counts as a 1-star rating." : "Job acceptance cancelled successfully", lateDrop, booking });
  } catch (error) {
    console.error("Error cancelling job:", error);
    res.status(500).json({ error: "Internal server error cancelling job" });
  }
});

// PUT admin splits a job into shifts for several workers (Rota). Body: { shifts: [{ workerId,
// start: "09:00", hours, workerRate? }] }. See utils/shifts.js.
router.put("/jobs/:id/shifts", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    const r = await require("../utils/shifts").splitIntoShifts(booking, req.body.shifts);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json({ message: `Split into ${r.shifts.length} shifts — each worker has been notified.`, booking, shifts: r.shifts });
  } catch (error) {
    console.error("Error splitting job:", error);
    res.status(500).json({ error: "Couldn't split the job. Please try again." });
  }
});

// DELETE admin undoes a split (only before any shift has started).
router.delete("/jobs/:id/shifts", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    const r = await require("../utils/shifts").removeShifts(booking);
    if (r.error) return res.status(400).json({ error: r.error });
    res.json({ message: "Split removed — it's one job again.", booking });
  } catch (error) {
    res.status(500).json({ error: "Couldn't remove the split. Please try again." });
  }
});

// PUT admin removes the cleaner from a booking. The booking goes back on the job feed (if it
// hadn't finished), the cleaner is told, and their name no longer shows on it.
router.put("/jobs/:id/unassign", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    if (["Completed", "Completed - Unpaid"].includes(booking.status)) {
      return res.status(400).json({ error: "This clean is finished, so the cleaner can't be removed (their pay is based on it)." });
    }
    if (booking.splitIntoShifts) {
      return res.status(400).json({ error: "This job is split into shifts. Remove the split on the Rota instead." });
    }
    if (!booking.assignedWorker && !booking.assignedWorkerName) {
      return res.status(400).json({ error: "No cleaner is assigned to this booking." });
    }
    const previousWorkerId = booking.assignedWorker;
    const previousWorkerName = booking.assignedWorkerName || "The cleaner";

    booking.assignedWorker = null;
    booking.assignedWorkerName = null;
    // Back to the job feed for other cleaners, unless it's cancelled or not yet confirmed.
    if (["Assigned", "Accepted", "Arrived", "In Progress"].includes(booking.status)) booking.status = "Confirmed";
    booking.jobAcceptedTime = null;
    booking.jobOnTheWayTime = null;
    booking.jobArrivedTime = null;
    if (booking.meta?.nearlyThereAt) { delete booking.meta.nearlyThereAt; booking.markModified("meta"); }
    booking.jobStartTime = null;
    booking.jobEndTime = null;
    booking.jobDurationActual = 0;
    await applyBonus(booking, null); // back to the job's base rate for the next cleaner
    await booking.save();
    await syncCompanyJob(booking, { assignedWorker: null, assignedWorkerName: null, jobAcceptedTime: null, jobArrivedTime: null, jobStartTime: null });

    if (previousWorkerId) {
      const worker = await Worker.findById(previousWorkerId);
      if (worker) {
        // Stop sharing their location for this job.
        if (worker.location?.activeBookingId === booking.bookingId) {
          worker.location.sharing = false;
          worker.location.activeBookingId = null;
          await worker.save();
        }
        const when = booking.schedule?.date
          ? new Date(booking.schedule.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
          : "";
        const message = `${booking.service}${when ? ` on ${when}` : ""} is no longer assigned to you.`;
        await Notification.create({ workerId: worker._id, title: "Job removed by Cleaniq", message, type: "job", bookingId: booking.bookingId }).catch(() => {});
        if (tokensOf(worker).length) {
          sendWorkersPush(tokensOf(worker), { title: "Job removed by Cleaniq", body: message, data: { type: "job_removed", bookingId: booking.bookingId } }).catch(() => {});
        }
      }
    }
    console.log(`Admin removed ${previousWorkerName} from ${booking.bookingId}`);
    res.json({ message: `${previousWorkerName} has been removed from this booking.`, booking });
  } catch (error) {
    console.error("Error unassigning job:", error);
    res.status(500).json({ error: "Couldn't remove the cleaner. Please try again." });
  }
});

// PUT admin sets what the cleaner is paid per hour for this booking. The rate is used exactly
// (no top-rated bonus on top). For a finished clean, its payout is updated too if it hasn't
// been paid yet.
router.put("/jobs/:id/pay", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const rate = Math.round(Number(req.body.workerRate) * 100) / 100;
    if (!(rate > 0) || rate > 200) return res.status(400).json({ error: "Enter an hourly rate between £0.01 and £200." });
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    const done = ["Completed", "Completed - Unpaid"].includes(booking.status);
    let payout = null;
    if (done && booking.assignedWorker) {
      const Withdrawal = require("../models/Withdrawal");
      payout = await Withdrawal.findOne({ workerId: booking.assignedWorker, "completedJobs.bookingId": booking.bookingId });
      if (payout && payout.status === "completed") {
        return res.status(400).json({ error: "This clean has already been paid out, so its pay can't be changed." });
      }
    }

    const oldRate = Number(booking.workerRate) || 0;
    booking.workerRate = rate;
    booking.workerRateBonus = 0;
    booking.workerRatePersonal = false;
    booking.workerRateBase = null;
    await booking.save();

    // Keep the waiting payout in step with the new pay.
    if (payout && payout.status !== "failed") {
      const { jobPay } = require("../utils/workerStats");
      const amount = jobPay(booking);
      const job = payout.completedJobs.find((j) => j.bookingId === booking.bookingId);
      const diff = amount - (Number(job?.amount) || 0);
      if (job) job.amount = amount;
      payout.amount = Math.max(0, Math.round(((Number(payout.amount) || 0) + diff) * 100) / 100);
      await payout.save();
    }

    if (booking.assignedWorker && rate !== oldRate) {
      const worker = await Worker.findById(booking.assignedWorker).select("expoPushToken pushTokens").lean();
      const message = `Your pay for ${booking.service} (${booking.bookingId}) is now £${rate.toFixed(2)}/hr.`;
      await Notification.create({ workerId: booking.assignedWorker, title: "Pay updated", message, type: "info", bookingId: booking.bookingId }).catch(() => {});
      if (tokensOf(worker).length) {
        sendWorkersPush(tokensOf(worker), { title: "Pay updated", body: message, data: { type: "pay_updated", bookingId: booking.bookingId } }).catch(() => {});
      }
    }
    res.json({ message: `Cleaner pay set to £${rate.toFixed(2)}/hr.`, booking });
  } catch (error) {
    console.error("Error setting worker pay:", error);
    res.status(500).json({ error: "Couldn't save the pay. Please try again." });
  }
});

// POST reject a job proposal
router.post("/jobs/:id/reject", async (req, res) => {
  try {
    const { workerId } = req.body;
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    // Add workerId to rejectedBy array if not already present
    if (!booking.rejectedBy.includes(workerId)) {
      booking.rejectedBy.push(workerId);
      await booking.save();
    }

    res.json({ message: "Job rejected successfully", booking });
  } catch (error) {
    console.error("Error rejecting job:", error);
    res.status(500).json({ error: "Internal server error rejecting job" });
  }
});

// POST suggest another time
router.post("/jobs/:id/suggest-time", async (req, res) => {
  try {
    const { workerId, suggestedTime } = req.body;
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    // Find worker info
    const worker = await Worker.findById(workerId);
    const workerName = worker
      ? `${worker.firstName} ${worker.lastName}`
      : workerId;

    // Send email alert to admin
    await sendEmail({
      to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
      subject: `Staff Suggested Time: ${booking.bookingId}`,
      html: templates.staffActionAlert(
        booking,
        "Suggested New Time",
        `Staff member <strong>${workerName}</strong> has suggested an alternative time for this clean:<br/><br/><strong>"${suggestedTime}"</strong>`,
      ),
    });

    res.json({ message: "Time suggestion sent successfully" });
  } catch (error) {
    console.error("Error suggesting time:", error);
    res.status(500).json({ error: "Internal server error suggesting time" });
  }
});

// POST the cleaner is on their way: the customer is told (phone + email) and can follow them.
router.post("/jobs/:id/on-the-way", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    if (!booking.assignedWorker) return res.status(400).json({ error: "This job has no cleaner yet" });
    if (req.body?.workerId && String(booking.assignedWorker) !== String(req.body.workerId)) return res.status(403).json({ error: "This isn't your job" });
    if (booking.jobArrivedTime || ["Arrived", "In Progress", "Completed", "Cancelled"].includes(booking.status)) return res.status(400).json({ error: "You've already arrived at this job" });
    const { lat, lng } = req.body || {};
    const worker = await Worker.findById(booking.assignedWorker).lean();
    const r = await require("../utils/jobProgress").onTheWay(booking, { lat, lng, mode: prefsOf(worker || {}).travel.mode });
    res.json({ message: "Customer told you're on the way", booking: r.booking, eta: r.eta || null });
  } catch (error) {
    console.error("Error marking on the way:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// POST mark arrived at customer location
// Arrive step, shared by the worker app route and admin status changes on shifts.
async function arriveJob(booking) {
    booking.status = "Arrived";
    booking.jobArrivedTime = new Date();
    await booking.save();

    await syncCompanyJob(booking, {
      jobArrivedTime: booking.jobArrivedTime,
    });

    // A shift of a split job: the customer hears about the FIRST cleaner to arrive only, and the
    // visit is charged on the main booking (which the customer sees).
    let customerBooking = booking;
    if (booking.isShift) {
      const parent = await require("../utils/shifts").shiftArrived(booking);
      customerBooking = parent;
    }

    // Regular clean: charge this visit to the saved card now. The clean goes ahead even if it
    // fails (customer gets a payment link, admin an alert).
    const visitPayment = customerBooking ? await chargeVisitOnArrival(customerBooking) : null;

    // Notify customer
    if (customerBooking) await notifyCustomer(customerBooking, {
      title: "Your Cleaner Has Arrived!",
      body: `${booking.assignedWorkerName} is at your door. Open up and let the magic happen.`,
    });

    // Send email log to Admin
    await sendEmail({
      to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
      subject: `Staff Arrived: ${booking.bookingId}`,
      html: templates.staffActionAlert(
        booking,
        "Arrived at Property",
        `Staff member <strong>${booking.assignedWorkerName}</strong> has reached the customer's property.`,
      ),
    });

    // Send arrival email to customer — includes location, worker name, tips
    if (customerBooking?.customer?.email) {
      const promo = await appPromoFor(customerBooking.customer.email);
      const hasApp = promo.hasApp;
      sendEmail({
        to: customerBooking.customer.email,
        subject: `Your cleaner has arrived – ${String(booking.assignedWorkerName || "Your cleaner").split(" ")[0]} · ${customerBooking.bookingId}`,
        // Name the cleaner who actually arrived (for a split job the main booking lists them all).
        html: customerEmails.cleanerArrived(booking.isShift
          ? { ...customerBooking.toObject(), assignedWorkerName: booking.assignedWorkerName }
          : customerBooking, { hasApp, promo }),
      }).catch(() => {});
    }

  return { message: "Arrived at customer location", booking, visitPayment };
}

router.post("/jobs/:id/arrive", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    const result = await arriveJob(booking);
    res.json(result);
  } catch (error) {
    console.error("Error marking arrival:", error);
    res.status(500).json({ error: "Internal server error marking arrival" });
  }
});

// POST start clean (counting down duration)
// Start step, shared by the worker app route and admin status changes on shifts.
async function startJob(booking) {
    booking.status = "In Progress";
    booking.jobStartTime = new Date();
    await booking.save();

    await syncCompanyJob(booking, {
      jobStartTime: booking.jobStartTime,
    });
    // A shift: the main booking shows In Progress; the customer isn't messaged for each shift.
    if (booking.isShift) await require("../utils/shifts").shiftStarted(booking);
    // Regular clean not charged yet (cleaner skipped "I've arrived"): charge it now.
    if (!booking.isShift) await chargeVisitOnArrival(booking);

    // Notify customer
    if (!booking.isShift) await notifyCustomer(booking, {
      title: "Cleaning Has Started!",
      body: `${booking.assignedWorkerName} has started your ${booking.service}. Sit back and relax.`,
    });
    if (!booking.isShift) require("../utils/jobProgress").startedEmail(booking);

    // Send email log to Admin
    await sendEmail({
      to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
      subject: `Staff Started Cleaning: ${booking.bookingId}`,
      html: templates.staffActionAlert(
        booking,
        "Cleaning Started",
        `Staff member <strong>${booking.assignedWorkerName}</strong> has started active cleaning. The duration timer is counting.`,
      ),
    });

  return { message: "Clean started successfully", booking };
}

router.post("/jobs/:id/start", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    const result = await startJob(booking);
    res.json(result);
  } catch (error) {
    console.error("Error starting job:", error);
    res.status(500).json({ error: "Internal server error starting job" });
  }
});

// Captures the held card payment and tells the customer their clean is done (push + email).
async function finishForCustomer(booking) {
  // CAPTURE AUTHORIZED PAYMENT when the worker marks the job complete —
  // mirrors the same capture-on-complete logic in bookings.js PUT /:id,
  // since jobs are most commonly completed from the worker app, not the
  // admin dashboard.
  if (
    booking.payment?.stripePaymentIntentId &&
    booking.payment.status === "Authorized"
  ) {
    try {
      const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
      const capturedPayment = await stripe.paymentIntents.capture(
        booking.payment.stripePaymentIntentId,
      );
      booking.payment.status = "Completed";
      booking.payment.capturedAt = new Date();
      await booking.save();
      console.log(
        `💳 ✅ Payment captured for booking ${booking.bookingId} - Status: ${capturedPayment.status}`,
      );

      // The customer gets the Invoice & Receipt email for this (sent once the clean is completed).
    } catch (captureErr) {
      console.error(
        `❌ Failed to capture payment for booking ${booking.bookingId}:`,
        captureErr.message,
      );
    }
  }

  // Invoice & receipt — same as when admin marks it Completed (sent once per booking).
  await require("../utils/bookingInvoice").sendCompletionInvoice(booking);

  // "Is everything fine with your clean?" 1 hour after.
  await require("../utils/happyCheck").schedule(booking);

  // Notify customer
  await notifyCustomer(booking, {
    title: "All Done — Spotless!",
    body: `Your ${booking.service} is complete. Check your inbox for the full summary. Thank you for choosing Cleaniq!`,
  });

  // Send job-complete email to customer with summary, duration, review CTA
  if (booking.customer?.email) {
    const promo = await appPromoFor(booking.customer.email);
      const hasApp = promo.hasApp;
    sendEmail({
      to: booking.customer.email,
      subject: `Your clean is complete – ${booking.service} · ${booking.bookingId}`,
      html: customerEmails.cleanFinished(booking, { hasApp, promo, reviewUrl: "https://g.page/r/cleaniqservices/review" }),
    }).catch(() => {});
  }

}

// POST complete clean (job done)
// Complete step, shared by the worker app route and admin status changes on shifts.
async function completeJob(booking) {
    booking.status = "Completed";
    booking.jobEndTime = new Date();

    // Calculate total duration in minutes if startTime was recorded
    if (booking.jobStartTime) {
      const diffMs = booking.jobEndTime - booking.jobStartTime;
      booking.jobDurationActual = Math.round(diffMs / 1000 / 60); // minutes
    } else {
      // Fallback to booked duration in hours * 60
      const bookedHours = booking.details?.duration || 2;
      booking.jobDurationActual = bookedHours * 60;
    }

    await booking.save();

    await syncCompanyJob(booking, {
      jobEndTime: booking.jobEndTime,
    });
    // Regular clean not charged yet (arrival/start were skipped): charge it now.
    await chargeVisitOnArrival(booking);

    // Update worker wallet and create Withdrawal. A problem here must never stop the customer's
    // payment, invoice and emails below.
    try {
    if (booking.assignedWorker) {
      const Worker = require("../models/Worker");
      const Withdrawal = require("../models/Withdrawal");
      
      const workerEarnings =
        (booking.workerRate || 0) *
        (booking.details?.duration ||
          booking.workerDuration ||
          booking.duration ||
          0);

      if (workerEarnings > 0) {
        const worker = await Worker.findById(booking.assignedWorker);
        if (worker) {
          if (!worker.wallet) {
            worker.wallet = {
              totalEarned: 0,
              balance: 0,
              onHold: 0,
              withdrawn: 0,
            };
          }
          
          // Paid on the cleaner's next payday (weekly or monthly), at least 48 hours after the job.
          const expectedPayoutDate = require("../utils/workerPayouts").payoutDueDate(booking.jobEndTime || new Date(), worker);

          const jobRecord = {
            bookingId: booking.bookingId,
            service: booking.service,
            amount: workerEarnings,
            completedDate: booking.jobEndTime || new Date(),
          };

          const withdrawal = new Withdrawal({
            workerId: worker._id,
            workerName: `${worker.firstName} ${worker.lastName}`,
            workerEmail: worker.email,
            workerPhone: worker.phone,
            workerAddress: worker.address,
            workerPostcode: worker.postcode,
            amount: workerEarnings,
            completedJobs: [jobRecord],
            bankDetails: {
              accountName: worker.bankDetails?.accountName || "Pending Setup",
              accountNumber: worker.bankDetails?.accountNumber || "Pending Setup",
              sortCode: worker.bankDetails?.sortCode || "Pending Setup",
              bankName: worker.bankDetails?.bankName || "Pending Setup",
            },
            status: "pending",
            payoutType: "fixed_8days",
            expectedPayoutDate,
          });

          await withdrawal.save();
          console.log(`✅ Created withdrawal: £${workerEarnings.toFixed(2)} for ${booking.service} on ${expectedPayoutDate.toDateString()}`);

          // Add to onHold
          worker.wallet.onHold = (worker.wallet.onHold || 0) + workerEarnings;
          worker.wallet.lastUpdated = new Date();
          await worker.save();
          console.log(
            `💰 Job completed: Worker ${booking.assignedWorkerName} earned £${workerEarnings.toFixed(2)}`,
          );
        }
      }
    }
    } catch (walletErr) {
      console.error(`⚠️ Worker wallet update failed for ${booking.bookingId} (customer is still charged and invoiced):`, walletErr.message);
    }

    // Take the customer's payment and tell them it's done — for a normal job now; for a split
    // job only when the LAST shift finishes (on the main booking the customer sees).
    if (!booking.isShift) {
      await finishForCustomer(booking);
    } else {
      const parent = await require("../utils/shifts").shiftCompleted(booking);
      if (parent) {
        await chargeVisitOnArrival(parent);
        await finishForCustomer(parent);
      }
    }

    // Send email log to Admin
    await sendEmail({
      to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
      subject: `Staff Finished Clean: ${booking.bookingId} ✅`,
      html: templates.staffActionAlert(
        booking,
        "Cleaning Completed",
        `Staff member <strong>${booking.assignedWorkerName}</strong> has marked this clean as completed. Actual Duration: <strong>${booking.jobDurationActual} minutes</strong>.`,
      ),
    });

  return { message: "Job completed successfully", booking };
}

router.post("/jobs/:id/complete", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    const result = await completeJob(booking);
    res.json(result);
  } catch (error) {
    console.error("Error completing job:", error);
    res.status(500).json({ error: "Internal server error completing job" });
  }
});

// POST job photos (before / after / damage / other) — base64 payload
router.post("/jobs/:id/photos", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    const { photos, workerReport } = req.body; // photos: [{photoType, base64}], workerReport: string

    if (Array.isArray(photos) && photos.length > 0) {
      const fs = require("fs");
      const path = require("path");
      const uploadsDir = path.join(__dirname, "../uploads");
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

      for (const p of photos) {
        if (!p.base64) continue;
        const ext = p.base64.startsWith("data:image/png") ? "png" : "jpg";
        const filename = `job-photo-${booking.bookingId}-${p.photoType}-${Date.now()}-${require("crypto").randomBytes(4).toString("hex")}.${ext}`;
        const filepath = path.join(uploadsDir, filename);
        const base64Data = p.base64.replace(/^data:image\/\w+;base64,/, "");
        fs.writeFileSync(filepath, Buffer.from(base64Data, "base64"));
        booking.photos.push({ photoType: p.photoType, url: `uploads/${filename}` });
      }
    }

    if (workerReport !== undefined) {
      booking.workerReport = workerReport;
    }

    await booking.save();
    res.json({ message: "Photos saved", booking });
  } catch (error) {
    console.error("Error saving job photos:", error);
    res.status(500).json({ error: "Failed to save photos" });
  }
});

// POST extra-time-request — worker submits photos + reasons when property needs more time
router.post("/jobs/:id/extra-time-request", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) return res.status(404).json({ error: "Booking not found" });

    const { photos, reasons, extraHours, notes, workerName } = req.body;

    // Save evidence photos
    if (Array.isArray(photos) && photos.length > 0) {
      const fs = require("fs");
      const path = require("path");
      const uploadsDir = path.join(__dirname, "../uploads");
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
      for (const p of photos) {
        if (!p.base64) continue;
        const ext = p.base64.startsWith("data:image/png") ? "png" : "jpg";
        const filename = `extra-time-${booking.bookingId}-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
        const filepath = path.join(uploadsDir, filename);
        const base64Data = p.base64.replace(/^data:image\/\w+;base64,/, "");
        fs.writeFileSync(filepath, Buffer.from(base64Data, "base64"));
        booking.photos.push({ photoType: "other", url: `uploads/${filename}` });
      }
    }

    // Store request details in meta
    booking.meta = {
      ...(booking.meta || {}),
      extraTimeRequest: {
        reasons: reasons || [],
        extraHours: extraHours || 0,
        notes: notes || "",
        workerName: workerName || booking.assignedWorkerName || "Worker",
        requestedAt: new Date(),
        status: "pending",
      },
    };
    await booking.save();

    // Notify admin by email
    const bookedHrs = parseFloat(booking.details?.duration || booking.workerDuration || 0);
    const newHrs = bookedHrs + (extraHours || 0);
    const reasonsList = (reasons || []).map(r => `<li style="margin-bottom:6px">${r}</li>`).join("");

    await sendEmail({
      to: "cleaniqservices@gmail.com",
      subject: `⏱ Extra Time Request — ${booking.bookingId} (${booking.customer?.firstName || "Customer"} ${booking.customer?.lastName || ""})`,
      html: `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:600px;margin:28px auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0">
  <div style="background:#0A5C43;padding:28px 36px">
    <p style="color:#fff;font-size:20px;font-weight:900;margin:0">Extra Time Request</p>
    <p style="color:rgba(255,255,255,.6);font-size:12px;margin:4px 0 0">Booking ${booking.bookingId} · ${booking.customer?.firstName || ""} ${booking.customer?.lastName || ""}</p>
  </div>
  <div style="background:#fff7ed;border-bottom:2px solid #fed7aa;padding:14px 36px;display:flex;align-items:center;gap:10px">
    <span style="font-size:20px">⚠️</span>
    <p style="font-size:14px;color:#9a3412;font-weight:700;margin:0">${workerName || booking.assignedWorkerName || "The worker"} has requested extra time on this job</p>
  </div>
  <div style="padding:28px 36px">
    <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
      <tr style="background:#f8fafc"><td style="padding:9px 14px;color:#64748b;font-size:11px;font-weight:700;text-transform:uppercase;width:140px">Customer</td><td style="padding:9px 14px;font-size:13px">${booking.customer?.firstName || ""} ${booking.customer?.lastName || ""}</td></tr>
      <tr><td style="padding:9px 14px;color:#64748b;font-size:11px;font-weight:700;text-transform:uppercase">Address</td><td style="padding:9px 14px;font-size:13px">${booking.details?.address || "—"}</td></tr>
      <tr style="background:#f8fafc"><td style="padding:9px 14px;color:#64748b;font-size:11px;font-weight:700;text-transform:uppercase">Booked Hours</td><td style="padding:9px 14px;font-size:13px">${bookedHrs} hrs</td></tr>
      <tr><td style="padding:9px 14px;color:#64748b;font-size:11px;font-weight:700;text-transform:uppercase">Extra Hours Needed</td><td style="padding:9px 14px;font-size:16px;font-weight:900;color:#0A5C43">+${extraHours} hrs (total: ${newHrs} hrs)</td></tr>
    </table>
    ${reasonsList ? `<p style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:#64748b;margin:0 0 8px">Reasons</p><ul style="padding-left:18px;margin:0 0 20px;color:#334155;font-size:13px;line-height:1.7">${reasonsList}</ul>` : ""}
    ${notes ? `<div style="padding:12px 16px;background:#f8fafc;border-left:3px solid #0A5C43;border-radius:6px;font-size:13px;color:#334155;line-height:1.7">${notes}</div>` : ""}
    <div style="margin-top:24px;padding:14px 18px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px">
      <p style="font-size:13px;font-weight:700;color:#15803d;margin:0">Action required: Go to Domestic Hub in the admin portal to review the photos, generate the report and send it to the customer.</p>
    </div>
  </div>
  <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 36px;text-align:center">
    <p style="color:#94a3b8;font-size:11px;margin:0">© ${new Date().getFullYear()} Cleaniq Services Ltd · cleaniqservices.com</p>
  </div>
</div>
</body></html>`,
    }).catch((e) => console.warn("Admin notification email failed:", e.message));

    res.json({ success: true, message: "Extra time request submitted" });
  } catch (error) {
    console.error("Extra time request error:", error);
    res.status(500).json({ error: "Failed to submit request" });
  }
});

// GET all workers (admin only: includes addresses and bank details)
router.get("/", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const workers = await Worker.find().sort({ createdAt: -1 });
    res.json(workers);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST a new worker (admin only)
router.post("/", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const { firstName, lastName, email, phone, region, role } = req.body;

    // Check if email exists
    const existingWorker = await Worker.findOne({ email });
    if (existingWorker) {
      return res
        .status(400)
        .json({ error: "Staff member with this email already exists" });
    }

    const workerId = `WK-${Math.floor(1000 + Math.random() * 9000)}`;
    const tempPassword = generateTempPassword();

    const worker = new Worker({
      workerId,
      firstName,
      lastName,
      email,
      phone,
      region,
      role: role || "Cleaner",
      status: "Pending",
      tempPassword,
      appAccessGranted: true,
      wallet: {
        totalEarned: 0,
        balance: 0,
        onHold: 0,
        withdrawn: 0,
        lastUpdated: new Date(),
      },
    });

    await worker.save();

    // Automatically send email invite to new Staff member with their credentials and the app download portal link
    try {
      console.log(`📧 Sending welcome invite email to new staff: ${email}...`);
      await sendEmail({
        to: email,
        subject: "Welcome to Cleaniq! Download Your Staff App 🧹📱",
        html: templates.staffAppInvite(worker),
      });
    } catch (inviteEmailErr) {
      console.error(
        "❌ Failed to send staff welcome invite email:",
        inviteEmailErr,
      );
    }

    res.status(201).json(worker);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// PUT update worker status
// Admin sets (or clears) a cleaner's personal pay rate, e.g. a younger cleaner on £10/hr.
// Body: { payRate: 10 } or { payRate: null } to go back to the normal service rates.
// Their jobs that aren't finished yet are updated straight away; finished jobs keep their pay.
router.put("/:id/pay-rate", adminOnly, async (req, res) => {
  try {
    const raw = req.body?.payRate;
    const clear = raw === null || raw === "" || raw === undefined;
    const rate = clear ? null : Math.round(Number(raw) * 100) / 100;
    if (!clear && !(rate > 0 && rate <= 200)) return res.status(400).json({ error: "Enter an hourly rate between £0.01 and £200, or leave it empty for the normal rates." });
    const worker = await Worker.findByIdAndUpdate(req.params.id, { $set: { payRate: rate } }, { new: true });
    if (!worker) return res.status(404).json({ error: "Worker not found" });
    const open = await Booking.find({ assignedWorker: worker._id, status: { $nin: ["Completed", "Completed - Unpaid", "Cancelled"] } });
    for (const b of open) { await applyBonus(b, worker._id); await b.save(); }
    res.json({ payRate: worker.payRate, jobsUpdated: open.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put("/:id", adminOnly, async (req, res) => {
  try {
    const body = { ...req.body };
    delete body.passwordHash;
    delete body.payRate; // set with PUT /:id/pay-rate, which also updates their open jobs
    // A new app password is stored scrambled, never as text.
    const newPassword = typeof body.tempPassword === "string" ? body.tempPassword.trim() : "";
    delete body.tempPassword;
    if (newPassword) {
      if (newPassword.length < 6) return res.status(400).json({ error: "The password must be at least 6 characters." });
      body.passwordHash = await require("bcryptjs").hash(newPassword, 10);
      body.$unset = { tempPassword: 1 };
    }
    const updatedWorker = await Worker.findByIdAndUpdate(
      req.params.id,
      body,
      { new: true },
    );
    if (!updatedWorker) return res.status(404).json({ error: "Worker not found" });
    if (body.payoutSchedule) await require("../utils/workerPayouts").reschedulePayouts(updatedWorker);
    res.json({ ...updatedWorker.toJSON(), ...(newPassword ? { passwordChanged: true } : {}) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// DELETE a notification (must come before DELETE /:id)
router.delete("/notifications/:id", async (req, res) => {
  try {
    const Message = require("../models/Message");
    await Message.findByIdAndDelete(req.params.id);
    res.json({ message: "Notification deleted successfully" });
  } catch (error) {
    console.error("Error deleting notification:", error);
    res.status(500).json({ error: "Failed to delete notification" });
  }
});

// GET notifications for a worker (messages from admin)
router.get("/:id/notifications", async (req, res) => {
  try {
    const Message = require("../models/Message");
    const notifications = await Message.find({ workerId: req.params.id })
      .sort({ createdAt: -1 })
      .limit(50);

    res.json(notifications || []);
  } catch (error) {
    console.error("Error fetching notifications:", error);
    res.status(500).json({ error: "Failed to fetch notifications" });
  }
});

// GET worker's schedule (assigned bookings)
router.get("/:id/schedule", async (req, res) => {
  try {
    // The cleaner's calendar: their jobs (not cancelled), with what they're paid. Never the
    // customer's email or phone — just their first name.
    const schedule = await Booking.find({
      assignedWorker: req.params.id,
      status: { $nin: ["Cancelled", "Rejected", "Blackout"] },
    })
      .sort({ "schedule.date": 1 })
      .select("bookingId service status schedule details customer.firstName assignedWorkerName workerRate workerDuration isShift meta.subscriptionRef")
      .lean();

    res.json((schedule || []).map((b) => ({
      ...b,
      details: {
        address: b.details?.address || "", postcode: b.details?.postcode || "", area: b.details?.area || "",
        duration: b.details?.duration, frequency: b.details?.frequency,
      },
      regular: Boolean(b.meta?.subscriptionRef),
      meta: undefined,
    })));
  } catch (error) {
    console.error("Error fetching schedule:", error);
    res.status(500).json({ error: "Failed to fetch schedule" });
  }
});

// GET conversations for worker (unique customer bookings for messaging)
router.get("/:id/conversations", async (req, res) => {
  try {
    const wId = req.params.id;
    // Match by string or ObjectId
    const workerBookings = await Booking.find({
      $or: [
        { assignedWorker: wId },
        {
          assignedWorkerName: { $exists: true, $ne: null },
          assignedWorker: wId,
        },
      ],
    }).select("bookingId customer service status createdAt");

    // Real last message and unread count (customer → cleaner) for each booking's chat.
    const refs = workerBookings.map((b) => b.bookingId).filter(Boolean);
    const stats = await WorkerCustomerMessage.aggregate([
      { $match: { bookingId: { $in: refs } } },
      { $sort: { createdAt: -1 } },
      {
        $group: {
          _id: "$bookingId",
          lastMessage: { $first: "$text" },
          lastSender: { $first: "$senderType" },
          lastMessageTime: { $first: "$createdAt" },
          unreadCount: { $sum: { $cond: [{ $and: [{ $eq: ["$senderType", "Customer"] }, { $eq: ["$isRead", false] }] }, 1, 0] } },
        },
      },
    ]);
    const byRef = Object.fromEntries(stats.map((x) => [x._id, x]));

    const conversations = workerBookings.map((booking) => {
      const m = byRef[booking.bookingId];
      return {
        _id: booking._id, // ← actual MongoDB _id for React key
        bookingId: booking.bookingId,
        customerId: booking.customer?._id || booking.customerId,
        customerName:
          `${booking.customer?.firstName || "Customer"} ${booking.customer?.lastName || ""}`.trim(),
        customerEmail: booking.customer?.email,
        service: booking.service,
        status: booking.status,
        lastMessage: m ? `${m.lastSender === "Worker" ? "You: " : ""}${m.lastMessage}` : `Booking: ${booking.service || "Cleaning"}`,
        lastMessageTime: m?.lastMessageTime || booking.createdAt,
        hasMessages: Boolean(m),
        unreadCount: m?.unreadCount || 0,
      };
    });

    // Sort by most recent
    conversations.sort(
      (a, b) => new Date(b.lastMessageTime) - new Date(a.lastMessageTime),
    );

    res.json(conversations);
  } catch (error) {
    console.error("Error fetching conversations:", error);
    res.status(500).json({ error: "Failed to fetch conversations" });
  }
});

// DELETE a worker (must come last to avoid route conflicts)
// DELETE /:id/delete-account — worker self-service account deletion (App Store requirement)
router.delete("/:id/delete-account", sameWorkerOrAdmin, async (req, res) => {
  try {
    const worker = await Worker.findById(req.params.id);
    if (!worker) return res.status(404).json({ error: "Account not found" });

    // Anonymise assigned bookings so business records stay intact
    await Booking.updateMany(
      { assignedWorker: worker._id },
      { $set: { assignedWorker: null, assignedWorkerName: "Deleted Worker" } },
    );

    await moveToTrash(
      "Worker",
      worker,
      `${worker.firstName} ${worker.lastName} — ${worker.workerId} [self-deleted]`,
    );
    await worker.deleteOne();
    res.json({ message: "Account deleted successfully" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete("/:id", adminOnly, async (req, res) => {
  try {
    const worker = await Worker.findById(req.params.id);
    if (!worker) return res.status(404).json({ error: "Worker not found" });
    await moveToTrash(
      "Worker",
      worker,
      `${worker.firstName} ${worker.lastName} — ${worker.workerId}`,
    );
    await worker.deleteOne();
    res.json({ message: "Worker deleted successfully" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT update worker profile (bank details, personal info)
// GET every active cleaner's rating and whether they get the top-rated bonus (admin Staff Pay).
// POST /workers/:id/admin-login-code — Admin → Staff → "Log in as this cleaner". Full admins only.
router.post("/:id/admin-login-code", require("../middleware/adminAuth"), async (req, res) => {
  try {
    if (req.admin?.role !== "superadmin") return res.status(403).json({ error: "Only full admins can log in as a cleaner." });
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Cleaner not found" });
    const worker = await Worker.findById(req.params.id).select("email firstName appAccessGranted status").lean();
    if (!worker) return res.status(404).json({ error: "Cleaner not found" });
    if (!worker.appAccessGranted || worker.status === "Suspended") return res.status(400).json({ error: "This cleaner's app access is off or suspended, so the app won't let anyone log in." });
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = require("crypto").randomBytes(10);
    const code = Array.from(bytes, (b) => chars[b % chars.length]).join("");
    const expiresAt = new Date(Date.now() + ADMIN_LOGIN_MINUTES * 60000);
    await Worker.updateOne({ _id: worker._id }, { $set: { adminLoginCodeHash: codeHash(code), adminLoginCodeExpires: expiresAt, adminLoginCodeBy: String(req.admin._id) } });
    res.json({ code, email: worker.email, expiresAt, minutes: ADMIN_LOGIN_MINUTES });
  } catch (err) {
    res.status(500).json({ error: "Couldn't make a login code" });
  }
});

router.get("/ratings", require("../middleware/adminAuth"), async (req, res) => {
  try {
    const { workerStats } = require("../utils/workerStats");
    const { bonusSettings, qualifies } = require("../utils/topRatedBonus");
    const settings = await bonusSettings();
    const workers = await Worker.find({ status: "Active" }).select("firstName lastName workerId").lean();
    const rows = await Promise.all(workers.map(async (w) => {
      const st = await workerStats(w._id);
      return {
        _id: w._id,
        name: `${w.firstName || ""} ${w.lastName || ""}`.trim(),
        workerId: w.workerId,
        rating: st.rating,
        ratingCount: st.ratingCount,
        jobsDone: st.jobsDone,
        qualifies: qualifies({ ...settings, amount: settings.amount || 1 }, st.rating, st.ratingCount),
      };
    }));
    rows.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.ratingCount - a.ratingCount);
    res.json({ settings, workers: rows });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET the cleaner's numbers: jobs done, rating, earnings (see utils/workerStats.js).
router.get("/:id/stats", async (req, res) => {
  try {
    const { workerStats } = require("../utils/workerStats");
    const stats = await workerStats(req.params.id);
    if (!stats) return res.status(400).json({ error: "Invalid worker" });
    // Keep the stored copies in step for admin pages and older app versions.
    await Worker.updateOne(
      { _id: req.params.id },
      { jobsCompleted: stats.jobsDone, ...(stats.rating != null ? { rating: stats.rating } : {}) },
    );
    res.json(stats);
  } catch (error) {
    res.status(500).json({ error: "Couldn't load your stats" });
  }
});

// GET the cleaner's own details for "Personal information" (no bank details or passwords).
router.get("/:id/profile", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid worker" });
    const w = await Worker.findById(req.params.id)
      .select("workerId firstName lastName email phone address postcode region role status rating jobsCompleted createdAt")
      .lean();
    if (!w) return res.status(404).json({ error: "Worker not found" });
    res.json(w);
  } catch (error) {
    res.status(500).json({ error: "Couldn't load your details" });
  }
});

// GET the documents the cleaner sent with their application (matched by email).
// Paths are relative to the API host, e.g. "uploads/cv-123.pdf".
const DOCUMENTS = [
  { key: "idPath", label: "Photo ID", hint: "Passport or driving licence" },
  { key: "rightToWorkPath", label: "Right to work", hint: "Share code document" },
  { key: "dbsCheckPath", label: "DBS certificate", hint: "Background check" },
  { key: "cvPath", label: "CV", hint: "Your work history" },
];
// Admin uploads a cleaner's DBS certificate (PDF or photo, up to 10 MB). Saved under a random
// file name in uploads/, like the documents sent with job applications.
const dbsUpload = require("multer")({
  storage: require("multer").diskStorage({
    destination: (req, file, cb) => cb(null, "uploads/"),
    filename: (req, file, cb) => cb(null, `dbs-${Date.now()}-${require("crypto").randomBytes(12).toString("hex")}${require("path").extname(file.originalname || "").toLowerCase()}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (/\.(pdf|jpe?g|png|webp|heic)$/i.test(file.originalname || "")
    ? cb(null, true) : cb(new Error("Please upload a PDF or a photo (JPG or PNG)."))),
}).single("file");
router.post("/:id/documents/dbs", adminOnly, (req, res) => {
  dbsUpload(req, res, async (err) => {
    try {
      if (err) return res.status(400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "That file is too big (10 MB at most)." : err.message });
      if (!req.file) return res.status(400).json({ error: "Please choose the DBS certificate file." });
      if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid worker" });
      const w = await Worker.findByIdAndUpdate(req.params.id,
        { dbsCheckPath: `uploads/${req.file.filename}`, dbsUploadedAt: new Date(), dbsUploadedBy: "admin" }, { new: true }).select("dbsCheckPath dbsUploadedAt");
      if (!w) return res.status(404).json({ error: "Worker not found" });
      res.json({ path: w.dbsCheckPath, uploadedAt: w.dbsUploadedAt });
    } catch (e) {
      res.status(500).json({ error: "Couldn't save the DBS certificate" });
    }
  });
});
router.delete("/:id/documents/dbs", adminOnly, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid worker" });
    const w = await Worker.findByIdAndUpdate(req.params.id, { dbsCheckPath: "", $unset: { dbsUploadedAt: 1 } });
    if (!w) return res.status(404).json({ error: "Worker not found" });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: "Couldn't remove the DBS certificate" });
  }
});

router.get("/:id/documents", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid worker" });
    const w = await Worker.findById(req.params.id).select("email dbsCheckPath dbsUploadedAt dbsUploadedBy dbsRequestedAt").lean();
    if (!w) return res.status(404).json({ error: "Worker not found" });
    const email = String(w.email || "").trim();
    const emailRe = new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
    const applicant = email ? await Applicant.findOne({ email: emailRe }).sort({ createdAt: -1 }).lean() : null;
    res.json({
      submittedAt: applicant?.createdAt || null,
      rightToWorkCode: applicant?.rightToWorkCode || "",
      documents: DOCUMENTS.map((d) => ({
        key: d.key,
        label: d.label,
        hint: d.hint,
        // A DBS certificate uploaded by admin replaces the one from the application.
        path: d.key === "dbsCheckPath" && w.dbsCheckPath ? w.dbsCheckPath
          : applicant?.[d.key] ? String(applicant[d.key]).replace(/\\/g, "/").replace(/^\/+/, "") : null,
        uploadedAt: d.key === "dbsCheckPath" && w.dbsCheckPath ? w.dbsUploadedAt || null : null,
        uploadedBy: d.key === "dbsCheckPath" && w.dbsCheckPath ? w.dbsUploadedBy || "admin" : "",
        requestedAt: d.key === "dbsCheckPath" ? w.dbsRequestedAt || null : null,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: "Couldn't load your documents" });
  }
});

router.put("/:id/profile", async (req, res) => {
  try {
    const { id } = req.params;
    const {
      firstName,
      lastName,
      phone,
      email,
      address,
      postcode,
      bankDetails,
    } = req.body;

    const worker = await Worker.findById(id);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    // Update personal info
    if (firstName) worker.firstName = firstName;
    if (lastName) worker.lastName = lastName;
    if (phone) worker.phone = phone;
    if (email && email !== worker.email) {
      // Check if new email already exists
      const existingWorker = await Worker.findOne({
        email: email,
        _id: { $ne: id },
      });
      if (existingWorker) {
        return res.status(400).json({ error: "Email already in use" });
      }
      worker.email = email;
    }
    if (address) worker.address = address;
    if (postcode) worker.postcode = postcode;

    // Update bank details
    if (bankDetails) {
      worker.bankDetails = {
        ...worker.bankDetails,
        ...bankDetails,
      };
    }

    // Once the essentials are filled in, the mandatory "Complete Your
    // Profile" gate in the app no longer needs to show.
    if (
      worker.address &&
      worker.postcode &&
      worker.bankDetails?.accountNumber
    ) {
      worker.profileCompleted = true;
    }

    await worker.save();

    // Create notification
    await Notification.create({
      workerId: worker._id,
      title: "Profile Updated",
      message: "Your profile and bank details have been successfully updated.",
      type: "success",
    });

    res.json(worker);
  } catch (error) {
    console.error("Error updating worker profile:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET /api/workers/active-locations — admin: all workers currently sharing location
router.get("/active-locations", adminOnly, async (req, res) => {
  try {
    const workers = await Worker.find({ "location.sharing": true })
      .select("firstName lastName workerId location assignedWorker phone")
      .lean();
    const ids = workers.map((w) => w.location?.activeBookingId).filter((id) => mongoose.isValidObjectId(id));
    const jobs = new Map((await Booking.find({ _id: { $in: ids } }).select("bookingId service status customer.firstName customer.lastName details.address details.postcode jobOnTheWayTime meta.point").lean()).map((b) => [String(b._id), b]));
    res.json(
      workers.map((w) => ({
        phone: w.phone || "",
        job: (() => {
          const b = jobs.get(String(w.location?.activeBookingId || ""));
          return b ? { _id: b._id, bookingId: b.bookingId, service: b.service, status: b.status, onTheWay: !!b.jobOnTheWayTime, customer: `${b.customer?.firstName || ""} ${b.customer?.lastName || ""}`.trim(), address: [b.details?.address, b.details?.postcode].filter(Boolean).join(", "), point: b.meta?.point || null } : null;
        })(),
        id: w._id,
        name: `${w.firstName} ${w.lastName}`,
        workerId: w.workerId,
        lat: w.location?.lat,
        lng: w.location?.lng,
        lastUpdated: w.location?.lastUpdated,
        accuracy: w.location?.accuracy ?? null,
        precise: w.location?.precise ?? null,
        activeBookingId: w.location?.activeBookingId,
      }))
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update worker's current location - called repeatedly by the worker
// app while location sharing is switched on for an active job. Sharing is
// always an explicit, worker-initiated toggle (foreground only) - never
// silent background tracking.
router.put("/:id/location", async (req, res) => {
  markActive(req.params.id);
  try {
    const { id } = req.params;
    const { lat, lng, sharing, bookingId } = req.body;

    const worker = await Worker.findById(id);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    if (sharing === false) {
      worker.location = {
        ...worker.location,
        sharing: false,
        activeBookingId: null,
      };
      await worker.save();
      return res.json({ message: "Location sharing turned off" });
    }

    if (typeof lat !== "number" || typeof lng !== "number") {
      return res.status(400).json({ error: "lat and lng are required" });
    }

    const accuracy = Number(req.body.accuracy);
    worker.location = {
      lat,
      lng,
      accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null,
      precise: typeof req.body.precise === "boolean" ? req.body.precise : null,
      lastUpdated: new Date(),
      sharing: true,
      activeBookingId: bookingId || worker.location?.activeBookingId || null,
    };
    await worker.save();
    if (worker.location.activeBookingId) {
      Booking.findById(worker.location.activeBookingId).then((b) => b && String(b.assignedWorker) === String(worker._id) && require("../utils/jobProgress").checkNearlyThere(b, { lat, lng })).catch(() => {});
    }

    res.json({ message: "Location updated", location: worker.location });
  } catch (error) {
    console.error("Error updating worker location:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// GET a booking's assigned worker's current shared location - used by
// admin (and later the customer app) to show where the worker is.
// A cleaner's live location is only for the booking's own customer or an admin.
async function canSeeWorkerLocation(req, booking) {
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return false;
  const token = auth.slice(7);
  try {
    const { JWT_SECRET: CUSTOMER_SECRET } = require("./customer-auth");
    const c = jwt.verify(token, CUSTOMER_SECRET);
    if (c?.email && String(c.email).toLowerCase() === String(booking.customer?.email || "").toLowerCase()) return "customer";
  } catch { /* not a customer token */ }
  try {
    const a = jwt.verify(token, process.env.ADMIN_JWT_SECRET || process.env.JWT_SECRET, { algorithms: ["HS256"] });
    if (a?.id && (await require("../models/Admin").exists({ _id: a.id }))) return "admin";
  } catch { /* not an admin token */ }
  return false;
}

router.get("/jobs/:id/worker-location", async (req, res) => {
  try {
    const booking = await findBookingByIdOrBookingId(req.params.id);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }
    const viewer = await canSeeWorkerLocation(req, booking);
    if (!viewer) {
      return res.status(401).json({ error: "Log in to see your cleaner's location" });
    }
    if (!booking.assignedWorker) {
      return res.status(404).json({ error: "No worker assigned to this job" });
    }

    const worker = await Worker.findById(booking.assignedWorker);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    if (
      !worker.location?.sharing ||
      worker.location?.activeBookingId !== String(booking._id)
    ) {
      return res.json({ sharing: false });
    }
    // Once the cleaner is at the house the customer doesn't need the dot (a phone indoors can
    // put it down the road, which only worries people). The office still sees it.
    if (viewer === "customer" && booking.jobArrivedTime) return res.json({ sharing: false, arrived: true });

    res.json({
      sharing: true,
      lat: worker.location.lat,
      lng: worker.location.lng,
      lastUpdated: worker.location.lastUpdated,
      accuracy: worker.location.accuracy ?? null,
      arrived: !!booking.jobArrivedTime,
      workerName: `${worker.firstName} ${worker.lastName}`,
      onTheWay: !!booking.jobOnTheWayTime && !booking.jobArrivedTime,
      home: await require("../utils/jobProgress").jobPoint(booking).catch(() => null), // for the customer's map
      ...(await (async () => {
        if (booking.jobArrivedTime) return {};
        const eta = await require("../utils/jobProgress").etaFor(booking, { lat: worker.location.lat, lng: worker.location.lng }, prefsOf(worker).travel.mode).catch(() => null);
        return eta ? { milesAway: eta.miles, minutesAway: eta.minutes } : {};
      })()),
    });
  } catch (error) {
    console.error("Error fetching worker location:", error);
    res.status(500).json({ error: "Internal server error" });
  }
});

// ── Offer settings (Wecasa-style): services, working hours, travel area, pets, intro message ──
router.get("/:id/preferences", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid worker" });
    const worker = await Worker.findById(req.params.id).lean();
    if (!worker) return res.status(404).json({ error: "Worker not found" });
    const services = await require("../models/Service").find({ region: "UK", category: "Base" })
      .select("name type workerHourlyRate workerFollowingRate weeklyRate fortnightlyRate monthlyRate quarterlyRate").lean();
    const prefs = prefsOf(worker);
    const home = await homeFor(prefs);
    res.json({ preferences: prefs, homeAreas: home.areas, nearbyAreas: NEARBY_AREAS, services, days: DAYS, travelModes: TRAVEL_MODES });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/:id/preferences", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid worker" });
    const worker = await Worker.findById(req.params.id);
    if (!worker) return res.status(404).json({ error: "Worker not found" });
    const current = prefsOf(worker);
    const b = req.body || {};
    const next = { ...current };
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;

    if (Array.isArray(b.services)) next.services = b.services.map(String).slice(0, 50);
    if (b.workingHours && typeof b.workingHours === "object") {
      for (const day of DAYS) {
        const d = b.workingHours[day];
        if (!d) continue;
        const start = hhmm.test(d.start) ? d.start : current.workingHours[day].start;
        const end = hhmm.test(d.end) ? d.end : current.workingHours[day].end;
        if (start >= end) return res.status(400).json({ error: `${day}: start time must be before end time` });
        next.workingHours[day] = { on: d.on !== false, start, end };
      }
    }
    if (b.travel && typeof b.travel === "object") {
      const t = { ...current.travel };
      if (TRAVEL_MODES.includes(b.travel.mode)) t.mode = b.travel.mode;
      if (b.travel.radiusMiles !== undefined) {
        const r = Number(b.travel.radiusMiles);
        if (!(r >= 1 && r <= 50)) return res.status(400).json({ error: "Distance must be between 1 and 50 miles" });
        t.radiusMiles = r;
      }
      const cleanList = (arr) => [...new Set((arr || []).map((p) => geo.districtOf(p)).filter(Boolean))].slice(0, 50);
      if (Array.isArray(b.travel.addPostcodes)) t.addPostcodes = cleanList(b.travel.addPostcodes);
      if (Array.isArray(b.travel.removePostcodes)) t.removePostcodes = cleanList(b.travel.removePostcodes);
      if (["area", "miles"].includes(b.travel.matchBy)) t.matchBy = b.travel.matchBy;
      if (Array.isArray(b.travel.addAreas)) {
        t.addAreas = [...new Set(b.travel.addAreas.map((x) => String(x || "").trim().slice(0, 40)).filter(Boolean))].slice(0, 20);
      }
      if (typeof b.travel.homePostcode === "string") {
        const pc = b.travel.homePostcode.trim().toUpperCase();
        if (pc) {
          const point = await geo.pointFor(pc);
          if (!point) return res.status(400).json({ error: "We couldn't find that postcode" });
          t.homePostcode = pc;
          t.home = point;
        } else {
          t.homePostcode = "";
          t.home = null;
        }
      } else if (!t.home && t.homePostcode) {
        t.home = await geo.pointFor(t.homePostcode);
      }
      next.travel = t;
    }
    if (typeof b.refusePets === "boolean") next.refusePets = b.refusePets;
    if (typeof b.ovenCleaning === "boolean") next.ovenCleaning = b.ovenCleaning;
    if (b.autoIntro && typeof b.autoIntro === "object") {
      next.autoIntro = {
        enabled: b.autoIntro.enabled !== false,
        text: String(b.autoIntro.text || current.autoIntro.text).trim().slice(0, 500) || current.autoIntro.text,
      };
    }
    worker.preferences = next;
    worker.markModified("preferences");
    await worker.save();
    const saved = prefsOf(worker);
    res.json({ preferences: saved, homeAreas: (await homeFor(saved)).areas });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// My offers: recent jobs that suited this cleaner, with whether they're still available.
router.get("/:id/offers-history", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: "Invalid worker" });
    const worker = await Worker.findById(req.params.id).lean();
    if (!worker) return res.status(404).json({ error: "Worker not found" });
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const bookings = await Booking.find({
      createdAt: { $gte: since },
      status: { $nin: ["Pending", "Awaiting Payment"] },
      $or: [{ visibleToWorkers: { $size: 0 } }, { visibleToWorkers: { $exists: false } }, { visibleToWorkers: worker._id }],
      hiddenFromWorkers: { $ne: true },
    }).sort({ createdAt: -1 }).limit(150);
    const offers = await offersForWorker(worker, bookings);
    res.json(offers.slice(0, 60).map((b) => ({
      _id: b._id,
      bookingId: b.bookingId,
      service: b.service,
      customerName: `${(b.customer?.firstName || "").trim() || "Customer"} ${(b.customer?.lastName || "").trim().slice(0, 1)}`.trim(),
      date: b.schedule?.date,
      frequency: b.details?.frequency || "Once",
      pay: b.offer.pay,
      travelMinutes: b.offer.travelMinutes,
      status: String(b.assignedWorker || "") === String(worker._id) ? "Accepted by you"
        : b.assignedWorker || !["Confirmed", "Authorized", "Accepted"].includes(b.status) ? "Unavailable"
        : "Available",
      createdAt: b.createdAt,
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update worker availability
router.put("/:id/availability", async (req, res) => {
  try {
    const { id } = req.params;
    const { availability } = req.body;

    const worker = await Worker.findById(id);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    if (availability) {
      worker.availability = availability;
    }

    await worker.save();

    console.log(`✅ Updated availability for worker ${worker.workerId}`);
    res.json({
      message: "Availability updated successfully",
      availability: worker.availability,
    });
  } catch (error) {
    console.error("Error updating availability:", error);
    res
      .status(500)
      .json({ error: "Internal server error updating availability" });
  }
});

// GET worker availability
router.get("/:id/availability", async (req, res) => {
  try {
    const workerId = req.params.id;
    console.log(`📅 Fetching availability for worker: ${workerId}`);

    const worker = await Worker.findById(workerId);

    if (!worker) {
      console.warn(`⚠️ Worker not found: ${workerId}`);
      // Return empty availability instead of 404
      return res.json({});
    }

    // Return availability as object, or empty object if not set
    const availability =
      worker.availability && typeof worker.availability === "object"
        ? worker.availability
        : {};

    res.json(availability);
  } catch (error) {
    console.error("Error fetching availability:", error);
    // Return empty object on error to prevent app crash
    res.json({});
  }
});

// Admin changed a shift's status in Bookings: run the same steps as the worker app, so the
// customer and the main booking are handled the same way.
router.shiftStatusChange = async (booking, status) => {
  if (status === "Arrived") return arriveJob(booking);
  if (status === "In Progress") return startJob(booking);
  if (["Completed", "Completed - Unpaid"].includes(status)) return completeJob(booking);
  booking.status = status;
  await booking.save();
  return { booking };
};

module.exports = router;
