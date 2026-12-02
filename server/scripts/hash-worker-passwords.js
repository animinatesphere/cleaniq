// One-off: scramble every cleaner app password still stored as readable text. Safe to run again.
// Run on the server:  cd ~/cleaniq/server && node scripts/hash-worker-passwords.js
require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/cleaniq");
  const Worker = require("../models/Worker");
  const left = await Worker.find({ tempPassword: { $exists: true, $nin: [null, ""] } }).select("+tempPassword +passwordHash").lean();
  let done = 0;
  for (const w of left) {
    const set = w.passwordHash ? {} : { passwordHash: await bcrypt.hash(w.tempPassword, 10) };
    await Worker.updateOne({ _id: w._id }, { $set: set, $unset: { tempPassword: 1 } });
    done++;
  }
  console.log(`Scrambled ${done} cleaner password${done === 1 ? "" : "s"}. None are stored as text now.`);
  await mongoose.disconnect();
})().catch((e) => { console.error("Failed:", e.message); process.exit(1); });
