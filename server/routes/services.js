const express = require("express");
const router = express.Router();
// Any change here (prices, AI settings, knowledge, tax) shows in the AI receptionist's next reply.
router.use((req, res, next) => {
  if (req.method !== "GET") res.on("finish", () => {
    require("../utils/aiBrain").clearInstructionsCache();
    // Services and prices are built into the website's pages: publish the website again.
    if (res.statusCode < 400) require("../utils/siteRebuild").soon("a service change");
  });
  next();
});
const Service = require("../models/Service");
const SystemSetting = require("../models/SystemSetting");
const { moveToTrash } = require("../utils/trash");
const adminAuth = require("../middleware/adminAuth");
const { parseOptionalRate, FREQUENCY_FIELD, REGULAR_FREQUENCIES } = require("../utils/pricing");

// Dirt levels for an extra from the admin form: [{ name, price, minutes }], rows without a name or price dropped.
function levelsFrom(levels) {
  if (!Array.isArray(levels)) return undefined;
  return levels
    .map((l) => ({
      name: String(l?.name || "").trim().slice(0, 40),
      price: Math.min(10000, Math.max(0, Math.round(Number(l?.price) * 100) / 100)),
      minutes: Math.min(600, Math.max(0, Math.round(Number(l?.minutes) || 0))),
    }))
    .filter((l) => l.name && Number.isFinite(l.price) && l.price > 0)
    .slice(0, 6);
}
// Set-up fee per service from the admin form: "" / null = use the main set-up fee, 0 = none.
function setupFeeFields(body = {}) {
  const out = {};
  if (body.setupFee !== undefined) {
    const n = body.setupFee === "" || body.setupFee === null ? null : Number(body.setupFee);
    out.setupFee = n === null || !Number.isFinite(n) || n < 0 ? null : Math.min(1000, Math.round(n * 100) / 100);
  }
  if (body.setupFeePer === "hour" || body.setupFeePer === "clean") out.setupFeePer = body.setupFeePer;
  return out;
}


// weeklyRate / fortnightlyRate / monthlyRate / quarterlyRate from the admin form ("" clears one).
function regularRatesFrom(body) {
  const out = {};
  for (const f of REGULAR_FREQUENCIES) {
    const field = FREQUENCY_FIELD[f];
    const v = parseOptionalRate(body[field]);
    if (v !== undefined) out[field] = v;
  }
  return out;
}

// What we pay cleaners is for admins only. A login header alone isn't enough (customers have one too).
const CLEANER_PAY = ["workerHourlyRate", "workerPaymentRate", "workerFollowingRate"];
const isAdmin = (req) => (req.headers.authorization
  ? new Promise((resolve) => adminAuth(req, { status: () => ({ json: () => resolve(false) }) }, () => resolve(true)))
  : Promise.resolve(false));
const withoutCleanerPay = (service) => {
  const obj = service.toObject();
  for (const k of CLEANER_PAY) delete obj[k];
  return obj;
};

