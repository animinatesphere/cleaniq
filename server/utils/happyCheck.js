// "Is everything fine with your clean?" — 1 hour after a clean is finished (by the cleaner in the
// app or by admin), the customer gets an email and an app notification with two answers:
//   Yes, all good        → thank-you page with a Google review button
//   Something's not right → a short form → a complaint in admin → Complaints + an email to the team,
//                           and the review request isn't sent to them.
// Links carry a signed token, so only the person with the email can answer for that booking.
const crypto = require("crypto");

const REVIEW_URL = "https://g.page/r/cleaniqservices/review";
const API_BASE = () => (process.env.PUBLIC_API_URL || "https://api.cleaniqservices.com").replace(/\/$/, "");
const GREEN = "#0A5C43";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function token(bookingId) {
  return crypto.createHmac("sha256", process.env.JWT_SECRET || "cleaniq").update(`happy:${bookingId}`).digest("hex").slice(0, 32);
}
const validToken = (bookingId, t) => {
  const want = token(bookingId);
  return typeof t === "string" && t.length === want.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(want));
};
const link = (bookingId, answer) => `${API_BASE()}/api/happy-check/${bookingId}/${token(bookingId)}${answer ? `?a=${answer}` : ""}`;

/** Schedule the check 1 hour after the clean (once per booking). */
async function schedule(booking) {
  try {
    if (!booking?._id || !booking.customer?.email) return false;
    const ScheduledTask = require("../models/ScheduledTask");
    const id = String(booking._id);
    if (await ScheduledTask.exists({ type: "happy_check_1h", "payload.bookingId": id })) return false;
    const { scheduleTask } = require("./automationEngine");
    const task = await scheduleTask("happy_check_1h", new Date(Date.now() + 60 * 60 * 1000), {
      bookingId: id,
      bookingRef: booking.bookingId,
      email: booking.customer.email,
      firstName: booking.customer.firstName,
      service: booking.service,
    });
    return Boolean(task);
  } catch (err) {
    console.error("happy check schedule:", err.message);
    return false;
  }
}

function emailHtml({ firstName, service, bookingId, bookingRef }) {
  const btn = (href, text, bg, color) =>
    `<a href="${href}" style="display:block;background:${bg};color:${color};text-decoration:none;font-weight:800;font-size:16px;padding:16px 20px;border-radius:12px;text-align:center;margin:0 0 12px;">${text}</a>`;
  return `<div style="font-family:Arial,sans-serif;background:#f1f5f9;padding:32px 16px;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;">
    <div style="background:${GREEN};padding:28px 28px 24px;color:#fff;">
      <p style="margin:0;font-size:13px;letter-spacing:2px;text-transform:uppercase;opacity:.8;">Cleaniq Services</p>
      <p style="margin:10px 0 0;font-size:24px;font-weight:800;">Is everything fine with your clean?</p>
    </div>
    <div style="padding:28px;color:#334155;font-size:15px;line-height:1.6;">
      <p style="margin:0 0 16px;">Hi ${esc(firstName || "there")},</p>
      <p style="margin:0 0 24px;">Your ${esc(service || "clean")}${bookingRef ? ` (${esc(bookingRef)})` : ""} is finished. We'd love to know it's all as you wanted. One tap is enough:</p>
      ${btn(link(bookingId, "yes"), "Yes, all good", GREEN, "#fff")}
      ${btn(link(bookingId, "no"), "Something's not right", "#fff7ed", "#9a3412")}
      <p style="margin:16px 0 0;font-size:13px;color:#64748b;">If something isn't right, tell us and we'll put it right.</p>
    </div>
  </div>
</div>`;
}

/** The scheduled task: email + app notification (skipped if already answered or the booking changed). */
async function send(task) {
  const Booking = require("../models/Booking");
  const { bookingId } = task.payload || {};
  const booking = await Booking.findById(bookingId).lean();
  if (!booking || !booking.customer?.email) return;
  if (booking.meta?.happyCheck?.answer) return;
  if (!["Completed", "Completed - Unpaid"].includes(booking.status)) return;
  const { sendEmail } = require("./emailService");
  await sendEmail({
    to: booking.customer.email,
    subject: `Is everything fine with your ${booking.service || "clean"}?`,
    html: emailHtml({ firstName: booking.customer.firstName, service: booking.service, bookingId: String(booking._id), bookingRef: booking.bookingId }),
  });
  await require("./pushNotifications").pushToBookingCustomer(
    booking,
    "Is everything fine with your clean?",
    "Tap to tell us: all good, or something's not right.",
    { type: "happy_check", url: link(String(booking._id)) },
  ).catch(() => {});
}

