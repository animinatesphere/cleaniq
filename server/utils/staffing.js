// Staffing intelligence for the admin:
//  1. rankCleaners(job)  — every active cleaner scored for one job: does the job suit them
//     (area, services, working hours, pets — the same rules as the app's offers), are they free
//     at that time, how close they are, their rating, whether they've cleaned for this customer
//     before, how experienced they are, and how busy they already are that day.
//  2. forecast(days)     — for each upcoming day and borough: the work booked (including regular
//     cleans that will repeat but aren't booked yet) against the cleaners who cover that area and
//     work that day, so shortages show up before they affect bookings.
//  3. The forecast also splits demand into home (residential) and commercial hours per week, with
//     how many cleaners can do each, and plain-English suggestions.
const Booking = require("../models/Booking");
const Worker = require("../models/Worker");
const Subscription = require("../models/Subscription");
const geo = require("./geo");
const om = require("./offerMatching");
const { buildBookingDateTime } = require("./bookingDateTime");

const ACTIVE_STATUSES = ["Pending", "Confirmed", "Authorized", "Accepted", "Assigned", "Arrived", "In Progress"];
const DONE_STATUSES = ["Completed", "Completed - Unpaid"];
const HOURS_DEFAULT = 3;
const MAX_HOURS_PER_DAY = 8;

