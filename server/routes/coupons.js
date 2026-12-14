const express = require("express");
const router = express.Router();
const Coupon = require("../models/Coupon");
const adminAuth = require("../middleware/adminAuth");

// Has this email booked with us before (not counting cancelled/rejected bookings)?
async function hasBookedBefore(email) {
  const e = String(email || "").trim().toLowerCase();
  if (!e) return false;
  const Booking = require("../models/Booking");
  const rx = new RegExp(`^${e.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
  return Boolean(await Booking.exists({ "customer.email": rx, status: { $nin: ["Cancelled", "Rejected"] } }));
}

const generateCode = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "CLQ-";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
};

// GET /api/coupons — admin: list all coupons
router.get("/", adminAuth, async (req, res) => {
  try {
    const coupons = await Coupon.find().sort({ createdAt: -1 });
    res.json(coupons);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch coupons" });
  }
});

// POST /api/coupons — admin: create coupon
router.post("/", adminAuth, async (req, res) => {
  try {
    const { type, code, discountPercent, maxUses, note, newCustomersOnly, appOnly, oncePerCustomer } = req.body;
    if (!type || !discountPercent) return res.status(400).json({ error: "type and discountPercent are required" });

    let finalCode = type === "personal" ? generateCode() : (code || "").toUpperCase().trim();
    if (!finalCode) return res.status(400).json({ error: "Code is required for general coupons" });

    const coupon = new Coupon({
      code: finalCode,
      type,
      discountPercent: parseFloat(discountPercent),
      maxUses: type === "personal" ? 1 : (maxUses ? parseInt(maxUses) : null),
      note: note || "",
      newCustomersOnly: Boolean(newCustomersOnly),
      appOnly: Boolean(appOnly),
      oncePerCustomer: Boolean(oncePerCustomer),
      isActive: true,
    });
    await coupon.save();
    res.json(coupon);
  } catch (err) {
    if (err.code === 11000) return res.status(400).json({ error: "This coupon code already exists" });
    res.status(500).json({ error: "Failed to create coupon" });
  }
});

// The coupon put in customer emails for people who haven't got the app yet ("App download offer").
router.get("/app-promo", adminAuth, async (req, res) => {
  res.json({ code: await require("../utils/appPromo").getPromoCode() });
});
router.put("/app-promo", adminAuth, async (req, res) => {
  try {
    const code = String(req.body?.code || "").toUpperCase().trim();
    if (code && !(await Coupon.exists({ code }))) return res.status(400).json({ error: "That coupon code doesn't exist. Create it first." });
    res.json(await require("../utils/appPromo").setPromoCode(code));
  } catch (err) {
    res.status(500).json({ error: "Failed to save" });
  }
});

// PUT /api/coupons/:id — admin: update coupon (e.g. toggle isActive)
router.put("/:id", adminAuth, async (req, res) => {
  try {
    const b = req.body || {};
    const set = {};
    if (typeof b.isActive === "boolean") set.isActive = b.isActive;
    if (typeof b.newCustomersOnly === "boolean") set.newCustomersOnly = b.newCustomersOnly;
    if (typeof b.appOnly === "boolean") set.appOnly = b.appOnly;
    if (typeof b.oncePerCustomer === "boolean") set.oncePerCustomer = b.oncePerCustomer;
    if (typeof b.note === "string") set.note = b.note;
    if (b.discountPercent != null && Number(b.discountPercent) >= 1 && Number(b.discountPercent) <= 100) set.discountPercent = Number(b.discountPercent);
    if (b.maxUses === null || b.maxUses === "") set.maxUses = null;
    else if (Number(b.maxUses) > 0) set.maxUses = parseInt(b.maxUses, 10);
    const coupon = await Coupon.findByIdAndUpdate(req.params.id, { $set: set }, { new: true });
    if (!coupon) return res.status(404).json({ error: "Coupon not found" });
    res.json(coupon);
  } catch (err) {
    res.status(500).json({ error: "Failed to update coupon" });
  }
});

// DELETE /api/coupons/:id — admin: delete coupon
router.delete("/:id", adminAuth, async (req, res) => {
  try {
    await Coupon.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete coupon" });
  }
});

// POST /api/coupons/validate — public: check if a code is valid
router.post("/validate", async (req, res) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ valid: false, message: "No code provided" });

    const coupon = await Coupon.findOne({ code: code.toUpperCase().trim() });
    if (!coupon) {
      // A creator / influencer code works in the same box (admin → Commission).
      const creator = await require("../utils/creators").checkCode(code, req.body.email);
      if (creator.valid) {
        return res.json({ valid: true, discountPercent: creator.discountPercent, type: "creator", message: creator.message });
      }
      return res.status(404).json({ valid: false, message: creator.message || "Invalid coupon code" });
    }

    if (!coupon.isActive) return res.json({ valid: false, message: "This coupon is no longer active" });

    if (coupon.type === "personal" && coupon.usedCount >= 1) {
      return res.json({ valid: false, message: "This coupon has already been used" });
    }

    if (coupon.maxUses != null && coupon.usedCount >= coupon.maxUses) {
      return res.json({ valid: false, message: "This coupon has reached its usage limit" });
    }

    // App-only codes (from the "get the app" emails) don't work on the website booking form.
    if (coupon.appOnly && req.body.source === "website") {
      return res.json({ valid: false, message: "This code works in the Cleaniq app. Download it at cleaniqservices.com/app and book there." });
    }
    if (coupon.oncePerCustomer) {
      const e = String(req.body.email || "").trim().toLowerCase();
      if (!e) return res.json({ valid: false, needsEmail: true, message: "Please enter your email address first, then apply the code." });
      if ((coupon.usedBy || []).some((u) => String(u.email || "").toLowerCase() === e)) {
        return res.json({ valid: false, message: "You've already used this code." });
      }
    }

    if (coupon.newCustomersOnly) {
      if (!String(req.body.email || "").trim()) {
        return res.json({ valid: false, needsEmail: true, message: "This code is for new customers. Please enter your email address first, then apply it." });
      }
      if (await hasBookedBefore(req.body.email)) {
        return res.json({ valid: false, message: "This code is for your first clean only." });
      }
    }

    res.json({
      valid: true,
      discountPercent: coupon.discountPercent,
      type: coupon.type,
      message: coupon.newCustomersOnly ? `${coupon.discountPercent}% off your first clean applied!` : `${coupon.discountPercent}% discount applied!`,
    });
  } catch (err) {
    res.status(500).json({ valid: false, message: "Error validating coupon" });
  }
});

// POST /api/coupons/apply — called when booking is confirmed to mark coupon as used
router.post("/apply", async (req, res) => {
  try {
    const { code, customerEmail, bookingId } = req.body;
    if (!code) return res.status(400).json({ error: "Code required" });

    const coupon = await Coupon.findOne({ code: code.toUpperCase().trim() });
    if (!coupon) {
      // Creator code: tag the booking (and link this customer) to the creator.
      const creators = require("../utils/creators");
      if (!(await creators.findCreatorByCode(code))) return res.status(404).json({ error: "Coupon not found" });
      const Booking = require("../models/Booking");
      const mongoose = require("mongoose");
      const booking = await Booking.findOne(mongoose.isValidObjectId(bookingId) ? { _id: bookingId } : { bookingId: String(bookingId || "") });
      // Only the customer's own booking can be tagged.
      if (booking && String(booking.customer?.email || "").toLowerCase() === String(customerEmail || "").trim().toLowerCase()) {
        await creators.attributeSavedBooking(booking._id, { code });
      }
      return res.json({ success: true });
    }

    coupon.usedCount += 1;
    coupon.usedBy.push({ email: customerEmail || "guest", bookingId: bookingId || "" });
    await coupon.save();

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: "Failed to apply coupon" });
  }
});

module.exports = router;
