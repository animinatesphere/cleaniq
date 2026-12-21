import { useWindowDimensions } from "react-native";

// Colours and shared bits for the new design: white, Cleaniq Services green (same as the customer app). Light-mode values; the
// tc()/themed() helpers turn them into dark-mode colours when dark mode is on.
export const U = {
  green: "#0F6B4C",
  greenDark: "#0A4A35",
  mint: "#E3F3EA",
  ink: "#10201A",
  sub: "#5B6A63",
  faint: "#7A8781",
  line: "#DFE6E2",
  bg: "#FFFFFF",
  card: "#FFFFFF",
  amber: "#B7791F",
  red: "#E5484D",
  sky: "#FFD24A", // yellow highlight on green
  navy: "#0F6B4C",
  soft: "#F2F4F3", // grey card fill
  sun: "#FFD24A",
};

const pad = (n) => String(n).padStart(2, "0");
/** When a job starts, from its date and "HH:MM" time (UK time on the phone). */
export function jobStart(job) {
  const d = job?.schedule?.date ? new Date(job.schedule.date) : null;
  if (!d) return null;
  const t = String(job.schedule?.preferredTime || job.schedule?.timeSlot || "").match(/^(\d{1,2}):(\d{2})/);
  const day = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (t) day.setHours(Number(t[1]), Number(t[2]), 0, 0);
  else day.setHours(9, 0, 0, 0);
  return day;
}
export const hasTime = (job) => /^\d{1,2}:\d{2}/.test(String(job?.schedule?.preferredTime || job?.schedule?.timeSlot || ""));
export const timeOf = (job) => {
  const s = jobStart(job);
  return s && hasTime(job) ? `${pad(s.getHours())}:${pad(s.getMinutes())}` : (job?.schedule?.timeSlot || "Any time");
};
export const hoursOf = (job) => Number(job?.offer?.pay?.hours || job?.pay?.hours || job?.workerDuration || job?.details?.duration || 0) || null;
/** The cleaner's pay for a job (what the offer says, or rate × hours). */
export function payOf(job) {
  const p = job?.offer?.pay?.total ?? job?.pay?.total;
  if (p != null) return Number(p);
  const rate = Number(job?.workerRate || 0), h = hoursOf(job) || 0;
  return rate && h ? rate * h : null;
}
export const money = (n, dp = 0) => (n == null ? "" : `£${Number(n).toLocaleString("en-GB", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`);
export const sameDay = (a, b) => a && b && a.toDateString() === b.toDateString();
export const dayLabel = (d) => {
  if (!d) return "Date to be confirmed";
  const today = new Date();
  const tomorrow = new Date(); tomorrow.setDate(today.getDate() + 1);
  if (sameDay(d, today)) return "Today";
  if (sameDay(d, tomorrow)) return "Tomorrow";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
};
/** "in 45 min", "in 2 h", "now", "started 10 min ago". */
export function untilText(start) {
  if (!start) return "";
  const m = Math.round((start - Date.now()) / 60000);
  if (m > 120) return "";
  if (m > 59) return `in ${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim();
  if (m > 1) return `in ${m} min`;
  if (m >= -1) return "now";
  return `started ${-m} min ago`;
}
export const firstName = (job) => job?.customer?.firstName || "Customer";
export const addressOf = (job) => {
  const a = job?.details?.address || job?.property?.address || "";
  const pc = job?.details?.postcode || job?.property?.postcode || "";
  return a + (pc && !a.includes(pc) ? `, ${pc}` : "") || "Address to follow";
};
export const DONE = ["Completed", "completed", "Completed - Unpaid", "Cancelled"];

/** Phones get the full width; on tablets the content stays a comfortable width in the middle. */
export function useLayout() {
  const { width } = useWindowDimensions();
  return { width, small: width < 360, wide: width >= 700, gutter: width < 360 ? 14 : 20, frame: { width: "100%", maxWidth: 720, alignSelf: "center" } };
}
