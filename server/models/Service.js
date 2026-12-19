const mongoose = require("mongoose");

const serviceSchema = new mongoose.Schema({
  name: { type: String, required: true },
  region: { type: String, enum: ["UK", "NG"], required: true },
  rate: { type: Number, required: true },
  // Optional hourly prices for regular cleans (admin → Services). Empty = use the normal rate.
  weeklyRate: { type: Number, default: null },
  fortnightlyRate: { type: Number, default: null },
  monthlyRate: { type: Number, default: null },
  quarterlyRate: { type: Number, default: null }, // every 3 months
  type: { type: String, enum: ["hourly", "flat"], required: true },
  category: {
    type: String,
    enum: ["Base", "Rooms", "Extras"],
    default: "Extras",
  },
  description: String,
  // Admin → Services → "Show to customers" switched off: hidden from the website and the customer
  // app (requests with ?shown=1). Admin screens and existing bookings still see it.
  hidden: { type: Boolean, default: false },
  // Set-up fee for a new regular clean of THIS service (admin → Services). null = use the main
  // set-up fee (admin → Regular Cleans); 0 = no set-up fee for this service.
  setupFee: { type: Number, default: null },
  setupFeePer: { type: String, enum: ["hour", "clean"], default: "hour" }, // £ per hour of the first clean, or a flat amount
  // Extras only (admin → Services), e.g. Oven Cleaning: how dirty it is. The customer must pick one;
  // its price replaces the normal price and its minutes are added to the recommended hours.
  levels: {
    type: [{ _id: false, name: { type: String, maxlength: 40 }, price: Number, minutes: { type: Number, default: 0 } }],
    default: [],
  },
  bullets: { type: [String], default: [] },
  // "What's included" (cleaning specification) shown to customers when they choose the service:
  // [{ title: "Kitchen & bathroom", text: "Clean sink, stove top…" }]. Edited in admin → Services.
  spec: {
    type: [{ _id: false, title: { type: String, maxlength: 60 }, text: { type: String, maxlength: 400 } }],
    default: [],
  },
  // Worker payment rate - amount paid to worker per hour (hourly services)
  workerHourlyRate: {
    type: Number,
    default: 0,
    description: "Amount paid to worker per hour for hourly services",
  },
  // Regular cleans: hourly pay from the second visit on (admin → Staff Pay). Empty = same as workerHourlyRate.
  workerFollowingRate: { type: Number, default: null },
  // Worker payment rate - fixed amount paid to worker per service completion (flat services)
  workerPaymentRate: {
    type: Number,
    default: 0,
    description:
      "Fixed amount paid to worker per service completion for flat-rate services",
  },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("Service", serviceSchema);