const londonDay = (d) => new Date(d).toLocaleDateString("en-CA", { timeZone: "Europe/London" }); // 2030-06-06
const weekdayOf = (d) => new Date(d).toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "long" }).toLowerCase();
const toMinutes = (hhmm) => {
  const m = String(hhmm || "").match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const jobHours = (b) => Number(b.workerDuration || b.details?.duration || 0) || HOURS_DEFAULT;
const startOf = (b) => (b.schedule?.date ? buildBookingDateTime(b.schedule.date, b.schedule.timeSlot, b.schedule.preferredTime) : null);
const timeKnown = (b) => Boolean(b.schedule?.preferredTime || /\d:\d/.test(b.schedule?.timeSlot || ""));

/** Home or commercial? Company-account jobs and office/commercial services are commercial. */
function kindOf(b) {
  if (b.meta?.jobId) return "commercial";
  return /office|commercial|workplace|construction|builder|retail|warehouse|school|gym|clinic/i.test(String(b.service || "")) ? "commercial" : "home";
}

/** Can this cleaner do commercial / home work? (empty service list = everything) */
function canDo(prefs, kind) {
  if (!prefs.services?.length) return true;
  return prefs.services.some((s) => (kind === "commercial" ? /office|commercial|construction/i : /^(?!.*(office|commercial)).*/i).test(String(s)));
}

// ── 1. Ranking ────────────────────────────────────────────────────────────────
async function rankCleaners(booking) {
  const workers = await Worker.find({ status: "Active" }).lean();
  const pc = om.jobPostcode(booking);
  const jobPoint = pc ? await geo.pointFor(pc) : null;
  const start = startOf(booking);
  const hours = jobHours(booking);
  const day = start ? londonDay(start) : null;

  // Everyone's other jobs that day (for clashes and workload) and history with this customer.
  const sameDay = day
    ? await Booking.find({
      _id: { $ne: booking._id },
      assignedWorker: { $in: workers.map((w) => w._id) },
      status: { $in: [...ACTIVE_STATUSES, ...DONE_STATUSES] },
      "schedule.date": { $gte: new Date(new Date(start).getTime() - 36 * 3600e3), $lte: new Date(new Date(start).getTime() + 36 * 3600e3) },
    }).select("assignedWorker schedule workerDuration details.duration bookingId").lean()
    : [];
  const email = String(booking.customer?.email || "").toLowerCase();
  const history = email
    ? await Booking.aggregate([
      { $match: { "customer.email": new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), status: { $in: DONE_STATUSES }, assignedWorker: { $ne: null } } },
      { $group: { _id: "$assignedWorker", n: { $sum: 1 } } },
    ])
    : [];
  const historyBy = Object.fromEntries(history.map((h) => [String(h._id), h.n]));
  const doneCounts = await Booking.aggregate([
    { $match: { assignedWorker: { $in: workers.map((w) => w._id) }, status: { $in: DONE_STATUSES } } },
    { $group: { _id: "$assignedWorker", n: { $sum: 1 } } },
  ]);
  const doneBy = Object.fromEntries(doneCounts.map((h) => [String(h._id), h.n]));

  const out = [];
  for (const w of workers) {
    const prefs = om.prefsOf(w);
    const home = await om.homeFor(prefs);
    const match = om.checkMatch(prefs, booking, { jobPoint, homePoint: home.point, homeAreas: home.areas });
    const theirDay = sameDay.filter((b) => String(b.assignedWorker) === String(w._id) && start && londonDay(startOf(b) || b.schedule.date) === day);
    const busyHours = theirDay.reduce((n, b) => n + jobHours(b), 0);
    // A clash: another of their jobs overlaps this one (when both times are known).
    const clash = start && timeKnown(booking)
      ? theirDay.find((b) => {
        const s = startOf(b);
        if (!s || !timeKnown(b)) return false;
        const a1 = new Date(start).getTime(), a2 = a1 + hours * 3600e3;
        const b1 = new Date(s).getTime(), b2 = b1 + jobHours(b) * 3600e3;
        return a1 < b2 + 30 * 60e3 && b1 < a2 + 30 * 60e3; // 30 min to travel between jobs
      })
      : null;

    const reasons = [];
    const warnings = [];
    let score = 50;
    if (match.area) reasons.push(`Covers ${match.area}`);
    if (match.distanceMiles != null) {
      score += Math.max(0, 20 - match.distanceMiles * 2);
      reasons.push(`${match.distanceMiles} mi away (~${match.travelMinutes} min)`);
    }
    const rating = Number(w.rating) || 0;
    if (rating) { score += (rating - 4) * 10; reasons.push(`Rated ${rating.toFixed(1)}★`); }
    const before = historyBy[String(w._id)] || 0;
    if (before) { score += Math.min(25, 12 + before * 4); reasons.push(`Cleaned for this customer ${before}×`); }
    const done = doneBy[String(w._id)] || 0;
    score += Math.min(10, done / 3);
    if (done) reasons.push(`${done} jobs completed`);
    if (busyHours) {
      score -= Math.min(20, busyHours * 3);
      warnings.push(`Already ${busyHours}h of work that day`);
    }
    if (busyHours + hours > MAX_HOURS_PER_DAY) warnings.push(`Would be over ${MAX_HOURS_PER_DAY}h that day`);
    if (clash) warnings.push(`Clashes with ${clash.bookingId}`);

    const notFit = {
      service: "Doesn't do this service",
      pets: "Doesn't take homes with pets",
      day: "Doesn't work that day",
      hours: "Outside their working hours",
      area: "Has blocked this postcode area",
      borough: "Job is outside their area",
      distance: "Too far from home",
    };
    out.push({
      _id: w._id,
      name: `${w.firstName || ""} ${w.lastName || ""}`.trim(),
      phone: w.phone || "",
      fits: match.ok && !clash,
      score: Math.round(match.ok && !clash ? score : 0),
      reasons,
      warnings,
      notFit: match.fails.map((f) => notFit[f] || f),
      distanceMiles: match.distanceMiles,
      rating,
      cleanedForCustomer: before,
      jobsThatDay: theirDay.length,
      hoursThatDay: busyHours,
    });
  }
  out.sort((a, b) => Number(b.fits) - Number(a.fits) || b.score - a.score || a.name.localeCompare(b.name));
  return out;
}

// ── 2 & 3. Forecast ───────────────────────────────────────────────────────────
const STEP_DAYS = { Weekly: 7, Fortnightly: 14, Monthly: null, Quarterly: null };
function nextVisits(sub, from, to) {
  const out = [];
  const startD = new Date(sub.startDate);
  let d = new Date(sub.lastVisitDate || sub.startDate);
  const step = (x) => {
    const n = new Date(x);
    if (STEP_DAYS[sub.frequency]) n.setUTCDate(n.getUTCDate() + STEP_DAYS[sub.frequency]);
    else n.setUTCMonth(n.getUTCMonth() + (sub.frequency === "Quarterly" ? 3 : 1));
    return n;
  };
  if (!sub.lastVisitDate && startD >= from) { if (startD <= to) out.push(startD); d = startD; }
  for (let i = 0; i < 60; i++) {
    d = step(d);
    if (d > to) break;
    if (d >= from) out.push(new Date(d));
  }
  return out;
}

