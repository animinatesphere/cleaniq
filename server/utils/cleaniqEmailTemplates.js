/* ==========================================================================
   CLEANIQ EMAIL TEMPLATES: email-client-safe redesign

   HOW TO USE (2 steps)
   1. Save this file next to your existing templates file, keeping the name
      cleaniqEmailTemplates.js.
   2. In your existing templates file, add ONE line right after the closing
      `};` of `const templates = { ... }` and BEFORE `module.exports`:

          Object.assign(templates, require("./cleaniqEmailTemplates"));

   Every template in this file replaces the old one with the same name.
   Nothing else needs to change. Your old versions can stay in the file
   (they're simply overridden) and you can delete them whenever you like.
   ========================================================================== */

/* ============================== SHARED HELPERS ============================== */

const BRAND = { green: "#0A5C43", dark: "#0F172A", mint: "#6EE7B7" };
const FONT = "Arial,Helvetica,sans-serif";
const LOGO = "https://cleaniqservices.com/preview.jpg";
const LOGO_WIDE = "https://cleaniqservices.com/lOGO.png"; // used by customInvoice
const BANK = {
  bank: "HSBC Bank",
  name: "Cleaniq Services Limited",
  sort: "40-11-56",
  acc: "81106546",
};

// Escape user-supplied text before it goes into HTML
const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Escapes everything, then lets simple formatting through (<strong>, <b>, <em>, <br>), so a
// message like "Staff member <strong>Kelvin</strong> accepted" shows bold instead of the tags.
const boldAllowed = (v) => esc(v).replace(/&lt;(\/?)(strong|b|em|br)\s*\/?&gt;/gi, "<$1$2>");
const nl2br = (s) => esc(s).replace(/\r?\n/g, "<br />");
const raw = (html) => ({ __raw: html }); // mark a value as already-safe HTML
const val = (v) => (v && typeof v === "object" && "__raw" in v ? v.__raw : esc(v));

const fmtDate = (d) => {
  const dt = new Date(d);
  return isNaN(dt)
    ? ""
    : dt.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
};
// "08:30" → "8:30am", "14:00" → "2pm"; anything else (e.g. "Morning (8am-12pm)") is kept as it is.
const ampm = (t) => {
  const m = String(t || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return String(t || "").trim();
  const h = Number(m[1]);
  return `${h % 12 || 12}${m[2] !== "00" ? `:${m[2]}` : ""}${h < 12 ? "am" : "pm"}`;
};
// One readable time: the arrival time when there is one ("8:30am"), not "08:30 (08:30)".
const timeLabel = (s = {}) => {
  const slot = s.timeSlot && s.timeSlot !== "Flexible" ? ampm(s.timeSlot) : "";
  const exact = s.preferredTime ? ampm(s.preferredTime) : "";
  if (!exact) return slot || (s.timeSlot === "Flexible" ? "Flexible" : "");
  if (!slot || slot === exact) return exact;
  return `${slot}, arriving ${exact}`;
};
const fullAddress = (d = {}) => {
  const a = d.address || "";
  const pc = d.postcode || "";
  if (!pc) return a;
  if (!a) return pc;
  return a.toLowerCase().includes(pc.toLowerCase()) ? a : `${a}, ${pc}`;
};
const extraLabel = (e) =>
  e && typeof e === "object" ? `${e.name}${(e.qty || 1) > 1 ? ` × ${e.qty}` : ""}` : e;
const propertyRows = (booking) => {
  const d = booking.details || {};
  const p = booking.property || {};
  return [
    ["Bedrooms", p.bedrooms ?? d.Bedroom],
    ["Bathrooms", p.bathrooms ?? d.Bathroom],
    ["Kitchens", p.kitchens ?? d.Kitchen],
    ["Living rooms", p.livingRooms ?? d["Living Room"]],
  ];
};

/* ---- Page shell: header + body + footer (600px, tables only) ---- */
const layout = ({
  title,
  preheader = "",
  headerBg = BRAND.green,
  subColor = "#d1fae5",
  logoSrc = LOGO,
  logoWidth = 120,
  eyebrow = "",
  heading = "",
  sub = "",
  badge = "",
  body = "",
}) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>${esc(title)} — Cleaniq Services</title>
<style>
  @media only screen and (max-width:600px){
    .em-card{width:100%!important;border-radius:0!important}
    .em-pad{padding:28px 20px!important}
    .em-hpad{padding:32px 20px!important}
    .stack{display:block!important;width:100%!important;padding-left:0!important;padding-right:0!important;padding-bottom:12px!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef0f3;font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#eef0f3;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f3" style="background-color:#eef0f3;">
<tr><td align="center" style="padding:32px 12px;">

  <table role="presentation" class="em-card" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:16px;">

    <!-- HEADER -->
    <tr>
      <td class="em-hpad" align="center" bgcolor="${headerBg}" style="background-color:${headerBg};padding:40px 48px;text-align:center;border-radius:16px 16px 0 0;">
        ${logoSrc ? `<img src="${logoSrc}" alt="Cleaniq Services" width="${logoWidth}" style="display:block;width:${logoWidth}px;max-width:100%;max-height:72px;height:auto;object-fit:contain;border:0;border-radius:10px;margin:0 auto 18px;" />` : ""}
        ${eyebrow ? `<p style="margin:0;font-family:${FONT};color:${BRAND.mint};font-size:11px;line-height:16px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">${esc(eyebrow)}</p>` : ""}
        <h1 style="margin:8px 0 0;font-family:${FONT};color:#ffffff;font-size:26px;line-height:32px;font-weight:800;">${esc(heading)}</h1>
        ${sub ? `<p style="margin:10px 0 0;font-family:${FONT};color:${subColor};font-size:14px;line-height:20px;">${esc(sub)}</p>` : ""}
        ${badge ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:14px auto 0;"><tr><td bgcolor="${BRAND.mint}" style="background-color:${BRAND.mint};border-radius:20px;padding:6px 18px;font-family:${FONT};font-size:11px;line-height:14px;font-weight:800;color:#064e3b;text-transform:uppercase;letter-spacing:1.5px;">${esc(badge)}</td></tr></table>` : ""}
      </td>
    </tr>

    <!-- BODY -->
    <tr>
      <td class="em-pad" style="padding:36px 48px;font-family:${FONT};color:#1e293b;">
        ${body}
      </td>
    </tr>

    <!-- FOOTER -->
    <tr>
      <td align="center" bgcolor="#f8fafc" style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 32px;text-align:center;border-radius:0 0 16px 16px;font-family:${FONT};">
        <p style="margin:0 0 4px;font-size:12px;line-height:18px;color:#94a3b8;">&copy; ${new Date().getFullYear()} Cleaniq Services Ltd &nbsp;&middot;&nbsp; Manchester, UK</p>
        <p style="margin:0;font-size:12px;line-height:18px;color:#94a3b8;">Questions? <a href="mailto:info@cleaniqservices.com" style="color:${BRAND.green};text-decoration:none;">info@cleaniqservices.com</a></p>
      </td>
    </tr>

  </table>
</td></tr>
</table>
</body>
</html>`;

/* ---- Content blocks ---- */
const h2 = (html, color = BRAND.dark) =>
  `<h2 style="margin:0 0 12px;font-family:${FONT};font-size:20px;line-height:26px;font-weight:700;color:${color};">${html}</h2>`;
const hello = (name) => h2(`Hi ${esc(name)},`);
const p = (html, style = "") =>
  `<p style="margin:0 0 18px;font-family:${FONT};font-size:15px;line-height:24px;color:#475569;${style}">${html}</p>`;
const small = (html) =>
  `<p style="margin:10px 0 24px;font-family:${FONT};font-size:12px;line-height:18px;color:#94a3b8;text-align:center;">${html}</p>`;
const sectionTitle = (text) =>
  `<p style="margin:28px 0 10px;font-family:${FONT};font-size:11px;line-height:16px;font-weight:700;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">${esc(text)}</p>`;

// Label / value rows. Values are escaped unless wrapped in raw().
const kv = (rows, { labelWidth = "36%" } = {}) => {
  const list = rows.filter((r) => r && r[1] !== undefined && r[1] !== null && r[1] !== "");
  if (!list.length) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;margin-bottom:24px;">${list
    .map(([label, value], i) => {
      const bb = i === list.length - 1 ? "" : "border-bottom:1px solid #e2e8f0;";
      return `<tr>
        <td width="${labelWidth}" valign="top" bgcolor="#f8fafc" style="background-color:#f8fafc;padding:12px 16px;${bb}font-family:${FONT};font-size:13px;line-height:20px;font-weight:600;color:#64748b;">${esc(label)}</td>
        <td valign="top" style="padding:12px 16px;${bb}font-family:${FONT};font-size:14px;line-height:20px;font-weight:700;color:#1e293b;">${val(value)}</td>
      </tr>`;
    })
    .join("")}</table>`;
};

// Tinted callout box (optional coloured left bar)
const box = (inner, { bg = "#f8fafc", border = "#e2e8f0", bar = "", align = "left" } = {}) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;"><tr><td align="${align}" bgcolor="${bg}" style="background-color:${bg};border:1px solid ${border};${bar ? `border-left:4px solid ${bar};` : ""}border-radius:10px;padding:18px 20px;font-family:${FONT};text-align:${align};">${inner}</td></tr></table>`;

const refBadge = (label, value) =>
  box(
    `<p style="margin:0 0 4px;font-size:11px;line-height:16px;font-weight:700;color:#166534;letter-spacing:2px;text-transform:uppercase;">${esc(label)}</p>
     <p style="margin:0;font-size:22px;line-height:28px;font-weight:800;color:${BRAND.green};letter-spacing:0.5px;word-break:break-all;">${value}</p>`,
    { bg: "#f0fdf4", border: "#bbf7d0" },
  );

const amountBox = (label, amountHtml, { bg = "#f0fdf4", border = "#bbf7d0", labelColor = "#166534", color = BRAND.green, note = "" } = {}) =>
  box(
    `<p style="margin:0 0 4px;font-size:11px;line-height:16px;font-weight:700;color:${labelColor};letter-spacing:2px;text-transform:uppercase;">${esc(label)}</p>
     <p style="margin:0;font-size:34px;line-height:40px;font-weight:800;color:${color};">${amountHtml}</p>
     ${note ? `<p style="margin:6px 0 0;font-size:12px;line-height:18px;color:${labelColor};">${esc(note)}</p>` : ""}`,
    { bg, border, align: "center" },
  );

// Bulletproof button (works in Outlook)
const button = (href, label, { bg = BRAND.green, color = "#ffffff", border = "" } = {}) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:8px auto 24px;"><tr><td align="center" bgcolor="${bg}" style="background-color:${bg};border-radius:8px;${border ? `border:2px solid ${border};` : ""}"><a href="${href}" target="_blank" style="display:inline-block;padding:15px 36px;font-family:${FONT};font-size:14px;line-height:18px;font-weight:700;color:${color};text-decoration:none;border-radius:8px;">${esc(label)}</a></td></tr></table>`;

const checkList = (items) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">${items
    .map(
      (t) =>
        `<tr><td width="24" valign="top" style="padding:4px 0;font-family:${FONT};font-size:14px;line-height:22px;font-weight:700;color:${BRAND.green};">&#10003;</td><td valign="top" style="padding:4px 0;font-family:${FONT};font-size:14px;line-height:22px;color:#334155;">${esc(t)}</td></tr>`,
    )
    .join("")}</table>`;

// Numbered steps. Items are trusted HTML strings.
const steps = (items) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">${items
    .map(
      (t, i) =>
        `<tr><td width="34" valign="top" style="padding:0 0 12px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="24" height="24" align="center" bgcolor="${BRAND.green}" style="background-color:${BRAND.green};border-radius:12px;font-family:Arial,sans-serif;font-size:12px;line-height:24px;font-weight:700;color:#ffffff;">${i + 1}</td></tr></table></td><td valign="top" style="padding:0 0 12px;font-family:${FONT};font-size:14px;line-height:22px;color:#374151;">${t}</td></tr>`,
    )
    .join("")}</table>`;

// Two columns that stack on phones
const twoCol = (left, right) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;"><tr>
    <td class="stack" width="50%" valign="top" style="padding-right:12px;font-family:${FONT};">${left}</td>
    <td class="stack" width="50%" valign="top" style="padding-left:12px;font-family:${FONT};">${right}</td>
  </tr></table>`;

