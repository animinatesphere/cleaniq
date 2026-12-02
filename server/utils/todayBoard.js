// Admin → Bookings → Today: every job today with the step it's at, the ones that need attention
// (cleaner late or not on the way yet), and paid jobs in the next 48 hours with no cleaner.
const Booking = require("../models/Booking");
const { buildBookingDateTime } = require("./bookingDateTime");

const MIN = 60000;
const NOT_ON_WAY_MIN = 30; // warn if no "On my way" this close to the start
const LATE_MIN = 10;       // warn if not arrived this long after the start
const READY = ["Confirmed", "Authorized", "Accepted"]; // paid / ready, waiting for a cleaner
const SKIP = ["Cancelled", "Pending", "Awaiting Payment", "Blackout"];

const ukDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(d);
const hasTime = (b) => /^\d{1,2}:\d{2}/.test(String(b.schedule?.preferredTime || "")) || /^\d{1,2}:\d{2}/.test(String(b.schedule?.timeSlot || "")) || ["Morning", "Afternoon", "Evening"].includes(b.schedule?.timeSlot);

function stepOf(b) {
  if (/^Completed/.test(b.status) || b.jobEndTime) return "Done";
  if (b.status === "In Progress" || b.jobStartTime) return "Cleaning";
  if (b.status === "Arrived" || b.jobArrivedTime) return "Arrived";
  if (!b.assignedWorker) return "No cleaner";
  if (b.jobOnTheWayTime) return "On the way";
  return "Assigned";
}

function problemOf(b, start, now, timed) {
  const step = stepOf(b);
  if (!timed || ["Done", "Cleaning", "Arrived"].includes(step)) return step === "No cleaner" ? "No cleaner" : null;
  const toStart = (start - now) / MIN;
  if (step === "No cleaner") return "No cleaner";
  if (toStart < -LATE_MIN) return `Late: not arrived (${Math.round(-toStart)} min after the start)`;
  if (step === "Assigned" && toStart <= NOT_ON_WAY_MIN) return toStart > 0 ? `Not on the way yet (starts in ${Math.round(toStart)} min)` : "Not on the way yet";
  return null;
}

const row = (b, now) => {
  const start = buildBookingDateTime(b.schedule?.date, b.schedule?.timeSlot, b.schedule?.preferredTime);
  const timed = hasTime(b);
  return {
    _id: b._id, bookingId: b.bookingId, service: b.service, status: b.status,
    start: timed ? start : null, day: ukDay(new Date(b.schedule?.date)),
    time: timed ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit" }).format(start) : (b.schedule?.timeSlot || "Any time"),
    hours: Number(b.details?.duration || b.workerDuration || 0) || null,
    customer: { name: `${b.customer?.firstName || ""} ${b.customer?.lastName || ""}`.trim(), phone: b.customer?.phone || "" },
    address: [b.details?.address, b.details?.postcode].filter(Boolean).join(", "),
    cleaner: b.assignedWorker ? { id: b.assignedWorker, name: b.assignedWorkerName || "" } : null,
    regular: !!b.meta?.subscriptionId,
    step: stepOf(b), problem: problemOf(b, start, now, timed),
    times: { onTheWay: b.jobOnTheWayTime, arrived: b.jobArrivedTime, started: b.jobStartTime, finished: b.jobEndTime },
  };
};

async function boardFor(now = new Date()) {
  const today = ukDay(now);
  // schedule.date is stored as midnight UTC of the UK day; look a day either side to be safe.
  const from = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000);
  const to = new Date(Date.parse(`${today}T00:00:00Z`) + 3 * 86400000);
  const found = await Booking.find({ "schedule.date": { $gte: from, $lt: to }, isShift: { $ne: true }, status: { $nin: SKIP } })
    .select("bookingId service status schedule details.address details.postcode details.duration workerDuration customer assignedWorker assignedWorkerName jobOnTheWayTime jobArrivedTime jobStartTime jobEndTime meta.subscriptionId")
    .lean();
  const rows = found.map((b) => row(b, now));
  const todays = rows.filter((r) => r.day === today).sort((a, b) => (a.start ? +new Date(a.start) : 9e15) - (b.start ? +new Date(b.start) : 9e15));
  const until = now.getTime() + 48 * 3600000;
  const needsCleaner = rows
    .filter((r) => !r.cleaner && READY.includes(r.status) && r.day >= today && (r.start ? +new Date(r.start) <= until : r.day <= ukDay(new Date(until))))
    .sort((a, b) => (a.start ? +new Date(a.start) : 9e15) - (b.start ? +new Date(b.start) : 9e15));
  return {
    today,
    jobs: todays,
    problems: todays.filter((r) => r.problem && r.problem !== "No cleaner"),
    needsCleaner,
    counts: { jobs: todays.length, done: todays.filter((r) => r.step === "Done").length, active: todays.filter((r) => ["On the way", "Arrived", "Cleaning"].includes(r.step)).length },
  };
}

module.exports = { boardFor, NOT_ON_WAY_MIN, LATE_MIN };
