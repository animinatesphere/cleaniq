const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const Booking = require("../models/Booking");
const Customer = require("../models/Customer");
const Lead = require("../models/Lead");
const { moveToTrash } = require("../utils/trash");
const { sendEmail } = require("../utils/emailService");

const generateTemporaryPassword = () => `Cq!${Math.random().toString(36).slice(2, 10)}${Math.floor(100 + Math.random() * 900)}`;

// Every route here is for admin pages only: customer details, password resets and deletions.
router.use(require("../middleware/adminAuth"));

// Get all customers - registered users + guest customers from bookings
router.get("/", async (req, res) => {
  try {
    // Get all registered customers
    const registeredCustomers = await Customer.find({}, { passwordHash: 0, "creator.adminPassword": 0 });

    // Get unique guest customers from bookings (those without registered accounts)
    const bookingCustomers = await Booking.aggregate([
      {
        $group: {
          _id: "$customer.email",
          firstName: { $first: "$customer.firstName" },
          lastName: { $first: "$customer.lastName" },
          phone: { $first: "$customer.phone" },
          totalBookings: { $sum: 1 },
          lastBooking: { $max: "$createdAt" },
          totalSpent: { $sum: "$payment.amount" },
          region: { $first: "$region" },
        },
      },
      {
        $project: {
          _id: 0,
          email: "$_id",
          firstName: 1,
          lastName: 1,
          phone: 1,
          totalBookings: 1,
          lastBooking: 1,
          totalSpent: 1,
          region: 1,
        },
      },
    ]);

    // Map registered customers and merge with booking data
    const customersMap = new Map();

    // First add registered customers (key by lowercase email to avoid case-mismatch duplicates)
    registeredCustomers.forEach((customer) => {
      customersMap.set(customer.email.toLowerCase(), {
        _id: customer._id,
        email: customer.email,
        firstName: customer.firstName,
        lastName: customer.lastName,
        phone: customer.phone || "",
        totalBookings: 0,
        lastBooking: null,
        totalSpent: 0,
        region: "UK",
        isRegistered: true,
        crmEmailsEnabled: customer.crmEmailsEnabled !== false,
        createdAt: customer.createdAt,
        lastLoginAt:  customer.lastLoginAt  || null,
        lastLogoutAt: customer.lastLogoutAt || null,
        loginCount:   customer.loginCount   || 0,
      });
    });

    // Then merge/add booking data (also key by lowercase email)
    bookingCustomers.forEach((bookingCustomer) => {
      const key = (bookingCustomer.email || "").toLowerCase();
      if (customersMap.has(key)) {
        // Update existing registered customer with booking stats
        const existing = customersMap.get(key);
        existing.totalBookings = bookingCustomer.totalBookings;
        existing.lastBooking = bookingCustomer.lastBooking;
        existing.totalSpent = bookingCustomer.totalSpent;
        existing.region = bookingCustomer.region || existing.region;
      } else {
        // Add guest customer (only has bookings, not registered)
        customersMap.set(key, {
          ...bookingCustomer,
          isRegistered: false,
          crmEmailsEnabled: true,
        });
      }
    });

    // Convert to array and sort by lastBooking desc, then by createdAt desc
    const allCustomers = Array.from(customersMap.values()).sort((a, b) => {
      const aDate = a.lastBooking || a.createdAt || new Date(0);
      const bDate = b.lastBooking || b.createdAt || new Date(0);
      return new Date(bDate) - new Date(aDate);
    });

    res.json(allCustomers);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/customers/:email/reset-password — admin-generated temporary password
router.post("/:email/reset-password", async (req, res) => {
  try {
    const customer = await Customer.findOne({ email: decodeURIComponent(req.params.email).toLowerCase() });
    if (!customer) return res.status(404).json({ message: "Customer account not found." });

    const temporaryPassword = generateTemporaryPassword();
    customer.passwordHash = await bcrypt.hash(temporaryPassword, 12);
    await customer.save();
    await sendEmail({
      to: customer.email,
      subject: "Your Cleaniq password has been reset",
      html: `<p>Hi ${customer.firstName},</p><p>Your password was reset by Cleaniq support.</p><p><strong>Temporary password:</strong> ${temporaryPassword}</p><p>Please log in and change it immediately.</p>`,
    });
    res.json({ message: "Password reset and emailed to the customer.", temporaryPassword });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/customers/create  — admin creates a customer account and emails them
router.post("/create", async (req, res) => {
  try {
    const { firstName, lastName, email, phone, password } = req.body;
    if (!firstName || !lastName || !email || !password) {
      return res.status(400).json({ message: "firstName, lastName, email and password are required." });
    }

    const existing = await Customer.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const customer = new Customer({
      firstName,
      lastName,
      email: email.toLowerCase(),
      phone: phone || "",
      passwordHash,
    });
    await customer.save();

    // Email the customer their login credentials
    await sendEmail({
      to: email,
      subject: "Your Cleaniq Services Account Has Been Created",
      html: `
        <div style="font-family:'Segoe UI',sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;background:#fff;">
          <div style="background:#0F172A;padding:36px;text-align:center;">
            <h1 style="color:#6EE7B7;margin:0;font-size:22px;font-weight:800;">Cleaniq Services</h1>
            <p style="color:#94a3b8;margin-top:8px;font-size:14px;">Your account is ready</p>
          </div>
          <div style="padding:40px;color:#1e293b;line-height:1.7;">
            <h2 style="font-size:18px;margin-top:0;">Hi ${firstName},</h2>
            <p>An account has been created for you on Cleaniq Services. Here are your login details:</p>
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:24px;margin:24px 0;">
              <p style="margin:0 0 8px 0;font-size:13px;color:#64748b;">Email address</p>
              <p style="margin:0 0 20px 0;font-weight:700;font-size:16px;">${email.toLowerCase()}</p>
              <p style="margin:0 0 8px 0;font-size:13px;color:#64748b;">Password</p>
              <p style="margin:0;font-weight:700;font-size:16px;letter-spacing:2px;">${password}</p>
            </div>
            <p style="font-size:13px;color:#64748b;">Please log in and change your password as soon as possible.</p>
            <div style="margin-top:32px;padding-top:24px;border-top:1px solid #f1f5f9;text-align:center;">
              <p style="margin:0;font-size:12px;color:#94a3b8;">© 2026 Cleaniq Services. All rights reserved.</p>
            </div>
          </div>
        </div>
      `,
    });

    res.status(201).json({
      message: "Account created and credentials sent to customer.",
      customer: { _id: customer._id, firstName: customer.firstName, lastName: customer.lastName, email: customer.email, phone: customer.phone },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/customers/create-company — admin creates a company account
router.post("/create-company", async (req, res) => {
  try {
    const { companyName, firstName, lastName, email, phone, password } = req.body;
    if (!companyName || !firstName || !lastName || !email || !password) {
      return res.status(400).json({ message: "All fields are required." });
    }

    const existing = await Customer.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(409).json({ message: "An account with this email already exists." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const customer = new Customer({
      firstName,
      lastName,
      email: email.toLowerCase(),
      phone: phone || "",
      passwordHash,
      role: "company",
      companyName,
    });
    await customer.save();

    await sendEmail({
      to: email,
      subject: "Your Cleaniq Services Company Account Is Ready",
      html: `
        <div style="font-family:'Segoe UI',sans-serif;max-width:520px;margin:auto;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;background:#fff;">
          <div style="background:#0F172A;padding:36px;text-align:center;">
            <h1 style="color:#6EE7B7;margin:0;font-size:22px;font-weight:800;">Cleaniq Services</h1>
            <p style="color:#94a3b8;margin-top:8px;font-size:14px;">Company Portal Access</p>
          </div>
          <div style="padding:40px;color:#1e293b;line-height:1.7;">
            <h2 style="font-size:18px;margin-top:0;">Hi ${firstName},</h2>
            <p>A company account has been created for <strong>${companyName}</strong> on Cleaniq Services. You can now post cleaning jobs directly from the app.</p>
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:24px;margin:24px 0;">
              <p style="margin:0 0 8px 0;font-size:13px;color:#64748b;">Email address</p>
              <p style="margin:0 0 20px 0;font-weight:700;font-size:16px;">${email.toLowerCase()}</p>
              <p style="margin:0 0 8px 0;font-size:13px;color:#64748b;">Password</p>
              <p style="margin:0;font-weight:700;font-size:16px;letter-spacing:2px;">${password}</p>
            </div>
            <p style="font-size:13px;color:#64748b;">Download the Cleaniq app and log in with these credentials to start posting jobs.</p>
            <div style="margin-top:32px;padding-top:24px;border-top:1px solid #f1f5f9;text-align:center;">
              <p style="margin:0;font-size:12px;color:#94a3b8;">© 2026 Cleaniq Services. All rights reserved.</p>
            </div>
          </div>
        </div>
      `,
    });

    res.status(201).json({
      message: "Company account created and credentials sent.",
      customer: { _id: customer._id, firstName, lastName, email: customer.email, companyName, role: "company" },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Update customer info across all their bookings
router.put("/:email", async (req, res) => {
  try {
    const { email } = req.params;
    const { firstName, lastName, phone } = req.body;

    const result = await Booking.updateMany(
      { "customer.email": email },
      {
        $set: {
          "customer.firstName": firstName,
          "customer.lastName": lastName,
          "customer.phone": phone,
        },
      },
    ).collation({ locale: "en", strength: 2 }); // emails on old bookings may be in capitals

    // Their own account too, if they have one.
    const own = Object.fromEntries(Object.entries({ firstName, lastName, phone }).filter(([k, v]) => typeof v === "string" && (k === "phone" || v.trim())));
    await Customer.updateOne({ email: email.toLowerCase() }, { $set: own });

    res.json({
      message: "Customer info updated across all bookings",
      modifiedCount: result.modifiedCount,
    });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// GET customer booking history
router.get("/:email/bookings", async (req, res) => {
  try {
    const { email } = req.params;
    const bookings = await Booking.find({ "customer.email": email }).collation({ locale: "en", strength: 2 }).sort({
      createdAt: -1,
    });
    res.json(bookings);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// "Get the app" email from the customer's page in admin.
const APP_INVITE_SUBJECT = "Get the Cleaniq Services app";
const cleanEmail = (v) => decodeURIComponent(String(v || "")).toLowerCase().trim();
const appStatusFor = async (email) => {
  const EmailLog = require("../models/EmailLog");
  const { customerHasApp } = require("../utils/appPromo");
  const [c, last] = await Promise.all([
    Customer.findOne({ email }).select("pushTokens expoPushToken").lean(),
    EmailLog.findOne({ to: email, subject: APP_INVITE_SUBJECT, success: true }).sort({ sentAt: -1 }).select("sentAt").lean(),
  ]);
  const phones = [...new Set((c?.pushTokens || []).map((t) => t.platform).filter(Boolean))];
  return { hasApp: await customerHasApp(email), phones, lastInviteAt: last?.sentAt || null };
};

// GET /api/customers/:email/app-status — has this customer got the app, and when we last sent the invite
router.get("/:email/app-status", async (req, res) => {
  try {
    res.json(await appStatusFor(cleanEmail(req.params.email)));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/customers/:email/app-invite — email them the App Store / Google Play links (with the
// app download coupon from Admin → Coupons, if one is set and they can still use it)
router.post("/:email/app-invite", async (req, res) => {
  try {
    const email = cleanEmail(req.params.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ message: "This customer has no valid email address." });
    const status = await appStatusFor(email);
    if (status.hasApp) return res.status(409).json({ message: "They already have the app.", ...status });
    const [acc, booking] = await Promise.all([
      Customer.findOne({ email }).select("firstName").lean(),
      Booking.findOne({ "customer.email": email }).collation({ locale: "en", strength: 2 }).sort({ createdAt: -1 }).select("customer.firstName").lean(),
    ]);
    const { appPromoFor } = require("../utils/appPromo");
    const promo = await appPromoFor(email);
    const templates = require("../utils/cleaniqEmailTemplates");
    const html = templates.appInvite({ name: acc?.firstName || booking?.customer?.firstName || "", code: promo.code, percent: promo.percent });
    const ok = await sendEmail({ to: email, subject: APP_INVITE_SUBJECT, html });
    if (!ok) return res.status(502).json({ message: "The email couldn't be sent. Please try again." });
    res.json({ message: "App email sent.", offer: promo.code ? `${promo.percent}% off with ${promo.code}` : null, ...status, lastInviteAt: new Date() });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE a customer and all their bookings
router.delete("/:email", async (req, res) => {
  try {
    const { email } = req.params;

    // Stop their regular cleans first (free, as an admin action), so nothing more is booked or
    // charged once the account and bookings are gone. If that fails, nothing is deleted.
    const Subscription = require("../models/Subscription");
    const { cancelSubscription } = require("../utils/subscriptions");
    const regular = await Subscription.find({ "customer.email": email.toLowerCase(), status: { $ne: "cancelled" } }).collation({ locale: "en", strength: 2 });
    for (const sub of regular) await cancelSubscription(sub, "admin (customer deleted)");

    // Delete registered customer account if it exists
    const customer = await Customer.findOne({ email: email.toLowerCase() });
    if (customer) {
      await moveToTrash(
        "Customer",
        customer,
        `${customer.firstName} ${customer.lastName} — ${customer.email}`,
      );
      await customer.deleteOne();
    }

    // Delete all bookings associated with this email
    const bookingsToTrash = await Booking.find({ "customer.email": email });
    for (const booking of bookingsToTrash) {
      await moveToTrash(
        "Booking",
        booking,
        `${booking.bookingId} — ${booking.customer?.firstName || ""} ${booking.customer?.lastName || ""}`.trim(),
      );
    }
    const bookingResult = await Booking.deleteMany({ "customer.email": email });

    res.json({
      message: "Customer and associated bookings deleted successfully",
      deletedBookingsCount: bookingResult.deletedCount
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /:id/timeline — booking + lead history for a registered customer, sorted by date desc
router.get('/segments/summary', async (req, res) => {
  try {
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

    const bookingStats = await Booking.aggregate([
      {
        $group: {
          _id: '$customer.email',
          totalBookings: { $sum: 1 },
          lastBooking: { $max: '$schedule.date' },
        },
      },
    ]);

    let vip = 0, regular = 0, newCust = 0, atRisk = 0;
    for (const stat of bookingStats) {
      const count = stat.totalBookings;
      const lastDate = stat.lastBooking ? new Date(stat.lastBooking) : null;
      if (count >= 5) vip++;
      else if (count >= 2) regular++;
      else newCust++;
      if (lastDate && lastDate < ninetyDaysAgo) atRisk++;
    }

    const commercial = await Customer.countDocuments({ tags: { $regex: /commercial/i } });

    res.json({ VIP: vip, Regular: regular, New: newCust, 'At Risk': atRisk, Commercial: commercial });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.get('/:id/timeline', async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found' });

    const [bookings, leads] = await Promise.all([
      Booking.find({ 'customer.email': customer.email }).select('bookingId service schedule status createdAt'),
      Lead.find({ email: customer.email }).select('name message source createdAt'),
    ]);

    const timeline = [
      ...bookings.map((b) => ({
        type: 'booking',
        date: b.schedule && b.schedule.date ? b.schedule.date : b.createdAt,
        title: b.service,
        status: b.status,
        ref: b.bookingId,
      })),
      ...leads.map((l) => ({
        type: 'lead',
        date: l.createdAt,
        title: l.source || 'Enquiry',
        status: null,
        ref: null,
      })),
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    res.json(timeline);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.patch('/:id/tags', async (req, res) => {
  try {
    const { tags } = req.body;
    if (!Array.isArray(tags)) return res.status(400).json({ message: 'tags must be an array' });
    const customer = await Customer.findByIdAndUpdate(
      req.params.id,
      { tags },
      { new: true, select: '-passwordHash' }
    );
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Upsert CRM email preference for a guest (no Customer record yet) — creates minimal record
router.post('/guest-crm-preference', async (req, res) => {
  try {
    const { email, firstName, lastName, phone, enabled } = req.body;
    if (!email || typeof enabled !== 'boolean') {
      return res.status(400).json({ message: 'email and enabled (boolean) are required' });
    }
    const customer = await Customer.findOneAndUpdate(
      { email: email.toLowerCase() },
      {
        $set: { crmEmailsEnabled: enabled },
        $setOnInsert: {
          email: email.toLowerCase(),
          firstName: firstName || '',
          lastName: lastName || '',
          phone: phone || '',
          isGuest: true,
        },
      },
      { upsert: true, new: true, select: '-passwordHash' }
    );
    res.json(customer);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET CRM email preference for a customer
router.get('/:id/crm-emails', async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.id, 'crmEmailsEnabled');
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json({ crmEmailsEnabled: customer.crmEmailsEnabled !== false });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Toggle CRM automation emails on/off for a customer (PATCH or POST)
router.post('/:id/crm-emails', async (req, res) => {
  try {
    const { enabled } = req.body;
    if (typeof enabled !== 'boolean') return res.status(400).json({ message: 'enabled must be a boolean' });
    const customer = await Customer.findByIdAndUpdate(
      req.params.id,
      { crmEmailsEnabled: enabled },
      { new: true, select: '-passwordHash' }
    );
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

router.patch('/:id/crm-emails', async (req, res) => {
  try {
    const { enabled } = req.body;
    if (typeof enabled !== 'boolean') return res.status(400).json({ message: 'enabled must be a boolean' });
    const customer = await Customer.findByIdAndUpdate(
      req.params.id,
      { crmEmailsEnabled: enabled },
      { new: true, select: '-passwordHash' }
    );
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