const mono = (text) =>
  raw(`<span style="font-family:Consolas,'Courier New',monospace;font-size:14px;">${esc(text)}</span>`);

/* ============================== TEMPLATES ============================== */

const redesigned = {
  /* ---------- CUSTOMER-FACING ---------- */

  bookingConfirmation: (booking, promo = null) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    return layout({
      title: "Booking Confirmed",
      preheader: `Your booking ${booking.bookingId} is confirmed.`,
      eyebrow: "Booking Confirmed",
      heading: "Your clean is all set",
      sub: "Thank you for choosing Cleaniq Services",
      badge: "Confirmed",
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p("Your appointment is confirmed. Here are the details you’ll need for your clean:")}
        ${refBadge("Booking reference", esc(booking.bookingId))}
        ${sectionTitle("Your appointment")}
        ${kv([
          ["Service", booking.service],
          ["Date", fmtDate(s.date)],
          ["Time", timeLabel(s)],
          ["Frequency", d.frequency],
          ["Duration", d.duration ? `${d.duration} hours` : ""],
          ["Address", fullAddress(d)],
        ])}
        ${amountBox("Total paid", `&pound;${esc(booking.payment?.amount ?? "0.00")}`)}
        ${sectionTitle("What happens next")}
        ${steps([
          "Your appointment is locked in for the date and time above.",
          "We’ll match the best available professional to your booking.",
          "You’ll receive a reminder before the appointment.",
        ])}
        ${button("https://cleaniqservices.com/account/dashboard", "View My Booking")}
        ${small("Need to make a change? Reply to this email or contact our team.")}
        ${promo && promo.hasApp === false ? appPromo(promo) : ""}
      `,
    });
  },

  devModeBookingSuccess: (booking) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    return layout({
      title: "Booking Confirmed",
      preheader: `Your booking ${booking.bookingId} is confirmed.`,
      eyebrow: "Booking Confirmed",
      heading: "Your clean is all set",
      sub: "Your cleaning appointment has been confirmed",
      badge: "Confirmed",
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p("Your cleaning booking has been confirmed. We’re looking forward to making your home sparkle.")}
        ${refBadge("Booking reference", esc(booking.bookingId))}
        ${sectionTitle("Appointment details")}
        ${kv([
          ["Service", booking.service],
          ["Date", fmtDate(s.date)],
          ["Time slot", timeLabel(s)],
          ["Address", fullAddress(d)],
        ])}
        ${amountBox("Amount", `&pound;${esc(booking.payment?.amount ?? "0.00")}`)}
        ${button("https://cleaniqservices.com/account/dashboard", "View My Booking")}
      `,
    });
  },

  paymentSuccessCustomer: (booking) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    return layout({
      title: "Payment Confirmed",
      preheader: `Payment received for booking ${booking.bookingId}.`,
      eyebrow: "Payment Received",
      heading: "You’re all booked in",
      sub: "Your payment has been received and your booking is active",
      badge: "Paid",
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p("Your payment has been received and your booking is confirmed. We’ll take it from here.")}
        ${refBadge("Booking reference", esc(booking.bookingId))}
        ${sectionTitle("Appointment details")}
        ${kv([
          ["Service", booking.service],
          ["Date", fmtDate(s.date)],
          ["Time", timeLabel(s)],
          ["Address", fullAddress(d)],
        ])}
        ${amountBox("Amount paid", `&pound;${esc(booking.payment?.amount ?? "0.00")}`)}
        ${p("Our team will be in touch with any final details. Get ready for a spotless clean!", "text-align:center;")}
        ${button("https://cleaniqservices.com/account/bookings", "Track My Booking")}
      `,
    });
  },

  paymentRequired: (booking, checkoutLink) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    return layout({
      title: "Payment Required",
      preheader: `Complete payment for booking ${booking.bookingId}.`,
      eyebrow: "Action Required",
      heading: "Complete your payment",
      sub: "Your booking is reserved — secure it now",
      badge: "Payment due",
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p("Your appointment has been reserved. Complete payment below to confirm and secure your booking.")}
        ${refBadge("Booking reference", esc(booking.bookingId))}
        ${sectionTitle("Appointment details")}
        ${kv([
          ["Service", booking.service],
          ["Date", fmtDate(s.date)],
          ["Time", timeLabel(s)],
          ["Duration", d.duration ? `${d.duration} hours` : ""],
          ["Address", fullAddress(d)],
        ])}
        ${amountBox("Total amount due", `&pound;${esc(booking.payment?.amount ?? booking.totalAmount ?? booking.price ?? "0.00")}`, { bg: "#fffbeb", border: "#fde68a", labelColor: "#92400e", color: "#b45309" })}
        ${checkoutLink ? `${sectionTitle("Pay online")}${button(checkoutLink, "Pay Securely Now")}${small("Secure card payment powered by Stripe. Your card details are never stored.")}` : ""}
        ${sectionTitle("Or pay by bank transfer")}
        ${kv([
          ["Bank", BANK.bank],
          ["Account name", BANK.name],
          ["Sort code", BANK.sort],
          ["Account number", BANK.acc],
          ["Reference", raw(`<strong>${esc(booking.bookingId)}</strong>`)],
        ], { labelWidth: "40%" })}
        ${p("Once payment is received, your booking will be officially confirmed and you’ll receive a confirmation email.", "font-size:13px;color:#64748b;text-align:center;")}
        ${button("https://cleaniqservices.com/account/bookings", "View My Bookings", { bg: BRAND.dark, color: BRAND.mint })}
      `,
    });
  },

  reviewRequest: (booking, reviewUrl) =>
    layout({
      title: "How Was Your Clean",
      preheader: "We’d love to hear how your Cleaniq clean went.",
      eyebrow: "Service Complete",
      heading: "How did we do?",
      sub: "Your feedback helps us keep improving",
      badge: "Feedback",
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p(`Thank you for choosing Cleaniq Services for your <strong>${esc(booking.service || "cleaning service")}</strong>. We hope you’re delighted with the result.`, "text-align:center;")}
        ${refBadge("Booking reference", esc(booking.bookingId))}
        ${box(`<p style="margin:0 0 8px;font-size:11px;font-weight:700;color:#166534;letter-spacing:2px;text-transform:uppercase;">Share your experience</p><p style="margin:0;font-size:28px;line-height:36px;letter-spacing:4px;">&#11088;&#11088;&#11088;&#11088;&#11088;</p>`, { bg: "#f0fdf4", border: "#bbf7d0", align: "center" })}
        ${p("It only takes 30 seconds, and your review helps other customers find a professional cleaning service they can trust.", "text-align:center;font-size:14px;")}
        ${button(reviewUrl || "https://g.page/r/CTGJLR1Z7dySEBM/review", "Leave a Google Review")}
      `,
    }),

  paymentLinkEmail: (booking, items, totalAmount, payUrl, note) => {
    const itemRows = (items || []).map((item, index) => `
      <tr>
        <td style="padding:13px 14px;background:${index % 2 ? "#f8fafc" : "#ffffff"};border-bottom:1px solid #f1f5f9;font-size:14px;color:#0f172a;font-weight:600;">${esc(item.name || "Service")}</td>
        <td align="center" style="padding:13px 8px;background:${index % 2 ? "#f8fafc" : "#ffffff"};border-bottom:1px solid #f1f5f9;font-size:14px;color:#64748b;">${esc(item.qty || 1)}</td>
        <td align="right" style="padding:13px 14px;background:${index % 2 ? "#f8fafc" : "#ffffff"};border-bottom:1px solid #f1f5f9;font-size:14px;color:#0f172a;font-weight:700;">&pound;${((item.amount || 0) * (item.qty || 1)).toFixed(2)}</td>
      </tr>`).join("");
    return layout({
      title: "Payment Request",
      preheader: `Payment request for booking ${booking.bookingId}.`,
      eyebrow: "Payment Request",
      heading: "Complete your payment",
      sub: "Secure payment for your Cleaniq service",
      badge: "Action required",
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p("A payment has been prepared for your booking. Review the items below and pay securely online.")}
        ${refBadge("Booking reference", esc(booking.bookingId))}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-collapse:separate;border-radius:10px;overflow:hidden;margin-bottom:24px;">
          <tr><td bgcolor="#0f172a" style="background:#0f172a;padding:12px 14px;font-size:11px;font-weight:700;color:#6EE7B7;text-transform:uppercase;letter-spacing:1px;">Service / item</td><td align="center" bgcolor="#0f172a" style="background:#0f172a;padding:12px 8px;font-size:11px;font-weight:700;color:#6EE7B7;text-transform:uppercase;letter-spacing:1px;">Qty</td><td align="right" bgcolor="#0f172a" style="background:#0f172a;padding:12px 14px;font-size:11px;font-weight:700;color:#6EE7B7;text-transform:uppercase;letter-spacing:1px;">Amount</td></tr>
          ${itemRows}
        </table>
        ${amountBox("Total due", `&pound;${Number(totalAmount || 0).toFixed(2)}`, { bg: "#fffbeb", border: "#fde68a", labelColor: "#92400e", color: "#b45309" })}
        ${note ? box(`<p style="margin:0 0 5px;font-size:11px;font-weight:700;color:#92400e;text-transform:uppercase;letter-spacing:1px;">Note from Cleaniq</p><p style="margin:0;font-size:13px;line-height:22px;color:#78350f;">${nl2br(note)}</p>`, { bg: "#fffbeb", border: "#fde68a", bar: "#f59e0b" }) : ""}
        ${payUrl ? button(payUrl, "Pay Securely Now") : ""}
        ${small("Powered by Stripe — secure and encrypted")}
        ${sectionTitle("Prefer bank transfer?")}
        ${kv([["Bank", BANK.bank], ["Account name", BANK.name], ["Sort code", BANK.sort], ["Account number", BANK.acc], ["Reference", raw(`<strong>${esc(booking.bookingId)}</strong>`)]] , { labelWidth: "40%" })}
      `,
    });
  },

  adminBookingCreatedEmail1: (booking) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    const props = propertyRows(booking).filter(([, v]) => v !== undefined && v !== null && v !== "");
    const extras = (d.extras || []).map(extraLabel);
    return layout({
      title: "Booking Created",
      preheader: `Booking ${booking.bookingId} is reserved. Complete your bank transfer to confirm it.`,
      eyebrow: "Booking Created",
      heading: "Your booking is reserved",
      sub: "Complete your payment to confirm it",
      body: `
        ${hello(booking.customer.firstName)}
        ${p("Your Cleaniq booking has been created by our team. Below is your booking summary and the bank transfer details to complete your payment.")}
        ${refBadge("Booking Reference", esc(booking.bookingId))}

        ${sectionTitle("Service details")}
        ${kv([
          ["Service", booking.service],
          ["Frequency", d.frequency],
          ["Duration", d.duration ? `${d.duration} hours` : ""],
          ["Date", fmtDate(s.date)],
          ["Time", timeLabel(s)],
          ["Address", fullAddress(d)],
        ])}

        ${props.length ? `${sectionTitle("Property")}${kv(props)}` : ""}
        ${extras.length ? `${sectionTitle("Extras & special requests")}${checkList(extras)}` : ""}

        ${sectionTitle("Payment summary")}
        ${amountBox("Total due", `&pound;${esc(booking.payment.amount)}`, { bg: "#fffbeb", border: "#fde68a", labelColor: "#92400e", color: "#b45309", note: "Status: awaiting payment" })}

        ${sectionTitle("How to pay (bank transfer)")}
        ${p("Please use your booking reference as the payment reference so we can match your transfer quickly.")}
        ${kv([
          ["Bank", BANK.bank],
          ["Account name", BANK.name],
          ["Sort code", BANK.sort],
          ["Account number", BANK.acc],
          ["Reference", raw(`<strong>${esc(booking.bookingId)}</strong>`)],
        ], { labelWidth: "40%" })}
        ${button(`https://api.cleaniqservices.com/api/bookings/${esc(booking._id)}/confirm-payment-sent`, "✓ I’ve sent the payment", { bg: "#059669" })}
        ${small("Click once you’ve made the transfer. We’ll verify it and confirm your booking.")}

        ${d.notes ? `${sectionTitle("Special notes")}${box(`<p style="margin:0;font-size:14px;line-height:22px;color:#92400e;">${nl2br(d.notes)}</p>`, { bg: "#fffbeb", border: "#fde68a", bar: "#f59e0b" })}` : ""}

        ${sectionTitle("What happens next")}
        ${steps([
          "<strong>Payment:</strong> complete your bank transfer using the details above.",
          "<strong>Confirmation:</strong> once payment is verified, your booking is officially confirmed.",
          "<strong>Assignment:</strong> we assign a professional cleaner to your job.",
          "<strong>Reminder:</strong> you’ll get a final reminder 24 hours before your appointment.",
        ])}

        <p style="margin:8px 0 0;font-family:${FONT};font-size:14px;line-height:22px;color:#64748b;text-align:center;">Have any questions about your booking?</p>
        ${button("https://cleaniqservices.com/contact", "Contact Support", { bg: BRAND.dark })}
      `,
    });
  },

  applicantReceived: (applicantName, role) =>
    layout({
      title: "Application Received",
      preheader: `We’ve received your application for ${role}.`,
      eyebrow: "Application Received",
      heading: "Thanks for applying",
      sub: "Your application is with our recruitment team",
      body: `
        ${h2(`Hello ${esc(applicantName)},`)}
        ${p(`Thank you for your interest in joining the Cleaniq team. We’ve received your application for the <strong>${esc(role)}</strong> position.`)}
        ${p("Our recruitment team will review your profile and get back to you if your skills match our current needs.")}
        ${box(`<p style="margin:0;font-size:14px;color:#64748b;">Status: <strong style="color:#1e293b;">Under Review</strong></p>`, { align: "center" })}
      `,
    }),

  hiredAlert: (applicantName) =>
    layout({
      title: "Welcome to the Team",
      preheader: "Congratulations, you’ve been hired at Cleaniq Services.",
      eyebrow: "You’re hired",
      heading: "Welcome to the team!",
      body: `
        ${h2(`Congratulations ${esc(applicantName)}!`)}
        ${p("We’re thrilled to let you know you’ve been <strong>hired</strong> to join Cleaniq Services.", "font-size:16px;")}
        ${p("Expect an onboarding email from our HR department shortly.")}
      `,
    }),

  leadAcknowledgement: (name) =>
    layout({
      title: "Thanks for Reaching Out",
      preheader: "We’ve received your message and will reply within 1 business day.",
      eyebrow: "Message Received",
      heading: "Thanks for reaching out!",
      body: `
        ${hello(name)}
        ${p("We’ve received your message and a member of our team will get back to you shortly, usually within 1 business day.")}
        ${p("In the meantime, feel free to browse our services or get an instant quote on our website.")}
        ${button("https://cleaniqservices.com/services", "Browse Our Services")}
      `,
    }),

  staffAppInvite: (staff) => {
    const androidLink = require("./appLinks").workerAndroidLink(); // permanent link, forwards to the current APK
    const iosLink = require("./appLinks").workerIos(); // Cleaniq Service Pro on the App Store
    const dl = (href, label, subText, bg) =>
      `<a href="${esc(href)}" target="_blank" style="display:block;background-color:${bg};color:#ffffff;padding:16px 12px;border-radius:10px;text-decoration:none;font-family:${FONT};font-weight:700;font-size:14px;line-height:20px;text-align:center;">${label}<br /><span style="font-size:12px;font-weight:400;color:#cbd5e1;">${subText}</span></a>`;
    return layout({
      title: "Welcome to Cleaniq Service Pro",
      preheader: "Your staff account is ready. Download the app and log in.",
      eyebrow: "Cleaniq Services Pro",
      heading: "Welcome to the team!",
      sub: "Your staff account is ready to go",
      body: `
        ${hello(staff.firstName)}
        ${p("Congratulations! You’ve been registered as an official member of the <strong>Cleaniq Services</strong> cleaning team. Everything you need to find, accept and manage jobs lives in one place: the <strong>Cleaniq Service Pro</strong> app.")}

        ${sectionTitle("Download Cleaniq Service Pro")}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:12px;"><tr>
          <td class="stack" width="50%" valign="top" style="padding:0 6px 0 0;">${dl(iosLink, "iPhone", "App Store", BRAND.dark)}</td>
          <td class="stack" width="50%" valign="top" style="padding:0 0 0 6px;">${dl(androidLink, "Android", "Direct APK", BRAND.green)}</td>
        </tr></table>
        ${p("<strong>Android:</strong> if your phone says the app is from an unknown source, tap <em>Settings → Allow from this source</em>, then <em>Install</em>. Step-by-step help: <a href=\"https://cleaniqservices.com/cleaner-app\" style=\"color:" + BRAND.green + ";font-weight:700;\">cleaniqservices.com/cleaner-app</a>", "font-size:13px;color:#64748b;")}

        ${sectionTitle("Your login credentials")}
        ${kv([
          ["Login email", mono(staff.email)],
          ["Temporary password", mono(staff.tempPassword)],
        ], { labelWidth: "40%" })}
        ${p("For security, please change your password inside the app as soon as you log in for the first time.", "font-size:13px;color:#64748b;")}

        ${sectionTitle("What happens next")}
        ${steps([
          "Install Cleaniq Service Pro using the button for your phone above.",
          "Log in with the credentials above and set a new password.",
          "Browse the Jobs feed and accept your first cleaning job.",
        ])}
        <p style="margin:24px 0 0;font-family:${FONT};font-size:14px;line-height:22px;text-align:center;color:#94a3b8;">Welcome aboard!<br /><strong style="color:${BRAND.green};">The Cleaniq Operations Team</strong></p>
      `,
    });
  },

  withdrawalRequestWorker: (worker, amount) =>
    layout({
      title: "Withdrawal Request Received",
      preheader: `Your withdrawal request for £${amount.toFixed(2)} is pending approval.`,
      eyebrow: "Withdrawal",
      heading: "Request received",
      sub: "Your request is being processed",
      body: `
        ${hello(worker.firstName)}
        ${p("We’ve received your withdrawal request. It’s now pending admin approval. Once approved, the funds will be transferred to your registered bank account within 2–3 business days.")}
        ${sectionTitle("Withdrawal details")}
        ${kv([
          ["Amount requested", `£${amount.toFixed(2)}`],
          ["Status", raw(`<span style="color:#d97706;">Pending approval</span>`)],
          ["Requested on", new Date().toDateString()],
        ])}
        ${p("You’ll receive another email once our admin team reviews your request. If you have any questions, please contact our support team.", "font-size:14px;color:#64748b;")}
        ${box(`<p style="margin:0;font-size:13px;line-height:20px;color:${BRAND.green};"><strong>Tip:</strong> make sure your bank details in your profile are up to date for faster processing.</p>`, { bg: "#ecfdf5", border: "#bbf7d0", bar: BRAND.green })}
      `,
    }),

  withdrawalApprovedWorker: (worker, amount, requestId) =>
    layout({
      title: "Withdrawal Approved",
      preheader: `Your withdrawal of £${amount.toFixed(2)} has been approved.`,
      eyebrow: "Withdrawal",
      heading: "Withdrawal approved!",
      sub: "Your money is on the way",
      body: `
        ${hello(worker.firstName)}
        ${p("Great news! Your withdrawal request has been approved. The funds have been deducted from your balance and will be transferred to your registered bank account within 2–3 business days.")}
        ${sectionTitle("Withdrawal confirmation")}
        ${kv([
          ["Amount withdrawn", raw(`<span style="font-size:16px;color:${BRAND.green};">£${esc(amount.toFixed(2))}</span>`)],
          ["Request ID", requestId],
          ["Approved on", new Date().toDateString()],
        ])}
        ${box(`<p style="margin:0;font-size:13px;line-height:20px;color:#0c4a6e;"><strong>Processing time:</strong> transfers typically take 2–3 business days. Check your bank account for the incoming funds.</p>`, { bg: "#e0f2fe", border: "#bae6fd", bar: "#0284c7" })}
        ${p("If you have any questions, or don’t receive the funds within 5 business days, please contact our support team.", "font-size:14px;color:#64748b;")}
      `,
    }),

  withdrawalRejectedWorker: (worker, amount, reason) =>
    layout({
      title: "Withdrawal Declined",
      preheader: `Your withdrawal request for £${amount.toFixed(2)} was declined.`,
      headerBg: "#B91C1C",
      subColor: "#fecaca",
      eyebrow: "Withdrawal",
      heading: "Withdrawal declined",
      sub: "Your request could not be processed",
      body: `
        ${h2(`Hi ${esc(worker.firstName)},`, "#B91C1C")}
        ${p(`Unfortunately, your withdrawal request for £${esc(amount.toFixed(2))} has been declined. Your account balance remains unchanged.`)}
        ${box(
          `<p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#7f1d1d;text-transform:uppercase;letter-spacing:1px;">Reason</p>
           <p style="margin:0;font-size:14px;line-height:22px;color:#991b1b;">${esc(reason || "Your request does not meet the withdrawal criteria. Please contact support for more information.")}</p>`,
          { bg: "#fee2e2", border: "#fecaca", bar: "#dc2626" },
        )}
        ${p("If you believe this is an error or would like to discuss it, please reach out to our support team via the support chat in your app.", "font-size:14px;color:#64748b;")}
        ${button("https://cleaniqservices.com", "Open Cleaniq Staff App", { bg: BRAND.dark })}
      `,
    }),

  staffNewJobAlert: (booking) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    const area = (d.address || "").split(",").slice(-2).join(", ").trim() || "Local Region";
    return layout({
      title: "New Job Alert",
      preheader: `New ${booking.service} job available on ${fmtDate(s.date)}.`,
      eyebrow: "New Job Alert",
      heading: "A new job is available",
      sub: "It’s waiting on your feed",
      body: `
        ${h2("Hello Cleaniq Staff,", BRAND.green)}
        ${p("A new cleaning appointment has been scheduled and is ready for acceptance:")}
        ${kv([
          ["Service", booking.service],
          ["Date", fmtDate(s.date)],
          ["Time slot", timeLabel(s)],
          ["Duration", d.duration ? `${d.duration} hours` : ""],
          ["Location / area", area],
        ])}
        ${p("To protect customer privacy, the full address and contact details are shown only after you accept the job.", "font-size:13px;font-style:italic;color:#64748b;")}
        <p style="margin:0 0 4px;font-family:${FONT};font-size:14px;font-weight:700;text-align:center;color:${BRAND.green};">Accept it now before another staff member does!</p>
        ${button("cleaniqworker://home", "View Job in Staff App")}
        ${small("Opens the Cleaniq Staff App directly. Make sure it’s installed on your phone.")}
      `,
    });
  },

  staffShiftAssigned: (booking, worker) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    const c = booking.customer || {};
    return layout({
      title: "New Shift Assigned",
      preheader: `You’ve been scheduled for ${booking.service} on ${fmtDate(s.date)}.`,
      eyebrow: "New Shift",
      heading: "You’ve been assigned a shift",
      sub: "Scheduled by the admin team",
      body: `
        ${h2(`Hi ${esc(worker.firstName)},`, BRAND.green)}
        ${p("The admin team has scheduled you for the shift below. It’s already confirmed, so there’s no need to accept it from your feed.")}
        ${kv([
          ["Service", booking.service],
          ["Date", fmtDate(s.date)],
          ["Time slot", timeLabel(s) || "N/A"],
          ["Your hours", `${booking.workerDuration || d.duration || "N/A"} hours`],
          ["Customer", [c.firstName, c.lastName].filter(Boolean).join(" ")],
          ["Address", d.address || "See app for details"],
        ])}
        ${button("cleaniqworker://home", "View in Staff App")}
        ${small("Check your Schedule tab for the full shift details.")}
      `,
    });
  },

  newChatMessageToStaffAlert: (staff, senderName, text) =>
    layout({
      title: "New Support Message",
      preheader: "The Cleaniq office team has sent you a reply.",
      eyebrow: "Support Chat",
      heading: "New support message",
      sub: "The Cleaniq office team has sent you a reply",
      body: `
        ${h2(`Hello ${esc(staff.firstName)},`, BRAND.green)}
        ${p(`You have a new support chat message from the Cleaniq Admin team (<strong>${esc(senderName || "Admin Office")}</strong>):`)}
        ${box(`<p style="margin:0;font-size:15px;line-height:24px;font-style:italic;color:#334155;">${nl2br(text)}</p>`, { bar: BRAND.green })}
        ${button("https://cleaniqservices.com", "Open Cleaniq Staff App")}
      `,
    }),

  /* ---------- INTERNAL / ADMIN ---------- */

  adminNewApplicantAlert: (applicantName, role, email, phone) =>
    layout({
      title: "New Staff Application",
      preheader: `${applicantName} applied for ${role}.`,
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "Recruitment",
      heading: "New staff application",
      body: `
        ${kv([
          ["Applicant", applicantName],
          ["Position", role],
          ["Email", email],
          ["Phone", phone],
        ])}
        ${button("https://cleaniqservices.com/admin/recruitment", "Review Application", { bg: BRAND.dark })}
      `,
    }),

  adminNewBookingAlert: (booking) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    const c = booking.customer || {};
    const reqs = [
      ...(d.extras || []).map(extraLabel),
      ...propertyRows(booking)
        .filter(([, v]) => v !== undefined && v !== null && v !== "")
        .map(([k, v]) => `${k}: ${v}`),
    ];
    return layout({
      title: "New Booking Received",
      preheader: `New booking ${booking.bookingId}: ${booking.service}.`,
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "New Booking",
      heading: "New booking received",
      body: `
        ${kv([
          ["Reference", raw(`<strong>${esc(booking.bookingId)}</strong>`)],
          ["Amount", raw(`<strong style="color:${BRAND.green};">&pound;${esc(booking.payment.amount)}</strong>`)],
        ])}
        ${sectionTitle("Customer")}
        ${kv([
          ["Name", [c.firstName, c.lastName].filter(Boolean).join(" ")],
          ["Email", c.email],
          ["Phone", c.phone],
          ["Address", fullAddress(d)],
        ])}
        ${sectionTitle("Service")}
        ${kv([
          ["Service", booking.service],
          ["Date", fmtDate(s.date)],
          ["Time", timeLabel(s)],
          ["Frequency", d.frequency],
          ["Duration", d.duration ? `${d.duration} hours` : ""],
        ])}
        ${reqs.length ? `${sectionTitle("Requirements & property")}${checkList(reqs)}` : ""}
        ${button("https://cleaniqservices.com/admin/bookings", "Manage in Dashboard", { bg: BRAND.dark })}
      `,
    });
  },

  staffActionAlert: (booking, action, details) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    const c = booking.customer || {};
    return layout({
      title: "Staff Action Log",
      preheader: `${action}: ${booking.bookingId}`,
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "Staff Action Log",
      heading: action,
      body: `
        ${h2("Event notice")}
        ${p(boldAllowed(details), "color:#334155;font-weight:500;")}
        ${kv([
          ["Booking reference", booking.bookingId],
          ["Service", booking.service],
          ["Customer", [c.firstName, c.lastName].filter(Boolean).join(" ")],
          ["Customer phone", c.phone],
          ["Address", fullAddress(d)],
          ["Scheduled time", timeLabel(s)],
        ], { labelWidth: "40%" })}
        ${button("https://cleaniqservices.com/admin/bookings", "View in Admin Portal", { bg: BRAND.dark })}
      `,
    });
  },

  newChatMessageToAdminAlert: (staff, text) =>
    layout({
      title: "New Support Message",
      preheader: `${staff.firstName} ${staff.lastName} sent a support message.`,
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "Support Chat",
      heading: "New support message",
      body: `
        ${h2("Hello Admin,")}
        ${p(`Staff member <strong>${esc(staff.firstName)} ${esc(staff.lastName)}</strong> (${esc(staff.workerId || "Staff")}) has sent you a new support chat message:`)}
        ${box(`<p style="margin:0;font-size:15px;line-height:24px;font-style:italic;color:#334155;">${nl2br(text)}</p>`, { bar: BRAND.green })}
        ${button("https://cleaniqservices.com/admin/chat", "Open Support Chat Portal", { bg: BRAND.dark })}
      `,
    }),

  adminAccountInvite: (admin) =>
    layout({
      title: "Welcome to the Business Portal",
      preheader: "Your Cleaniq Business Portal account is ready.",
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "Business Portal",
      heading: "Welcome to the team!",
      sub: "Your account is ready",
      body: `
        ${hello(admin.username)}
        ${p(`An administrator account has been created for you on the <strong>Cleaniq Business Portal</strong>${admin.role === "restricted" ? ", with access to specific sections only" : ""}.`)}
        ${sectionTitle("Your login credentials")}
        ${kv([
          ["Username", mono(admin.username)],
          ["Temporary password", mono(admin.tempPassword)],
        ], { labelWidth: "40%" })}
        ${button("https://cleaniqservices.com/admin", "Log In to Dashboard", { bg: BRAND.dark, color: BRAND.mint })}
        ${p("For security, please change your password as soon as you log in for the first time (Settings → Security).", "font-size:13px;color:#64748b;text-align:center;")}
        <p style="margin:24px 0 0;font-family:${FONT};font-size:14px;line-height:22px;text-align:center;color:#94a3b8;">Welcome aboard!<br /><strong style="color:${BRAND.dark};">The Cleaniq Operations Team</strong></p>
      `,
    }),

  adminLoginAlert: (admin, location, userAgent, dateTime) =>
    layout({
      title: "Admin Login Alert",
      preheader: "Your admin account was signed in.",
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "Security",
      heading: "Admin login alert",
      sub: "Your admin account was signed in successfully",
      body: `
        ${hello(admin.username)}
        ${p("We detected an admin login to your account:")}
        ${kv([
          ["Date & time", dateTime],
          ["Location / IP", location],
          ["Device", userAgent],
        ])}
        ${p("If this was you, no action is needed. If you didn’t sign in, please change your password immediately and contact support.", "font-size:14px;")}
        ${button("https://cleaniqservices.com/admin/settings", "Review Security Settings", { bg: BRAND.dark })}
      `,
    }),

  adminPasswordChangedAlert: (admin, location, userAgent, dateTime) =>
    layout({
      title: "Password Change Alert",
      preheader: "Your admin password was changed.",
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "Security",
      heading: "Password change alert",
      sub: "This email confirms your admin password was changed",
      body: `
        ${hello(admin.username)}
        ${p("Your admin password was updated successfully:")}
        ${kv([
          ["Date & time", dateTime],
          ["Location / IP", location],
          ["Device", userAgent],
        ])}
        ${p("If you didn’t change your password, please reset it immediately and contact support.", "font-size:14px;")}
        ${button("https://cleaniqservices.com/admin/security", "Review Security Settings", { bg: BRAND.dark })}
      `,
    }),

  paymentSuccessAdmin: (booking) => {
    const d = booking.details || {};
    const s = booking.schedule || {};
    const c = booking.customer || {};
    return layout({
      title: "Payment Received",
      preheader: `Payment received for ${booking.bookingId}: £${booking.payment.amount}.`,
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "Payment",
      heading: "Payment received",
      sub: "Payment successfully processed",
      body: `
        ${kv([
          ["Booking reference", raw(`<strong>${esc(booking.bookingId)}</strong>`)],
          ["Amount paid", raw(`<strong style="color:${BRAND.green};">&pound;${esc(booking.payment.amount)}</strong>`)],
        ], { labelWidth: "40%" })}
        ${sectionTitle("Customer")}
        ${kv([
          ["Name", [c.firstName, c.lastName].filter(Boolean).join(" ")],
          ["Email", c.email],
          ["Phone", c.phone],
        ])}
        ${sectionTitle("Service")}
        ${kv([
          ["Service", booking.service],
          ["Date", fmtDate(s.date)],
          ["Time", timeLabel(s)],
          ["Address", fullAddress(d)],
        ])}
        ${button("https://cleaniqservices.com/admin/bookings", "Manage in Dashboard", { bg: BRAND.dark })}
      `,
    });
  },

  withdrawalRequestAdmin: (worker, amount, bankDetails = {}, requestId) =>
    layout({
      title: "New Withdrawal Request",
      preheader: `${worker.firstName} ${worker.lastName} requested £${amount.toFixed(2)}.`,
      headerBg: BRAND.dark,
      subColor: "#cbd5e1",
      eyebrow: "Withdrawal",
      heading: "New withdrawal request",
      sub: "Pending your approval",
      body: `
        ${p("A staff member has requested a withdrawal. Please review the details below and take appropriate action.")}
        ${sectionTitle("Staff information")}
        ${kv([
          ["Name", `${worker.firstName} ${worker.lastName}`],
          ["Email", worker.email],
          ["Phone", worker.phone],
          ["Worker ID", worker._id],
          ["Address", worker.address],
          ["Postcode", worker.postcode],
        ])}
        ${sectionTitle("Withdrawal details")}
        ${kv([
          ["Amount requested", raw(`<strong>&pound;${esc(amount.toFixed(2))}</strong>`)],
          ["Request ID", requestId],
          ["Current balance", `£${worker.wallet?.balance?.toFixed(2) || "0.00"}`],
          ["Requested on", new Date().toDateString()],
        ])}
        ${sectionTitle("Bank account details")}
        ${box(
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            ${[
              ["Account holder", bankDetails.accountHolder || "N/A"],
              ["Account number", `****${bankDetails.accountNumber?.slice(-4) || "XXXX"}`],
              ["Sort code", bankDetails.sortCode || "N/A"],
              ["Bank name", bankDetails.bankName || "N/A"],
            ]
              .map(([k, v]) => `<tr><td width="40%" style="padding:4px 0;font-size:13px;color:#92400e;">${esc(k)}</td><td style="padding:4px 0;font-size:14px;font-weight:700;color:#78350f;">${esc(v)}</td></tr>`)
              .join("")}
          </table>`,
          { bg: "#fef3c7", border: "#fcd34d", bar: "#f59e0b" },
        )}
        ${button("https://cleaniqservices.com/admin/withdrawals", "View in Admin Portal")}
      `,
    }),

  /* ---------- FREE-FORM INVOICE (admin Invoice Builder) ---------- */

  customInvoice: (data) => {
    const {
      invoiceNumber = "",
      customerName = "",
      customerEmail = "",
      invoiceDate = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" }),
      items = [],
      notes = "",
      paymentInstructions = "",
      showPaidBadge = false,
      currencySymbol = "£",
      paymentLink = "",
      customerPhone = "",
      customerAddress = "",
      serviceDate = "",
      downloadUrl = "",
    } = data;

    const cur = esc(currencySymbol);
    const lineTotal = (i) => (Number(i.qty) || 0) * (Number(i.rate) || 0);
    const total = items.reduce((sum, i) => sum + lineTotal(i), 0);

    const party = (label, name, lines) =>
      `<p style="margin:0 0 8px;font-size:11px;line-height:16px;font-weight:700;color:${BRAND.green};letter-spacing:1.5px;text-transform:uppercase;border-bottom:2px solid #d1fae5;padding-bottom:6px;">${label}</p>
       <p style="margin:0 0 4px;font-size:16px;line-height:22px;font-weight:800;color:#0f172a;">${name}</p>
       ${lines.filter(Boolean).map((l) => `<p style="margin:0 0 2px;font-size:13px;line-height:20px;color:#64748b;">${l}</p>`).join("")}`;

    const th = (label, align = "left", width = "") =>
      `<td ${width ? `width="${width}"` : ""} bgcolor="#0f172a" align="${align}" style="background-color:#0f172a;padding:12px 14px;font-family:${FONT};font-size:11px;line-height:14px;font-weight:700;color:${BRAND.mint};text-transform:uppercase;letter-spacing:1px;text-align:${align};">${label}</td>`;

    const rows = items
      .map((item, idx) => {
        const bg = idx % 2 === 0 ? "#ffffff" : "#f9fafb";
        const td = (content, align = "left", extra = "") =>
          `<td align="${align}" bgcolor="${bg}" style="background-color:${bg};padding:14px;border-bottom:1px solid #f1f5f9;font-family:${FONT};font-size:14px;line-height:20px;text-align:${align};${extra}">${content}</td>`;
        return `<tr>
          ${td(esc(item.description || "—"), "left", "color:#0f172a;font-weight:600;")}
          ${td(esc(item.qty || 1), "center", "color:#64748b;")}
          ${td(`${cur}${Number(item.rate || 0).toFixed(2)}`, "right", "color:#64748b;")}
          ${td(`${cur}${lineTotal(item).toFixed(2)}`, "right", "color:#0f172a;font-weight:700;")}
        </tr>`;
      })
      .join("");

    return layout({
      title: `Invoice ${invoiceNumber}`,
      preheader: `Invoice ${invoiceNumber || ""} from Cleaniq Services: ${currencySymbol}${total.toFixed(2)} ${showPaidBadge ? "paid" : "due"}.`,
      logoSrc: LOGO_WIDE,
      logoWidth: 220,
      eyebrow: "Invoice",
      heading: invoiceNumber || "—",
      sub: "Professional Cleaning Services",
      badge: showPaidBadge ? "✓ Paid in full" : "",
      body: `
        ${kv([
          ["Invoice date", invoiceDate],
          ["Service date", serviceDate],
          ["Status", raw(showPaidBadge ? `<span style="color:#16a34a;">✓ Paid</span>` : `<span style="color:#d97706;">Payment due</span>`)],
        ])}

        ${twoCol(
          party("Billed to", esc(customerName || "—"), [esc(customerEmail), esc(customerPhone), esc(customerAddress)]),
          party("From", "Cleaniq Services Ltd", ["info@cleaniqservices.com", "+44 7846 726428", "cleaniqservices.com"]),
        )}

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-collapse:separate;border-radius:10px;margin-bottom:16px;">
          <tr>${th("Description")}${th("Qty", "center", "48")}${th("Rate", "right", "80")}${th("Amount", "right", "90")}</tr>
          ${rows}
        </table>

        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;"><tr>
          <td bgcolor="${BRAND.green}" style="background-color:${BRAND.green};border-radius:10px;padding:18px 22px;font-family:${FONT};font-size:13px;line-height:20px;font-weight:700;color:#d1fae5;text-transform:uppercase;letter-spacing:1.2px;">Total ${showPaidBadge ? "paid" : "due"}</td>
          <td align="right" bgcolor="${BRAND.green}" style="background-color:${BRAND.green};border-radius:10px;padding:18px 22px;font-family:${FONT};font-size:26px;line-height:32px;font-weight:800;color:#ffffff;text-align:right;">${cur}${total.toFixed(2)}</td>
        </tr></table>

        ${paymentLink ? `<p style="margin:0 0 4px;font-family:${FONT};font-size:14px;font-weight:700;text-align:center;color:#0f172a;">Ready to pay online?</p>${button(esc(paymentLink), "Pay Now Securely")}${small("Encrypted &middot; Powered by Stripe")}` : ""}

        ${paymentInstructions ? `${sectionTitle("Bank transfer details")}${box(`<p style="margin:0;font-size:13px;line-height:24px;font-weight:500;color:#334155;">${nl2br(paymentInstructions)}</p>`)}` : ""}

        ${notes ? box(`<p style="margin:0 0 6px;font-size:11px;font-weight:700;color:${BRAND.green};text-transform:uppercase;letter-spacing:1px;">Note</p><p style="margin:0;font-size:13px;line-height:22px;color:#065f46;">${nl2br(notes)}</p>`, { bg: "#f0fdf4", border: "#bbf7d0", bar: BRAND.green }) : ""}

        ${downloadUrl ? `${p("Your invoice is also attached to this email, or download it anytime:", "font-size:13px;text-align:center;color:#64748b;")}${button(esc(downloadUrl), "Download Invoice PDF")}` : ""}

        <p style="margin:8px 0 0;font-family:${FONT};font-size:14px;line-height:22px;text-align:center;color:#64748b;">Thank you for choosing Cleaniq Services. We’re committed to delivering a spotless clean every time.</p>
      `,
    });
  },
};

// Remaining legacy names are kept as overrides so existing routes receive the
// redesigned layout without changing their call signatures.
redesigned.adminBookingCreatedEmail2 = redesigned.bookingConfirmation;
redesigned.invoiceAwaitingPayment = (booking) => {
  const d = booking.details || {};
  const s = booking.schedule || {};
  return layout({
    title: `Invoice ${booking.bookingId}`,
    preheader: `Invoice ${booking.bookingId} is awaiting payment.`,
    eyebrow: "Invoice",
    heading: "Payment is due",
    sub: "Your booking is reserved — complete payment to confirm it",
    badge: "Awaiting payment",
    body: `
      ${hello(booking.customer?.firstName || "there")}
      ${p("Your booking has been reserved. Please review the invoice below and complete payment so we can confirm your appointment.")}
      ${refBadge("Booking reference", esc(booking.bookingId))}
      ${sectionTitle("Invoice details")}
      ${kv([
        ["Service", booking.service],
        ["Date", fmtDate(s.date)],
        ["Time", timeLabel(s)],
        ["Duration", d.duration ? `${d.duration} hours` : ""],
        ["Address", fullAddress(d)],
      ])}
      ${amountBox("Amount due", `&pound;${esc(booking.payment?.amount ?? "0.00")}`, { bg: "#fffbeb", border: "#fde68a", labelColor: "#92400e", color: "#b45309" })}
      ${sectionTitle("Bank transfer details")}
      ${kv([
        ["Bank", BANK.bank],
        ["Account name", BANK.name],
        ["Sort code", BANK.sort],
        ["Account number", BANK.acc],
        ["Payment reference", raw(`<strong>${esc(booking.bookingId)}</strong>`)],
      ], { labelWidth: "42%" })}
      ${box(`<p style="margin:0;font-size:13px;line-height:22px;color:#92400e;"><strong>Important:</strong> use your booking reference as the payment reference so we can match your transfer.</p>`, { bg: "#fffbeb", border: "#fde68a", bar: "#f59e0b" })}
      ${button(`https://api.cleaniqservices.com/api/bookings/${esc(booking._id)}/confirm-payment-sent`, "I’ve sent the payment", { bg: BRAND.green })}
      ${small("Click once you’ve made the transfer. We’ll verify it and confirm your booking.")}
    `,
  });
};

// Creator / influencer programme (server/routes/creators.js): account created by admin.
redesigned.creatorWelcome = ({ firstName, email, password, code, link, commissionPercent, discountPercent, loginUrl }) =>
  layout({
    title: "Welcome to the Cleaniq creator programme",
    preheader: `Your creator code is ${code}. Share it and earn ${commissionPercent}% on every booking.`,
    eyebrow: "Creator programme",
    heading: `Welcome, ${firstName}!`,
    sub: "Share Cleaniq and earn on every booking you bring",
    badge: `${commissionPercent}% commission`,
    body: `
      ${hello(firstName || "there")}
      ${p(`Your Cleaniq creator account is ready. Share your link or your code — every booking that comes through you earns you <strong>${esc(commissionPercent)}% commission</strong> once the clean is done and paid.`)}
      ${refBadge("Your referral code", esc(code))}
      ${sectionTitle("Your link")}
      ${box(`<p style="margin:0;font-size:14px;line-height:22px;word-break:break-all;"><a href="${esc(link)}" style="color:${BRAND.green};font-weight:700;text-decoration:none;">${esc(link)}</a></p>`, { bg: "#f8fafc", border: "#e2e8f0" })}
      ${discountPercent > 0 ? p(`Your followers get <strong>${esc(discountPercent)}% off</strong> when they use your code.`) : ""}
      ${sectionTitle("Your login")}
      ${kv([["Email", email], ["Password", mono(password)]])}
      ${button(loginUrl, "Log in to your dashboard")}
      ${sectionTitle("How it works")}
      ${steps([
        "Share your link or code on your socials, WhatsApp and stories.",
        "Customers book on our website or app with your code — or sign up with it as their referral code.",
        `You earn ${esc(commissionPercent)}% of each booking once the clean is done and paid. Track everything in your dashboard (website or the Cleaniq app).`,
        "Add your bank details in your dashboard so we can pay you.",
      ])}
      ${small("Keep your password private. You can change it any time with “Forgot password” on the login page. Questions? Call or WhatsApp +44 7846 726428.")}
    `,
  });

redesigned.creatorPassword = ({ firstName, email, password, loginUrl }) =>
  layout({
    title: "Your new Cleaniq password",
    preheader: "Your creator account password has been reset.",
    eyebrow: "Creator programme",
    heading: "Your new password",
    sub: "Use it to log in to your creator dashboard",
    body: `
      ${hello(firstName || "there")}
      ${p("We've set a new password for your Cleaniq creator account.")}
      ${kv([["Email", email], ["Password", mono(password)]])}
      ${button(loginUrl, "Log in")}
      ${small("If you didn't ask for this, please contact us on +44 7846 726428.")}
    `,
  });

// Regular clean summary. Sent when it's set up with a payment link (paid: false — has the Pay
// button) and again once the first payment is made (paid: true — the confirmation).
redesigned.regularCleanSummary = ({ firstName, service, every, time, firstDate, pricePerVisit, setupFee = 0, firstPayment, dates = [], payUrl = "", ref, paid = false }) => {
  const gbp = (n) => `&pound;${Number(n || 0).toFixed(2)}`;
  const rows = [
    ["Service", service],
    ["How often", raw(`${esc(every)}${time ? ` at ${esc(time)}` : ""}`)],
    ["First clean", firstDate],
    ["Each clean", raw(gbp(pricePerVisit))],
  ];
  if (setupFee > 0) rows.push(["Set-up fee", raw(`${gbp(setupFee)} <span style="color:#64748b;">(first clean only)</span>`)]);
  rows.push([paid ? "First payment (paid)" : "First payment", raw(`<strong>${gbp(firstPayment)}</strong>`)]);
  return layout({
    title: paid ? "Your recurring clean is confirmed" : "Your recurring clean — summary",
    preheader: paid
      ? `${service}, ${every}. Your first clean is paid and confirmed.`
      : `${service}, ${every}. Pay ${Number(firstPayment || 0).toFixed(2)} to confirm your first clean.`,
    eyebrow: "Recurring cleaning",
    heading: paid ? "You're all set!" : "Your recurring clean is booked",
    sub: paid ? "Your first clean is paid and confirmed" : "Pay for your first clean to confirm it",
    badge: every,
    body: `
      ${hello(firstName || "there")}
      ${p(paid
        ? `Thank you — your regular <strong>${esc(service)}</strong> is set up and your first clean is confirmed. Here's everything in one place.`
        : `Your regular <strong>${esc(service)}</strong> has been booked. Here's a summary — pay for your first clean below to confirm it and save your card for the following cleans.`)}
      ${refBadge("Recurring clean reference", esc(ref))}
      ${sectionTitle("Your booking")}
      ${kv(rows)}
      ${!paid && payUrl ? button(payUrl, `Pay £${Number(firstPayment || 0).toFixed(2)} to confirm`) : ""}
      ${dates.length ? sectionTitle("Your upcoming cleans") : ""}
      ${dates.length ? checkList(dates) : ""}
      ${sectionTitle("How it works")}
      ${steps([
        paid ? "Your card is saved securely with Stripe." : "Your first payment confirms your first clean and saves your card securely with Stripe.",
        `Each following clean is ${gbp(pricePerVisit)}, charged <strong>24 hours before</strong> the clean — it's confirmed once paid, and we send you a receipt.`,
        "If a payment doesn't go through, we'll email you a link to pay and try again 12 hours before.",
        "Pause or cancel any time from your account: free with 24 hours' notice (any clean already paid is refunded in full).",
      ])}
      ${small("Questions? Call or WhatsApp +44 7846 726428.")}
    `,
  });
};

// A regular-clean visit has just been paid (24 hours before): "your clean is tomorrow",
// payment received and the booking confirmed — one email.
redesigned.regularVisitConfirmed = ({ firstName, service, dayLabel, dateText, time, address, amount, ref, cleaner }) =>
  layout({
    title: `Your clean is ${dayLabel} — confirmed`,
    preheader: `${service} ${dayLabel}${time ? ` at ${time}` : ""}. Payment received — your clean is confirmed.`,
    eyebrow: "Recurring cleaning",
    heading: `Your clean is ${dayLabel}!`,
    sub: "Payment received — your booking is confirmed",
    badge: "Confirmed",
    body: `
      ${hello(firstName || "there")}
      ${p(`Just a reminder that your regular <strong>${esc(service)}</strong> is <strong>${esc(dayLabel)}</strong>. We've taken the payment from your saved card, so your clean is confirmed.`)}
      ${refBadge("Booking reference", esc(ref))}
      ${sectionTitle("Your clean")}
      ${kv([
        ["Date", dateText],
        ...(time ? [["Arrival time", time]] : []),
        ...(address ? [["Address", address]] : []),
        ...(cleaner ? [["Your cleaner", cleaner]] : []),
      ])}
      ${amountBox("Paid", `&pound;${Number(amount || 0).toFixed(2)}`, { note: "Charged to your saved card" })}
      ${sectionTitle("Before we arrive")}
      ${checkList([
        "Please make sure we can get in (keys, codes or someone at home).",
        "Let us know about parking or anything special — just reply to this email.",
      ])}
      ${small("Need to cancel? Less than 24 hours' notice keeps a late-notice charge (see our Terms). Call or WhatsApp +44 7846 726428.")}
    `,
  });

/* ---- Job applications (two steps: form + CV, then documents through a private link) ---- */
const docList = (rightToWork) => checkList([
  "A clear photo of yourself",
  "Proof of identity (passport, driving licence or ID card)",
  "Proof of address (utility bill or bank statement from the last 3 months)",
  ...(rightToWork ? ["Right to work document (British or Irish citizens: your passport or birth certificate; others: visa, BRP or share code)"] : []),
  "DBS certificate, if you have one",
]);

Object.assign(redesigned, {
  // Sent straight after the form: we've got the CV, step 2 is the documents link.
  applicationReceivedWithDocsLink: ({ name, link, days = 30, rightToWork = true }) =>
    layout({
      title: "Application received",
      preheader: "We've received your application. Next step: upload your documents.",
      eyebrow: "Join our team",
      heading: "Application received",
      sub: "Thank you for applying to Cleaniq Services",
      badge: "Step 1 of 2 complete",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Thank you for applying to join the Cleaniq Services team. We've received your application and CV.")}
        ${sectionTitle("Step 2: upload your documents")}
        ${p("To move your application forward, please upload the following if you have them:", "margin-bottom:10px;")}
        ${docList(rightToWork)}
        ${button(link, "Upload my documents")}
        ${small(`This secure link is just for you and works for ${days} days. You can use it more than once.`)}
        ${sectionTitle("What happens next")}
        ${steps([
          "<strong>We review your application</strong> within 24&ndash;72 hours.",
          "<strong>We check your documents</strong> once you've uploaded them.",
          "<strong>We contact you</strong> by email or phone about the next step.",
        ])}
        ${p("If you have any questions, email us at <a href=\"mailto:info@cleaniqservices.com\" style=\"color:#0A5C43;font-weight:700;text-decoration:none;\">info@cleaniqservices.com</a>.", "margin-bottom:0;")}
      `,
    }),

  // Sent when the team emails a fresh link from the admin.
  applicantDocsLink: ({ name, link, days = 30, rightToWork = true }) =>
    layout({
      title: "Upload your documents",
      preheader: "Please upload your documents to continue your application.",
      eyebrow: "Your application",
      heading: "Upload your documents",
      sub: "One quick step to continue your application",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Thank you for applying to Cleaniq Services. To continue your application, please upload the following if you have them:", "margin-bottom:10px;")}
        ${docList(rightToWork)}
        ${button(link, "Upload my documents")}
        ${small(`This secure link is just for you and works for ${days} days.`)}
      `,
    }),

  // A short update for the customer about their clean (on the way, started, new cleaner).
  customerJobUpdate: ({ name, heading, text, badge, booking = {}, link }) =>
    layout({
      title: heading,
      preheader: text,
      eyebrow: `Booking ${esc(booking.bookingId || "")}`,
      heading,
      sub: esc(booking.service || "Your clean"),
      badge,
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p(esc(text))}
        ${button(link, "View my booking")}
        ${small("Questions? Reply to this email or call us on +44 7846 726428.")}
      `,
    }),

  // An AI interview link for an applicant.
  applicantInterviewLink: ({ name, link, days = 7, minutes = 20 }) =>
    layout({
      title: "Your interview with Cleaniq Services",
      preheader: "Your interview is ready whenever you are.",
      eyebrow: "Your application",
      heading: "Your interview is ready",
      sub: "Do it from your phone or computer, whenever suits you",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Thank you for applying to Cleaniq Services. The next step is a short spoken interview, which you can do whenever suits you in the next " + days + " days.")}
        ${checkList([
          "It takes about " + minutes + " minutes. Find a quiet place.",
          "Our AI interviewer asks the questions. Our team reviews your answers and makes the decision.",
          "You'll need your camera and microphone switched on. The interview is recorded.",
          "Use Chrome, Safari or Edge on a phone, tablet or computer.",
        ])}
        ${button(link, "Start my interview")}
        ${small("This secure link is just for you. If you have any problem, reply to this email.")}
      `,
    }),

  // After the interview: thank you, and what happens next.
  applicantInterviewDone: ({ name }) =>
    layout({
      title: "Thank you for your interview",
      preheader: "Thanks for taking the time to talk to us. Here's what happens next.",
      eyebrow: "Your application",
      heading: "Thanks for your interview",
      sub: "It was great to hear from you",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Thank you for taking the time to do your interview with us. We really appreciate it, and your answers have come through safely.")}
        ${p("Someone from our team will listen to your interview personally. The decision is always made by a real person, never by the AI.")}
        ${p("We'll get back to you by email or phone, usually within a few days. There's nothing else you need to do in the meantime.")}
        ${p("If you have any questions before then, just reply to this email and we'll be happy to help.")}
        ${p("Best wishes,<br>The Cleaniq Services team")}
      `,
    }),

  // The call dropped part-way: a link to carry on where they left off.
  applicantInterviewCutOff: ({ name, link }) =>
    layout({
      title: "Your interview was cut off",
      preheader: "No problem. You can pick up right where you left off.",
      eyebrow: "Your application",
      heading: "Let's finish your interview",
      sub: "You can pick up where you left off",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("It looks like your interview stopped before the end. This usually happens when the internet connection drops or the page gets closed by accident. Don't worry, it happens, and we've kept all the answers you've given so far.")}
        ${p("When you're ready, press the button below. The interviewer will welcome you back and carry on from where you stopped.")}
        ${button(link, "Carry on with my interview")}
        ${p("A quick tip: find a quiet spot with a good connection (Wi-Fi is best), and keep the page open until the interviewer says goodbye.")}
        ${p("If anything goes wrong, just reply to this email and we'll sort it out.")}
        ${p("Best wishes,<br>The Cleaniq Services team")}
      `,
    }),

  // Hired: accept the offer, the app login, and bringing their own cleaning supplies.
  applicantHired: ({ name, email, tempPassword, acceptLink, appLink = "https://www.cleaniqservices.com/cleaner-app" }) =>
    layout({
      title: "Welcome to Cleaniq Services",
      preheader: "You've got the job! Please accept your offer.",
      eyebrow: "Your application",
      heading: "Welcome to the team!",
      sub: "Please accept your offer to get started",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Congratulations, we'd love you to join Cleaniq Services as a cleaner. Please read the points below and press the button to accept your offer.")}
        ${checkList([
          "You bring your own cleaning supplies (cleaning products) to every job.",
          "Customers have their own equipment, such as a vacuum cleaner and mop, ready at the property.",
          "You choose the jobs you want in the Cleaniq Services Pro app, and see the pay before you accept.",
          "If you can't make a job you've accepted, give it back in the app as early as possible. Giving a job back less than 1 hour before it starts counts as a 1-star rating.",
        ])}
        ${button(acceptLink, "Accept my offer")}
        ${sectionTitle("Your app login")}
        ${kv([["Email", email], ["Temporary password", tempPassword]])}
        ${p(`Download the <a href="${appLink}">Cleaniq Services Pro app</a> and log in. You'll be asked to set your own password and finish your profile.`)}
        ${small("Keep your login safe and don't share it with anyone. If you have any questions, just reply to this email.")}
        ${p("Best wishes,<br>The Cleaniq Services team")}
      `,
    }),

  // The CBT assessment link (multiple-choice test, done online).
  applicantAssessmentLink: ({ name, link, days = 7, minutes = 20, count = 0 }) =>
    layout({
      title: "Your Cleaniq Services assessment",
      preheader: "A short online test, whenever suits you in the next " + days + " days.",
      eyebrow: "Your application",
      heading: "Your assessment is ready",
      sub: "A short online test you can do from your phone or computer",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Thank you for applying to Cleaniq Services. The next step is a short online assessment, which you can do whenever suits you in the next " + days + " days.")}
        ${checkList([
          (count ? count + " multiple-choice questions. " : "Multiple-choice questions. ") + "Just pick the best answer for each one.",
          "You'll have " + minutes + " minutes once you press Start, so set aside some quiet time first.",
          "Please do it on your own, without help or looking answers up.",
          "Your answers save as you go. It works on a phone, tablet or computer.",
        ])}
        ${button(link, "Start my assessment")}
        ${p("If you pass, we'll invite you to a face-to-face interview with our team.")}
        ${small("This secure link is just for you. If you have any problem, reply to this email.")}
      `,
    }),

  // They reached the pass mark: invite them to the face-to-face interview.
  applicantAssessmentPassed: ({ name, nextSteps = "" }) =>
    layout({
      title: "You passed your assessment",
      preheader: "Well done! The next step is a face-to-face interview.",
      eyebrow: "Your application",
      heading: "Well done, you passed!",
      sub: "The next step is a face-to-face interview",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Congratulations, you've passed your Cleaniq Services assessment. Thank you for taking the time to do it.")}
        ${p("The next step is a face-to-face interview with our team. We'll be in touch shortly to arrange a day and time that suits you.")}
        ${nextSteps ? p(esc(nextSteps).replace(/\n/g, "<br>")) : ""}
        ${p("If you have any questions in the meantime, just reply to this email and we'll be happy to help.")}
        ${p("Best wishes,<br>The Cleaniq Services team")}
      `,
    }),

  // Didn't reach the pass mark (only sent when admin turns it on).
  applicantAssessmentNotPassed: ({ name }) =>
    layout({
      title: "Your Cleaniq Services assessment",
      preheader: "Thank you for taking our assessment.",
      eyebrow: "Your application",
      heading: "Thank you for your time",
      sub: "About your assessment",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Thank you for taking the Cleaniq Services assessment. Unfortunately, on this occasion you didn't reach the score we need, so we won't be taking your application further right now.")}
        ${p("We really appreciate your interest in working with us, and we wish you all the best.")}
        ${p("Best wishes,<br>The Cleaniq Services team")}
      `,
    }),

  // Admin asks an applicant for what's missing from their application (questions and documents).
  applicantDetailsLink: ({ name, link, days = 30, items = [] }) =>
    layout({
      title: "Please complete your details",
      preheader: "We need a few more details from you.",
      eyebrow: "Your application",
      heading: "Please complete your details",
      sub: "We need a few more things from you",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Thank you for applying to Cleaniq Services. We now ask for some extra information, and these are still missing from your application:", "margin-bottom:10px;")}
        ${checkList(items)}
        ${button(link, "Complete my details")}
        ${small(`You don't need to apply again. This secure link is just for you and works for ${days} days.`)}
      `,
    }),

  // Sent after they upload documents (or fill in missing details) through the link.
  applicantDocsUnderReview: ({ name, docs = [], details = false }) =>
    layout({
      title: details ? "Details received" : "Documents received",
      preheader: `Thank you. Your ${details ? "details" : "documents"} are now under review.`,
      eyebrow: "Your application",
      heading: `Your ${details ? "details" : "documents"} are under review`,
      sub: "Thank you for sending them",
      badge: "Under review",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p(`Thank you. We've received your ${details ? "details" : "documents"} and added them to your application. Our team is now reviewing them.`)}
        ${docs.length ? `${sectionTitle(details ? "What we received" : "Documents received")}${checkList(docs)}` : ""}
        ${box(p("We'll be in touch within <strong>24&ndash;72 hours</strong> by email or phone. You don't need to do anything else for now.", "margin:0;"), { bg: "#f0fdf4", border: "#bbf7d0", bar: BRAND.green })}
        ${p("If you need to send another document, you can use the same link. Questions? Email <a href=\"mailto:info@cleaniqservices.com\" style=\"color:#0A5C43;font-weight:700;text-decoration:none;\">info@cleaniqservices.com</a>.", "margin-bottom:0;")}
      `,
    }),

  // Sent once when the team marks the application as Rejected.
  // A message from the office to a cleaner (admin → App updates → Message cleaners).
  cleanerNotice: ({ firstName, title, message }) =>
    layout({
      title,
      preheader: String(message || "").slice(0, 90),
      eyebrow: "Cleaniq Services Pro",
      heading: title,
      sub: "A message from the Cleaniq office",
      body: `
        ${hello(String(firstName || "").trim() || "there")}
        ${p(nl2br(message))}
        ${p("Thank you,<br /><strong>The Cleaniq Services Team</strong>", "margin-bottom:0;")}
      `,
    }),

  applicantRejected: ({ name }) =>
    layout({
      title: "Your application",
      preheader: "An update on your application to Cleaniq Services.",
      eyebrow: "Your application",
      heading: "An update on your application",
      sub: "Thank you for your interest in Cleaniq Services",
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p("Thank you for applying to join the Cleaniq Services team and for the time you took to send us your details.")}
        ${p("After careful review, we're sorry to let you know that we won't be taking your application forward at this time.")}
        ${p("This was not an easy decision, and it isn't a reflection of your worth. You're welcome to apply again in the future.")}
        ${p("We wish you every success in finding the right role.", "margin-bottom:6px;")}
        ${p("Kind regards,<br /><strong>The Cleaniq Services Recruitment Team</strong>", "margin-bottom:0;")}
      `,
    }),

  // The job's cleaning checklist — the same list goes to the customer and the cleaner(s).
  bookingChecklist: ({ name, bookingRef, service, dateText, tasks = [], forCleaner = false }) => {
    const done = tasks.filter((t) => t.done).length;
    const rows = tasks.map((t) => `<tr><td width="28" valign="top" style="padding:9px 0 9px 14px;font-family:${FONT};font-size:15px;line-height:20px;color:${t.done ? BRAND.green : "#94a3b8"};">${t.done ? "&#10003;" : "&#9744;"}</td><td valign="top" style="padding:9px 14px 9px 6px;font-family:${FONT};font-size:14px;line-height:20px;color:${t.done ? "#94a3b8" : "#1e293b"};${t.done ? "text-decoration:line-through;" : ""}">${esc(t.task)}</td></tr>`).join("");
    return layout({
      title: "Cleaning checklist",
      preheader: forCleaner ? `Checklist for ${bookingRef}: ${tasks.length} tasks.` : `Here's what we'll clean on ${dateText}.`,
      eyebrow: forCleaner ? "Your job" : "Your booking",
      heading: "Cleaning checklist",
      sub: `${bookingRef} · ${service || "Cleaning"}`,
      body: `
        ${hello(String(name || "").split(" ")[0] || "there")}
        ${p(forCleaner
          ? `Here is the checklist for your job on <strong>${esc(dateText)}</strong>. It's the same list the customer has. You can tick tasks off in the Cleaniq Worker app as you go.`
          : `Here is the cleaning checklist for your booking on <strong>${esc(dateText)}</strong>. Your cleaner has the same list.`)}
        ${done ? p(`<strong>${done} of ${tasks.length}</strong> tasks are done so far.`) : ""}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #e2e8f0;border-radius:10px;border-collapse:separate;margin-bottom:24px;">${rows}</table>
        ${forCleaner ? "" : p("Anything to add or change? Just reply to this email or call/WhatsApp +44 7846 726428.", "margin-bottom:0;")}
      `,
    });
  },

  // To the team
  adminAssessmentPassedAlert: ({ applicant: a, percent, score, total, timedOut }) =>
    layout({
      title: "Assessment passed",
      preheader: `${a.fullName} passed (${percent}%). Arrange their face-to-face interview.`,
      headerBg: BRAND.dark,
      eyebrow: "Recruitment",
      heading: "Passed the assessment",
      sub: a.fullName,
      body: `
        ${p("They've been emailed that the next step is a face-to-face interview. Please contact them to arrange a day and time.")}
        ${kv([["Name", a.fullName], ["Score", `${score} of ${total} (${percent}%)${timedOut ? ", ran out of time" : ""}`], ["Phone", a.phone], ["Email", a.email], ["Postcode", a.postcode]])}
        ${button("https://www.cleaniqservices.com/admin/applicants", "Open their application", { bg: BRAND.dark })}
      `,
    }),

  adminApplicantAlert: ({ applicant: a, rows }) =>
    layout({
      title: "New job application",
      preheader: `${a.fullName} applied to join the team.`,
      headerBg: BRAND.dark,
      eyebrow: "Recruitment",
      heading: "New job application",
      sub: a.fullName,
      body: `
        ${kv(rows)}
        ${button("https://www.cleaniqservices.com/admin/applicants", "Review application", { bg: BRAND.dark })}
      `,
    }),
  adminApplicantDocsAlert: ({ applicant: a, docs, details = false }) =>
    layout({
      title: details ? "Applicant filled in details" : "Applicant documents uploaded",
      preheader: `${a.fullName} ${details ? "filled in missing details" : "uploaded documents"}.`,
      headerBg: BRAND.dark,
      eyebrow: "Recruitment",
      heading: details ? "Details filled in" : "Documents uploaded",
      sub: a.fullName,
      body: `
        ${p(`<strong>${esc(a.fullName)}</strong> (${esc(a.email)}) sent:`, "margin-bottom:10px;")}
        ${checkList(docs)}
        ${button("https://www.cleaniqservices.com/admin/applicants", "Review application", { bg: BRAND.dark })}
      `,
    }),
});


/* ---- Customer emails about their cleaner: accepted, arrived, finished ---- */
// Never the cleaner's phone number or surname: customers message their cleaner in the app.
const APP_LINKS = {
  ios: "https://apps.apple.com/gb/app/cleaniq-services/id6787302038",
  android: "https://www.cleaniqservices.com/app",
};
const cleanerFirst = (b, worker) => esc(String(worker?.firstName || b?.assignedWorkerName || "").trim().split(/\s+/)[0] || "Your cleaner");
const whenOf = (b) => {
  const d = b?.schedule?.date ? new Date(b.schedule.date) : null;
  const date = d ? d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" }) : "";
  const t = b?.schedule?.preferredTime || b?.schedule?.timeSlot || "";
  return [date, /^\d{1,2}:\d{2}/.test(t) ? t : t && t !== "Flexible" ? t : ""].filter(Boolean).join(" at ");
};
const addressOf = (b) => [b?.details?.address || b?.property?.address, b?.details?.postcode || b?.property?.postcode]
  .filter(Boolean).filter((x, i, a) => !(i === 1 && String(a[0]).includes(x))).join(", ");
const tm = (d) => (d ? new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }) : "");

// "Get the app": for customers who don't have it yet. With a coupon (Admin → Coupons → App download
// offer) it shows the code to use in the app.
const appPromo = ({ code, percent } = {}) => box(
  `<p style="margin:0 0 6px;font-size:16px;line-height:22px;font-weight:800;color:${BRAND.dark};">${code && percent ? `Get ${esc(percent)}% off in the Cleaniq app` : "Get the Cleaniq app"}</p>
   <p style="margin:0 0 14px;font-size:14px;line-height:21px;color:#475569;">Book and pay in a few taps, follow your cleaner on the day, message them and manage your cleans, all from your phone.</p>
   ${code && percent ? `<p style="margin:0 0 14px;font-size:14px;line-height:21px;color:#0f172a;">Download the app and use code <span style="display:inline-block;font-family:Consolas,'Courier New',monospace;font-weight:800;font-size:16px;letter-spacing:1px;background:#ffffff;border:1px dashed ${BRAND.green};border-radius:6px;padding:3px 9px;">${esc(code)}</span> on your next booking for <strong>${esc(percent)}% off</strong>. One use per customer.</p>` : ""}
   <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
     <td style="padding:0 8px 0 0;"><a href="${APP_LINKS.ios}" target="_blank" style="display:inline-block;background-color:#0f172a;color:#ffffff;text-decoration:none;font-family:${FONT};font-size:13px;font-weight:700;padding:11px 16px;border-radius:8px;">Download on the App Store</a></td>
     <td><a href="${APP_LINKS.android}" target="_blank" style="display:inline-block;background-color:#ffffff;color:#0f172a;text-decoration:none;font-family:${FONT};font-size:13px;font-weight:700;padding:10px 16px;border-radius:8px;border:1px solid #cbd5e1;">Get it on Android</a></td>
   </tr></table>`,
  { bg: "#f8fafc", border: "#e2e8f0", bar: BRAND.green },
);
const appOrSite = (hasApp, promo = {}) => (hasApp
  ? small("Open the Cleaniq app to follow your booking and message your cleaner.")
  : appPromo(promo));
// For emails built elsewhere (the day-before reminder): the box, or nothing if they have the app.
redesigned.appPromoBox = (promo) => (promo && promo.hasApp === false ? appPromo(promo) : "");

Object.assign(redesigned, {
  // A cleaner accepted the booking.
  cleanerAccepted: (booking, worker, { hasApp = false, promo = {} } = {}) => {
    const name = cleanerFirst(booking, worker);
    return layout({
      title: "Your cleaner is confirmed",
      preheader: `${name} will be doing your ${booking.service || "clean"}.`,
      eyebrow: "Cleaner confirmed",
      heading: `${name} is your cleaner`,
      sub: "Your booking is all set",
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p(`Good news: <strong>${name}</strong>, one of our vetted Cleaniq cleaners, has accepted your booking and will be with you as planned.`)}
        ${sectionTitle("Your booking")}
        ${kv([
          ["Reference", booking.bookingId],
          ["Service", booking.service],
          ["When", whenOf(booking) || "To be confirmed"],
          ["Address", addressOf(booking)],
        ])}
        ${sectionTitle("What happens next")}
        ${checkList([
          `We'll let you know when ${name} is on the way and when they arrive.`,
          "Please make sure we can get in (keys, door codes or someone at home).",
          "Need to change anything? Reply to this email or message us in the app.",
        ])}
        ${appOrSite(hasApp, promo)}
        ${small("For your privacy and your cleaner's, phone numbers aren't shared. Message your cleaner in the app, or reply to this email and we'll pass it on.")}
      `,
    });
  },

  // The cleaner has arrived.
  cleanerArrived: (booking, { hasApp = false, promo = {} } = {}) => {
    const name = cleanerFirst(booking);
    const at = tm(booking.jobArrivedTime || Date.now());
    return layout({
      title: "Your cleaner has arrived",
      preheader: `${name} arrived at ${at}.`,
      eyebrow: "Arrived",
      heading: `${name} has arrived`,
      sub: `Arrived at ${at}`,
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p(`<strong>${name}</strong> has arrived for your ${esc(booking.service || "clean")} and is getting started.`)}
        ${kv([
          ["Reference", booking.bookingId],
          ["Service", booking.service],
          ["Address", addressOf(booking)],
          ["Arrived", at],
        ])}
        ${p("We'll email you again as soon as your clean is finished. If anything isn't right, just reply to this email.")}
        ${appOrSite(hasApp, promo)}
      `,
    });
  },

  // The clean is finished.
  cleanFinished: (booking, { hasApp = false, promo = {}, reviewUrl = "" } = {}) => {
    const name = cleanerFirst(booking);
    const mins = Number(booking.jobDurationActual) || 0;
    const took = mins > 0 ? (mins >= 60 ? `${Math.floor(mins / 60)} h${mins % 60 ? ` ${mins % 60} min` : ""}` : `${mins} min`) : "";
    return layout({
      title: "Your clean is complete",
      preheader: `${name} has finished your ${booking.service || "clean"}.`,
      eyebrow: "All done",
      heading: "Your clean is complete",
      sub: "We hope you love the result",
      body: `
        ${hello(booking.customer?.firstName || "there")}
        ${p(`<strong>${name}</strong> has finished your ${esc(booking.service || "clean")}. Thank you for choosing Cleaniq Services.`)}
        ${kv([
          ["Reference", booking.bookingId],
          ["Service", booking.service],
          ["Address", addressOf(booking)],
          ["Started", tm(booking.jobStartTime)],
          ["Finished", tm(booking.jobEndTime)],
          ["Time taken", took],
        ])}
        ${reviewUrl ? `${p("How did we do? Your feedback helps us and your cleaner.")}${button(reviewUrl, "Leave a review")}` : ""}
        ${p("If anything isn't quite right, just reply to this email and let us know.")}
        ${appOrSite(hasApp, promo)}
      `,
    });
  },

  // A customer started booking on the website, typed their email, then left without booking.
  // Sent once, about 30 minutes later, with a link that brings back what they had filled in.
  bookingReminder: ({ name, service, regular, when, link }) =>
    layout({
      title: "Finish your booking",
      preheader: "We've kept your details, so you can pick up where you left off.",
      eyebrow: "Your booking",
      heading: "You're nearly there",
      sub: regular ? "Your regular clean is waiting" : "Your clean is waiting",
      body: `
        ${hello(String(name || "").trim().split(/\s+/)[0] || "there")}
        ${p(`You started booking ${regular ? "a regular clean" : "a clean"} with Cleaniq Services but didn't get to the end. We've kept your details, so you can pick up exactly where you left off.`)}
        ${kv([["Service", service], ["When", when]])}
        ${button(link, "Finish my booking")}
        ${p("If something didn't make sense, or you'd rather we sorted it for you, just reply to this email.")}
        ${p("Thank you,<br>The Cleaniq Services team")}
        ${small("We only send this reminder once. This link is just for you and works for 30 days.")}
      `,
    }),
});