async function forecast({ days = 28, from = new Date() } = {}) {
  const start = new Date(from);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + days * 864e5);

  // Demand: booked jobs + regular cleans that will repeat (not booked yet).
  const booked = await Booking.find({
    status: { $in: ACTIVE_STATUSES },
    isShift: { $ne: true },
    hiddenFromWorkers: { $ne: true },
    "schedule.date": { $gte: start, $lt: end },
  }).select("bookingId service status schedule details property workerDuration assignedWorker meta customer.email").lean();
  const subs = await Subscription.find({ status: "active" }).lean();
  const bookedKeys = new Set(booked.map((b) => `${String(b.customer?.email || "").toLowerCase()}|${londonDay(b.schedule.date)}`));
  const projected = [];
  for (const s of subs) {
    const t = s.template || {};
    for (const d of nextVisits(s, start, end)) {
      const key = `${String(s.customer?.email || "").toLowerCase()}|${londonDay(d)}`;
      if (bookedKeys.has(key)) continue; // already booked
      projected.push({
        projected: true, bookingId: s.subscriptionRef, service: s.service,
        schedule: { date: d, preferredTime: t.schedule?.preferredTime || t.preferredTime || "" },
        details: { postcode: t.details?.postcode || t.postcode || "", duration: t.details?.duration || t.duration },
        assignedWorker: s.regularWorker?.id || null,
      });
    }
  }
  const jobs = [...booked, ...projected];
  const points = await geo.lookup(jobs.map(om.jobPostcode).filter(Boolean));
  const areaOf = (b) => points[geo.normalise(om.jobPostcode(b))]?.areas?.[0] || "Unknown area";

  // Supply: each active cleaner's areas and working hours.
  const workers = await Worker.find({ status: "Active" }).lean();
  const supply = [];
  for (const w of workers) {
    const prefs = om.prefsOf(w);
    const home = await om.homeFor(prefs);
    supply.push({
      _id: String(w._id), name: `${w.firstName || ""} ${w.lastName || ""}`.trim(), prefs,
      areas: [...home.areas, ...(prefs.travel.addAreas || [])].map((a) => a.toLowerCase()),
      doesHome: canDo(prefs, "home"), doesCommercial: canDo(prefs, "commercial"),
    });
  }
  const hoursOn = (prefs, weekday) => {
    const wh = prefs.workingHours[weekday];
    if (!wh?.on) return 0;
    const from = toMinutes(wh.start) ?? 8 * 60;
    const to = toMinutes(wh.end) ?? 20 * 60;
    return Math.min(MAX_HOURS_PER_DAY, Math.max(0, (to - from) / 60));
  };

  // Per day and borough.
  const cells = {};
  for (const b of jobs) {
    const day = londonDay(b.schedule.date);
    const area = areaOf(b);
    const k = `${day}|${area}`;
    cells[k] = cells[k] || { day, area, jobs: 0, hours: 0, unassigned: 0, projected: 0, home: 0, commercial: 0, refs: [] };
    const c = cells[k];
    const h = jobHours(b);
    c.jobs += 1; c.hours += h;
    c[kindOf(b)] += h;
    if (!b.assignedWorker) c.unassigned += 1;
    if (b.projected) c.projected += 1;
    if (c.refs.length < 8) c.refs.push(b.bookingId);
  }
  const rows = Object.values(cells).map((c) => {
    const weekday = weekdayOf(`${c.day}T12:00:00Z`);
    const cover = supply.filter((s) => c.area === "Unknown area" || !s.areas.length || s.areas.includes(c.area.toLowerCase()));
    const working = cover.filter((s) => hoursOn(s.prefs, weekday) > 0);
    const capacity = working.reduce((n, s) => n + hoursOn(s.prefs, weekday), 0);
    const load = capacity ? c.hours / capacity : Infinity;
    const risk = !working.length || load > 0.85 || (c.unassigned && working.length < 1) ? "short" : load > 0.6 ? "tight" : "ok";
    return {
      ...c, weekday, hours: Math.round(c.hours * 10) / 10,
      cleanersCovering: cover.length, cleanersWorking: working.length, capacityHours: Math.round(capacity),
      load: Number.isFinite(load) ? Math.round(load * 100) : null, risk,
      cleanerNames: working.slice(0, 6).map((s) => s.name),
    };
  }).sort((a, b) => a.day.localeCompare(b.day) || a.area.localeCompare(b.area));

  // Weekly home vs commercial balance.
  const weeks = {};
  for (const r of rows) {
    const d = new Date(`${r.day}T12:00:00Z`);
    const monday = new Date(d);
    monday.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    const wk = monday.toISOString().slice(0, 10);
    weeks[wk] = weeks[wk] || { week: wk, home: 0, commercial: 0, jobs: 0, shortDays: 0 };
    weeks[wk].home += r.home; weeks[wk].commercial += r.commercial; weeks[wk].jobs += r.jobs;
    if (r.risk === "short") weeks[wk].shortDays += 1;
  }
  const weeklyCapacity = (kind) => supply.filter((s) => (kind === "home" ? s.doesHome : s.doesCommercial))
    .reduce((n, s) => n + Object.keys(s.prefs.workingHours).reduce((m, d) => m + hoursOn(s.prefs, d), 0), 0);
  const capHome = weeklyCapacity("home");
  const capCommercial = weeklyCapacity("commercial");
  const balance = Object.values(weeks).sort((a, b) => a.week.localeCompare(b.week)).map((w) => ({
    ...w, home: Math.round(w.home), commercial: Math.round(w.commercial),
    homeLoad: capHome ? Math.round((w.home / capHome) * 100) : null,
    commercialLoad: capCommercial ? Math.round((w.commercial / capCommercial) * 100) : null,
  }));

  // Plain-English suggestions.
  const suggestions = [];
  const short = rows.filter((r) => r.risk === "short");
  const byArea = {};
  for (const r of short) byArea[r.area] = (byArea[r.area] || 0) + 1;
  for (const [area, n] of Object.entries(byArea).sort((a, b) => b[1] - a[1]).slice(0, 3)) {
    const covering = supply.filter((s) => s.areas.includes(area.toLowerCase())).length;
    suggestions.push(`${area}: ${n} day${n === 1 ? "" : "s"} at risk in the next ${days} days. ${covering ? `Only ${covering} cleaner${covering === 1 ? " covers" : "s cover"} it` : "No cleaner covers it"} — recruit there, or ask nearby cleaners to add ${area} in Settings → Travel area.`);
  }
  const unassignedSoon = rows.filter((r) => r.unassigned && new Date(`${r.day}T23:59:59Z`) - Date.now() < 3 * 864e5).reduce((n, r) => n + r.unassigned, 0);
  if (unassignedSoon) suggestions.push(`${unassignedSoon} job${unassignedSoon === 1 ? " is" : "s are"} in the next 3 days with no cleaner yet — use Assign Jobs (Best matches) now.`);
  const peak = balance.reduce((m, w) => (w.commercialLoad > (m?.commercialLoad ?? -1) ? w : m), null);
  if (peak?.commercialLoad > 80) suggestions.push(`Commercial work in the week of ${peak.week} needs ${peak.commercial}h — ${peak.commercialLoad}% of the hours your commercial cleaners offer. Ask home cleaners who can do offices to add "Office cleaning" to their services, or spread commercial visits across the week.`);
  const homePeak = balance.reduce((m, w) => (w.homeLoad > (m?.homeLoad ?? -1) ? w : m), null);
  if (homePeak?.homeLoad > 80) suggestions.push(`Home cleaning in the week of ${homePeak.week} needs ${homePeak.home}h — ${homePeak.homeLoad}% of your cleaners' working hours. Avoid taking new commercial contracts that use the same cleaners that week, or recruit.`);
  if (!capCommercial && balance.some((w) => w.commercial)) suggestions.push("No active cleaner does commercial (office) cleaning, but commercial jobs are booked.");

  return {
    from: londonDay(start), days,
    summary: {
      jobs: jobs.length, projectedRegularVisits: projected.length,
      shortDays: short.length, tightDays: rows.filter((r) => r.risk === "tight").length,
      unassigned: rows.reduce((n, r) => n + r.unassigned, 0),
      activeCleaners: supply.length, weeklyHomeCapacity: Math.round(capHome), weeklyCommercialCapacity: Math.round(capCommercial),
    },
    rows, balance, suggestions,
  };
}

module.exports = { rankCleaners, forecast, kindOf, nextVisits };
