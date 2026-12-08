// Public pages behind the "Is everything fine with your clean?" email / app notification.
// GET  /api/happy-check/:id/:token          → the two buttons
// GET  /api/happy-check/:id/:token?a=yes    → saved, thank-you + Google review button
// GET  /api/happy-check/:id/:token?a=no     → short form
// POST /api/happy-check/:id/:token          → complaint + email to the team
const express = require("express");
const router = express.Router();
const Booking = require("../models/Booking");
const hc = require("../utils/happyCheck");

async function load(req, res) {
  const { id, token } = req.params;
  if (!/^[a-f0-9]{24}$/i.test(id) || !hc.validToken(id, token)) {
    res.status(404).type("html").send(hc.notFound());
    return null;
  }
  const booking = await Booking.findById(id).lean();
  if (!booking) {
    res.status(404).type("html").send(hc.notFound());
    return null;
  }
  return booking;
}

router.get("/:id/:token", async (req, res) => {
  try {
    const booking = await load(req, res);
    if (!booking) return;
    res.set("Cache-Control", "no-store");
    if (req.query.a === "yes") {
      await hc.answer(booking, "yes");
      return res.type("html").send(hc.thanksYes());
    }
    if (req.query.a === "no") return res.type("html").send(hc.formPage(req.params.id, req.params.token, booking));
    res.type("html").send(hc.askPage(req.params.id, req.params.token, booking));
  } catch (err) {
    console.error("happy check:", err.message);
    res.status(500).type("html").send(hc.notFound());
  }
});

router.post("/:id/:token", express.urlencoded({ extended: false, limit: "20kb" }), async (req, res) => {
  try {
    const booking = await load(req, res);
    if (!booking) return;
    if (booking.meta?.happyCheck?.answer === "no") return res.type("html").send(hc.thanksNo()); // already reported
    await hc.answer(booking, "no", { type: req.body?.type, what: req.body?.what });
    res.type("html").send(hc.thanksNo());
  } catch (err) {
    console.error("happy check:", err.message);
    res.status(500).type("html").send(hc.notFound());
  }
});

module.exports = router;