/* ---- "Get the app" invite, sent from Admin → Customers (button on the customer's page) ---- */
// New white and green design, like the app. The picture is on the website: /email/app-hero.jpg.
const APP_HERO = "https://www.cleaniqservices.com/email/app-hero.jpg";
const APP_PLAY = "https://play.google.com/store/apps/details?id=com.cleaniq.customer";
redesigned.appInvite = ({ name, code, percent } = {}) => {
  const G = "#0F6B4C", INK = "#10201A", SUB = "#5B6A63";
  const first = esc(String(name || "").trim().split(/\s+/)[0] || "there");
  const feature = (emoji, title, text) => `
    <tr><td width="52" valign="top" style="padding:0 0 18px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="40" height="40" align="center" bgcolor="#E3F3EA" style="background-color:#E3F3EA;border-radius:12px;font-size:20px;line-height:40px;">${emoji}</td></tr></table>
    </td><td valign="top" style="padding:0 0 18px;font-family:${FONT};">
      <p style="margin:0;font-size:15px;line-height:21px;font-weight:800;color:${INK};">${title}</p>
      <p style="margin:2px 0 0;font-size:14px;line-height:20px;color:${SUB};">${text}</p>
    </td></tr>`;
  const storeBtn = (href, small, big) => `<a href="${href}" target="_blank" style="display:inline-block;background-color:#000000;color:#ffffff;text-decoration:none;border-radius:10px;padding:9px 18px;font-family:${FONT};text-align:left;min-width:132px;">
      <span style="display:block;font-size:10px;line-height:12px;color:#d1d5db;">${small}</span>
      <span style="display:block;font-size:17px;line-height:21px;font-weight:700;color:#ffffff;">${big}</span></a>`;
  const offer = code && percent ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 26px;"><tr>
      <td bgcolor="#FFF6D6" style="background-color:#FFF6D6;border:1px dashed #E0B400;border-radius:14px;padding:18px 20px;font-family:${FONT};text-align:center;">
        <p style="margin:0;font-size:13px;line-height:18px;font-weight:700;color:#7A5B00;text-transform:uppercase;letter-spacing:1.5px;">A welcome gift</p>
        <p style="margin:6px 0 10px;font-size:20px;line-height:26px;font-weight:800;color:${INK};">${esc(percent)}% off your next clean in the app</p>
        <span style="display:inline-block;font-family:Consolas,'Courier New',monospace;font-size:20px;font-weight:800;letter-spacing:2px;color:${INK};background-color:#ffffff;border-radius:8px;padding:8px 16px;">${esc(code)}</span>
        <p style="margin:10px 0 0;font-size:12px;line-height:17px;color:#7A5B00;">Type this code when you book in the app. One use per customer.</p>
      </td></tr></table>` : "";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>Get the Cleaniq Services app</title>
<style>@media only screen and (max-width:600px){.em-card{width:100%!important;border-radius:0!important}.em-pad{padding:28px 22px!important}.stack{display:block!important;width:100%!important;padding:0 0 10px!important;text-align:center!important}}</style>
</head>
<body style="margin:0;padding:0;background-color:#EEF2F0;font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#EEF2F0;">Book, follow your cleaner and manage your cleans from your phone.${code && percent ? ` Plus ${esc(percent)}% off with code ${esc(code)}.` : ""}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#EEF2F0" style="background-color:#EEF2F0;"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" class="em-card" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border-radius:20px;overflow:hidden;">
  <tr><td align="center" style="padding:26px 24px 18px;"><img src="https://www.cleaniqservices.com/email/logo-dark.png" alt="Cleaniq Services" width="150" style="display:block;width:150px;height:auto;border:0;"></td></tr>
  <tr><td bgcolor="${G}" style="background-color:${G};"><a href="https://www.cleaniqservices.com/app" target="_blank"><img src="${APP_HERO}" alt="The Cleaniq Services app" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;"></a></td></tr>
  <tr><td class="em-pad" style="padding:34px 44px 10px;font-family:${FONT};">
    <p style="margin:0;font-size:13px;line-height:18px;font-weight:800;color:${G};text-transform:uppercase;letter-spacing:2px;">The Cleaniq Services app</p>
    <h1 style="margin:8px 0 12px;font-size:28px;line-height:34px;font-weight:800;color:${INK};">Hi ${first}, your cleans are now in your pocket</h1>
    <p style="margin:0 0 26px;font-size:15px;line-height:23px;color:${SUB};">Thank you for choosing Cleaniq Services. Our free app makes everything easier, from booking to the moment your cleaner leaves.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      ${feature("&#128197;", "Book in a few taps", "Choose your clean, day and time. You see the price before you pay.")}
      ${feature("&#128205;", "Know when your cleaner is coming", "Get updates when they are on the way, when they arrive and when they finish.")}
      ${feature("&#128172;", "Message your cleaner", "Leave notes about your home or ask a quick question.")}
      ${feature("&#128260;", "Manage your regular cleans", "Move, pause or cancel a clean whenever you need to.")}
    </table>
    ${offer}
  </td></tr>
  <tr><td align="center" style="padding:0 24px 12px;">
    <p style="margin:0 0 14px;font-family:${FONT};font-size:16px;line-height:22px;font-weight:800;color:${INK};">Download it free</p>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>
      <td class="stack" style="padding:0 6px;">${storeBtn(APP_LINKS.ios, "Download on the", "App Store")}</td>
      <td class="stack" style="padding:0 6px;">${storeBtn(APP_PLAY, "GET IT ON", "Google Play")}</td>
    </tr></table>
    <p style="margin:16px 0 0;font-family:${FONT};font-size:13px;line-height:19px;color:${SUB};">Log in or create an account with this email address, and your bookings will be there.</p>
  </td></tr>
  <tr><td class="em-pad" style="padding:22px 44px 30px;font-family:${FONT};">
    <p style="margin:0;font-size:14px;line-height:21px;color:${SUB};">Any questions? Just reply to this email.<br>The Cleaniq Services team</p>
  </td></tr>
  <tr><td align="center" bgcolor="#F2F4F3" style="background-color:#F2F4F3;padding:18px 28px;font-family:${FONT};">
    <p style="margin:0 0 4px;font-size:12px;line-height:18px;color:#8A9690;">&copy; ${new Date().getFullYear()} Cleaniq Services Ltd &nbsp;&middot;&nbsp; Manchester, UK</p>
    <p style="margin:0;font-size:12px;line-height:18px;color:#8A9690;"><a href="mailto:info@cleaniqservices.com" style="color:${G};text-decoration:none;">info@cleaniqservices.com</a></p>
  </td></tr>
</table></td></tr></table>
</body></html>`;
};

module.exports = redesigned;
