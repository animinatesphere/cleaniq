// Admin staffing tools: best cleaner for a job, and the staffing forecast (shortages and
// home vs commercial balance). See utils/staffing.js.
const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const adminAuth = require("../middleware/adminAuth");
const Booking = require("../models/Booking");
const { rankCleaners, forecast } = require("../utils/staffing");

router.use(adminAuth);

// GET /api/staffing/rank/:bookingId — every active cleaner ranked for this job.
router.get("/rank/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const booking = mongoose.isValidObjectId(id) ? await Booking.findById(id).lean() : await Booking.findOne({ bookingId: id }).lean();
    if (!booking) return res.status(404).json({ message: "Job not found" });
    res.json({ bookingId: booking.bookingId, cleaners: await rankCleaners(booking) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/staffing/forecast?days=28
router.get("/forecast", async (req, res) => {
  try {
    const days = Math.max(7, Math.min(56, Number(req.query.days) || 28));
    res.json(await forecast({ days }));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