// ── Pages the links open ────────────────────────────────────────────────────
function page(title, body) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} — Cleaniq Services</title>
<style>
  body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;background:#f1f5f9;color:#0f172a}
  .wrap{max-width:520px;margin:0 auto;padding:32px 16px}
  .card{background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 4px 24px rgba(15,23,42,.08)}
  .top{background:${GREEN};color:#fff;padding:28px}
  .top small{letter-spacing:2px;text-transform:uppercase;opacity:.8;font-size:12px;font-weight:700}
  .top h1{margin:10px 0 0;font-size:24px;line-height:1.25}
  .in{padding:28px;font-size:15px;line-height:1.6;color:#334155}
  .btn{display:block;width:100%;box-sizing:border-box;border:0;border-radius:12px;padding:16px;font-size:16px;font-weight:800;text-align:center;text-decoration:none;cursor:pointer;margin:0 0 12px}
  .go{background:${GREEN};color:#fff}.no{background:#fff7ed;color:#9a3412}
  label{display:block;font-weight:700;margin:16px 0 6px;color:#0f172a}
  select,textarea{width:100%;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:12px;padding:12px;font:inherit;background:#fff}
  textarea{min-height:120px;resize:vertical}
</style></head><body><div class="wrap"><div class="card">${body}</div></div></body></html>`;
}

const TYPES = [
  ["quality", "Something wasn't cleaned well"],
  ["damage", "Something was damaged or broken"],
  ["punctuality", "The cleaner was late or left early"],
  ["communication", "Communication"],
  ["other", "Something else"],
];

function askPage(id, t, booking) {
  return page("How was your clean?", `<div class="top"><small>Cleaniq Services</small><h1>Is everything fine with your ${esc(booking.service || "clean")}?</h1></div>
  <div class="in"><a class="btn go" href="/api/happy-check/${id}/${t}?a=yes">Yes, all good</a><a class="btn no" href="/api/happy-check/${id}/${t}?a=no">Something's not right</a></div>`);
}

function formPage(id, t, booking) {
  return page("Tell us what happened", `<div class="top"><small>Cleaniq Services</small><h1>Sorry about that. What wasn't right?</h1></div>
  <form class="in" method="POST" action="/api/happy-check/${id}/${t}">
    <p style="margin:0">Tell us and we'll put it right. Someone from the team will get back to you.</p>
    <label for="type">What kind of problem?</label>
    <select id="type" name="type">${TYPES.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join("")}</select>
    <label for="what">What happened?</label>
    <textarea id="what" name="what" maxlength="2000" required placeholder="E.g. the bathroom mirror still has marks"></textarea>
    <p style="margin:16px 0 0"><button class="btn no" type="submit">Send to Cleaniq</button></p>
  </form>`);
}

const thanksYes = () => page("Thank you", `<div class="top"><small>Cleaniq Services</small><h1>Thank you! We're glad it's all good.</h1></div>
  <div class="in"><p style="margin:0 0 20px">Would you leave us a quick Google review? It really helps a small local business.</p>
  <a class="btn go" href="${REVIEW_URL}">Leave a Google review</a></div>`);

const thanksNo = () => page("Thank you for telling us", `<div class="top"><small>Cleaniq Services</small><h1>Thank you for telling us.</h1></div>
  <div class="in"><p style="margin:0">We've passed this to the team and someone will be in touch soon to put it right.</p></div>`);

const notFound = () => page("Link not valid", `<div class="top"><small>Cleaniq Services</small><h1>This link isn't valid any more.</h1></div>
  <div class="in"><p style="margin:0">Please email <a href="mailto:info@cleaniqservices.com">info@cleaniqservices.com</a> and we'll help.</p></div>`);

/** Records "all good" (yes) or a problem (no + details → complaint + email to the team). */
async function answer(booking, value, details = {}) {
  const Booking = require("../models/Booking");
  const at = new Date();
  if (value === "yes") {
    if (booking.meta?.happyCheck?.answer === "no") return; // a reported problem isn't undone by a later tap
    await Booking.updateOne({ _id: booking._id }, { $set: { "meta.happyCheck": { answer: "yes", at } } });
    return;
  }
  const type = TYPES.some(([v]) => v === details.type) ? details.type : "other";
  const what = String(details.what || "").trim().slice(0, 2000) || "(no details given)";
  const Complaint = require("../models/Complaint");
  const c = await Complaint.create({
    bookingId: String(booking._id),
    bookingRef: booking.bookingId,
    customerName: `${booking.customer?.firstName || ""} ${booking.customer?.lastName || ""}`.trim(),
    customerEmail: booking.customer?.email,
    customerPhone: booking.customer?.phone,
    service: booking.service,
    type,
    description: what,
    severity: type === "damage" ? "high" : "medium",
  });
  await Booking.updateOne({ _id: booking._id }, { $set: { "meta.happyCheck": { answer: "no", at, complaintId: String(c._id) } } });
  // Stop the "leave a review" request for this booking.
  await require("../models/ScheduledTask").updateMany(
    { status: "pending", type: "review_request_2h", "payload.bookingId": String(booking._id) },
    { $set: { status: "cancelled", error: "Customer said something wasn't right", executedAt: at } },
  ).catch(() => {});
  const { sendEmail } = require("./emailService");
  await sendEmail({
    to: process.env.EMAIL_USER || "admin@cleaniqservices.com",
    subject: `⚠️ Customer not happy: ${booking.bookingId || ""} ${booking.service || ""}`.trim(),
    html: `<p><strong>${esc(c.customerName || c.customerEmail)}</strong> said something wasn't right with their clean.</p>
<p><strong>Booking:</strong> ${esc(booking.bookingId)} · ${esc(booking.service)}<br><strong>Cleaner:</strong> ${esc(booking.assignedWorkerName || "—")}<br><strong>Phone:</strong> ${esc(c.customerPhone || "—")} · <strong>Email:</strong> ${esc(c.customerEmail)}</p>
<p><strong>Problem:</strong> ${esc(TYPES.find(([v]) => v === type)[1])}</p>
<blockquote style="border-left:4px solid #f97316;margin:0;padding:8px 14px;background:#fff7ed">${esc(what).replace(/\n/g, "<br>")}</blockquote>
<p>It's in admin → Complaints. Please get in touch with them soon.</p>`,
  }).catch(() => {});
}

module.exports = { schedule, send, answer, token, validToken, link, askPage, formPage, thanksYes, thanksNo, notFound, emailHtml };