// Get all services for a region
router.get("/", async (req, res) => {
  try {
    const { region } = req.query;
    const filter = region ? { region } : {};
    // ?shown=1 (website and customer app): services switched off in admin are left out.
    if (req.query.shown === "1") filter.hidden = { $ne: true };
    const services = await Service.find(filter).sort({ updatedAt: -1 });

    // Deduplicate by trimmed name
    const uniqueServices = [];
    const seenNames = new Set();
    services.forEach((s) => {
      const trimmedName = s.name.trim();
      if (!seenNames.has(trimmedName)) {
        seenNames.add(trimmedName);
        uniqueServices.push(s);
      }
    });

    // Strip prices for unauthenticated requests when the toggle is off.
    // Exceptions: authenticated admins always see prices; booking=1 param
    // also bypasses hiding because the booking form needs prices to function.
    const isAuthenticated = Boolean(req.headers.authorization);
    const isBookingContext = req.query.booking === "1";
    if (!isAuthenticated && !isBookingContext) {
      const setting = await SystemSetting.findOne({ key: "showPricesPublic" });
      const showPrices = setting ? Boolean(setting.value) : true;
      if (!showPrices) {
        return res.json(uniqueServices.map((s) => {
          const obj = s.toObject();
          delete obj.rate;
          delete obj.weeklyRate;
          delete obj.fortnightlyRate;
          delete obj.monthlyRate;
          delete obj.quarterlyRate;
          delete obj.levels; // dirt level prices
          for (const k of CLEANER_PAY) delete obj[k];
          return obj;
        }));
      }
    }

    res.json((await isAdmin(req)) ? uniqueServices : uniqueServices.map(withoutCleanerPay));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/** "What's included" list from the admin form: [{ title, text }] (blank rows dropped, max 12). */
function specFrom(raw) {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .map((r) => ({ title: String(r?.title || "").replace(/\s+/g, " ").trim().slice(0, 60), text: String(r?.text || "").replace(/\s+/g, " ").trim().slice(0, 400) }))
    .filter((r) => r.title || r.text)
    .slice(0, 12);
}

// Create or update a service
router.post("/", adminAuth, async (req, res) => {
  try {
    const { _id, name, region, rate, type, category, description, bullets } =
      req.body;
    const regularRates = regularRatesFrom(req.body);
    const trimmedName = name?.trim();
    const bulletList = Array.isArray(bullets)
      ? bullets.filter((b) => b && b.trim())
      : undefined;

    let service;

    // If a valid MongoDB _id is provided, update that specific record (prevents duplicates on rename)
    if (_id && _id.match(/^[0-9a-fA-F]{24}$/)) {
      const updateFields = {
        name: trimmedName,
        rate,
        type,
        category,
        description,
        region,
        ...regularRates,
        updatedAt: Date.now(),
      };
      if (bulletList !== undefined) updateFields.bullets = bulletList;
      if (specFrom(req.body.spec)) updateFields.spec = specFrom(req.body.spec);
      if (typeof req.body.hidden === "boolean") updateFields.hidden = req.body.hidden;
      Object.assign(updateFields, setupFeeFields(req.body));
      if (levelsFrom(req.body.levels)) updateFields.levels = levelsFrom(req.body.levels);
      service = await Service.findByIdAndUpdate(_id, updateFields, {
        new: true,
      });
    }

    // Fallback: find existing by name+region or create new
    if (!service) {
      const updateFields = {
        rate,
        type,
        category,
        description,
        ...regularRates,
        updatedAt: Date.now(),
      };
      if (bulletList !== undefined) updateFields.bullets = bulletList;
      if (specFrom(req.body.spec)) updateFields.spec = specFrom(req.body.spec);
      if (typeof req.body.hidden === "boolean") updateFields.hidden = req.body.hidden;
      Object.assign(updateFields, setupFeeFields(req.body));
      if (levelsFrom(req.body.levels)) updateFields.levels = levelsFrom(req.body.levels);
      service = await Service.findOneAndUpdate(
        { name: trimmedName, region },
        updateFields,
        { new: true, upsert: true },
      );
    }

    res.status(201).json(service);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// Update a service by ID
router.put("/:id", adminAuth, async (req, res) => {
  try {
    const {
      name,
      region,
      rate,
      type,
      category,
      description,
      bullets,
      workerHourlyRate,
      workerPaymentRate,
    } = req.body;

    // Only update fields that are explicitly provided
    const updateFields = { updatedAt: Date.now() };

    // Only add fields if they're in the request body
    if (name !== undefined) updateFields.name = name;
    if (region !== undefined) updateFields.region = region;
    if (rate !== undefined) updateFields.rate = rate;
    if (type !== undefined) updateFields.type = type;
    if (category !== undefined) updateFields.category = category;
    if (description !== undefined) updateFields.description = description;
    if (Array.isArray(bullets))
      updateFields.bullets = bullets.filter((b) => b && b.trim());
    if (specFrom(req.body.spec)) updateFields.spec = specFrom(req.body.spec);
    if (typeof req.body.hidden === "boolean") updateFields.hidden = req.body.hidden;
      Object.assign(updateFields, setupFeeFields(req.body));
      if (levelsFrom(req.body.levels)) updateFields.levels = levelsFrom(req.body.levels);
    if (workerHourlyRate !== undefined)
      updateFields.workerHourlyRate = workerHourlyRate;
    if (workerPaymentRate !== undefined)
      updateFields.workerPaymentRate = workerPaymentRate;
    Object.assign(updateFields, regularRatesFrom(req.body));
    const followingPay = parseOptionalRate(req.body.workerFollowingRate);
    if (followingPay !== undefined) updateFields.workerFollowingRate = followingPay;

    const service = await Service.findByIdAndUpdate(
      req.params.id,
      updateFields,
      { new: true },
    );
    if (!service) return res.status(404).json({ message: "Service not found" });

    // Sync the hourly pay rate to open bookings so workers see it instantly. Booking pay is
    // workerRate × hours for every service type, so only a real hourly rate is copied (never £0).
    if (workerHourlyRate !== undefined && service.workerHourlyRate > 0) {
      try {
        const Booking = require("../models/Booking");
        const newRate = service.workerHourlyRate;
        
        const updateResult = await Booking.updateMany(
          { 
            service: service.name, 
            status: { $nin: ["Completed", "Cancelled"] },
            workerRatePersonal: { $ne: true }, // cleaners on a personal rate keep it
          },
          { $set: { workerRate: newRate || 0 } }
        );
        // ...but the job's normal rate is kept up to date for if another cleaner takes it.
        await Booking.updateMany(
          { service: service.name, status: { $nin: ["Completed", "Cancelled"] }, workerRatePersonal: true },
          { $set: { workerRateBase: newRate } },
        );
        console.log(`✅ Synced new rate (£${newRate}) to ${updateResult.modifiedCount} pending bookings for ${service.name}`);
      } catch (syncErr) {
        console.error("⚠️ Failed to sync rate to pending bookings:", syncErr);
      }
    }

    console.log(
      `✅ Updated service ${service.name}: hourlyRate=${service.workerHourlyRate}`,
    );
    res.json(service);
  } catch (err) {
    console.error("Error updating service:", err);
    res.status(400).json({ message: err.message });
  }
});

// Cleanup: remove duplicate services (keep newest per name+region)
router.post("/cleanup-duplicates", adminAuth, async (req, res) => {
  try {
    const all = await Service.find({}).sort({ updatedAt: -1 });
    const seen = new Set();
    const toDelete = [];

    all.forEach((s) => {
      const key = `${s.name.trim().toLowerCase()}__${s.region}`;
      if (seen.has(key)) {
        toDelete.push(s._id);
      } else {
        seen.add(key);
      }
    });

    if (toDelete.length > 0) {
      await Service.deleteMany({ _id: { $in: toDelete } });
    }

    res.json({
      message: `Cleaned up ${toDelete.length} duplicate(s).`,
      removed: toDelete.length,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Migrate Categories (One-time use)
router.post("/migrate-categories", adminAuth, async (req, res) => {
  try {
    const services = await Service.find({});
    const clean = (str) =>
      str
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .trim();
    const baseNames = [
      "Residential Cleaning",
      "Deep Clean",
      "Airbnb Cleaning",
      "Office Cleaning",
      "End of Tenancy",
    ];
    const roomNames = [
      "Bedroom",
      "Bathroom",
      "Cloakroom",
      "Kitchen",
      "Utility Room",
      "Reception Room",
      "Conservatory",
    ];

    let updated = 0;
    for (let s of services) {
      let cat = "Extras";
      if (baseNames.some((b) => clean(b) === clean(s.name))) cat = "Base";
      else if (roomNames.some((r) => clean(r) === clean(s.name))) cat = "Rooms";

      await Service.updateOne({ _id: s._id }, { $set: { category: cat } });
      updated++;
    }

    res.json({ message: `Migrated ${updated} services successfully.` });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Delete a service
router.delete("/:id", adminAuth, async (req, res) => {
  try {
    // Safety check to prevent 500 CastError on invalid ObjectIds
    if (!req.params.id.match(/^[0-9a-fA-F]{24}$/)) {
      return res.json({ message: "Fallback pseudo-service ignored" });
    }

    const service = await Service.findById(req.params.id);
    if (!service) return res.status(404).json({ message: "Service not found" });
    await moveToTrash("Service", service, service.name);
    await service.deleteOne();
    res.json({ message: "Service deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
