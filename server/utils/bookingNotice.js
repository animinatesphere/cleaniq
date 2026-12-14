// Customers must book at least 3 hours ahead, so a cleaner has time to get there (owner's rule,
// Dec 2026). Used by the website, the customer app and the AI receptionist when a booking is made.
const NOTICE_HOURS = 3;
const GRACE_MS = 10 * 60 * 1000; // the form may have sat open a few minutes

// The moment a UK date and time happens (handles summer time).
function londonTime(y, m, d, h, min) {
  const guess = Date.UTC(y, m, d, h, min);
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23" });
  const o = Object.fromEntries(f.formatToParts(new Date(guess)).map((x) => [x.type, Number(x.value)]));
  const shown = Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute);
  return new Date(guess - (shown - guess));
}

/** When the clean starts, from schedule.date + the start time ("10:00", "10:30 AM"), or null. */
function startOf(schedule) {
  if (!schedule?.date) return null;
  const raw = String(schedule.preferredTime || schedule.time || schedule.timeSlot || "");
  const t = raw.match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i);
  if (!t) return null;
  let h = Number(t[1]);
  const min = Number(t[2]);
  if (t[3]) h = (h % 12) + (/pm/i.test(t[3]) ? 12 : 0);
  const ds = String(schedule.date);
  const d = ds.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (d) return londonTime(Number(d[1]), Number(d[2]) - 1, Number(d[3]), h, min);
  const parsed = new Date(ds);
  if (isNaN(parsed)) return null;
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "numeric", day: "numeric" });
  const o = Object.fromEntries(f.formatToParts(parsed).map((x) => [x.type, Number(x.value)]));
  return londonTime(o.year, o.month - 1, o.day, h, min);
}

/** A plain message when the clean starts less than 3 hours from now, otherwise null. */
function tooSoon(schedule, now = new Date()) {
  const start = startOf(schedule);
  if (!start) return null;
  if (start.getTime() < now.getTime() + NOTICE_HOURS * 3600 * 1000 - GRACE_MS) {
    return `Please choose a start time at least ${NOTICE_HOURS} hours from now, so your cleaner has time to get to you.`;
  }
  return null;
}

module.exports = { NOTICE_HOURS, startOf, tooSoon };
