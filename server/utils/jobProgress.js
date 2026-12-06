// Keeps the customer told at every step the cleaner takes: on my way, nearly there (from the
// shared location), started, and dropped. Phone notification + email. Accepted, arrived and
// finished are sent where those steps happen (routes/workers.js).
const geo = require("./geo");

const SITE = () => (process.env.FRONTEND_URL || "https://www.cleaniqservices.com").replace(/\/+$/, "");
const NEARLY_THERE_MILES = 0.5;
const jobPostcode = (b) => geo.findPostcode(`${b.details?.postcode || ""} ${b.details?.address || ""} ${b.property?.postcode || ""}`);
const first = (b) => String(b.assignedWorkerName || "").split(" ")[0] || "Your cleaner";

async function pushCustomer(booking, title, body, type = "status") {
  try {
    const Customer = require("../models/Customer");
    const { tokensOf, sendCustomerPush } = require("./pushNotifications");
    const customer = await Customer.findOne({ email: String(booking.customer?.email || "").toLowerCase() });
    if (tokensOf(customer).length) {
      await sendCustomerPush(tokensOf(customer), { title, body, data: { type, bookingId: booking.bookingId, bookingMongoId: String(booking._id) } });
    }
  } catch (e) { console.error("Customer push error:", e.message); }
}

function emailCustomer(booking, { subject, heading, text, badge }) {
  if (!booking.customer?.email) return;
  const { sendEmail } = require("./emailService");
  const t = require("./cleaniqEmailTemplates");
  sendEmail({
    to: booking.customer.email,
    subject: `${subject} – ${booking.bookingId}`,
    html: t.customerJobUpdate({ name: booking.customer.firstName, heading, text, badge, booking, link: `${SITE()}/dashboard` }),
  }).catch(() => {});
}

/** Where the job is (cached on the booking after the first look-up). */
async function jobPoint(booking) {
  if (booking.meta?.point?.lat) return booking.meta.point;
  const pc = jobPostcode(booking);
  const point = pc ? await geo.pointFor(pc).catch(() => null) : null;
  if (point?.lat) {
    const Booking = require("../models/Booking");
    await Booking.updateOne({ _id: booking._id }, { $set: { "meta.point": { lat: point.lat, lng: point.lng } } });
  }
  return point?.lat ? { lat: point.lat, lng: point.lng } : null;
}

/** Distance and a rough arrival time from the cleaner to the job. */
async function etaFor(booking, from, mode = "car") {
  const to = await jobPoint(booking);
  const miles = geo.milesBetween(from, to);
  if (miles == null) return null;
  return { miles, minutes: miles <= 0.2 ? 1 : geo.travelMinutes(miles, mode) };
}

/** The cleaner tapped "On my way". Tells the customer once per booking. */
async function onTheWay(booking, { lat, lng, mode } = {}) {
  if (booking.jobOnTheWayTime) return { already: true, booking };
  booking.jobOnTheWayTime = new Date();
  if (booking.status === "Confirmed" || booking.status === "Accepted") booking.status = "Assigned";
  await booking.save();
  const eta = typeof lat === "number" && typeof lng === "number" ? await etaFor(booking, { lat, lng }, mode) : null;
  const when = eta ? ` and should be with you in about ${eta.minutes} min` : "";
  await pushCustomer(booking, `${first(booking)} is on the way`, `${first(booking)} is on the way to you${when}. Open the app to follow them on the map.`);
  emailCustomer(booking, {
    subject: `${first(booking)} is on the way`,
    heading: `${first(booking)} is on the way`,
    badge: "On the way",
    text: `${first(booking)} has set off for your ${booking.service || "clean"}${when}. You can follow them live in the Cleaniq app.`,
  });
  return { booking, eta };
}

/** Called with each shared location: "nearly there" once, when they're close. */
async function checkNearlyThere(booking, point) {
  if (!booking.jobOnTheWayTime || booking.jobArrivedTime || booking.meta?.nearlyThereAt) return;
  const eta = await etaFor(booking, point);
  if (!eta || eta.miles > NEARLY_THERE_MILES) return;
  const Booking = require("../models/Booking");
  const claimed = await Booking.updateOne({ _id: booking._id, "meta.nearlyThereAt": { $exists: false } }, { $set: { "meta.nearlyThereAt": new Date() } });
  if (!claimed.modifiedCount) return;
  await pushCustomer(booking, `${first(booking)} is nearly there`, `${first(booking)} is a few minutes away. Please get ready to let them in.`);
}

function startedEmail(booking) {
  emailCustomer(booking, {
    subject: "Your clean has started",
    heading: "Your clean has started",
    badge: "In progress",
    text: `${first(booking)} has started your ${booking.service || "clean"}${booking.details?.duration ? ` (booked for ${booking.details.duration} hours)` : ""}. We'll let you know when it's done.`,
  });
}

/** The cleaner can't make it any more: tell the customer we're finding someone else. */
async function cleanerDropped(booking, previousName) {
  const who = String(previousName || "").split(" ")[0] || "Your cleaner";
  await pushCustomer(booking, "We're finding you a new cleaner", `${who} can no longer make your ${booking.service || "clean"}. We're finding you another cleaner and will let you know.`);
  emailCustomer(booking, {
    subject: "We're finding you a new cleaner",
    heading: "We're finding you a new cleaner",
    badge: "Update",
    text: `${who} can no longer make your ${booking.service || "clean"}. Your booking is still on, and we're finding you another cleaner now. We'll tell you as soon as someone accepts.`,
  });
}

module.exports = { onTheWay, checkNearlyThere, etaFor, startedEmail, cleanerDropped, jobPoint, NEARLY_THERE_MILES };
