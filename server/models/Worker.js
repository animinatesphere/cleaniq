const mongoose = require("mongoose");

const workerSchema = new mongoose.Schema({
  workerId: { type: String, required: true, unique: true },
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String, required: true },
  region: { type: String, required: true, enum: ["UK", "NG"] },
  role: { type: String, default: "Cleaner" }, // Job position, e.g. Cleaner, Team Leader, Supervisor
  address: { type: String, default: "" },
  postcode: { type: String, default: "" },
  // Availability
  availability: {
    type: mongoose.Schema.Types.Mixed,
    default: {
      monday: { available: true, slots: ["09:00 - 13:00", "13:00 - 17:00"] },
      tuesday: { available: true, slots: ["09:00 - 13:00", "13:00 - 17:00"] },
      wednesday: { available: true, slots: ["09:00 - 13:00", "13:00 - 17:00"] },
      thursday: { available: true, slots: ["09:00 - 13:00", "13:00 - 17:00"] },
      friday: { available: true, slots: ["09:00 - 13:00", "13:00 - 17:00"] },
      saturday: { available: false, slots: [] },
      sunday: { available: false, slots: [] },
    },
  },

  // DBS certificate uploaded by admin (admin → Workers → a cleaner → Documents). Shown in the
  // cleaner's "My documents" in the app instead of the one sent with their application.
  dbsCheckPath: { type: String, default: "" },
  dbsUploadedAt: { type: Date },
  dbsUploadedBy: { type: String, default: "" }, // "admin" or "cleaner" (from the upload link)
  // Private upload link admin sends to a cleaner without a DBS (only a scrambled copy is kept).
  dbsRequestTokenHash: { type: String, default: "", select: false },
  dbsRequestExpires: { type: Date },
  dbsRequestedAt: { type: Date },

  // Bank Details
  bankDetails: {
    bankName: { type: String, default: "" },
    accountName: { type: String, default: "" },
    accountNumber: { type: String, default: "" },
    sortCode: { type: String, default: "" },
  },

  // Stripe Connect: the cleaner's own Stripe account (linked in the app → Earnings). Finished jobs
  // are sent there automatically 8 days after the job (utils/workerPayouts.js).
  stripeAccountId: { type: String, default: "" },
  stripePayoutsEnabled: { type: Boolean, default: false },
  // Personal pay (£/hr) set by admin on the Staff page, e.g. a younger cleaner on a lower rate.
  // When set, every job they take pays this instead of the service rate (no top-rated bonus).
  payRate: { type: Number, default: null },
  // How often they're paid: "weekly" (on the weekday they joined) or "monthly" (last day of the month).
  payoutSchedule: { type: String, enum: ["weekly", "monthly"], default: "weekly" },
  // Jobs they gave back less than 1 hour before the start: each counts as a 1-star rating.
  lateDrops: { type: [{ _id: false, bookingId: String, at: Date, startsAt: Date }], default: [] },
  offerAcceptedAt: Date, // accepted their job offer from the welcome email
  // Admin → Staff → "Log in as this cleaner": a one-time code (10 minutes) the admin types in the
  // app's password box. Only its hash is stored. Every use is recorded in adminLogins.
  adminLoginCodeHash: { type: String, select: false },
  adminLoginCodeExpires: { type: Date, select: false },
  adminLoginCodeBy: { type: String, select: false },
  adminLogins: { type: [{ _id: false, adminId: String, adminName: String, at: Date }], default: [] },
  stripeDetailsSubmitted: { type: Boolean, default: false },
  stripeLinkedAt: { type: Date },

  // Wallet & Payments
  wallet: {
    totalEarned: { type: Number, default: 0 },
    balance: { type: Number, default: 0 },
    onHold: { type: Number, default: 0 },
    withdrawn: { type: Number, default: 0 },
    lastUpdated: { type: Date, default: Date.now },
  },

  status: {
    type: String,
    default: "Pending",
    enum: ["Active", "Pending", "Suspended"],
  },
  profileCompleted: { type: Boolean, default: false }, // must fill in address/bank details before using the app
  // App password. Only a scrambled copy (hash) is kept; nobody can read it back. A plain
  // tempPassword given when the account is made or the password is changed is scrambled on save.
  tempPassword: { type: String, select: false },
  passwordHash: { type: String, select: false },
  appAccessGranted: { type: Boolean, default: false },
  rating: { type: Number, default: 5.0 },
  jobsCompleted: { type: Number, default: 0 },
  location: {
    lat: Number,
    lng: Number,
    lastUpdated: Date,
    accuracy: { type: Number, default: null }, // metres, as the phone reports it
    precise: { type: Boolean, default: null },  // false = "Precise Location" is off on the phone
    sharing: { type: Boolean, default: false }, // true while the worker has location sharing switched on for an active job
    activeBookingId: { type: String, default: null }, // which job this location is being shared for
  },
  // What the cleaner's phone last told us (sent by the app each time it's opened, from 1.5.0):
  // app version, phone type, and whether location is allowed. Old apps never send it.
  appInfo: {
    version: { type: String, default: "" },
    updateId: { type: String, default: "" },
    platform: { type: String, default: "" },
    location: { type: String, default: "" },   // "on" | "off" | "not asked"
    precise: { type: Boolean, default: null }, // false = Precise Location is off
    reportedAt: { type: Date, default: null },
  },
  expoPushToken: { type: String, default: "" },
  // Every phone this person is logged in on (see utils/pushTokens.js).
  pushTokens: {
    type: [{ token: String, platform: { type: String, default: "" }, updatedAt: Date, _id: false }],
    default: [],
  },
  // Offer settings chosen in the app (services, working hours, travel area, pets, intro message).
  // See utils/offerMatching.js for the shape and defaults.
  preferences: { type: mongoose.Schema.Types.Mixed, default: undefined },
  lastLoginAt: { type: Date, default: null },   // last time they signed in to the worker app
  lastActiveAt: { type: Date, default: null },  // last time the app was used (logins last 30 days)
  loginCount: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
  meta: mongoose.Schema.Types.Mixed,
});

workerSchema.index({ "pushTokens.token": 1 });
const bcrypt = require("bcryptjs");
workerSchema.pre("save", async function () {
  if (!this.isModified("tempPassword") || !this.tempPassword) return;
  this.$locals.plainPassword = this.tempPassword; // still on this copy, for the welcome email
  this.passwordHash = await bcrypt.hash(this.tempPassword, 10);
  this.tempPassword = undefined;
});
workerSchema.post("save", function (doc) {
  if (doc.$locals.plainPassword) doc.tempPassword = doc.$locals.plainPassword;
});
workerSchema.methods.checkPassword = async function (password) {
  if (!password) return false;
  if (this.passwordHash) return bcrypt.compare(String(password), this.passwordHash);
  return !!this.tempPassword && this.tempPassword === password; // an old, not yet scrambled one
};
workerSchema.set("toJSON", { transform: (doc, ret) => { delete ret.passwordHash; return ret; } });

module.exports = mongoose.model("Worker", workerSchema);
