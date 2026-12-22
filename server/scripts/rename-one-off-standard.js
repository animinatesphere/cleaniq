// Renames existing one-off standard bookings to "Standard One-off Cleaning" (new bookings are
// named this way automatically, see utils/oneOffName.js). Only the name changes: prices,
// payments and cleaners stay as they are. Uses MONGODB_URI from .env.
//
//   cd ~/cleaniq/server && node scripts/rename-one-off-standard.js           → shows what would change
//   cd ~/cleaniq/server && node scripts/rename-one-off-standard.js --apply   → changes them
require("dotenv").config();
const mongoose = require("mongoose");
const { serviceNameFor, ONE_OFF_STANDARD } = require("../utils/oneOffName");

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/cleaniq");
  const col = mongoose.connection.db.collection("bookings");
  const list = await col.find(
    { service: { $regex: /^standard (regular|house) clean(ing)?$/i }, isShift: { $ne: true } },
    { projection: { bookingId: 1, service: 1, "details.frequency": 1, "customer.firstName": 1, "schedule.date": 1 } },
  ).toArray();
  const todo = list.filter((b) => serviceNameFor(b.service, b.details?.frequency) === ONE_OFF_STANDARD);
  for (const b of todo) {
    console.log(`${b.bookingId || b._id}  ${b.customer?.firstName || ""}  ${b.schedule?.date ? new Date(b.schedule.date).toDateString() : ""}  "${b.service}" → "${ONE_OFF_STANDARD}"`);
  }
  if (process.argv.includes("--apply")) {
    const r = await col.updateMany({ _id: { $in: todo.map((b) => b._id) } }, { $set: { service: ONE_OFF_STANDARD } });
    console.log(`Done: ${r.modifiedCount} booking(s) renamed.`);
  } else {
    console.log(`${todo.length} booking(s) would be renamed. Nothing changed. Add --apply to rename them.`);
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
