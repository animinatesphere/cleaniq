// GET /api/today-board — admin: today's jobs, problems and jobs that still need a cleaner.
const express = require("express");
const router = express.Router();
router.use(require("../middleware/adminAuth"));
router.get("/", async (req, res) => {
  try {
    res.json(await require("../utils/todayBoard").boardFor());
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});
module.exports = router;
