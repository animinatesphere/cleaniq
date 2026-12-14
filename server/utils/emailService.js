const { Resend } = require("resend");

// Safety: Initialize Resend only if key exists, otherwise use a dummy
const resend = process.env.RESEND_API_KEY
  ? new Resend(process.env.RESEND_API_KEY)
  : null;

// Log every email the app sends so the admin Email History page can show
// (and let staff download) anything that's gone out — best-effort, never
// blocks or fails the actual send.
const logEmail = ({ to, subject, html, success }) => {
  try {
    const EmailLog = require("../models/EmailLog");
    EmailLog.create({ to, subject, html, success }).catch(() => {});
  } catch {
    // ignore — logging must never break email sending
  }
};

const wrapEmail = (body) => {
  if (body.trim().toLowerCase().startsWith("<!doctype")) return body;
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;">${body}</body>
</html>`;
};

const sendEmail = async ({ to, subject, html, text: plainText, attachments, from: fromOverride, replyTo, isCampaign = false }) => {
  try {
    if (!resend) {
      console.error("❌ EMAIL ERROR: RESEND_API_KEY is missing in .env");
      logEmail({ to, subject, html: html || plainText, success: false });
      return false;
    }

    // Skip sending to unsubscribed customers
    try {
      const Customer = require("../models/Customer");
      const cust = await Customer.findOne({ email: to.toLowerCase() }).select("emailUnsubscribed").lean();
      if (cust?.emailUnsubscribed) {
        console.log(`📭 Skipping email to ${to} — customer has unsubscribed`);
        return false;
      }
    } catch {}

    console.log(`📧 Resend: Attempting to send email to: ${to}...`);

    const fromAddress = fromOverride ||
      (isCampaign
        ? "Cleaniq Services <info@cleaniqservices.com>"
        : "Cleaniq Services <noreply@cleaniqservices.com>");

    const payload = { from: fromAddress, to, subject };

    // Campaign emails with plain text: send text-only so Gmail treats them as
    // personal messages and delivers to inbox rather than Promotions.
    if (isCampaign && plainText) {
      payload.text = plainText;
    } else {
      payload.html = wrapEmail(html || "");
      // Only add List-Unsubscribe headers on transactional emails — these
      // headers explicitly signal bulk mail to Gmail and trigger Promotions.
      if (!isCampaign) {
        const unsubUrl = `https://api.cleaniqservices.com/api/unsubscribe?email=${encodeURIComponent(to)}`;
        payload.headers = {
          "List-Unsubscribe": `<${unsubUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        };
      }
    }

    if (attachments && attachments.length > 0)
      payload.attachments = attachments;
    if (replyTo) payload.reply_to = replyTo; // e.g. quote requests: "Reply" goes to the customer
    const { data, error } = await resend.emails.send(payload);

    if (error) {
      console.error("❌ RESEND ERROR DETAILS:", JSON.stringify(error, null, 2));
      logEmail({ to, subject, html: html || plainText, success: false });
      return false;
    }

    console.log("✅ Email sent successfully! ID:", data.id);
    logEmail({ to, subject, html: payload.html || `<pre>${plainText}</pre>`, success: true });
    return true;
  } catch (error) {
    console.error("❌ CRITICAL EMAIL ERROR:", error);
    logEmail({ to, subject, html: html || plainText, success: false });
    return false;
  }
};

// ─── Universal booking status-update email (defined before templates to
// avoid any runtime-order issue with complex nested template literals) ────
function buildBookingStatusUpdateEmail(booking) {
  var STATUS = {
    Confirmed: {
      accent: "#059669",
      bg: "#f0fdf4",
      border: "#a7f3d0",
      badge: "#dcfce7",
      badgeText: "#166534",
      emoji: "✅",
      headline: "Booking Confirmed!",
      sub: "We're looking forward to seeing you.",
      body: 'Your booking has been <strong style="color:#059669;">confirmed</strong>. We\'ll be there on the scheduled date.',
    },
    Pending: {
      accent: "#d97706",
      bg: "#fffbeb",
      border: "#fde68a",
      badge: "#fef3c7",
      badgeText: "#92400e",
      emoji: "⏳",
      headline: "Booking Received",
      sub: "We've got your booking request.",
      body: 'Your booking is currently <strong style="color:#d97706;">pending</strong>. We will confirm it shortly.',
    },
    Assigned: {
      accent: "#2563eb",
      bg: "#eff6ff",
      border: "#bfdbfe",
      badge: "#dbeafe",
      badgeText: "#1e40af",
      emoji: "👤",
      headline: "Cleaner Assigned",
      sub: "A cleaner has been allocated to your job.",
      body: 'Great news - a cleaner has been <strong style="color:#2563eb;">assigned</strong> to your booking and will be with you on the scheduled date.',
    },
    Arrived: {
      accent: "#0891b2",
      bg: "#ecfeff",
      border: "#a5f3fc",
      badge: "#cffafe",
      badgeText: "#155e75",
      emoji: "📍",
      headline: "Cleaner Has Arrived",
      sub: "Your cleaner is on-site.",
      body: 'Your cleaner has <strong style="color:#0891b2;">arrived</strong> at the property and will begin shortly.',
    },
    "In Progress": {
      accent: "#ea580c",
      bg: "#fff7ed",
      border: "#fed7aa",
      badge: "#ffedd5",
      badgeText: "#7c2d12",
      emoji: "🧹",
      headline: "Cleaning In Progress",
      sub: "Your clean is underway.",
      body: "Your cleaning service is now <strong style=\"color:#ea580c;\">in progress</strong>. We'll let you know when it's done.",
    },
    Cancelled: {
      accent: "#dc2626",
      bg: "#fef2f2",
      border: "#fecaca",
      badge: "#fee2e2",
      badgeText: "#991b1b",
      emoji: "❌",
      headline: "Booking Cancelled",
      sub: "We're sorry to see this booking go.",
      body: 'Your booking has been <strong style="color:#dc2626;">cancelled</strong>. If this was a mistake or you\'d like to rebook, please get in touch.',
    },
  };

  var cfg = STATUS[booking.status] || {
    accent: "#475569",
    bg: "#f8fafc",
    border: "#e2e8f0",
    badge: "#f1f5f9",
    badgeText: "#334155",
    emoji: "📋",
    headline: "Booking " + booking.status,
    sub: "Your booking status has been updated.",
    body:
      "Your booking status has been updated to <strong>" +
      booking.status +
      "</strong>.",
  };

  var firstName =
    booking.customer && booking.customer.firstName
      ? booking.customer.firstName
      : "there";
  var bookingId = booking.bookingId || "";
  var service = booking.service || "Cleaning Service";
  var status = booking.status || "";
  var dateStr = "";
  if (booking.schedule && booking.schedule.date) {
    try {
      dateStr = new Date(booking.schedule.date).toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    } catch (e) {
      dateStr = "";
    }
  }
  var timeSlot =
    booking.schedule && booking.schedule.timeSlot
      ? booking.schedule.timeSlot
      : "";
  var address =
    booking.details && booking.details.address ? booking.details.address : "";
  var amount =
    booking.payment && booking.payment.amount
      ? "£" + booking.payment.amount
      : "";

  var dateRow = dateStr
    ? '<tr style="border-bottom:1px solid ' +
      cfg.border +
      ';">' +
      '<td style="padding:11px 0;font-size:13px;color:#64748b;font-weight:600;">Date</td>' +
      '<td style="padding:11px 0;font-size:13px;color:#0f172a;font-weight:700;text-align:right;">' +
      dateStr +
      "</td>" +
      "</tr>"
    : "";

  var timeRow = timeSlot
    ? '<tr style="border-bottom:1px solid ' +
      cfg.border +
      ';">' +
      '<td style="padding:11px 0;font-size:13px;color:#64748b;font-weight:600;">Time Slot</td>' +
      '<td style="padding:11px 0;font-size:13px;color:#0f172a;font-weight:700;text-align:right;">' +
      timeSlot +
      "</td>" +
      "</tr>"
    : "";

  var addrRow = address
    ? '<tr style="border-bottom:1px solid ' +
      cfg.border +
      ';">' +
      '<td style="padding:11px 0;font-size:13px;color:#64748b;font-weight:600;">Address</td>' +
      '<td style="padding:11px 0;font-size:13px;color:#0f172a;font-weight:700;text-align:right;">' +
      address +
      "</td>" +
      "</tr>"
    : "";

  var amtRow = amount
    ? "<tr>" +
      '<td style="padding:11px 0;font-size:13px;color:#64748b;font-weight:600;">Amount</td>' +
      '<td style="padding:11px 0;font-size:13px;color:#0f172a;font-weight:700;text-align:right;">' +
      amount +
      "</td>" +
      "</tr>"
    : "";

  return (
    "<div style=\"font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;\">" +
    '<div style="background:#0F172A;padding:36px 40px;text-align:center;">' +
    '<img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq" style="width:90px;height:auto;border-radius:10px;margin-bottom:18px;" />' +
    '<div style="display:inline-block;background:' +
    cfg.badge +
    ";border:1px solid " +
    cfg.border +
    ';border-radius:50px;padding:6px 18px;margin-bottom:14px;">' +
    '<span style="font-size:12px;font-weight:800;color:' +
    cfg.badgeText +
    ';text-transform:uppercase;letter-spacing:1px;">' +
    cfg.emoji +
    " " +
    status +
    "</span>" +
    "</div>" +
    '<h1 style="margin:0;color:#fff;font-size:24px;font-weight:900;letter-spacing:-0.5px;">' +
    cfg.headline +
    "</h1>" +
    '<p style="margin:8px 0 0;color:#94a3b8;font-size:13px;">' +
    cfg.sub +
    "</p>" +
    "</div>" +
    '<div style="padding:36px 40px;color:#1e293b;line-height:1.75;">' +
    '<p style="margin:0 0 16px;font-size:15px;">Hi ' +
    firstName +
    ",</p>" +
    '<p style="margin:0 0 28px;font-size:14px;color:#475569;">' +
    cfg.body +
    "</p>" +
    '<div style="background:' +
    cfg.bg +
    ";border:1.5px solid " +
    cfg.border +
    ';border-radius:16px;padding:24px;margin-bottom:24px;">' +
    '<p style="margin:0 0 3px;font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:1.2px;">Booking Reference</p>' +
    '<p style="margin:0 0 20px;font-size:22px;font-weight:900;color:#0F172A;letter-spacing:-0.5px;">' +
    bookingId +
    "</p>" +
    '<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">' +
    '<tr style="border-bottom:1px solid ' +
    cfg.border +
    ';">' +
    '<td style="padding:11px 0;font-size:13px;color:#64748b;font-weight:600;">Service</td>' +
    '<td style="padding:11px 0;font-size:13px;color:#0f172a;font-weight:700;text-align:right;">' +
    service +
    "</td>" +
    "</tr>" +
    dateRow +
    timeRow +
    addrRow +
    amtRow +
    "</table>" +
    "</div>" +
    '<p style="margin:0 0 24px;font-size:13px;color:#64748b;line-height:1.7;">Questions or changes? Reply to this email or reach us at <a href="mailto:info@cleaniqservices.com" style="color:' +
    cfg.accent +
    ';font-weight:700;">info@cleaniqservices.com</a>.</p>' +
    '<div style="text-align:center;">' +
    '<a href="https://cleaniqservices.com" style="display:inline-block;background:#0F172A;color:#6EE7B7;padding:13px 32px;border-radius:12px;text-decoration:none;font-weight:800;font-size:13px;">Visit Cleaniq Services</a>' +
    "</div>" +
    "</div>" +
    '<div style="background:#f8fafc;padding:20px 40px;text-align:center;border-top:1px solid #f1f5f9;">' +
    '<p style="margin:0;font-size:11px;color:#94a3b8;">© 2026 Cleaniq Services · Professional Cleaning You Can Trust</p>' +
    '<p style="margin:4px 0 0;font-size:11px;color:#cbd5e1;">Questions? <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;">info@cleaniqservices.com</a></p>' +
    "</div>" +
    "</div>"
  );
}
 buildBookingStatusUpdateEmail = require("./cleaniqStatusEmail");
// Templates
const templates = {
  bookingConfirmation: (booking) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Booking Confirmed — Cleaniq Services</title>
<style>
  @media only screen and (max-width:600px){
    .em-card{width:100%!important;border-radius:0!important}
    .em-pad{padding:28px 22px!important}
    .em-hpad{padding:32px 22px!important}
    .em-fpad{padding:20px 22px!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef0f3;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f3">
<tr><td align="center" style="padding:32px 12px;">

  <table class="em-card" width="600" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.07);">

    <!-- HEADER -->
    <tr>
      <td class="em-hpad" style="background-color:#0A5C43;padding:44px 48px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" width="70" style="border-radius:10px;display:block;margin:0 auto 18px;" />
        <p style="margin:0;color:#6EE7B7;font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">Booking Confirmed</p>
        <h1 style="margin:8px 0 0;color:#ffffff;font-size:26px;font-weight:800;letter-spacing:-0.5px;">Your clean is all set!</h1>
        <p style="margin:10px 0 0;color:rgba(255,255,255,0.6);font-size:14px;">Thank you for choosing Cleaniq Services</p>
      </td>
    </tr>

    <!-- BODY -->
    <tr>
      <td class="em-pad" style="padding:40px 48px;">

        <p style="margin:0 0 26px;font-size:15px;color:#1e293b;line-height:1.7;">Hi <strong>${booking.customer.firstName}</strong>,<br>Your appointment is confirmed. Here are your booking details:</p>

        <!-- Reference badge -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
          <tr>
            <td style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:16px 20px;">
              <p style="margin:0 0 3px;font-size:10px;font-weight:700;color:#166534;letter-spacing:2px;text-transform:uppercase;">Booking Reference</p>
              <p style="margin:0;font-size:20px;font-weight:800;color:#0A5C43;letter-spacing:0.5px;">${booking.bookingId}</p>
            </td>
          </tr>
        </table>

        <!-- Booking details -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;margin-bottom:28px;font-size:13px;">
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;width:36%;">Service</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.service}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Date</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${new Date(booking.schedule.date).toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Time</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.schedule.timeSlot}${booking.schedule.preferredTime ? " &nbsp;&middot;&nbsp; Pref: " + booking.schedule.preferredTime : ""}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Frequency</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.details.frequency}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Duration</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.details.duration} hours</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;">Address</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;">${booking.details.address}${booking.details.postcode && !booking.details.address.toLowerCase().includes(booking.details.postcode.toLowerCase()) ? ", " + booking.details.postcode : ""}</td>
          </tr>
        </table>

        <!-- Property details (conditional) -->
        ${(booking.details.extras && booking.details.extras.length > 0) || booking.details.Bedroom !== undefined || booking.details.Bathroom !== undefined || booking.details.Kitchen !== undefined || booking.details["Living Room"] !== undefined ? `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
          <tr><td style="padding-bottom:10px;font-size:10px;font-weight:700;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">Property Details</td></tr>
          ${booking.details.Bedroom !== undefined ? `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; <strong>Bedrooms:</strong> ${booking.details.Bedroom}</td></tr>` : ""}
          ${booking.details.Bathroom !== undefined ? `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; <strong>Bathrooms:</strong> ${booking.details.Bathroom}</td></tr>` : ""}
          ${booking.details.Kitchen !== undefined ? `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; <strong>Kitchens:</strong> ${booking.details.Kitchen}</td></tr>` : ""}
          ${booking.details["Living Room"] !== undefined ? `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; <strong>Living Rooms:</strong> ${booking.details["Living Room"]}</td></tr>` : ""}
          ${(booking.details.extras || []).map((e) => `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; ${typeof e === "object" && e !== null ? e.name + (e.qty > 1 ? " &times;" + e.qty : "") : e}</td></tr>`).join("")}
        </table>` : ""}

        <!-- Total paid -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:32px;">
          <tr>
            <td style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:20px;text-align:center;">
              <p style="margin:0 0 4px;font-size:10px;font-weight:700;color:#64748b;letter-spacing:2px;text-transform:uppercase;">Total Paid</p>
              <p style="margin:0;font-size:34px;font-weight:800;color:#0A5C43;">&#163;${booking.payment.amount}</p>
            </td>
          </tr>
        </table>

        <!-- CTA -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td align="center">
              <a href="https://cleaniqservices.com" style="display:inline-block;background-color:#0A5C43;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:15px 38px;border-radius:8px;letter-spacing:0.2px;">View My Booking</a>
            </td>
          </tr>
        </table>

      </td>
    </tr>

    <!-- FOOTER -->
    <tr>
      <td class="em-fpad" style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 48px;text-align:center;">
        <p style="margin:0 0 4px;font-size:12px;color:#94a3b8;">&copy; 2026 Cleaniq Services Ltd &nbsp;&middot;&nbsp; Manchester, UK</p>
        <p style="margin:0;font-size:12px;color:#94a3b8;">Questions? <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;text-decoration:none;">info@cleaniqservices.com</a></p>
      </td>
    </tr>

  </table>
</td></tr>
</table>
</body>
</html>`,

  invoiceReceipt: (booking) => {
    const { buildBookingInvoiceHtml } = require("./invoiceHtml");
    const downloadUrl = `https://api.cleaniqservices.com/api/bookings/${booking._id}/invoice`;
    return buildBookingInvoiceHtml(booking, {
      includeDownloadButton: true,
      downloadUrl,
      customerEmail: booking.customer?.email || "",
    });
  },

  _invoiceReceiptOld: (booking) => {
    // kept for reference only — no longer called
    return `<!DOCTYPE html>
<html lang="en"><head>
  <meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>Invoice ${booking.bookingId} — Cleaniq Services</title>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,'Helvetica Neue',sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 16px;">
<tr><td align="center">
<table width="640" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border-radius:6px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,0.09);">

  <!-- HEADER -->
  <tr><td style="background:#0A5C43;padding:32px 44px 26px;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td valign="middle">
        <p style="margin:0;font-size:22px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;line-height:1;">Cleaniq Services</p>
        <p style="margin:5px 0 0;font-size:9px;font-weight:800;color:rgba(255,255,255,0.5);text-transform:uppercase;letter-spacing:2px;">Professional Cleaning Services</p>
      </td>
      <td valign="middle" align="right">
        <p style="margin:0;font-size:34px;font-weight:900;color:#ffffff;letter-spacing:-1px;line-height:1;">INVOICE</p>
        <p style="margin:6px 0 0;font-size:13px;font-weight:700;color:#6EE7B7;">${booking.bookingId}</p>
        <span style="display:inline-block;margin-top:10px;background:#6EE7B7;color:#064e3b;font-size:9px;font-weight:900;text-transform:uppercase;letter-spacing:1.5px;padding:4px 14px;border-radius:999px;">&#10003; PAID IN FULL</span>
      </td>
    </tr></table>
  </td></tr>

  <!-- META BAR -->
  <tr><td style="background:#f0fdf4;border-top:3px solid #0A5C43;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="padding:11px 18px;border-right:1px solid #bbf7d0;width:25%;">
        <p style="margin:0 0 3px;font-size:7px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;">Invoice #</p>
        <p style="margin:0;font-size:11px;font-weight:700;color:#0f172a;">${booking.bookingId}</p>
      </td>
      <td style="padding:11px 18px;border-right:1px solid #bbf7d0;width:25%;">
        <p style="margin:0 0 3px;font-size:7px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;">Issue Date</p>
        <p style="margin:0;font-size:11px;font-weight:700;color:#0f172a;">${issueDate}</p>
      </td>
      <td style="padding:11px 18px;border-right:1px solid #bbf7d0;width:25%;">
        <p style="margin:0 0 3px;font-size:7px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;">Service Date</p>
        <p style="margin:0;font-size:11px;font-weight:700;color:#0f172a;">${serviceDate}</p>
      </td>
      <td style="padding:11px 18px;width:25%;">
        <p style="margin:0 0 3px;font-size:7px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;">Status</p>
        <p style="margin:0;font-size:11px;font-weight:800;color:#16a34a;">&#10003; Paid</p>
      </td>
    </tr></table>
  </td></tr>

  <!-- BILLING INFO -->
  <tr><td style="padding:28px 44px 24px;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td valign="top" width="50%" style="padding-right:16px;">
        <p style="margin:0 0 8px;font-size:8px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;border-bottom:2px solid #d1fae5;padding-bottom:5px;">Billed To</p>
        <p style="margin:0;font-size:15px;font-weight:800;color:#0f172a;">${booking.customer.firstName} ${booking.customer.lastName}</p>
        <p style="margin:3px 0 0;font-size:12px;color:#64748b;">${booking.customer.email}</p>
        ${booking.customer.phone ? `<p style="margin:2px 0 0;font-size:12px;color:#64748b;">${booking.customer.phone}</p>` : ""}
        ${booking.details?.address ? `<p style="margin:4px 0 0;font-size:12px;color:#64748b;line-height:1.5;">${booking.details.address}${booking.details.postcode ? ", " + booking.details.postcode : ""}</p>` : ""}
      </td>
      <td valign="top" width="50%" align="right" style="padding-left:16px;">
        <p style="margin:0 0 8px;font-size:8px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;border-bottom:2px solid #d1fae5;padding-bottom:5px;">From</p>
        <p style="margin:0;font-size:15px;font-weight:800;color:#0f172a;">Cleaniq Services Ltd</p>
        <p style="margin:3px 0 0;font-size:12px;color:#64748b;">info@cleaniqservices.com</p>
        <p style="margin:2px 0 0;font-size:12px;color:#64748b;">+44 7846 726428</p>
        <p style="margin:2px 0 0;font-size:12px;color:#64748b;">cleaniqservices.com</p>
      </td>
    </tr></table>
  </td></tr>

  <!-- LINE ITEMS -->
  <tr><td style="padding:0 44px;">
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid #e2e8f0;">
      <thead>
        <tr style="background:#0f172a;">
          <th style="padding:12px 16px;font-size:8px;font-weight:800;color:#6ee7b7;text-transform:uppercase;letter-spacing:1px;text-align:left;">Service Description</th>
          <th style="padding:12px 16px;font-size:8px;font-weight:800;color:#6ee7b7;text-transform:uppercase;letter-spacing:1px;text-align:center;width:100px;">${isFlat ? "Type" : "Duration"}</th>
          <th style="padding:12px 16px;font-size:8px;font-weight:800;color:#6ee7b7;text-transform:uppercase;letter-spacing:1px;text-align:right;width:110px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr style="background:#ffffff;">
          <td style="padding:16px;font-size:13px;font-weight:700;color:#0f172a;border-bottom:1px solid #f1f5f9;">
            ${booking.service}
            ${booking.details?.frequency ? `<br><span style="font-size:11px;color:#64748b;font-weight:500;">Frequency: ${booking.details.frequency}</span>` : ""}
            ${booking.details?.address ? `<br><span style="font-size:11px;color:#64748b;font-weight:500;">&#128205; ${booking.details.address}${booking.details.postcode ? ", " + booking.details.postcode : ""}</span>` : ""}
          </td>
          <td style="padding:16px;font-size:13px;color:#334155;font-weight:600;text-align:center;border-bottom:1px solid #f1f5f9;">${isFlat ? "Flat Rate" : `${booking.details?.duration || "N/A"} hrs`}</td>
          <td style="padding:16px;font-size:14px;font-weight:800;color:#0f172a;text-align:right;border-bottom:1px solid #f1f5f9;">&#163;${amount}</td>
        </tr>
      </tbody>
    </table>
  </td></tr>

  <!-- TOTAL -->
  <tr><td style="padding:16px 44px 28px;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td></td>
      <td style="width:220px;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#0A5C43;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="padding:14px 18px;font-size:10px;font-weight:800;color:rgba(255,255,255,0.7);text-transform:uppercase;letter-spacing:1px;">Total Paid</td>
            <td style="padding:14px 18px;font-size:22px;font-weight:900;color:#ffffff;text-align:right;">&#163;${amount}</td>
          </tr>
        </table>
      </td>
    </tr></table>
  </td></tr>

  <!-- THANK YOU + REVIEW -->
  <tr><td style="padding:0 44px 28px;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="background:#f0fdf4;border:1px solid #86efac;border-radius:12px;padding:24px;text-align:center;">
        <p style="margin:0;font-size:16px;font-weight:800;color:#065f46;">Thank you for choosing Cleaniq Services! &#127775;</p>
        <p style="margin:8px 0 16px;font-size:13px;color:#059669;">We hope you&#39;re delighted with your clean. We&#39;d love a review!</p>
        <a href="https://g.page/r/CTGJLR1Z7dySEBM/review" style="display:inline-block;background:#059669;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:800;font-size:13px;">Leave a Review &#11088;</a>
      </td>
    </tr></table>
  </td></tr>

  <!-- DOWNLOAD BUTTON -->
  <tr><td style="padding:0 44px 32px;text-align:center;">
    <a href="https://api.cleaniqservices.com/api/bookings/${booking._id}/invoice" style="display:inline-block;background:#0f172a;color:#6EE7B7;padding:16px 40px;border-radius:10px;text-decoration:none;font-weight:800;font-size:14px;letter-spacing:0.5px;">&#11015; Download PDF Receipt</a>
  </td></tr>

  <!-- FOOTER -->
  <tr><td style="background:#0A5C43;padding:20px 44px;text-align:center;">
    <p style="margin:0;font-size:13px;font-weight:800;color:#ffffff;">Thank you for choosing Cleaniq Services</p>
    <p style="margin:4px 0 0;font-size:11px;color:rgba(255,255,255,0.6);">We&#39;re committed to delivering a spotless clean every time.</p>
  </td></tr>
  <tr><td style="background:#0f172a;padding:16px 44px;text-align:center;">
    <p style="margin:0;font-size:11px;color:#64748b;font-weight:600;">Cleaniq Services Limited</p>
    <p style="margin:4px 0 0;font-size:10px;color:#475569;">info@cleaniqservices.com &nbsp;&middot;&nbsp; cleaniqservices.com &nbsp;&middot;&nbsp; +44 7846 726428</p>
    <p style="margin:6px 0 0;font-size:9px;color:#334155;">&copy; ${new Date().getFullYear()} Cleaniq Services. All rights reserved.</p>
  </td></tr>

</table>
</td></tr></table>
</body></html>`;
  },

  invoiceAwaitingPayment: (booking) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>Invoice ${booking.bookingId} — Cleaniq Services</title>
  <style>
    @media only screen and (max-width:600px){
      .card{width:100%!important}
      .pad{padding:24px 20px!important}
    }
  </style>
</head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,'Helvetica Neue',sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:40px 16px;">
<tr><td align="center">
<table class="card" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;background:#fff;border-radius:4px;overflow:hidden;box-shadow:0 2px 16px rgba(0,0,0,0.08);">

  <!-- HEADER -->
  <tr><td style="background:#0A5C43;padding:36px 48px 28px;" class="pad">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td valign="middle">
        <p style="margin:0;font-size:22px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;line-height:1;">Cleaniq Services</p>
        <p style="margin:4px 0 0;font-size:9px;font-weight:800;color:rgba(255,255,255,0.55);text-transform:uppercase;letter-spacing:2px;">Professional Cleaning Services</p>
      </td>
      <td valign="middle" align="right">
        <p style="margin:0;font-size:34px;font-weight:900;color:#ffffff;letter-spacing:-1px;line-height:1;">INVOICE</p>
        <p style="margin:6px 0 0;font-size:13px;font-weight:700;color:#6EE7B7;">${booking.bookingId}</p>
        <table cellpadding="0" cellspacing="0" align="right" style="margin-top:10px;">
          <tr><td style="background:#fef3c7;border:1.5px solid #fde68a;border-radius:20px;padding:5px 16px;">
            <span style="font-size:10px;font-weight:900;color:#92400e;text-transform:uppercase;letter-spacing:1px;">&#9203; AWAITING PAYMENT</span>
          </td></tr>
        </table>
      </td>
    </tr></table>
  </td></tr>

  <!-- BILLING INFO -->
  <tr><td style="padding:36px 48px 0;" class="pad">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td valign="top" width="50%" style="padding-right:20px;">
        <p style="margin:0 0 8px;font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:2px;">Billed To</p>
        <p style="margin:0;font-size:18px;font-weight:800;color:#0F172A;">${booking.customer.firstName} ${booking.customer.lastName}</p>
        <p style="margin:5px 0 0;font-size:14px;color:#64748b;">${booking.customer.email}</p>
        ${booking.customer.phone ? `<p style="margin:3px 0 0;font-size:14px;color:#64748b;">${booking.customer.phone}</p>` : ""}
        ${booking.details?.address ? `<p style="margin:5px 0 0;font-size:14px;color:#64748b;">${booking.details.address}${booking.details.postcode ? ", " + booking.details.postcode : ""}</p>` : ""}
      </td>
      <td valign="top" align="right">
        <p style="margin:0 0 8px;font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:2px;">Invoice Details</p>
        <table cellpadding="3" cellspacing="0" align="right">
          <tr><td style="font-size:13px;color:#64748b;text-align:right;">Issue Date:</td><td style="font-size:13px;font-weight:700;color:#0F172A;padding-left:14px;">${new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;text-align:right;">Service Date:</td><td style="font-size:13px;font-weight:700;color:#0F172A;padding-left:14px;">${new Date(booking.schedule?.date || Date.now()).toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" })}</td></tr>
          <tr><td style="font-size:13px;color:#64748b;text-align:right;">Time Slot:</td><td style="font-size:13px;font-weight:700;color:#0F172A;padding-left:14px;">${booking.schedule?.timeSlot || "N/A"}</td></tr>
        </table>
      </td>
    </tr></table>
  </td></tr>

  <!-- DIVIDER -->
  <tr><td style="padding:28px 48px 0;"><table width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:2px solid #f1f5f9;font-size:0;">&nbsp;</td></tr></table></td></tr>

  <!-- LINE ITEMS -->
  <tr><td style="padding:0 48px;" class="pad">
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
      <thead>
        <tr style="background:#0F172A;">
          <th style="padding:14px 16px;text-align:left;font-size:11px;font-weight:800;color:#6EE7B7;text-transform:uppercase;letter-spacing:1px;">Service Description</th>
          <th style="padding:14px 16px;text-align:center;font-size:11px;font-weight:800;color:#6EE7B7;text-transform:uppercase;letter-spacing:1px;">${booking.payment?.billingType === "flat" ? "Type" : "Duration"}</th>
          <th style="padding:14px 16px;text-align:right;font-size:11px;font-weight:800;color:#6EE7B7;text-transform:uppercase;letter-spacing:1px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:20px 16px;">
            <p style="margin:0;font-size:15px;font-weight:700;color:#0F172A;">${booking.service}</p>
            ${booking.details?.frequency ? `<p style="margin:4px 0 0;font-size:13px;color:#64748b;">Frequency: ${booking.details.frequency}</p>` : ""}
            ${booking.details?.address ? `<p style="margin:4px 0 0;font-size:13px;color:#64748b;">&#128205; ${booking.details.address}${booking.details.postcode && !booking.details.address.toLowerCase().includes(booking.details.postcode.toLowerCase()) ? ", " + booking.details.postcode : ""}</p>` : ""}
          </td>
          <td style="padding:20px 16px;text-align:center;font-size:14px;color:#334155;font-weight:600;">${booking.payment?.billingType === "flat" ? "Flat Rate" : `${booking.details?.duration || "N/A"} hrs`}</td>
          <td style="padding:20px 16px;text-align:right;font-size:16px;font-weight:800;color:#0F172A;">&#163;${booking.payment.amount}</td>
        </tr>
      </tbody>
    </table>
  </td></tr>

  <!-- TOTALS -->
  <tr><td style="padding:0 48px 32px;" class="pad">
    <table width="100%" cellpadding="0" cellspacing="0">
      <tr><td style="padding:12px 16px;text-align:right;font-size:14px;color:#64748b;">Subtotal</td><td style="padding:12px 16px;text-align:right;font-size:14px;font-weight:700;color:#334155;white-space:nowrap;">&#163;${booking.payment.amount}</td></tr>
      <tr><td style="padding:4px 16px 16px;text-align:right;font-size:14px;color:#64748b;border-bottom:1px solid #e2e8f0;">VAT (0%)</td><td style="padding:4px 16px 16px;text-align:right;font-size:14px;font-weight:700;color:#334155;border-bottom:1px solid #e2e8f0;">&#163;0.00</td></tr>
    </table>
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-top:4px;">
      <tr><td style="background:#0A5C43;padding:22px 24px;border-radius:0 0 8px 8px;">
        <table width="100%" cellpadding="0" cellspacing="0"><tr>
          <td style="font-size:15px;font-weight:800;color:rgba(255,255,255,0.75);text-transform:uppercase;letter-spacing:1px;">Amount Due</td>
          <td style="text-align:right;font-size:36px;font-weight:900;color:#ffffff;letter-spacing:-1px;line-height:1;">&#163;${booking.payment.amount}</td>
        </tr></table>
      </td></tr>
    </table>
  </td></tr>

  <!-- PAYMENT NOTE -->
  <tr><td style="padding:0 48px 32px;" class="pad">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="background:#f0fdf4;border:1px solid #86efac;border-radius:12px;padding:24px;">
        <p style="margin:0;font-size:16px;font-weight:800;color:#065f46;">Payment Due</p>
        <p style="margin:8px 0 0;font-size:14px;color:#059669;line-height:1.6;">Your cleaning has been completed. Please arrange payment at your earliest convenience. Contact us at <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;font-weight:700;">info@cleaniqservices.com</a> with any queries.</p>
      </td>
    </tr></table>
  </td></tr>

  <!-- FOOTER -->
  <tr><td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:24px 48px;text-align:center;">
    <p style="margin:0;font-size:13px;font-weight:600;color:#64748b;">Cleaniq Services Limited</p>
    <p style="margin:4px 0 0;font-size:12px;color:#94a3b8;">cleaniqservices.com &middot; support@cleaniqservices.com</p>
    <p style="margin:8px 0 0;font-size:11px;color:#cbd5e1;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
  </td></tr>

</table>
</td></tr></table>
</body></html>`,

  applicantReceived: (applicantName, role) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e2e8f0; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 40px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 120px; height: auto; margin-bottom: 20px; border-radius: 12px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 24px;">Application Received</h1>
      </div>
      <div style="padding: 40px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 20px; margin-top: 0; color: #0F172A;">Hello ${applicantName},</h2>
        <p>Thank you for your interest in joining the Cleaniq team. We've received your application for the <strong>${role}</strong> position.</p>
        <p>Our recruitment team will review your profile and get back to you if your skills match our current needs.</p>
        <div style="margin-top: 30px; padding: 20px; background-color: #f8fafc; border-radius: 16px; border: 1px solid #f1f5f9; text-align: center;">
          <p style="margin: 0; font-size: 14px; color: #64748b;">Status: <strong>Under Review</strong></p>
        </div>
      </div>
    </div>
  `,

  hiredAlert: (applicantName) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #6EE7B7; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 40px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 120px; height: auto; margin-bottom: 20px; border-radius: 12px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 28px;">Welcome to the Team! 🎉</h1>
      </div>
      <div style="padding: 40px; color: #1e293b; line-height: 1.6; text-align: center;">
        <h2 style="font-size: 24px; margin-top: 0; color: #0F172A;">Congratulations ${applicantName}!</h2>
        <p style="font-size: 16px;">We are thrilled to inform you that you have been <strong>HIRED</strong> to join Cleaniq Services.</p>
        <p>Expect an onboarding email from our HR department shortly.</p>
      </div>
    </div>
  `,

  adminNewApplicantAlert: (applicantName, role, email, phone) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0F172A; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 30px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 10px; border-radius: 8px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 24px;">New Staff Application 👷‍♂️</h1>
      </div>
      <div style="padding: 30px; color: #1e293b;">
        <div style="background-color: #f8fafc; padding: 20px; border-radius: 16px; border: 1px solid #edf2f7;">
          <p style="margin: 5px 0; font-size: 14px;"><strong>Applicant:</strong> ${applicantName}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Position:</strong> ${role}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Email:</strong> ${email}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Phone:</strong> ${phone}</p>
        </div>
        <div style="text-align: center; margin-top: 30px;">
          <a href="https://cleaniqservices.com/admin/recruitment" style="display: inline-block; background-color: #0F172A; color: white; padding: 15px 30px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 13px;">Review Application</a>
        </div>
      </div>
    </div>
  `,

  adminNewBookingAlert: (booking) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0F172A; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 30px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 10px; border-radius: 8px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 24px;">New Booking Received! 🚨</h1>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.5;">
        <div style="display: flex; justify-content: space-between; border-bottom: 1px solid #edf2f7; padding-bottom: 15px; margin-bottom: 20px;">
          <div>
            <p style="margin: 0; font-size: 10px; color: #94a3b8; font-weight: 800; text-transform: uppercase;">Reference</p>
            <p style="margin: 0; font-size: 16px; font-weight: 800; color: #0F172A;">${booking.bookingId}</p>
          </div>
          <div style="text-align: right;">
            <p style="margin: 0; font-size: 10px; color: #94a3b8; font-weight: 800; text-transform: uppercase;">Amount</p>
            <p style="margin: 0; font-size: 16px; font-weight: 800; color: #0F172A;">£${booking.payment.amount}</p>
          </div>
        </div>

        <h3 style="font-size: 14px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Customer Info</h3>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Name:</strong> ${booking.customer.firstName} ${booking.customer.lastName}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Email:</strong> ${booking.customer.email}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Phone:</strong> ${booking.customer.phone}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Service Address:</strong> ${booking.details.address}${booking.details.postcode && !booking.details.address.toLowerCase().includes(booking.details.postcode.toLowerCase()) ? ", " + booking.details.postcode : ""}</p>

        <h3 style="font-size: 14px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-top: 25px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Service Details</h3>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Service:</strong> ${booking.service}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Date:</strong> ${new Date(booking.schedule.date).toDateString()}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Time:</strong> ${booking.schedule.timeSlot}${booking.schedule.preferredTime ? " (Requested Arrival: " + booking.schedule.preferredTime + ")" : ""}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Frequency:</strong> ${booking.details.frequency}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Duration:</strong> ${booking.details.duration} Hours</p>

        <h3 style="font-size: 14px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-top: 25px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Requirements & Property Details</h3>
        <ul style="margin: 0; padding-left: 20px; font-size: 14px;">
          ${(booking.details.extras || []).map((e) => `<li style="margin-bottom: 5px;">${typeof e === "object" && e !== null ? `${e.name} (x${e.qty || 1})` : e}</li>`).join("")}
          ${booking.details.Bedroom !== undefined ? `<li style="margin-bottom: 5px;">Bedrooms: ${booking.details.Bedroom}</li>` : ""}
          ${booking.details.Bathroom !== undefined ? `<li style="margin-bottom: 5px;">Bathrooms: ${booking.details.Bathroom}</li>` : ""}
          ${booking.details.Kitchen !== undefined ? `<li style="margin-bottom: 5px;">Kitchens: ${booking.details.Kitchen}</li>` : ""}
          ${booking.details["Living Room"] !== undefined ? `<li style="margin-bottom: 5px;">Living Rooms: ${booking.details["Living Room"]}</li>` : ""}
        </ul>

        <div style="text-align: center; margin-top: 40px; padding-top: 20px; border-top: 1px solid #edf2f7;">
          <a href="https://cleaniqservices.com/admin/bookings" style="display: inline-block; background-color: #0F172A; color: white; padding: 15px 30px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 13px;">Manage in Dashboard</a>
        </div>
      </div>
    </div>
  `,

  staffActionAlert: (booking, action, details) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0F172A; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 30px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 10px; border-radius: 8px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 20px; font-weight: bold;">Staff Action Log: ${action} 🚨</h1>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0F172A; border-bottom: 1px solid #edf2f7; padding-bottom: 10px;">Event Notice</h2>
        <p style="font-size: 15px; color: #334155; font-weight: 500;">${details}</p>
        
        <div style="background-color: #f8fafc; padding: 20px; border-radius: 16px; border: 1px solid #edf2f7; margin-top: 20px;">
          <p style="margin: 5px 0; font-size: 13px;"><strong>Booking Reference::</strong> ${booking.bookingId}</p>
          <p style="margin: 5px 0; font-size: 13px;"><strong>Service:</strong> ${booking.service}</p>
          <p style="margin: 5px 0; font-size: 13px;"><strong>Customer Name:</strong> ${booking.customer.firstName} ${booking.customer.lastName}</p>
          <p style="margin: 5px 0; font-size: 13px;"><strong>Customer Phone:</strong> ${booking.customer.phone}</p>
          <p style="margin: 5px 0; font-size: 13px;"><strong>Address:</strong> ${booking.details.address}${booking.details.postcode && !booking.details.address.toLowerCase().includes(booking.details.postcode.toLowerCase()) ? ", " + booking.details.postcode : ""}</p>
          <p style="margin: 5px 0; font-size: 13px;"><strong>Scheduled Time:</strong> ${booking.schedule.timeSlot}${booking.schedule.preferredTime ? " (Requested Arrival: " + booking.schedule.preferredTime + ")" : ""}</p>
        </div>

        <div style="text-align: center; margin-top: 30px;">
          <a href="https://cleaniqservices.com/admin/bookings" style="display: inline-block; background-color: #0F172A; color: white; padding: 15px 30px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 13px;">View in Admin Portal</a>
        </div>
      </div>
    </div>
  `,

  staffNewJobAlert: (booking) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0A5C43; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0A5C43; padding: 35px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 10px; border-radius: 8px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 24px;">New Job Alert! 🧹</h1>
        <p style="color: #E6F4F1; margin-top: 5px; font-size: 14px;">A new cleaning job is available on your feed</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0A5C43;">Hello Cleaniq Staff,</h2>
        <p>A new cleaning appointment has been scheduled and is ready for acceptance. Here are the job details:</p>
        
        <div style="background-color: #F8FAFC; padding: 20px; border-radius: 16px; border: 1px solid #edf2f7; margin-bottom: 25px;">
          <p style="margin: 5px 0; font-size: 14px;"><strong>Service:</strong> ${booking.service}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Date:</strong> ${new Date(booking.schedule.date).toDateString()}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Time Slot:</strong> ${booking.schedule.timeSlot}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Duration:</strong> ${booking.details.duration} Hours</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Location / Area:</strong> ${booking.details.address.split(",").slice(-2).join(", ").trim() || "Local Region"}</p>
        </div>

        <p style="font-size: 13px; color: #64748b; font-style: italic;">Note: To protect customer privacy, the complete address and contact details will be shown only after you accept the job.</p>

        <div style="text-align: center; margin-top: 35px;">
          <p style="margin-bottom: 15px; font-weight: bold; color: #0A5C43;">Accept it now before another staff does!</p>
          <a href="cleaniqworker://home" style="display: inline-block; background-color: #0A5C43; color: white; padding: 18px 36px; border-radius: 16px; text-decoration: none; font-weight: 800; font-size: 14px; box-shadow: 0 10px 15px -3px rgba(10, 92, 67, 0.2);">View Job in Staff App</a>
          <p style="margin: 14px 0 0; font-size: 11px; color: #94a3b8;">Opens the Cleaniq Staff App directly — make sure it's installed on your phone.</p>
        </div>
      </div>
    </div>
  `,

  staffShiftAssigned: (booking, worker) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0A5C43; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0A5C43; padding: 35px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 10px; border-radius: 8px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 24px;">New Shift Assigned 📅</h1>
        <p style="color: #E6F4F1; margin-top: 5px; font-size: 14px;">Cleaniq Service Pro has scheduled you for a clean</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0A5C43;">Hi ${worker.firstName},</h2>
        <p>The admin team has scheduled you for the following shift. This is already confirmed — no need to accept it from your feed.</p>

        <div style="background-color: #F8FAFC; padding: 20px; border-radius: 16px; border: 1px solid #edf2f7; margin-bottom: 25px;">
          <p style="margin: 5px 0; font-size: 14px;"><strong>Service:</strong> ${booking.service}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Date:</strong> ${new Date(booking.schedule?.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Time Slot:</strong> ${booking.schedule?.timeSlot || "N/A"}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Your Hours:</strong> ${booking.workerDuration || booking.details?.duration || "N/A"} Hours</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Customer:</strong> ${booking.customer?.firstName} ${booking.customer?.lastName}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Address:</strong> ${booking.details?.address || "See app for details"}</p>
        </div>

        <div style="text-align: center; margin-top: 35px;">
          <a href="cleaniqworker://home" style="display: inline-block; background-color: #0A5C43; color: white; padding: 18px 36px; border-radius: 16px; text-decoration: none; font-weight: 800; font-size: 14px; box-shadow: 0 10px 15px -3px rgba(10, 92, 67, 0.2);">View in Staff App</a>
          <p style="margin: 14px 0 0; font-size: 11px; color: #94a3b8;">Check your Schedule tab for the full shift details.</p>
        </div>
      </div>
    </div>
  `,

  newChatMessageToAdminAlert: (staff, text) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0F172A; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 30px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 10px; border-radius: 8px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 20px;">New Support Message 💬</h1>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0F172A;">Hello Admin,</h2>
        <p>Staff member <strong>${staff.firstName} ${staff.lastName}</strong> (${staff.workerId || "Staff"}) has sent you a new support chat message:</p>
        
        <div style="background-color: #F8FAFC; padding: 20px; border-radius: 16px; border-left: 4px solid #6EE7B7; margin: 20px 0; font-size: 15px; color: #334155; font-style: italic; font-weight: 500;">
          "${text}"
        </div>

        <div style="text-align: center; margin-top: 35px; border-top: 1px solid #edf2f7; padding-top: 25px;">
          <a href="https://cleaniqservices.com/admin/chat" style="display: inline-block; background-color: #0F172A; color: white; padding: 15px 30px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 13px;">Open Support Chat Portal</a>
        </div>
      </div>
    </div>
  `,

  newChatMessageToStaffAlert: (staff, senderName, text) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0A5C43; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0A5C43; padding: 35px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 10px; border-radius: 8px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 22px;">New Support Message 💬</h1>
        <p style="color: #E6F4F1; margin-top: 5px; font-size: 14px;">The Cleaniq office team has sent you a reply</p>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0A5C43;">Hello ${staff.firstName},</h2>
        <p>You have received a new support chat message from the Cleaniq Admin team (<strong>${senderName || "Admin Office"}</strong>):</p>
        
        <div style="background-color: #F8FAFC; padding: 20px; border-radius: 16px; border-left: 4px solid #6EE7B7; margin: 20px 0; font-size: 15px; color: #334155; font-style: italic; font-weight: 500;">
          "${text}"
        </div>

        <div style="text-align: center; margin-top: 35px; border-top: 1px solid #edf2f7; padding-top: 25px;">
          <a href="https://cleaniqservices.com" style="display: inline-block; background-color: #0A5C43; color: white; padding: 15px 30px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 13px;">Open Cleaniq Staff App</a>
        </div>
      </div>
    </div>
  `,

  staffAppInvite: (staff) => {
    const androidLink = require("./appLinks").workerAndroidLink(); // permanent link, forwards to the current APK
    const iosLink = require("./appLinks").workerIos(); // Cleaniq Service Pro on the App Store

    return `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; background-color: #f1f5f9; padding: 24px 0;">
      <div style="max-width: 600px; margin: auto; border-radius: 28px; overflow: hidden; background-color: #ffffff; box-shadow: 0 20px 40px -10px rgba(10,92,67,0.15);">
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #0A5C43 0%, #063D2C 100%); padding: 48px 40px; text-align: center; position: relative;">
          <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Service Pro" style="width: 96px; height: auto; margin-bottom: 18px; border-radius: 16px; box-shadow: 0 8px 20px rgba(0,0,0,0.25);" />
          <p style="margin: 0; font-size: 11px; font-weight: 800; letter-spacing: 2px; text-transform: uppercase; color: #6EE7B7;">Cleaniq Service Pro</p>
          <h1 style="color: #ffffff; margin: 10px 0 0; font-size: 26px; font-weight: 900; letter-spacing: -0.5px;">Welcome to the Team! 🎉</h1>
          <p style="color: rgba(255,255,255,0.75); margin-top: 8px; font-size: 14px; font-weight: 500;">Your staff account is ready to go</p>
        </div>

        <!-- Body -->
        <div style="padding: 44px 40px; color: #1e293b; line-height: 1.7;">
          <h2 style="font-size: 19px; margin-top: 0; color: #0A5C43; font-weight: 800;">Hi ${staff.firstName},</h2>
          <p style="font-size: 15px; color: #475569;">Congratulations! You've been registered as an official member of the <strong>Cleaniq Services</strong> cleaning team. Everything you need to find, accept, and manage jobs lives in one place: the <strong>Cleaniq Service Pro</strong> app.</p>

          <!-- Download buttons -->
          <div style="margin: 32px 0; text-align: center;">
            <p style="margin: 0 0 16px; font-size: 11px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 1.5px;">Download Cleaniq Service Pro</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 420px; margin: 0 auto;">
              <tr>
                <td style="padding: 0 6px 0 0; width: 50%;">
                  <a href="${iosLink}" style="display: block; background-color: #0F172A; color: #ffffff; padding: 16px 12px; border-radius: 16px; text-decoration: none; font-weight: 800; font-size: 13px; text-align: center;">📱 iPhone<br/><span style="font-size:11px; font-weight: 600; color: #94a3b8;">App Store</span></a>
                </td>
                <td style="padding: 0 0 0 6px; width: 50%;">
                  <a href="${androidLink}" style="display: block; background-color: #0A5C43; color: #ffffff; padding: 16px 12px; border-radius: 16px; text-decoration: none; font-weight: 800; font-size: 13px; text-align: center;">🤖 Android<br/><span style="font-size:11px; font-weight: 600; color: #d1fae5;">Direct APK</span></a>
                </td>
              </tr>
            </table>
          </div>

          <!-- Credentials -->
          <h3 style="font-size: 13px; color: #0A5C43; text-transform: uppercase; letter-spacing: 1.5px; margin-top: 36px; margin-bottom: 14px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">Your Login Credentials</h3>
          <div style="background-color: #F8FAFC; padding: 24px; border-radius: 20px; border: 1px solid #edf2f7;">
            <p style="margin: 0 0 12px 0; font-size: 13px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px;">Login Email</p>
            <p style="margin: 0 0 18px 0; font-size: 15px; font-family: monospace; color: #0F172A; font-weight: 700;">${staff.email}</p>
            <p style="margin: 0 0 12px 0; font-size: 13px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px;">Temporary Password</p>
            <p style="margin: 0; font-size: 15px; font-family: monospace; color: #0A5C43; font-weight: 800;">${staff.tempPassword}</p>
          </div>
          <p style="font-size: 13px; color: #64748b; margin-top: 18px; font-style: italic;">For security, please change your password from inside the app as soon as you log in for the first time.</p>

          <!-- What's next -->
          <div style="background: linear-gradient(135deg, #ecfdf5, #d1fae5); padding: 24px; border-radius: 20px; margin-top: 32px; border: 1px solid #86efac;">
            <h3 style="margin: 0 0 14px; font-size: 13px; color: #065f46; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">✓ What Happens Next</h3>
            <ol style="margin: 0; padding-left: 20px; color: #065f46;">
              <li style="margin-bottom: 8px; font-size: 14px;">Install Cleaniq Service Pro using the button for your phone above</li>
              <li style="margin-bottom: 8px; font-size: 14px;">Log in with the credentials above and set a new password</li>
              <li style="font-size: 14px;">Browse the Jobs feed and accept your first cleaning job</li>
            </ol>
          </div>

          <div style="margin-top: 36px; padding-top: 24px; border-top: 1px solid #edf2f7; text-align: center;">
            <p style="margin: 0; font-size: 13px; color: #94a3b8; font-weight: 600;">Welcome aboard!</p>
            <p style="margin: 4px 0 0 0; font-size: 14px; font-weight: 800; color: #0A5C43;">The Cleaniq Operations Team</p>
          </div>
        </div>

        <!-- Footer -->
        <div style="background-color: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #f1f5f9;">
          <p style="margin: 0; font-size: 11px; color: #94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
        </div>
      </div>
    </div>
  `;
  },

  adminAccountInvite: (admin) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0F172A; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 40px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 110px; height: auto; margin-bottom: 15px; border-radius: 12px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 26px; font-weight: 800; letter-spacing: -0.5px;">Welcome to the Team! 🎉</h1>
        <p style="color: #cbd5e1; margin-top: 5px; font-size: 15px;">Your Cleaniq Business Portal account is ready</p>
      </div>
      <div style="padding: 45px 40px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 20px; margin-top: 0; color: #0F172A;">Hi ${admin.username},</h2>
        <p>An administrator account has been created for you on the <strong>Cleaniq Business Portal</strong>${admin.role === "restricted" ? ", with access to specific sections only" : ""}.</p>

        <h3 style="font-size: 13px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-top: 30px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Your Login Credentials</h3>

        <div style="background-color: #F8FAFC; padding: 24px; border-radius: 20px; border: 1px solid #edf2f7;">
          <p style="margin: 0 0 10px 0; font-size: 14px; color: #475569;"><strong>Username:</strong> <span style="font-family: monospace; font-size: 15px; color: #0F172A;">${admin.username}</span></p>
          <p style="margin: 0; font-size: 14px; color: #475569;"><strong>Temporary Password:</strong> <span style="font-family: monospace; font-size: 15px; font-weight: bold; color: #0F172A;">${admin.tempPassword}</span></p>
        </div>

        <div style="text-align: center; margin: 35px 0 10px;">
          <a href="https://cleaniqservices.com/admin" style="display: inline-block; background-color: #0F172A; color: #6EE7B7; padding: 18px 40px; border-radius: 16px; text-decoration: none; font-weight: 800; font-size: 15px; box-shadow: 0 10px 15px -3px rgba(15, 23, 42, 0.2);">Log In to Dashboard</a>
        </div>

        <p style="font-size: 13px; color: #64748b; margin-top: 25px; font-style: italic;">For security, please change your password as soon as you log in for the first time (Settings → Security).</p>

        <div style="margin-top: 40px; padding-top: 25px; border-top: 1px solid #edf2f7; text-align: center;">
          <p style="margin: 0; font-size: 14px; color: #94a3b8; font-weight: 600;">Welcome aboard!</p>
          <p style="margin: 4px 0 0 0; font-size: 14px; font-weight: bold; color: #0F172A;">The Cleaniq Operations Team</p>
        </div>
      </div>
    </div>
  `,

  adminLoginAlert: (admin, location, userAgent, dateTime) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e2e8f0; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 30px; text-align: center;">
        <h1 style="color: #6EE7B7; margin: 0; font-size: 26px; font-weight: 800;">Admin Login Alert</h1>
        <p style="color: #cbd5e1; margin-top: 10px; font-size: 15px;">Your admin account was signed in successfully.</p>
      </div>
      <div style="padding: 35px 40px; color: #1e293b; line-height: 1.7;">
        <p style="margin: 0 0 16px 0; font-size: 15px;">Hi ${admin.username},</p>
        <p style="margin: 0 0 18px 0; font-size: 14px; color: #475569;">We detected an admin login to your account.</p>

        <div style="background-color: #f8fafc; padding: 22px; border-radius: 20px; border: 1px solid #e2e8f0;">
          <p style="margin: 0 0 10px 0; font-size: 14px;"><strong>Date & Time:</strong> ${dateTime}</p>
          <p style="margin: 0 0 10px 0; font-size: 14px;"><strong>Location / IP:</strong> ${location}</p>
          <p style="margin: 0; font-size: 14px;"><strong>Device:</strong> ${userAgent}</p>
        </div>

        <p style="margin: 24px 0 0 0; font-size: 14px; color: #475569;">If this was you, no action is needed. If you did not sign in, please change your password immediately and contact support.</p>

        <div style="margin-top: 28px; text-align: center;">
          <a href="https://cleaniqservices.com/admin/settings" style="display: inline-block; background-color: #0F172A; color: #ffffff; padding: 14px 32px; border-radius: 14px; text-decoration: none; font-weight: 700;">Review Security Settings</a>
        </div>
      </div>
    </div>
  `,

  adminPasswordChangedAlert: (admin, location, userAgent, dateTime) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e2e8f0; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 30px; text-align: center;">
        <h1 style="color: #6EE7B7; margin: 0; font-size: 26px; font-weight: 800;">Password Change Alert</h1>
        <p style="color: #cbd5e1; margin-top: 10px; font-size: 15px;">This email confirms your admin password was changed.</p>
      </div>
      <div style="padding: 35px 40px; color: #1e293b; line-height: 1.7;">
        <p style="margin: 0 0 16px 0; font-size: 15px;">Hi ${admin.username},</p>
        <p style="margin: 0 0 18px 0; font-size: 14px; color: #475569;">Your admin password was updated successfully.</p>

        <div style="background-color: #f8fafc; padding: 22px; border-radius: 20px; border: 1px solid #e2e8f0;">
          <p style="margin: 0 0 10px 0; font-size: 14px;"><strong>Date & Time:</strong> ${dateTime}</p>
          <p style="margin: 0 0 10px 0; font-size: 14px;"><strong>Location / IP:</strong> ${location}</p>
          <p style="margin: 0; font-size: 14px;"><strong>Device:</strong> ${userAgent}</p>
        </div>

        <p style="margin: 24px 0 0 0; font-size: 14px; color: #475569;">If you did not change your password, please reset it immediately and contact support.</p>

        <div style="margin-top: 28px; text-align: center;">
          <a href="https://cleaniqservices.com/admin/security" style="display: inline-block; background-color: #0F172A; color: #ffffff; padding: 14px 32px; border-radius: 14px; text-decoration: none; font-weight: 700;">Review Security Settings</a>
        </div>
      </div>
    </div>
  `,

  paymentRequired: (booking, checkoutLink) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Payment Required — Cleaniq Services</title>
<style>
  @media only screen and (max-width:600px){
    .em-card{width:100%!important;border-radius:0!important}
    .em-pad{padding:28px 22px!important}
    .em-hpad{padding:32px 22px!important}
    .em-fpad{padding:20px 22px!important}
    .bank-td{display:block!important;width:100%!important;box-sizing:border-box!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef0f3;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f3">
<tr><td align="center" style="padding:32px 12px;">

  <table class="em-card" width="600" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.07);">

    <!-- HEADER -->
    <tr>
      <td class="em-hpad" style="background-color:#0A5C43;padding:44px 48px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" width="70" style="border-radius:10px;display:block;margin:0 auto 18px;" />
        <p style="margin:0;color:#6EE7B7;font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">Action Required</p>
        <h1 style="margin:8px 0 0;color:#ffffff;font-size:26px;font-weight:800;letter-spacing:-0.5px;">Complete your payment</h1>
        <p style="margin:10px 0 0;color:rgba(255,255,255,0.6);font-size:14px;">Your booking is reserved &mdash; secure it now</p>
      </td>
    </tr>

    <!-- BODY -->
    <tr>
      <td class="em-pad" style="padding:40px 48px;">

        <p style="margin:0 0 26px;font-size:15px;color:#1e293b;line-height:1.7;">Hi <strong>${booking.customer.firstName}</strong>,<br>Your cleaning appointment has been created. Please complete the payment below to confirm and secure your booking.</p>

        <!-- Reference badge -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
          <tr>
            <td style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:16px 20px;">
              <p style="margin:0 0 3px;font-size:10px;font-weight:700;color:#166534;letter-spacing:2px;text-transform:uppercase;">Booking Reference</p>
              <p style="margin:0;font-size:20px;font-weight:800;color:#0A5C43;letter-spacing:0.5px;">${booking.bookingId}</p>
            </td>
          </tr>
        </table>

        <!-- Booking details -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;margin-bottom:28px;font-size:13px;">
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;width:36%;">Service</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.service}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Date</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${new Date(booking.schedule.date).toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Time</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.schedule.timeSlot}${booking.schedule.preferredTime ? " &nbsp;&middot;&nbsp; Pref: " + booking.schedule.preferredTime : ""}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Duration</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.details.duration} hours</td>
          </tr>
          ${booking.details?.address ? `<tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;">Address</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;">${booking.details.address}${booking.details.postcode && !booking.details.address.toLowerCase().includes(booking.details.postcode.toLowerCase()) ? ", " + booking.details.postcode : ""}</td>
          </tr>` : ""}
        </table>

        <!-- Property / extras (conditional) -->
        ${(booking.details.extras && booking.details.extras.length > 0) || booking.details.Bedroom !== undefined || booking.details.Bathroom !== undefined || booking.details.Kitchen !== undefined || booking.details["Living Room"] !== undefined ? `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
          <tr><td style="padding-bottom:10px;font-size:10px;font-weight:700;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">Property Details</td></tr>
          ${booking.details.Bedroom !== undefined ? `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; <strong>Bedrooms:</strong> ${booking.details.Bedroom}</td></tr>` : ""}
          ${booking.details.Bathroom !== undefined ? `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; <strong>Bathrooms:</strong> ${booking.details.Bathroom}</td></tr>` : ""}
          ${booking.details.Kitchen !== undefined ? `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; <strong>Kitchens:</strong> ${booking.details.Kitchen}</td></tr>` : ""}
          ${booking.details["Living Room"] !== undefined ? `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; <strong>Living Rooms:</strong> ${booking.details["Living Room"]}</td></tr>` : ""}
          ${(booking.details.extras || []).map((e) => `<tr><td style="padding:4px 0;font-size:13px;color:#475569;">&#10003;&nbsp; ${typeof e === "object" && e !== null ? e.name + (e.qty > 1 ? " &times;" + e.qty : "") : e}</td></tr>`).join("")}
        </table>` : ""}

        <!-- Amount due -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:32px;">
          <tr>
            <td style="background:#fffbeb;border:2px solid #fde68a;border-radius:10px;padding:22px;text-align:center;">
              <p style="margin:0 0 4px;font-size:10px;font-weight:700;color:#92400e;letter-spacing:2px;text-transform:uppercase;">Total Amount Due</p>
              <p style="margin:0;font-size:38px;font-weight:800;color:#b45309;">&#163;${booking.payment?.amount || booking.totalAmount || booking.price || "0.00"}</p>
            </td>
          </tr>
        </table>

        <!-- ===== OPTION 1: Pay Online ===== -->
        <p style="margin:0 0 8px;font-size:10px;font-weight:700;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">Option 1 &mdash; Pay Online (Recommended)</p>
        ${checkoutLink ? `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:8px;">
          <tr>
            <td align="center" style="padding:4px 0 16px;">
              <a href="${checkoutLink}" style="display:inline-block;background-color:#0A5C43;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:16px 44px;border-radius:8px;letter-spacing:0.2px;">Pay Now Securely</a>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 32px;font-size:12px;color:#94a3b8;text-align:center;">Secure card payment powered by Stripe. Your card details are never stored.</p>` : `<p style="margin:0 0 32px;font-size:13px;color:#475569;text-align:center;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px;">Please call or WhatsApp us on <strong>+44 7846 726428</strong> and we will send you a secure payment link.</p>`}

        <!-- Divider -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
          <tr>
            <td style="border-top:1px solid #e2e8f0;padding-top:28px;">
              <p style="margin:0 0 16px;font-size:10px;font-weight:700;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">Option 2 &mdash; Bank Transfer</p>
            </td>
          </tr>
        </table>

        <!-- ===== OPTION 2: Bank Transfer ===== -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;font-size:13px;margin-bottom:16px;">
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;width:44%;">Bank</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">HSBC Bank</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Account Name</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">Cleaniq Services Limited</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Sort Code</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">40-11-56</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Account Number</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">81106546</td>
          </tr>
          <tr>
            <td colspan="2" style="padding:14px 18px;background:#fffbeb;border-top:1px solid #fde68a;">
              <p style="margin:0;font-size:13px;color:#92400e;"><strong>Important &mdash; Reference:</strong> Use your Booking ID <strong>${booking.bookingId}</strong> as the payment reference so we can match your transfer.</p>
            </td>
          </tr>
        </table>

        <p style="margin:0 0 32px;font-size:13px;color:#64748b;line-height:1.6;text-align:center;">Once payment is received your booking will be officially confirmed and you&#39;ll get a confirmation email.</p>

        <!-- Secondary CTA -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td align="center">
              <a href="https://cleaniqservices.com/account/bookings" style="display:inline-block;background-color:transparent;color:#0A5C43;text-decoration:none;font-size:13px;font-weight:700;padding:12px 28px;border-radius:8px;border:2px solid #0A5C43;">View All My Bookings</a>
            </td>
          </tr>
        </table>

      </td>
    </tr>

    <!-- FOOTER -->
    <tr>
      <td class="em-fpad" style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 48px;text-align:center;">
        <p style="margin:0 0 4px;font-size:12px;color:#94a3b8;">&copy; 2026 Cleaniq Services Ltd &nbsp;&middot;&nbsp; Manchester, UK</p>
        <p style="margin:0;font-size:12px;color:#94a3b8;">Questions? <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;text-decoration:none;">info@cleaniqservices.com</a></p>
      </td>
    </tr>

  </table>
</td></tr>
</table>
</body>
</html>`,

  paymentSuccessCustomer: (booking) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Payment Confirmed — Cleaniq Services</title>
<style>
  @media only screen and (max-width:600px){
    .em-card{width:100%!important;border-radius:0!important}
    .em-pad{padding:28px 22px!important}
    .em-hpad{padding:32px 22px!important}
    .em-fpad{padding:20px 22px!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef0f3;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f3">
<tr><td align="center" style="padding:32px 12px;">

  <table class="em-card" width="600" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.07);">

    <!-- HEADER -->
    <tr>
      <td class="em-hpad" style="background-color:#0A5C43;padding:44px 48px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" width="70" style="border-radius:10px;display:block;margin:0 auto 18px;" />
        <p style="margin:0;color:#6EE7B7;font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">Payment Received</p>
        <h1 style="margin:8px 0 0;color:#ffffff;font-size:26px;font-weight:800;letter-spacing:-0.5px;">You&#39;re all booked in!</h1>
        <p style="margin:10px 0 0;color:rgba(255,255,255,0.6);font-size:14px;">Payment confirmed &mdash; your booking is now active</p>
      </td>
    </tr>

    <!-- BODY -->
    <tr>
      <td class="em-pad" style="padding:40px 48px;">

        <p style="margin:0 0 26px;font-size:15px;color:#1e293b;line-height:1.7;">Hi <strong>${booking.customer.firstName}</strong>,<br>Your payment has been received and your booking is confirmed. We&#39;ll take it from here!</p>

        <!-- Reference badge -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
          <tr>
            <td style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:16px 20px;">
              <p style="margin:0 0 3px;font-size:10px;font-weight:700;color:#166534;letter-spacing:2px;text-transform:uppercase;">Booking Reference</p>
              <p style="margin:0;font-size:20px;font-weight:800;color:#0A5C43;letter-spacing:0.5px;">${booking.bookingId}</p>
            </td>
          </tr>
        </table>

        <!-- Booking details -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;margin-bottom:28px;font-size:13px;">
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;width:36%;">Service</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.service}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Date</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${new Date(booking.schedule.date).toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Time</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.schedule.timeSlot}${booking.schedule.preferredTime ? " &nbsp;&middot;&nbsp; Pref: " + booking.schedule.preferredTime : ""}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;">Address</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;">${booking.details.address}${booking.details.postcode && !booking.details.address.toLowerCase().includes(booking.details.postcode.toLowerCase()) ? ", " + booking.details.postcode : ""}</td>
          </tr>
        </table>

        <!-- Amount paid -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:32px;">
          <tr>
            <td style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:22px;text-align:center;">
              <p style="margin:0 0 4px;font-size:10px;font-weight:700;color:#166534;letter-spacing:2px;text-transform:uppercase;">Amount Paid</p>
              <p style="margin:0;font-size:36px;font-weight:800;color:#0A5C43;">&#163;${booking.payment.amount}</p>
            </td>
          </tr>
        </table>

        <p style="margin:0 0 32px;font-size:14px;color:#64748b;text-align:center;line-height:1.6;">Our team will be in touch with any final details. Get ready for a sparkling clean!</p>

        <!-- CTA -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td align="center">
              <a href="https://cleaniqservices.com/account/bookings" style="display:inline-block;background-color:#0A5C43;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:15px 38px;border-radius:8px;letter-spacing:0.2px;">Track My Booking</a>
            </td>
          </tr>
        </table>

      </td>
    </tr>

    <!-- FOOTER -->
    <tr>
      <td class="em-fpad" style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 48px;text-align:center;">
        <p style="margin:0 0 4px;font-size:12px;color:#94a3b8;">&copy; 2026 Cleaniq Services Ltd &nbsp;&middot;&nbsp; Manchester, UK</p>
        <p style="margin:0;font-size:12px;color:#94a3b8;">Questions? <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;text-decoration:none;">info@cleaniqservices.com</a></p>
      </td>
    </tr>

  </table>
</td></tr>
</table>
</body>
</html>`,

  adminBookingCreatedEmail1: (booking) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 700px; margin: auto; border: 1px solid #e2e8f0; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 45px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 130px; height: auto; margin-bottom: 20px; border-radius: 12px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 32px; letter-spacing: -1px; font-weight: 800;">Booking Created by Admin ✓</h1>
        <p style="color: #94a3b8; margin-top: 12px; font-weight: 600; font-size: 15px;">Your cleaning appointment details</p>
      </div>
      
      <div style="padding: 50px 45px; color: #1e293b; line-height: 1.8;">
        <h2 style="font-size: 22px; margin-top: 0; margin-bottom: 10px; color: #0F172A;">Hello ${booking.customer.firstName},</h2>
        <p style="font-size: 15px; color: #475569; margin-bottom: 30px;">Your Cleaniq booking has been successfully created by our administrative team. We are thrilled to serve you! Please find your complete booking summary below, along with instructions for completing your payment via bank transfer. Here is everything you need to know:</p>
        
        <!-- BOOKING REFERENCE CARD -->
        <div style="background: linear-gradient(135deg, #0F172A 0%, #1e3a8a 100%); padding: 32px; border-radius: 24px; margin-bottom: 32px; color: white; box-shadow: 0 8px 24px rgba(15, 23, 42, 0.15);">
          <p style="margin: 0; font-size: 13px; font-weight: 800; color: #e0f2fe; text-transform: uppercase; letter-spacing: 2px;">Your Booking Reference:</p>
          <p style="margin: 12px 0 0 0; font-size: 28px; font-weight: 900; letter-spacing: 1px;">${booking.bookingId}</p>
        </div>

        <!-- SERVICE DETAILS GRID -->
        <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">📋 Service Details</h3>
        
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 32px;">
          <div style="padding: 18px; background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%); border-radius: 16px; border: 1px solid #bae6fd;">
            <p style="margin: 0; font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; letter-spacing: 1px;">Service Type</p>
            <p style="margin: 8px 0 0 0; font-size: 16px; font-weight: 700; color: #0F172A;">${booking.service}</p>
          </div>
          <div style="padding: 18px; background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%); border-radius: 16px; border: 1px solid #e2e8f0;">
            <p style="margin: 0; font-size: 11px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 1px;">Frequency</p>
            <p style="margin: 8px 0 0 0; font-size: 16px; font-weight: 700; color: #0F172A;">${booking.details.frequency}</p>
          </div>
          <div style="padding: 18px; background: linear-gradient(135deg, #fef3c7 0%, #fde68a 100%); border-radius: 16px; border: 1px solid #fcd34d;">
            <p style="margin: 0; font-size: 11px; font-weight: 800; color: #92400e; text-transform: uppercase; letter-spacing: 1px;">Duration</p>
            <p style="margin: 8px 0 0 0; font-size: 16px; font-weight: 700; color: #0F172A;">${booking.details.duration} Hours</p>
          </div>
          <div style="padding: 18px; background: linear-gradient(135deg, #dbeafe 0%, #bfdbfe 100%); border-radius: 16px; border: 1px solid #93c5fd;">
            <p style="margin: 0; font-size: 11px; font-weight: 800; color: #1e40af; text-transform: uppercase; letter-spacing: 1px;">Scheduling</p>
            <p style="margin: 8px 0 0 0; font-size: 16px; font-weight: 700; color: #0F172A;">As Arranged</p>
          </div>
        </div>

        <!-- DATE & TIME SECTION -->
        <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">📅 Scheduled Date & Time</h3>
        
        <div style="padding: 24px; background-color: #f8fafc; border-radius: 20px; border: 2px solid #e2e8f0; margin-bottom: 32px;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px;">
            <div>
              <p style="margin: 0; font-size: 12px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 1px;">Date</p>
              <p style="margin: 10px 0 0 0; font-size: 18px; font-weight: 800; color: #0F172A;">${new Date(booking.schedule.date).toLocaleDateString("en-GB", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p>
            </div>
            <div>
              <p style="margin: 0; font-size: 12px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 1px;">Time Slot</p>
              <p style="margin: 10px 0 0 0; font-size: 18px; font-weight: 800; color: #0F172A;">${booking.schedule.timeSlot} ${booking.schedule.preferredTime ? "(" + booking.schedule.preferredTime + ")" : ""}</p>
            </div>
          </div>
        </div>

        <!-- ADDRESS SECTION -->
        <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">📍 Service Address</h3>
        
        <div style="padding: 24px; background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%); border-radius: 20px; border: 2px solid #a7f3d0; margin-bottom: 32px;">
          <p style="margin: 0; font-size: 16px; font-weight: 700; color: #0F172A; line-height: 1.6;">${booking.details.address}</p>
          ${booking.details.postcode ? `<p style="margin: 8px 0 0 0; font-size: 15px; font-weight: 800; color: #065f46; letter-spacing: 1px;">${booking.details.postcode}</p>` : ""}
        </div>

        <!-- EXTRAS & REQUIREMENTS -->
        ${
          booking.details.extras && booking.details.extras.length > 0
            ? `
        <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">🛠️ Extras & Special Requests</h3>
        
        <div style="padding: 24px; background-color: #f8fafc; border-radius: 20px; border: 1px solid #e2e8f0; margin-bottom: 32px;">
          <ul style="margin: 0; padding-left: 0; list-style: none;">
            ${booking.details.extras
              .map(
                (extra, idx) => `
              <li style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; font-size: 15px; color: #334155; display: flex; align-items: center;">
                <span style="display: inline-block; width: 6px; height: 6px; background-color: #6EE7B7; border-radius: 50%; margin-right: 12px;"></span>
                ${typeof extra === "object" && extra !== null ? `${extra.name} (x${extra.qty || 1})` : extra}
              </li>
            `,
              )
              .join("")}
          </ul>
        </div>
        `
            : ""
        }

        <!-- PROPERTY DETAILS -->
        ${
          (booking.property && Object.keys(booking.property).length > 0) ||
          booking.details.Bedroom !== undefined ||
          booking.details.Bathroom !== undefined
            ? `
        <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">🏠 Property Information</h3>
        
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-bottom: 32px;">
          ${booking.property?.bedrooms || booking.details.Bedroom !== undefined ? `<div style="padding: 18px; background: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;"><p style="margin: 0; font-size: 11px; color: #64748b; font-weight: 800; text-transform: uppercase;">Bedrooms</p><p style="margin: 8px 0 0 0; font-size: 20px; font-weight: 800; color: #0F172A;">${booking.property?.bedrooms || booking.details.Bedroom}</p></div>` : ""}
          ${booking.property?.bathrooms || booking.details.Bathroom !== undefined ? `<div style="padding: 18px; background: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;"><p style="margin: 0; font-size: 11px; color: #64748b; font-weight: 800; text-transform: uppercase;">Bathrooms</p><p style="margin: 8px 0 0 0; font-size: 20px; font-weight: 800; color: #0F172A;">${booking.property?.bathrooms || booking.details.Bathroom}</p></div>` : ""}
          ${booking.property?.kitchens || booking.details.Kitchen !== undefined ? `<div style="padding: 18px; background: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;"><p style="margin: 0; font-size: 11px; color: #64748b; font-weight: 800; text-transform: uppercase;">Kitchens</p><p style="margin: 8px 0 0 0; font-size: 20px; font-weight: 800; color: #0F172A;">${booking.property?.kitchens || booking.details.Kitchen}</p></div>` : ""}
          ${booking.property?.livingRooms || booking.details["Living Room"] !== undefined ? `<div style="padding: 18px; background: #f8fafc; border-radius: 16px; border: 1px solid #e2e8f0;"><p style="margin: 0; font-size: 11px; color: #64748b; font-weight: 800; text-transform: uppercase;">Living Rooms</p><p style="margin: 8px 0 0 0; font-size: 20px; font-weight: 800; color: #0F172A;">${booking.property?.livingRooms || booking.details["Living Room"]}</p></div>` : ""}
        </div>
        `
            : ""
        }

        <!-- PRICING BREAKDOWN -->
        <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">💷 Payment Summary</h3>
        
        <div style="padding: 28px; background: linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%); border-radius: 24px; border: 2px solid #86efac; margin-bottom: 32px;">
          <div style="display: flex; justify-content: space-between; margin-bottom: 20px; padding-bottom: 20px; border-bottom: 1px solid #bbf7d0;">
            <span style="font-size: 15px; color: #3f6e37; font-weight: 600;">Service Charge:</span>
            <span style="font-size: 15px; color: #3f6e37; font-weight: 700;">£${booking.payment.amount}</span>
          </div>
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 16px; color: #15803d; font-weight: 800; text-transform: uppercase;">Total Due:</span>
            <span style="font-size: 28px; color: #15803d; font-weight: 900;">£${booking.payment.amount}</span>
          </div>
          <p style="margin: 15px 0 0 0; font-size: 12px; color: #22863a; font-style: italic;">Status: <strong>Awaiting Payment</strong></p>
        </div>

        <!-- BANK TRANSFER DETAILS -->
        <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">🏦 How to Pay (Bank Transfer)</h3>
        
        <div style="padding: 24px; background-color: #f8fafc; border-radius: 20px; border: 1px solid #cbd5e1; margin-bottom: 32px;">
          <p style="margin: 0 0 15px 0; font-size: 14px; color: #334155; line-height: 1.6;">Please complete your payment via bank transfer using the details below. Ensure you use your <strong>Booking Reference:</strong> as the payment reference so we can locate your transfer quickly.</p>
          <div style="background-color: white; padding: 20px; border-radius: 12px; border: 1px solid #e2e8f0;">
            <p style="margin: 0 0 10px 0; font-size: 15px; color: #0F172A;"><strong>Bank Name:</strong> HSBC Bank</p>
            <p style="margin: 0 0 10px 0; font-size: 15px; color: #0F172A;"><strong>Account Name:</strong> Cleaniq Services Limited</p>
            <p style="margin: 0 0 10px 0; font-size: 15px; color: #0F172A;"><strong>Sort Code:</strong> 40-11-56</p>
            <p style="margin: 0; font-size: 15px; color: #0F172A;"><strong>Account Number:</strong> 81106546</p>
          </div>
          <div style="margin-top: 16px; padding: 12px; background-color: #fffbeb; border-left: 4px solid #f59e0b; border-radius: 8px;">
            <p style="margin: 0; font-size: 13px; color: #b45309;"><strong>Reference Code:</strong> ${booking.bookingId}</p>
          </div>
          <div style="margin-top: 20px; text-align: center;">
            <a href="https://api.cleaniqservices.com/api/bookings/${booking._id}/confirm-payment-sent" style="display: inline-block; background-color: #059669; color: white; padding: 14px 32px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 14px; box-shadow: 0 10px 15px -3px rgba(5, 150, 105, 0.2);">✓ I've Sent the Payment</a>
            <p style="margin: 10px 0 0 0; font-size: 12px; color: #94a3b8;">Click once you've completed the bank transfer — we'll confirm your booking and our team will verify the payment.</p>
          </div>
        </div>

        <!-- NOTES SECTION -->
        ${
          booking.details.notes
            ? `
        <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #6EE7B7; padding-left: 12px;">📝 Special Notes</h3>
        
        <div style="padding: 24px; background-color: #fffbeb; border-radius: 20px; border-left: 4px solid #f59e0b; margin-bottom: 32px;">
          <p style="margin: 0; font-size: 15px; color: #92400e; line-height: 1.6;">${booking.details.notes}</p>
        </div>
        `
            : ""
        }

        <!-- NEXT STEPS -->
        <div style="background: linear-gradient(135deg, #f3f4f6 0%, #e5e7eb 100%); padding: 28px; border-radius: 20px; margin-bottom: 32px;">
          <h3 style="margin-top: 0; margin-bottom: 18px; font-size: 15px; color: #0F172A; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">✓ What Happens Next</h3>
          <ol style="margin: 0; padding-left: 20px;">
            <li style="margin-bottom: 12px; font-size: 14px; color: #374151; line-height: 1.6;"><strong>Payment:</strong> Please complete your bank transfer using the details provided above.</li>
            <li style="margin-bottom: 12px; font-size: 14px; color: #374151; line-height: 1.6;"><strong>Confirmation:</strong> Once payment is verified, your booking will be officially confirmed!</li>
            <li style="margin-bottom: 12px; font-size: 14px; color: #374151; line-height: 1.6;"><strong>Assignment:</strong> Our team will assign a professional cleaner to your job.</li>
            <li style="font-size: 14px; color: #374151; line-height: 1.6;"><strong>Reminder:</strong> 24 hours before your appointment, you will receive a final reminder.</li>
          </ol>
        </div>

        <!-- SUPPORT -->
        <div style="text-align: center; padding-top: 30px; border-top: 2px solid #e2e8f0;">
          <p style="margin: 0 0 20px 0; font-size: 14px; color: #64748b;">Have any questions about your booking?</p>
          <a href="https://cleaniqservices.com/contact" style="display: inline-block; background-color: #0F172A; color: white; padding: 16px 36px; border-radius: 16px; text-decoration: none; font-weight: 800; font-size: 14px; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);">Contact Support</a>
        </div>
      </div>
      
      <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="margin: 0 0 8px 0; font-size: 12px; color: #94a3b8; font-weight: 600;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
        <p style="margin: 0; font-size: 11px; color: #cbd5e1;">This is an automated message. Please do not reply to this email.</p>
      </div>
    </div>
  `,

  adminBookingCreatedEmail2: (booking) => {
    const dateStr = booking.schedule?.date
      ? new Date(booking.schedule.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      : "";
    const extrasRows = (booking.details?.extras || []).map(extra =>
      `<tr><td style="padding:8px 0;font-size:13px;color:#1e293b;border-bottom:1px solid #e2e8f0;">&#10003;&nbsp; ${typeof extra === "object" && extra !== null ? extra.name + (extra.qty > 1 ? " &times;" + extra.qty : "") : extra}</td></tr>`
    ).join("");
    return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Booking Confirmed — Cleaniq Services</title>
<style>
  @media only screen and (max-width:600px){
    .em-card{width:100%!important;border-radius:0!important}
    .em-pad{padding:28px 22px!important}
    .em-hpad{padding:32px 22px!important}
    .em-twoCol td{display:block!important;width:100%!important;text-align:left!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef0f3;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f3">
<tr><td align="center" style="padding:32px 12px;">

  <table class="em-card" width="600" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.07);">

    <!-- HEADER -->
    <tr>
      <td class="em-hpad" style="background-color:#0A5C43;padding:44px 48px;text-align:center;">
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td align="center">
              <table cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 16px;">
                <tr>
                  <td style="background:#6EE7B7;border-radius:50px;padding:6px 20px;">
                    <span style="font-size:11px;font-weight:800;color:#064e3b;text-transform:uppercase;letter-spacing:1.5px;">&#10003; Booking Confirmed</span>
                  </td>
                </tr>
              </table>
              <h1 style="margin:0 0 8px;color:#ffffff;font-size:26px;font-weight:800;letter-spacing:-0.5px;">Your clean is all set!</h1>
              <p style="margin:0;color:rgba(255,255,255,0.65);font-size:14px;">Thank you for choosing Cleaniq Services</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- BODY -->
    <tr>
      <td class="em-pad" style="padding:40px 48px;">

        <p style="margin:0 0 28px;font-size:15px;color:#1e293b;line-height:1.7;">Hi <strong>${booking.customer.firstName}</strong>,<br>Your appointment has been confirmed by our team. Here are your full booking details:</p>

        <!-- Reference -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
          <tr>
            <td style="background:#f0fdf4;border:1.5px solid #6EE7B7;border-radius:10px;padding:18px 22px;">
              <p style="margin:0 0 4px;font-size:10px;font-weight:700;color:#0A5C43;letter-spacing:2px;text-transform:uppercase;">Booking Reference</p>
              <p style="margin:0;font-size:22px;font-weight:900;color:#0A5C43;letter-spacing:0.5px;">${booking.bookingId}</p>
            </td>
          </tr>
        </table>

        <!-- Service Details -->
        <p style="margin:0 0 10px;font-size:10px;font-weight:800;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">Service Details</p>
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;margin-bottom:28px;font-size:13px;">
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;width:38%;">Service</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.service}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Frequency</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.details?.frequency || "Once"}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Duration</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.details?.duration || "TBC"} hours</td>
          </tr>
          ${dateStr ? `<tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Date</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${dateStr}</td>
          </tr>` : ""}
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Time</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">${booking.schedule?.timeSlot || "TBC"}</td>
          </tr>
          <tr>
            <td style="padding:12px 18px;color:#64748b;font-weight:600;background:#f8fafc;">Address</td>
            <td style="padding:12px 18px;color:#1e293b;font-weight:700;">${booking.details?.address || ""}${booking.details?.postcode ? ", " + booking.details.postcode : ""}</td>
          </tr>
        </table>

        ${extrasRows ? `<!-- Extras -->
        <p style="margin:0 0 10px;font-size:10px;font-weight:800;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">Included Extras</p>
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;padding:4px 18px;margin-bottom:28px;">
          ${extrasRows}
        </table>` : ""}

        <!-- Total -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
          <tr>
            <td style="background:#0A5C43;border-radius:10px;padding:20px 24px;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="font-size:13px;font-weight:700;color:rgba(255,255,255,0.75);">Total Due</td>
                  <td align="right" style="font-size:26px;font-weight:900;color:#ffffff;">&#163;${booking.payment?.amount || "TBC"}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- Reminders -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:32px;">
          <tr>
            <td style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:20px 22px;">
              <p style="margin:0 0 12px;font-size:12px;font-weight:800;color:#92400e;text-transform:uppercase;letter-spacing:1px;">Important Reminders</p>
              <p style="margin:0 0 8px;font-size:13px;color:#b45309;line-height:1.6;">&#8226;&nbsp; Please ensure someone is home or provide access instructions</p>
              <p style="margin:0 0 8px;font-size:13px;color:#b45309;line-height:1.6;">&#8226;&nbsp; You'll receive a reminder 24 hours before your appointment</p>
              <p style="margin:0;font-size:13px;color:#b45309;line-height:1.6;">&#8226;&nbsp; Our cleaner will be in touch 30 minutes before arrival</p>
            </td>
          </tr>
        </table>

        <!-- CTA -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td align="center">
              <a href="https://cleaniqservices.com" style="display:inline-block;background-color:#0A5C43;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:14px 36px;border-radius:8px;">View My Booking</a>
            </td>
          </tr>
        </table>

        <p style="margin:28px 0 0;font-size:13px;color:#64748b;line-height:1.7;text-align:center;">Questions? Contact us at <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;font-weight:700;text-decoration:none;">info@cleaniqservices.com</a></p>

      </td>
    </tr>

    <!-- FOOTER -->
    <tr>
      <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 48px;text-align:center;">
        <p style="margin:0 0 4px;font-size:12px;color:#94a3b8;">&copy; 2026 Cleaniq Services Ltd &nbsp;&middot;&nbsp; Manchester, UK</p>
        <p style="margin:0;font-size:12px;color:#94a3b8;"><a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;text-decoration:none;">info@cleaniqservices.com</a></p>
      </td>
    </tr>

  </table>
</td></tr>
</table>
</body>
</html>`;
  },

  paymentSuccessAdmin: (booking) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0F172A; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 30px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 10px; border-radius: 8px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 24px;">✓ Payment Received! 💰</h1>
      </div>
      <div style="padding: 30px; color: #1e293b; line-height: 1.5;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0F172A; border-bottom: 1px solid #edf2f7; padding-bottom: 15px;">Payment Successfully Processed</h2>
        
        <div style="display: flex; justify-content: space-between; margin: 20px 0; padding-bottom: 15px; border-bottom: 1px solid #edf2f7;">
          <div>
            <p style="margin: 0; font-size: 10px; color: #94a3b8; font-weight: 800; text-transform: uppercase;">Booking Reference:</p>
            <p style="margin: 0; font-size: 16px; font-weight: 800; color: #0F172A;">${booking.bookingId}</p>
          </div>
          <div style="text-align: right;">
            <p style="margin: 0; font-size: 10px; color: #94a3b8; font-weight: 800; text-transform: uppercase;">Amount Paid</p>
            <p style="margin: 0; font-size: 16px; font-weight: 800; color: #0A5C43;">£${booking.payment.amount}</p>
          </div>
        </div>

        <h3 style="font-size: 14px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Customer Details</h3>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Name:</strong> ${booking.customer.firstName} ${booking.customer.lastName}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Email:</strong> ${booking.customer.email}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Phone:</strong> ${booking.customer.phone}</p>

        <h3 style="font-size: 14px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-top: 25px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Service Details</h3>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Service:</strong> ${booking.service}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Date:</strong> ${new Date(booking.schedule.date).toDateString()}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Time:</strong> ${booking.schedule.timeSlot}${booking.schedule.preferredTime ? " (Requested Arrival: " + booking.schedule.preferredTime + ")" : ""}</p>
        <p style="margin: 5px 0; font-size: 14px;"><strong>Address:</strong> ${booking.details.address}${booking.details.postcode && !booking.details.address.toLowerCase().includes(booking.details.postcode.toLowerCase()) ? ", " + booking.details.postcode : ""}</p>

        <div style="text-align: center; margin-top: 40px; padding-top: 20px; border-top: 1px solid #edf2f7;">
          <a href="https://cleaniqservices.com/admin/bookings" style="display: inline-block; background-color: #0F172A; color: white; padding: 15px 30px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 13px;">Manage in Dashboard</a>
        </div>
      </div>
    </div>
  `,

  withdrawalRequestWorker: (worker, amount) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e2e8f0; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 40px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 120px; height: auto; margin-bottom: 20px; border-radius: 12px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 26px;">Withdrawal Request Received ✅</h1>
        <p style="color: #94a3b8; margin-top: 10px; font-weight: 500;">Your request is being processed</p>
      </div>
      <div style="padding: 40px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 20px; margin-top: 0; color: #0F172A;">Hi ${worker.firstName},</h2>
        <p>We have received your withdrawal request. It is now pending admin approval. Once approved, the funds will be transferred to your registered bank account within 2-3 business days.</p>
        
        <div style="background-color: #f8fafc; padding: 24px; border-radius: 20px; margin: 24px 0; border: 1px solid #f1f5f9;">
          <p style="margin: 0 0 15px 0; font-size: 11px; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 1px;">Withdrawal Details</p>
          
          <table width="100%" cellpadding="10" cellspacing="0" style="background: white; border-radius: 12px; border: 1px solid #edf2f7;">
            <tr style="border-bottom: 1px solid #edf2f7;">
              <td style="font-size: 14px; font-weight: bold; color: #64748b;">Amount Requested:</td>
              <td align="right" style="font-size: 14px; font-weight: bold; color: #0F172A;">£${amount.toFixed(2)}</td>
            </tr>
            <tr style="border-bottom: 1px solid #edf2f7;">
              <td style="font-size: 14px; font-weight: bold; color: #64748b;">Status:</td>
              <td align="right" style="font-size: 14px; font-weight: bold; color: #F59E0B;">Pending Approval</td>
            </tr>
            <tr>
              <td style="font-size: 14px; font-weight: bold; color: #64748b;">Requested On:</td>
              <td align="right" style="font-size: 14px; font-weight: bold; color: #0F172A;">${new Date().toDateString()}</td>
            </tr>
          </table>
        </div>

        <p style="margin-top: 25px; font-size: 14px; color: #64748b;">You will receive another email notification once our admin team reviews and approves your request. If you have any questions, please reach out to our support team.</p>

        <div style="margin-top: 40px; padding: 20px; background-color: #ECFDF5; border-radius: 16px; border-left: 4px solid #0A5C43;">
          <p style="margin: 0; font-size: 13px; color: #0A5C43;"><strong>💡 Tip:</strong> Make sure your bank details in your profile are up to date for faster processing.</p>
        </div>
      </div>
      <div style="background-color: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #f1f5f9;">
        <p style="margin: 0; font-size: 12px; color: #94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  withdrawalRequestAdmin: (worker, amount, bankDetails, requestId) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 700px; margin: auto; border: 2px solid #0F172A; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 40px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 120px; height: auto; margin-bottom: 20px; border-radius: 12px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 26px;">🚨 New Withdrawal Request</h1>
        <p style="color: #94a3b8; margin-top: 10px; font-weight: 500;">Pending your approval</p>
      </div>
      <div style="padding: 40px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 20px; margin-top: 0; color: #0F172A;">Staff Withdrawal Request</h2>
        <p>A staff member has requested a withdrawal. Please review the details below and take appropriate action.</p>
        
        <h3 style="font-size: 14px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-top: 25px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Staff Information</h3>
        <div style="background-color: #f8fafc; padding: 20px; border-radius: 16px; border: 1px solid #edf2f7;">
          <p style="margin: 5px 0; font-size: 14px;"><strong>Name:</strong> ${worker.firstName} ${worker.lastName}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Email:</strong> ${worker.email}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Phone:</strong> ${worker.phone}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Worker ID:</strong> ${worker._id}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Address:</strong> ${worker.address}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Postcode:</strong> ${worker.postcode}</p>
        </div>

        <h3 style="font-size: 14px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-top: 25px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Withdrawal Details</h3>
        <div style="background-color: #f8fafc; padding: 20px; border-radius: 16px; border: 1px solid #edf2f7;">
          <p style="margin: 5px 0; font-size: 14px;"><strong>Amount Requested:</strong> £${amount.toFixed(2)}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Request ID:</strong> ${requestId}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Current Balance:</strong> £${worker.wallet?.balance?.toFixed(2) || "0.00"}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Requested On:</strong> ${new Date().toDateString()}</p>
        </div>

        <h3 style="font-size: 14px; color: #0F172A; text-transform: uppercase; letter-spacing: 1px; margin-top: 25px; margin-bottom: 15px; border-left: 4px solid #6EE7B7; padding-left: 10px;">Bank Account Details</h3>
        <div style="background-color: #FEF3C7; padding: 20px; border-radius: 16px; border: 1px solid #FCD34D; border-left: 4px solid #F59E0B;">
          <p style="margin: 5px 0; font-size: 14px;"><strong>Account Holder:</strong> ${bankDetails.accountHolder || "N/A"}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Account Number:</strong> ****${bankDetails.accountNumber?.slice(-4) || "XXXX"}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Sort Code:</strong> ${bankDetails.sortCode || "N/A"}</p>
          <p style="margin: 5px 0; font-size: 14px;"><strong>Bank Name:</strong> ${bankDetails.bankName || "N/A"}</p>
        </div>

        <div style="text-align: center; margin-top: 35px; gap: 15px; display: flex; justify-content: center;">
          <a href="https://cleaniqservices.com/admin/withdrawals" style="display: inline-block; background-color: #0A5C43; color: white; padding: 15px 30px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 14px;">View in Admin Portal</a>
        </div>
      </div>
      <div style="background-color: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #f1f5f9;">
        <p style="margin: 0; font-size: 12px; color: #94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  withdrawalApprovedWorker: (worker, amount, requestId) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 2px solid #0A5C43; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0A5C43; padding: 40px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 120px; height: auto; margin-bottom: 20px; border-radius: 12px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 26px;">✅ Withdrawal Approved!</h1>
        <p style="color: #E6F4F1; margin-top: 10px; font-weight: 500;">Your money is on the way</p>
      </div>
      <div style="padding: 40px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 20px; margin-top: 0; color: #0A5C43;">Hi ${worker.firstName},</h2>
        <p>Great news! Your withdrawal request has been approved by our admin team. The funds have been deducted from your account balance and will be transferred to your registered bank account within 2-3 business days.</p>
        
        <div style="background-color: #ECFDF5; padding: 24px; border-radius: 20px; margin: 24px 0; border: 1px solid #BBEDD7;">
          <p style="margin: 0 0 15px 0; font-size: 11px; font-weight: 800; color: #0A5C43; text-transform: uppercase; letter-spacing: 1px;">Withdrawal Confirmation</p>
          
          <table width="100%" cellpadding="10" cellspacing="0" style="background: white; border-radius: 12px; border: 1px solid #BBEDD7;">
            <tr style="border-bottom: 1px solid #BBEDD7;">
              <td style="font-size: 14px; font-weight: bold; color: #0A5C43;">Amount Withdrawn:</td>
              <td align="right" style="font-size: 16px; font-weight: 900; color: #0A5C43;">£${amount.toFixed(2)}</td>
            </tr>
            <tr style="border-bottom: 1px solid #BBEDD7;">
              <td style="font-size: 14px; font-weight: bold; color: #0A5C43;">Request ID:</td>
              <td align="right" style="font-size: 14px; font-weight: 600; color: #059669;">${requestId}</td>
            </tr>
            <tr>
              <td style="font-size: 14px; font-weight: bold; color: #0A5C43;">Approved On:</td>
              <td align="right" style="font-size: 14px; font-weight: bold; color: #0A5C43;">${new Date().toDateString()}</td>
            </tr>
          </table>
        </div>

        <div style="margin-top: 25px; padding: 20px; background-color: #E0F2FE; border-radius: 16px; border-left: 4px solid #0284C7;">
          <p style="margin: 0; font-size: 13px; color: #0C4A6E;"><strong>⏱️ Processing Time:</strong> The transfer typically takes 2-3 business days. Check your bank account for the incoming funds.</p>
        </div>

        <p style="margin-top: 25px; font-size: 14px; color: #64748b;">If you have any questions about this withdrawal or don't receive the funds within 5 business days, please contact our support team.</p>
      </div>
      <div style="background-color: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #f1f5f9;">
        <p style="margin: 0; font-size: 12px; color: #94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  withdrawalRejectedWorker: (worker, amount, reason) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 1px solid #fee2e2; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #DC2626; padding: 40px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 120px; height: auto; margin-bottom: 20px; border-radius: 12px;" />
        <h1 style="color: #FECACA; margin: 0; font-size: 26px;">❌ Withdrawal Declined</h1>
        <p style="color: #FECACA; margin-top: 10px; font-weight: 500;">Your request could not be processed</p>
      </div>
      <div style="padding: 40px; color: #1e293b; line-height: 1.6;">
        <h2 style="font-size: 20px; margin-top: 0; color: #DC2626;">Hi ${worker.firstName},</h2>
        <p>Unfortunately, your withdrawal request for £${amount.toFixed(2)} has been declined. Your account balance remains unchanged.</p>
        
        <div style="background-color: #FEE2E2; padding: 20px; border-radius: 16px; margin: 24px 0; border: 1px solid #FECACA; border-left: 4px solid #DC2626;">
          <p style="margin: 5px 0; font-size: 13px; color: #7F1D1D;"><strong>Reason:</strong></p>
          <p style="margin: 5px 0; font-size: 14px; color: #991B1B;">${reason || "Your request does not meet the withdrawal criteria. Please contact support for more information."}</p>
        </div>

        <p style="margin-top: 25px; font-size: 14px; color: #64748b;">If you believe this is an error or would like to discuss your withdrawal request further, please reach out to our support team via the support chat in your app.</p>

        <div style="text-align: center; margin-top: 35px;">
          <a href="https://cleaniqservices.com" style="display: inline-block; background-color: #0F172A; color: white; padding: 15px 30px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 14px;">Open Cleaniq Staff App</a>
        </div>
      </div>
      <div style="background-color: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #f1f5f9;">
        <p style="margin: 0; font-size: 12px; color: #94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

 devModeBookingSuccess: (booking) => `
<!-- Preheader (inbox preview text) -->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:#f1f5f9;">
  Your booking ${booking.bookingId} is confirmed. See your date, time and address inside.
</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f1f5f9" style="background-color:#f1f5f9;">
  <tr>
    <td align="center" style="padding:24px 12px;">

      <!-- CONTAINER -->
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;">

        <!-- HEADER -->
        <tr>
          <td align="center" bgcolor="#059669" style="background-color:#059669;padding:36px 24px;border-radius:16px 16px 0 0;">
            <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" width="120" style="display:block;width:120px;max-width:100%;height:auto;border:0;border-radius:8px;margin:0 auto 20px auto;" />
            <h1 style="margin:0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:28px;line-height:34px;font-weight:700;color:#ffffff;">&#10003; Booking Confirmed!</h1>
            <p style="margin:10px 0 0 0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:#d1fae5;">Your cleaning appointment is all set</p>
          </td>
        </tr>

        <!-- BODY -->
        <tr>
          <td style="padding:32px 28px 8px 28px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#1e293b;">

            <h2 style="margin:0 0 10px 0;font-size:20px;line-height:26px;font-weight:700;color:#0f172a;">Hello ${booking.customer.firstName},</h2>
            <p style="margin:0 0 24px 0;font-size:15px;line-height:24px;color:#475569;">Your cleaning booking has been confirmed. We can't wait to help get your home sparkling clean. Here are your booking details:</p>

            <!-- REFERENCE -->
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ecfdf5" style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;margin-bottom:28px;">
              <tr>
                <td align="center" style="padding:22px 16px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">
                  <div style="font-size:12px;line-height:16px;font-weight:700;color:#047857;text-transform:uppercase;letter-spacing:1.5px;">Your Booking Reference</div>
                  <div style="margin-top:8px;font-size:26px;line-height:32px;font-weight:800;color:#064e3b;letter-spacing:1px;word-break:break-all;">${booking.bookingId}</div>
                </td>
              </tr>
            </table>

            <!-- SERVICE DETAILS -->
            <h3 style="margin:0 0 12px 0;font-size:13px;line-height:18px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:1.5px;">Service Details</h3>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;border-top:1px solid #e2e8f0;">
              <tr>
                <td width="40%" valign="top" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#64748b;">Service</td>
                <td width="60%" valign="top" align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;font-weight:600;color:#0f172a;">${booking.service}</td>
              </tr>
              <tr>
                <td valign="top" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#64748b;">Frequency</td>
                <td valign="top" align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;font-weight:600;color:#0f172a;">${booking.details.frequency}</td>
              </tr>
              <tr>
                <td valign="top" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#64748b;">Duration</td>
                <td valign="top" align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:15px;line-height:20px;font-weight:600;color:#0f172a;">${booking.details.duration} hours</td>
              </tr>
              <tr>
                <td valign="top" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:13px;line-height:20px;color:#64748b;">Amount</td>
                <td valign="top" align="right" style="padding:12px 0;border-bottom:1px solid #e2e8f0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:17px;line-height:20px;font-weight:700;color:#059669;">&pound;${booking.payment.amount}</td>
              </tr>
            </table>

            <!-- DATE & TIME -->
            <h3 style="margin:0 0 12px 0;font-size:13px;line-height:18px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:1.5px;">Date &amp; Time</h3>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f0fdf4" style="background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;margin-bottom:28px;">
              <tr>
                <td style="padding:18px 20px 6px 20px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">
                  <div style="font-size:11px;line-height:16px;font-weight:700;color:#166534;text-transform:uppercase;letter-spacing:1px;">Date</div>
                  <div style="margin-top:4px;font-size:17px;line-height:24px;font-weight:700;color:#0f172a;">${new Date(booking.schedule.date).toLocaleDateString("en-GB", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</div>
                </td>
              </tr>
              <tr>
                <td style="padding:12px 20px 18px 20px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">
                  <div style="font-size:11px;line-height:16px;font-weight:700;color:#166534;text-transform:uppercase;letter-spacing:1px;">Time Slot</div>
                  <div style="margin-top:4px;font-size:17px;line-height:24px;font-weight:700;color:#0f172a;">${booking.schedule.timeSlot}${booking.schedule.preferredTime ? " (" + booking.schedule.preferredTime + ")" : ""}</div>
                </td>
              </tr>
            </table>

            <!-- ADDRESS -->
            <h3 style="margin:0 0 12px 0;font-size:13px;line-height:18px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:1.5px;">Service Address</h3>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f8fafc" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:28px;">
              <tr>
                <td style="padding:18px 20px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:15px;line-height:24px;font-weight:600;color:#0f172a;">
                  ${booking.details.address}
                  ${booking.details.postcode ? `<br /><span style="font-weight:700;letter-spacing:1px;">${booking.details.postcode}</span>` : ""}
                </td>
              </tr>
            </table>

            <!-- WHAT HAPPENS NEXT -->
            <h3 style="margin:0 0 12px 0;font-size:13px;line-height:18px;font-weight:700;color:#0f172a;text-transform:uppercase;letter-spacing:1.5px;">What Happens Next</h3>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
              <tr>
                <td width="32" valign="top" style="padding:0 0 14px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="24" height="24" align="center" bgcolor="#059669" style="background-color:#059669;border-radius:12px;font-family:Arial,sans-serif;font-size:12px;line-height:24px;font-weight:700;color:#ffffff;">1</td></tr></table></td>
                <td valign="top" style="padding:0 0 14px 0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:#374151;"><strong>Booking confirmed:</strong> your appointment is locked in.</td>
              </tr>
              <tr>
                <td width="32" valign="top" style="padding:0 0 14px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="24" height="24" align="center" bgcolor="#059669" style="background-color:#059669;border-radius:12px;font-family:Arial,sans-serif;font-size:12px;line-height:24px;font-weight:700;color:#ffffff;">2</td></tr></table></td>
                <td valign="top" style="padding:0 0 14px 0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:#374151;"><strong>Professional assigned:</strong> we'll match the best cleaner for your home.</td>
              </tr>
              <tr>
                <td width="32" valign="top" style="padding:0 0 14px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="24" height="24" align="center" bgcolor="#059669" style="background-color:#059669;border-radius:12px;font-family:Arial,sans-serif;font-size:12px;line-height:24px;font-weight:700;color:#ffffff;">3</td></tr></table></td>
                <td valign="top" style="padding:0 0 14px 0;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:#374151;"><strong>Reminder email:</strong> you'll get one 24 hours before your appointment.</td>
              </tr>
              <tr>
                <td width="32" valign="top"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="24" height="24" align="center" bgcolor="#059669" style="background-color:#059669;border-radius:12px;font-family:Arial,sans-serif;font-size:12px;line-height:24px;font-weight:700;color:#ffffff;">4</td></tr></table></td>
                <td valign="top" style="font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:22px;color:#374151;"><strong>Quality guaranteed:</strong> we stand behind our work with a 100% satisfaction guarantee.</td>
              </tr>
            </table>

          </td>
        </tr>

        <!-- SUPPORT -->
        <tr>
          <td align="center" style="padding:8px 28px 32px 28px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr><td style="border-top:1px solid #e2e8f0;font-size:1px;line-height:1px;height:1px;">&nbsp;</td></tr>
            </table>
            <p style="margin:20px 0 16px 0;font-size:14px;line-height:22px;color:#64748b;">Have any questions about your booking?</p>
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
              <tr>
                <td align="center" bgcolor="#059669" style="background-color:#059669;border-radius:8px;">
                  <a href="https://cleaniqservices.com/contact" target="_blank" style="display:inline-block;padding:14px 32px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;font-size:14px;line-height:18px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">Contact Support</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <!-- FOOTER -->
        <tr>
          <td align="center" bgcolor="#f0fdf4" style="background-color:#f0fdf4;padding:20px 24px;border-top:1px solid #bbf7d0;border-radius:0 0 16px 16px;font-family:'Segoe UI',Arial,Helvetica,sans-serif;">
            <p style="margin:0 0 6px 0;font-size:12px;line-height:18px;color:#047857;font-weight:600;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
            <p style="margin:0;font-size:11px;line-height:16px;color:#6b7280;">This is an automated message. Please do not reply to this email.</p>
          </td>
        </tr>

      </table>
    </td>
  </tr>
</table>
`,

  // ─── REVIEW REQUEST EMAIL ──────────────────────────────────────────────────
  reviewRequest: (booking, reviewUrl) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>How was your clean? — Cleaniq Services</title>
<style>
  @media only screen and (max-width:600px){
    .em-card{width:100%!important;border-radius:0!important}
    .em-pad{padding:28px 22px!important}
    .em-hpad{padding:32px 22px!important}
    .em-fpad{padding:20px 22px!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef0f3;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f3">
<tr><td align="center" style="padding:32px 12px;">
  <table class="em-card" width="600" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.07);">

    <!-- HEADER -->
    <tr>
      <td class="em-hpad" style="background-color:#0A5C43;padding:44px 48px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" width="70" style="border-radius:10px;display:block;margin:0 auto 18px;" />
        <p style="margin:0;color:#6EE7B7;font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">Service Complete</p>
        <h1 style="margin:8px 0 0;color:#ffffff;font-size:26px;font-weight:800;letter-spacing:-0.5px;">How did we do? &#11088;</h1>
        <p style="margin:10px 0 0;color:rgba(255,255,255,0.6);font-size:14px;">Your feedback means everything to us</p>
      </td>
    </tr>

    <!-- BODY -->
    <tr>
      <td class="em-pad" style="padding:40px 48px;">
        <p style="margin:0 0 24px;font-size:15px;color:#1e293b;line-height:1.7;">Hi <strong>${booking.customer.firstName}</strong>,</p>
        <p style="margin:0 0 28px;font-size:14px;color:#475569;line-height:1.7;">Thank you for choosing Cleaniq Services for your <strong>${booking.service}</strong>. We hope you're delighted with the result!</p>

        <!-- Booking ref -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
          <tr>
            <td style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:14px 20px;">
              <p style="margin:0 0 2px;font-size:10px;font-weight:700;color:#166534;letter-spacing:2px;text-transform:uppercase;">Booking Reference</p>
              <p style="margin:0;font-size:18px;font-weight:800;color:#0A5C43;">${booking.bookingId}</p>
            </td>
          </tr>
        </table>

        <!-- Stars -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:8px;">
          <tr>
            <td style="text-align:center;padding:8px 0 4px;">
              <p style="margin:0 0 14px;font-size:11px;font-weight:700;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">Share your experience</p>
              <p style="margin:0;font-size:40px;letter-spacing:4px;">&#11088;&#11088;&#11088;&#11088;&#11088;</p>
            </td>
          </tr>
        </table>

        <!-- CTA -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:24px;">
          <tr>
            <td align="center" style="padding:20px 0 8px;">
              <a href="https://g.page/r/CTGJLR1Z7dySEBM/review" style="display:inline-block;background-color:#0A5C43;color:#ffffff;text-decoration:none;font-size:15px;font-weight:800;padding:17px 44px;border-radius:8px;">Leave a Google Review</a>
            </td>
          </tr>
        </table>

        <p style="margin:0;font-size:12px;color:#94a3b8;text-align:center;line-height:1.6;">It only takes 30 seconds and helps other customers find us. Thank you so much!</p>
      </td>
    </tr>

    <!-- FOOTER -->
    <tr>
      <td class="em-fpad" style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 48px;text-align:center;">
        <p style="margin:0 0 4px;font-size:12px;color:#94a3b8;">&copy; 2026 Cleaniq Services Ltd &nbsp;&middot;&nbsp; Manchester, UK</p>
        <p style="margin:0;font-size:12px;color:#94a3b8;">Questions? <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;text-decoration:none;">info@cleaniqservices.com</a></p>
      </td>
    </tr>

  </table>
</td></tr>
</table>
</body>
</html>`,

  // ─── PAYMENT LINK EMAIL ────────────────────────────────────────────────────
  paymentLinkEmail: (booking, items, totalAmount, payUrl, note) => `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>Payment Request — Cleaniq Services</title>
<style>
  @media only screen and (max-width:600px){
    .em-card{width:100%!important;border-radius:0!important}
    .em-pad{padding:28px 22px!important}
    .em-hpad{padding:32px 22px!important}
    .em-fpad{padding:20px 22px!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:#eef0f3;font-family:Arial,Helvetica,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef0f3">
<tr><td align="center" style="padding:32px 12px;">
  <table class="em-card" width="600" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.07);">

    <!-- HEADER -->
    <tr>
      <td class="em-hpad" style="background-color:#0A5C43;padding:44px 48px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" width="70" style="border-radius:10px;display:block;margin:0 auto 18px;" />
        <p style="margin:0;color:#6EE7B7;font-size:11px;font-weight:700;letter-spacing:3px;text-transform:uppercase;">Action Required</p>
        <h1 style="margin:8px 0 0;color:#ffffff;font-size:26px;font-weight:800;letter-spacing:-0.5px;">Payment Request</h1>
        <p style="margin:10px 0 0;color:rgba(255,255,255,0.6);font-size:14px;">Secure payment for your Cleaniq services</p>
      </td>
    </tr>

    <!-- BODY -->
    <tr>
      <td class="em-pad" style="padding:40px 48px;">
        <p style="margin:0 0 26px;font-size:15px;color:#1e293b;line-height:1.7;">Hi <strong>${booking.customer.firstName}</strong>,<br>A payment has been prepared for your booking. Please review the details below and pay securely online.</p>

        <!-- Booking ref -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
          <tr>
            <td style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:14px 20px;">
              <p style="margin:0 0 2px;font-size:10px;font-weight:700;color:#166534;letter-spacing:2px;text-transform:uppercase;">Booking Reference</p>
              <p style="margin:0;font-size:18px;font-weight:800;color:#0A5C43;">${booking.bookingId}</p>
            </td>
          </tr>
        </table>

        <!-- Items table -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;margin-bottom:8px;font-size:13px;">
          <tr style="background:#0f172a;">
            <th style="padding:12px 16px;font-size:8px;font-weight:800;color:#6ee7b7;text-transform:uppercase;letter-spacing:1px;text-align:left;">Service / Item</th>
            <th style="padding:12px 16px;font-size:8px;font-weight:800;color:#6ee7b7;text-transform:uppercase;letter-spacing:1px;text-align:center;width:60px;">Qty</th>
            <th style="padding:12px 16px;font-size:8px;font-weight:800;color:#6ee7b7;text-transform:uppercase;letter-spacing:1px;text-align:right;width:100px;">Amount</th>
          </tr>
          ${(items || []).map((item) => `
          <tr style="border-bottom:1px solid #f1f5f9;">
            <td style="padding:14px 16px;font-size:13px;font-weight:600;color:#1e293b;">${item.name}</td>
            <td style="padding:14px 16px;font-size:13px;color:#64748b;text-align:center;">${item.qty || 1}</td>
            <td style="padding:14px 16px;font-size:13px;font-weight:700;color:#0f172a;text-align:right;">&#163;${((item.amount || 0) * (item.qty || 1)).toFixed(2)}</td>
          </tr>`).join("")}
        </table>

        <!-- Total -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:32px;">
          <tr>
            <td></td>
            <td style="width:200px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#0A5C43;border-radius:0 0 10px 10px;overflow:hidden;">
                <tr>
                  <td style="padding:14px 18px;font-size:10px;font-weight:800;color:rgba(255,255,255,0.7);text-transform:uppercase;letter-spacing:1px;">Total Due</td>
                  <td style="padding:14px 18px;font-size:22px;font-weight:900;color:#ffffff;text-align:right;">&#163;${Number(totalAmount).toFixed(2)}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        ${note ? `
        <!-- Admin note -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
          <tr>
            <td style="background:#fffbeb;border-left:4px solid #f59e0b;border-radius:0 8px 8px 0;padding:16px 18px;">
              <p style="margin:0 0 4px;font-size:10px;font-weight:800;color:#b45309;text-transform:uppercase;letter-spacing:1px;">Note from Cleaniq</p>
              <p style="margin:0;font-size:13px;color:#78350f;line-height:1.6;">${note}</p>
            </td>
          </tr>
        </table>
        ` : ""}

        <!-- Pay button -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:12px;">
          <tr>
            <td align="center" style="padding:4px 0 12px;">
              <a href="${payUrl}" style="display:inline-block;background-color:#0A5C43;color:#ffffff;text-decoration:none;font-size:15px;font-weight:800;padding:17px 48px;border-radius:8px;letter-spacing:0.3px;">Pay Securely Now</a>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 32px;font-size:12px;color:#94a3b8;text-align:center;">Powered by Stripe &mdash; 100% Secure &amp; Encrypted</p>

        <!-- Bank transfer option -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="border-top:1px solid #e2e8f0;padding-top:24px;">
              <p style="margin:0 0 14px;font-size:10px;font-weight:700;color:#94a3b8;letter-spacing:2px;text-transform:uppercase;">Or pay by bank transfer</p>
            </td>
          </tr>
        </table>
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;font-size:13px;margin-bottom:16px;">
          <tr><td style="padding:11px 16px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;width:40%;">Bank</td><td style="padding:11px 16px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">HSBC Bank</td></tr>
          <tr><td style="padding:11px 16px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Account Name</td><td style="padding:11px 16px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">Cleaniq Services Limited</td></tr>
          <tr><td style="padding:11px 16px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Sort Code</td><td style="padding:11px 16px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">40-11-56</td></tr>
          <tr><td style="padding:11px 16px;color:#64748b;font-weight:600;background:#f8fafc;border-bottom:1px solid #e2e8f0;">Account No.</td><td style="padding:11px 16px;color:#1e293b;font-weight:700;border-bottom:1px solid #e2e8f0;">81106546</td></tr>
          <tr><td colspan="2" style="padding:12px 16px;background:#f0fdf4;border-top:1px solid #bbf7d0;">
            <p style="margin:0;font-size:13px;color:#166534;"><strong>Reference:</strong> Use <strong>${booking.bookingId}</strong> so we can match your transfer.</p>
          </td></tr>
        </table>
      </td>
    </tr>

    <!-- FOOTER -->
    <tr>
      <td class="em-fpad" style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 48px;text-align:center;">
        <p style="margin:0 0 4px;font-size:12px;color:#94a3b8;">&copy; 2026 Cleaniq Services Ltd &nbsp;&middot;&nbsp; Manchester, UK</p>
        <p style="margin:0;font-size:12px;color:#94a3b8;">Questions? <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;text-decoration:none;">info@cleaniqservices.com</a></p>
      </td>
    </tr>

  </table>
</td></tr>
</table>
</body>
</html>`,

  leadAcknowledgement: (name) => `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 600px; margin: auto; border: 1px solid #e2e8f0; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0F172A; padding: 40px; text-align: center;">
        <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 100px; height: auto; margin-bottom: 16px; border-radius: 12px;" />
        <h1 style="color: #6EE7B7; margin: 0; font-size: 24px; letter-spacing: -0.5px;">Thanks for Reaching Out!</h1>
      </div>
      <div style="padding: 40px; color: #1e293b; line-height: 1.7;">
        <h2 style="font-size: 18px; margin-top: 0; color: #0F172A;">Hi ${name},</h2>
        <p style="font-size: 14px; color: #334155;">We've received your message and a member of our team will get back to you shortly — usually within 1 business day.</p>
        <p style="font-size: 14px; color: #334155;">In the meantime, feel free to browse our services or get an instant quote on our website.</p>
        <div style="text-align: center; margin-top: 32px;">
          <a href="https://cleaniqservices.com/services" style="display: inline-block; background-color: #0F172A; color: #6EE7B7; padding: 16px 32px; border-radius: 12px; text-decoration: none; font-weight: 800; font-size: 13px;">Browse Our Services</a>
        </div>
      </div>
      <div style="background-color: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #f1f5f9;">
        <p style="margin: 0; font-size: 11px; color: #94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  // Free-form invoice built in the admin Invoice Builder — every field
  // (items, notes, payment instructions, paid badge) is supplied by the
  // admin rather than derived from a fixed Booking record.
  customInvoice: (data) => {
    const {
      invoiceNumber = "",
      customerName = "",
      customerEmail = "",
      invoiceDate = new Date().toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      }),
      items = [],
      notes = "",
      paymentInstructions = "",
      showPaidBadge = false,
      currencySymbol = "£",
      paymentLink = "",
    } = data;

    const subtotal = items.reduce(
      (sum, i) => sum + (Number(i.qty) || 0) * (Number(i.rate) || 0),
      0,
    );

    const customerPhone = data.customerPhone || "";
    const customerAddress = data.customerAddress || "";
    const serviceDate = data.serviceDate || "";

    return `
<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:'Segoe UI',Arial,Helvetica,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7;padding:36px 16px">
  <tr><td align="center">
  <table width="620" cellpadding="0" cellspacing="0" style="max-width:620px;width:100%;border-radius:20px;overflow:hidden;box-shadow:0 24px 64px -12px rgba(15,23,42,0.22)">

    <!-- ░░ HEADER BAND ░░ -->
    <tr>
      <td style="background:#0A5C43;padding:44px 48px 36px;text-align:center">
        <!-- Logo — white text on green, no card needed -->
        <div style="margin-bottom:20px">
          <img src="https://cleaniqservices.com/lOGO.png"
               alt="Cleaniq Services"
               width="260"
               style="width:260px;max-width:260px;height:auto;display:block;margin:0 auto" />
        </div>
        <p style="margin:0 0 20px;font-size:11px;font-weight:800;color:rgba(255,255,255,0.5);text-transform:uppercase;letter-spacing:2.5px">Professional Cleaning Services</p>
        <!-- Invoice label -->
        <table cellpadding="0" cellspacing="0" style="margin:0 auto">
          <tr>
            <td style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);border-radius:12px;padding:14px 32px;text-align:center">
              <p style="margin:0;font-size:11px;font-weight:800;color:rgba(255,255,255,0.5);text-transform:uppercase;letter-spacing:2px;margin-bottom:6px">Invoice</p>
              <p style="margin:0;font-size:28px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;line-height:1">${invoiceNumber || "—"}</p>
              ${showPaidBadge ? `<div style="margin-top:12px"><span style="background:#6EE7B7;color:#064e3b;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:1.5px;padding:5px 18px;border-radius:999px">✓ PAID IN FULL</span></div>` : ""}
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- ░░ META STRIP ░░ -->
    <tr>
      <td style="background:#f0fdf4;border-top:3px solid #0A5C43;padding:0">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="padding:13px 20px;border-right:1px solid #bbf7d0;width:25%">
              <p style="margin:0 0 3px;font-size:8px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;opacity:.75">Invoice #</p>
              <p style="margin:0;font-size:11px;font-weight:700;color:#0f172a">${invoiceNumber || "—"}</p>
            </td>
            <td style="padding:13px 20px;border-right:1px solid #bbf7d0;width:25%">
              <p style="margin:0 0 3px;font-size:8px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;opacity:.75">Invoice Date</p>
              <p style="margin:0;font-size:11px;font-weight:700;color:#0f172a">${invoiceDate}</p>
            </td>
            <td style="padding:13px 20px;border-right:1px solid #bbf7d0;width:25%">
              <p style="margin:0 0 3px;font-size:8px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;opacity:.75">Service Date</p>
              <p style="margin:0;font-size:11px;font-weight:700;color:#0f172a">${serviceDate || "—"}</p>
            </td>
            <td style="padding:13px 20px;width:25%">
              <p style="margin:0 0 3px;font-size:8px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.2px;opacity:.75">Status</p>
              <p style="margin:0;font-size:11px;font-weight:800;color:${showPaidBadge ? "#16a34a" : "#d97706"}">${showPaidBadge ? "✓ Paid" : "Payment Due"}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- ░░ BILLED TO / FROM ░░ -->
    <tr>
      <td style="background:#ffffff;padding:32px 40px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="vertical-align:top;width:50%;padding-right:20px">
              <p style="margin:0 0 10px;font-size:9px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.5px;border-bottom:2px solid #d1fae5;padding-bottom:6px">Billed To</p>
              <p style="margin:0 0 4px;font-size:16px;font-weight:800;color:#0f172a">${customerName || "—"}</p>
              ${customerEmail ? `<p style="margin:0 0 2px;font-size:13px;color:#64748b">${customerEmail}</p>` : ""}
              ${customerPhone ? `<p style="margin:0 0 2px;font-size:13px;color:#64748b">${customerPhone}</p>` : ""}
              ${customerAddress ? `<p style="margin:4px 0 0;font-size:13px;color:#64748b;line-height:1.5">${customerAddress}</p>` : ""}
            </td>
            <td style="vertical-align:top;width:50%;text-align:right;padding-left:20px">
              <p style="margin:0 0 10px;font-size:9px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1.5px;border-bottom:2px solid #d1fae5;padding-bottom:6px">From</p>
              <p style="margin:0 0 4px;font-size:16px;font-weight:800;color:#0f172a">Cleaniq Services Ltd</p>
              <p style="margin:0 0 2px;font-size:13px;color:#64748b">info@cleaniqservices.com</p>
              <p style="margin:0 0 2px;font-size:13px;color:#64748b">+44 7846 726428</p>
              <p style="margin:0;font-size:13px;color:#64748b">cleaniqservices.com</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    <!-- ░░ LINE ITEMS ░░ -->
    <tr>
      <td style="background:#ffffff;padding:0 40px">
        <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0">
          <thead>
            <tr style="background:#0f172a">
              <th style="padding:13px 18px;text-align:left;font-size:9px;font-weight:800;color:#6EE7B7;text-transform:uppercase;letter-spacing:1.2px">Description</th>
              <th style="padding:13px 18px;text-align:center;font-size:9px;font-weight:800;color:#6EE7B7;text-transform:uppercase;letter-spacing:1.2px;width:48px">Qty</th>
              <th style="padding:13px 18px;text-align:right;font-size:9px;font-weight:800;color:#6EE7B7;text-transform:uppercase;letter-spacing:1.2px;width:80px">Rate</th>
              <th style="padding:13px 18px;text-align:right;font-size:9px;font-weight:800;color:#6EE7B7;text-transform:uppercase;letter-spacing:1.2px;width:90px">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (item, idx) => `
            <tr style="background:${idx % 2 === 0 ? "#ffffff" : "#f9fafb"}">
              <td style="padding:14px 18px;font-size:14px;color:#0f172a;font-weight:600;border-bottom:1px solid #f1f5f9">${item.description || "—"}</td>
              <td style="padding:14px 18px;text-align:center;font-size:14px;color:#64748b;border-bottom:1px solid #f1f5f9">${item.qty || 1}</td>
              <td style="padding:14px 18px;text-align:right;font-size:14px;color:#64748b;border-bottom:1px solid #f1f5f9">${currencySymbol}${Number(item.rate || 0).toFixed(2)}</td>
              <td style="padding:14px 18px;text-align:right;font-size:14px;font-weight:700;color:#0f172a;border-bottom:1px solid #f1f5f9">${currencySymbol}${((Number(item.qty) || 0) * (Number(item.rate) || 0)).toFixed(2)}</td>
            </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </td>
    </tr>

    <!-- ░░ TOTAL ░░ -->
    <tr>
      <td style="background:#ffffff;padding:16px 40px 36px">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td></td>
            <td align="right" style="width:260px">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#0A5C43;border-radius:14px;overflow:hidden">
                <tr>
                  <td style="padding:18px 22px;font-size:12px;font-weight:800;color:rgba(255,255,255,0.7);text-transform:uppercase;letter-spacing:1.2px">Total ${showPaidBadge ? "Paid" : "Due"}</td>
                  <td align="right" style="padding:18px 22px;font-size:26px;font-weight:900;color:#ffffff">${currencySymbol}${subtotal.toFixed(2)}</td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>

    ${
      paymentLink
        ? `
    <!-- ░░ PAY NOW ░░ -->
    <tr>
      <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:28px 40px;text-align:center">
        <p style="margin:0 0 16px;font-size:14px;font-weight:700;color:#0f172a">Ready to pay online?</p>
        <a href="${paymentLink}" style="display:inline-block;background:linear-gradient(135deg,#4f46e5,#6366f1);color:#ffffff;padding:16px 48px;border-radius:14px;text-decoration:none;font-weight:800;font-size:15px;box-shadow:0 8px 24px -4px rgba(79,70,229,0.4)">💳 Pay Now Securely</a>
        <p style="margin:12px 0 0;font-size:11px;color:#94a3b8">Encrypted · Powered by Stripe</p>
      </td>
    </tr>`
        : ""
    }

    ${
      paymentInstructions
        ? `
    <!-- ░░ BANK DETAILS ░░ -->
    <tr>
      <td style="background:#f8fafc;padding:${paymentLink ? "0" : "28px"} 40px 28px">
        <table width="100%" cellpadding="0" cellspacing="0" style="border-radius:14px;overflow:hidden;border:1px solid #e2e8f0">
          <tr><td style="background:#0f172a;padding:11px 20px"><p style="margin:0;font-size:9px;font-weight:800;color:#6EE7B7;text-transform:uppercase;letter-spacing:1.5px">Bank Transfer Details</p></td></tr>
          <tr><td style="background:#ffffff;padding:20px"><p style="margin:0;font-size:13px;color:#334155;white-space:pre-line;line-height:2;font-weight:500">${paymentInstructions}</p></td></tr>
        </table>
      </td>
    </tr>`
        : ""
    }

    ${
      notes
        ? `
    <!-- ░░ NOTES ░░ -->
    <tr>
      <td style="padding:0 40px 28px;background:#f8fafc">
        <div style="background:#f0fdf4;border-radius:14px;padding:18px 22px;border-left:4px solid #0A5C43">
          <p style="margin:0 0 6px;font-size:9px;font-weight:800;color:#0A5C43;text-transform:uppercase;letter-spacing:1px">Note</p>
          <p style="margin:0;font-size:13px;color:#065f46;white-space:pre-line;line-height:1.7">${notes}</p>
        </div>
      </td>
    </tr>`
        : ""
    }

    <!-- ░░ DOWNLOAD BUTTON ░░ -->
    ${data.downloadUrl ? `
    <tr>
      <td style="background:#f8fafc;padding:28px 40px;text-align:center;border-top:1px solid #e2e8f0">
        <p style="margin:0 0 14px;font-size:13px;color:#64748b;font-weight:600">Your invoice is also attached to this email, or tap below to download it anytime:</p>
        <a href="${data.downloadUrl}"
           style="display:inline-block;background:#0A5C43;color:#ffffff;text-decoration:none;font-size:14px;font-weight:800;padding:14px 36px;border-radius:12px;letter-spacing:0.3px">
          ⬇&nbsp; Download Invoice PDF
        </a>
      </td>
    </tr>` : ""}

    <!-- ░░ THANK YOU ░░ -->
    <tr>
      <td style="background:#0A5C43;padding:28px 40px;text-align:center">
        <p style="margin:0 0 4px;font-size:16px;font-weight:800;color:#ffffff">Thank you for choosing Cleaniq Services</p>
        <p style="margin:0;font-size:12px;color:rgba(255,255,255,0.6)">We're committed to delivering a spotless clean every time.</p>
      </td>
    </tr>

    <!-- ░░ FOOTER ░░ -->
    <tr>
      <td style="background:#0f172a;padding:22px 40px;text-align:center">
        <p style="margin:0 0 5px;font-size:12px;color:#64748b;font-weight:600">Cleaniq Services Limited</p>
        <p style="margin:0 0 8px;font-size:11px;color:#475569">info@cleaniqservices.com &nbsp;·&nbsp; cleaniqservices.com &nbsp;·&nbsp; +44 7846 726428</p>
        <p style="margin:0;font-size:10px;color:#334155">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </td>
    </tr>

  </table>
  </td></tr>
</table>
</body>
</html>
  `;
  },


};
Object.assign(templates, require("./cleaniqEmailTemplates"));   // ← ADD THIS LINE


// ─── Automation Templates ───────────────────────────────────────────────────
const automationTemplates = {
  bookingReminder24h: ({ firstName, service, date, time, bookingRef, amount, when = "tomorrow", promoHtml = "" }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Your clean is ${when} 📅</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p>Just a friendly reminder that your <strong>${service}</strong> is scheduled for <strong>${when}, ${date}</strong>${time ? ` at <strong>${time}</strong>` : ""}.</p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;padding:20px;margin:24px 0;">
          <p style="margin:4px 0;font-size:14px;"><strong>Booking Ref:</strong> ${bookingRef}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Service:</strong> ${service}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Date:</strong> ${date}${time ? ` at ${time}` : ""}</p>
          ${amount ? `<p style="margin:4px 0;font-size:14px;"><strong>Amount:</strong> £${amount}</p>` : ""}
        </div>
        <p style="font-size:14px;color:#475569;">Please ensure access to the property and any special instructions have been passed on to our team.</p>
        ${promoHtml}
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/account/dashboard" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">View Booking</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  bookingReminder3h: ({ firstName, service, date, time, bookingRef }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0A5C43;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Your cleaner is on the way! 🧹</h1>
        <p style="color:#d1fae5;margin-top:8px;font-size:14px;">Arriving in approximately 3 hours</p>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p>Your <strong>${service}</strong> team is on the way and will arrive in approximately <strong>3 hours</strong>${time ? ` (at <strong>${time}</strong>)` : ""}.</p>
        <div style="background:#f0fdf4;border:1px solid #86efac;border-radius:16px;padding:20px;margin:24px 0;">
          <p style="margin:4px 0;font-size:14px;"><strong>Booking Ref:</strong> ${bookingRef}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Service:</strong> ${service}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Date:</strong> ${date}${time ? ` at ${time}` : ""}</p>
        </div>
        <p style="font-size:14px;color:#475569;">Please make sure our team can access the property. If you need to reach us, reply to this email or call us.</p>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  bookingReminder1h: ({ firstName, service, date, time, bookingRef }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0A5C43;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Your cleaner arrives in 1 hour! ⏰</h1>
        <p style="color:#d1fae5;margin-top:8px;font-size:14px;">Almost time — get ready for a spotless home</p>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p>Just a heads-up — your <strong>${service}</strong> team will be with you in approximately <strong>1 hour</strong>${time ? ` (at <strong>${time}</strong>)` : ""}.</p>
        <div style="background:#f0fdf4;border:2px solid #6ee7b7;border-radius:16px;padding:20px;margin:24px 0;">
          <p style="margin:4px 0;font-size:14px;"><strong>Booking Ref:</strong> ${bookingRef}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Service:</strong> ${service}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Date:</strong> ${date}${time ? ` at ${time}` : ""}</p>
        </div>
        <p style="font-size:14px;color:#475569;">Please ensure our team has access to the property. If anything has changed, contact us immediately.</p>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com" style="background:#0A5C43;color:#fff;padding:14px 32px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Cleaniq Services</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  reviewRequest: ({ firstName, service, reviewUrl }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">How was your clean? ⭐</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;text-align:center;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p style="font-size:15px;">We hope you're delighted with your <strong>${service}</strong> today!</p>
        <p style="font-size:14px;color:#475569;">Your feedback means the world to us and helps other customers find Cleaniq. It only takes 30 seconds.</p>
        <div style="margin:32px 0;">
          <div style="font-size:32px;letter-spacing:4px;margin-bottom:16px;">⭐⭐⭐⭐⭐</div>
          <a href="${reviewUrl}" style="background:#0F172A;color:#6EE7B7;padding:18px 40px;border-radius:14px;text-decoration:none;font-weight:800;font-size:15px;display:inline-block;">Leave a Google Review</a>
        </div>
        <p style="font-size:13px;color:#94a3b8;">Thank you so much — we look forward to serving you again.</p>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  referralOffer: ({ firstName }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#0F172A,#1e3a8a);padding:40px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Share Cleaniq, Both Save! 🎁</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;text-align:center;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p style="font-size:15px;">Thank you for choosing Cleaniq. We'd love for your friends and family to experience the same standard of clean.</p>
        <div style="background:linear-gradient(135deg,#f0fdf4,#dcfce7);border:2px solid #86efac;border-radius:20px;padding:28px;margin:28px 0;">
          <p style="margin:0;font-size:13px;font-weight:800;color:#065f46;text-transform:uppercase;letter-spacing:1px;">Referral Offer</p>
          <p style="margin:8px 0;font-size:28px;font-weight:900;color:#0F172A;">£20 off for them</p>
          <p style="margin:0;font-size:14px;color:#064E3B;font-weight:600;">when they book their first Cleaniq service</p>
        </div>
        <p style="font-size:14px;color:#475569;">Simply ask them to mention your name when booking or forward this email.</p>
        <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;margin-top:12px;">Book for a Friend</a>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  rebookingDiscount: ({ firstName, service }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Time for another clean? 🧹</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;text-align:center;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p style="font-size:15px;">It's been a few days since your <strong>${service}</strong> — we hope you loved the results!</p>
        <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:2px solid #fcd34d;border-radius:20px;padding:28px;margin:28px 0;">
          <p style="margin:0;font-size:13px;font-weight:800;color:#92400e;text-transform:uppercase;letter-spacing:1px;">Exclusive Returning Customer Offer</p>
          <p style="margin:10px 0 4px;font-size:36px;font-weight:900;color:#0F172A;">10% OFF</p>
          <p style="margin:0;font-size:14px;color:#92400e;font-weight:600;">your next booking — valid this week only</p>
        </div>
        <p style="font-size:14px;color:#475569;">Use code <strong>RETURN10</strong> when you book online, or simply reply to this email.</p>
        <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;margin-top:12px;">Book Again</a>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  quoteFollowup24h: ({ firstName, service, quoteRef, amount }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Still thinking about it? 💭</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p style="font-size:15px;">We sent you a quote yesterday for your <strong>${service}</strong> and wanted to check in — do you have any questions?</p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;padding:20px;margin:24px 0;">
          <p style="margin:4px 0;font-size:14px;"><strong>Quote Ref:</strong> ${quoteRef}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Service:</strong> ${service}</p>
          ${amount ? `<p style="margin:4px 0;font-size:14px;"><strong>Quoted Price:</strong> £${amount}</p>` : ""}
        </div>
        <p style="font-size:14px;color:#475569;">We're happy to answer any questions or adjust the quote to better suit your needs. Simply reply to this email or call us.</p>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Book Now</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  quoteFollowup3d: ({ firstName, service, quoteRef, amount }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Following up on your quote 📋</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p style="font-size:15px;">We sent you a quote for <strong>${service}</strong> a few days ago and just wanted to follow up.</p>
        <p style="font-size:14px;color:#475569;">Our availability is filling up. If you'd like to secure your preferred date, we'd recommend booking soon.</p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;padding:20px;margin:24px 0;">
          <p style="margin:4px 0;font-size:14px;"><strong>Quote Ref:</strong> ${quoteRef}</p>
          <p style="margin:4px 0;font-size:14px;"><strong>Service:</strong> ${service}</p>
          ${amount ? `<p style="margin:4px 0;font-size:14px;"><strong>Quoted Price:</strong> £${amount}</p>` : ""}
        </div>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Confirm My Booking</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  lostLead7d: ({ firstName, service, quoteRef }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#0F172A,#1e3a8a);padding:40px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">We're still here for you 💚</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.7;">
        <h2 style="margin-top:0;font-size:20px;">Hi ${firstName},</h2>
        <p style="font-size:15px;">We noticed you requested a quote for <strong>${service}</strong> but haven't booked yet — no worries at all, life gets busy!</p>
        <p style="font-size:14px;color:#475569;">We're still happy to help and want to make it easy for you to get started. Here's a little something from us:</p>
        <div style="background:linear-gradient(135deg,#fef3c7,#fde68a);border:2px solid #fcd34d;border-radius:20px;padding:28px;margin:28px 0;text-align:center;">
          <p style="margin:0;font-size:13px;font-weight:800;color:#92400e;text-transform:uppercase;letter-spacing:1px;">Special Offer — Book This Week</p>
          <p style="margin:10px 0 4px;font-size:36px;font-weight:900;color:#0F172A;">10% OFF</p>
          <p style="margin:0;font-size:14px;color:#92400e;font-weight:700;">Quote Reference: ${quoteRef}</p>
        </div>
        <p style="font-size:14px;color:#475569;">Simply reply to this email or book online — mention your quote reference and we'll apply the discount automatically.</p>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Claim My 10% Off</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  // ─── CUSTOMER FOLLOW-UP EMAILS ────────────────────────────────────────────

  followup1w: ({ firstName, service }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Following up 👋</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.8;">
        <p style="margin-top:0;font-size:15px;">Hi ${firstName},</p>
        <p style="font-size:15px;">It's been a week since your <strong>${service}</strong> — we hope your space is still looking great!</p>
        <p style="font-size:15px;">If you'd like to keep it that way with a regular clean, we'd love to set something up for you. Regular customers get priority booking and consistent cleaning standards.</p>
        <p style="font-size:15px;">Just reply to this email or click below to book your next clean.</p>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Book My Next Clean</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  followup2w: ({ firstName, service }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Quick check-in ✅</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.8;">
        <p style="margin-top:0;font-size:15px;">Hi ${firstName},</p>
        <p style="font-size:15px;">Two weeks on from your <strong>${service}</strong> — just wanted to check in and see how things are.</p>
        <p style="font-size:15px;">We know life gets busy. If you haven't had a chance to book a follow-up yet, now is a great time. A fortnightly or monthly clean keeps your space consistently fresh without you having to think about it.</p>
        <p style="font-size:15px;">If now isn't the right time, no worries at all — we're here whenever you're ready.</p>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Book a Clean</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  followup1m: ({ firstName, service }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">A month on — how's your space? 🏡</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.8;">
        <p style="margin-top:0;font-size:15px;">Hi ${firstName},</p>
        <p style="font-size:15px;">It's been about a month since your <strong>${service}</strong> with us. Dust and grime have a way of building back up — a monthly deep clean is one of the best ways to stay on top of it.</p>
        <p style="font-size:15px;">We'd love to welcome you back. Book this month and we'll make sure your space feels as fresh as the first time.</p>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Book Now</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  followup2m: ({ firstName }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:#0F172A;padding:36px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">Checking back in 💬</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.8;">
        <p style="margin-top:0;font-size:15px;">Hi ${firstName},</p>
        <p style="font-size:15px;">It's been a couple of months — we've been thinking about you!</p>
        <p style="font-size:15px;">Whether things have changed at home or work and you'd like some extra support, or you're just ready for a proper deep clean, we're here to help.</p>
        <p style="font-size:15px;">Our team is fully available and we'd love to have you back as a customer.</p>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Book a Clean</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,

  followup3m: ({ firstName }) => `
    <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:24px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#0F172A,#073d27);padding:40px;text-align:center;">
        <img src="https://cleaniqservices.com/preview.jpg" style="width:90px;border-radius:12px;margin-bottom:16px;" />
        <h1 style="color:#6EE7B7;margin:0;font-size:24px;">We're still here for you 💚</h1>
      </div>
      <div style="padding:40px;color:#1e293b;line-height:1.8;">
        <p style="margin-top:0;font-size:15px;">Hi ${firstName},</p>
        <p style="font-size:15px;">It's been 3 months since we last cleaned for you — time flies!</p>
        <p style="font-size:15px;">This is our final gentle check-in. We don't want to clutter your inbox, but we did want you to know that cleaniq services is always here whenever you need us — whether that's a one-off deep clean, end of tenancy, or regular visits.</p>
        <p style="font-size:15px;">It would be a pleasure to serve you again.</p>
        <div style="text-align:center;margin-top:32px;">
          <a href="https://cleaniqservices.com/booking" style="background:#0F172A;color:#6EE7B7;padding:16px 36px;border-radius:12px;text-decoration:none;font-weight:800;font-size:14px;display:inline-block;">Book a Clean</a>
        </div>
      </div>
      <div style="background:#f8fafc;padding:18px;text-align:center;border-top:1px solid #e2e8f0;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
      </div>
    </div>
  `,
};
// ─── Transactional worker-event emails sent to the customer ──────────────────

const workerEventEmails = {
  // Sent when a worker accepts the job
  workerAccepted: (booking, worker) => {
    const firstName = booking.customer?.firstName || "there";
    const workerName = worker
      ? `${worker.firstName} ${worker.lastName}`
      : booking.assignedWorkerName || "Your cleaner";
    const initials = workerName
      .split(" ")
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    const service = booking.service || "Cleaning Service";
    const ref = booking.bookingId || "";
    const address = [booking.details?.address, booking.details?.postcode]
      .filter(Boolean)
      .join(", ");
    const dateStr = booking.schedule?.date
      ? new Date(booking.schedule.date).toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        })
      : "Scheduled date";
    const timeSlot = booking.schedule?.timeSlot || "";
    const phone = worker?.phone || "";
    const acceptedAt = new Date(
      booking.jobAcceptedTime || Date.now(),
    ).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

    return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f1f5f9;">
<div style="font-family:'Segoe UI',Arial,sans-serif;max-width:600px;margin:0 auto;background:#ffffff;border-radius:24px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">

  <!-- Header -->
  <div style="background:linear-gradient(135deg,#0A5C43 0%,#0F6B4C 60%,#1a7a59 100%);padding:48px 40px 40px;text-align:center;position:relative;">
    <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq" style="width:72px;height:72px;border-radius:16px;object-fit:cover;border:3px solid rgba(110,231,183,0.4);margin-bottom:20px;" />
    <div style="display:inline-block;background:rgba(110,231,183,0.15);border:1px solid rgba(110,231,183,0.4);border-radius:100px;padding:6px 18px;margin-bottom:18px;">
      <span style="color:#6EE7B7;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;">Cleaner Assigned</span>
    </div>
    <h1 style="color:#ffffff;margin:0;font-size:28px;font-weight:900;letter-spacing:-0.5px;line-height:1.2;">Your cleaner is confirmed!</h1>
    <p style="color:#a7f3d0;margin:10px 0 0;font-size:15px;font-weight:500;">Someone great is on their way to you</p>
  </div>

  <!-- Greeting -->
  <div style="padding:36px 40px 0;">
    <p style="color:#0f172a;font-size:16px;font-weight:700;margin:0 0 6px;">Hi ${firstName} 👋</p>
    <p style="color:#475569;font-size:14px;line-height:1.7;margin:0;">Great news — a cleaner has accepted your booking and is committed to your scheduled clean. Here's everything you need to know about who's coming.</p>
  </div>

  <!-- Worker Card -->
  <div style="margin:28px 40px 0;background:linear-gradient(135deg,#f0fdf4,#ecfdf5);border:1.5px solid #a7f3d0;border-radius:20px;padding:24px;display:flex;align-items:center;">
    <table width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td style="vertical-align:middle;width:72px;">
          <div style="width:64px;height:64px;border-radius:50%;background:linear-gradient(135deg,#0A5C43,#059669);display:flex;align-items:center;justify-content:center;text-align:center;">
            <span style="color:#ffffff;font-size:22px;font-weight:900;line-height:64px;display:block;">${initials}</span>
          </div>
        </td>
        <td style="vertical-align:middle;padding-left:18px;">
          <p style="margin:0;font-size:18px;font-weight:900;color:#064e3b;">${workerName}</p>
          <p style="margin:4px 0 0;font-size:13px;color:#059669;font-weight:700;">✓ Verified Cleaniq Professional</p>
          ${phone ? `<p style="margin:4px 0 0;font-size:13px;color:#475569;">📞 ${phone}</p>` : ""}
          <p style="margin:6px 0 0;font-size:12px;color:#6b7280;">Accepted at ${acceptedAt}</p>
        </td>
      </tr>
    </table>
  </div>

  <!-- Job Details -->
  <div style="margin:24px 40px 0;">
    <p style="font-size:11px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:1.5px;margin:0 0 12px;">Booking Details</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
      <tr style="background:#f8fafc;border-bottom:1px solid #e2e8f0;">
        <td style="padding:14px 16px;font-size:13px;color:#64748b;font-weight:600;width:40%;">📋 Reference</td>
        <td style="padding:14px 16px;font-size:13px;color:#0f172a;font-weight:800;">${ref}</td>
      </tr>
      <tr style="border-bottom:1px solid #e2e8f0;">
        <td style="padding:14px 16px;font-size:13px;color:#64748b;font-weight:600;">🧹 Service</td>
        <td style="padding:14px 16px;font-size:13px;color:#0f172a;font-weight:700;">${service}</td>
      </tr>
      <tr style="background:#f8fafc;border-bottom:1px solid #e2e8f0;">
        <td style="padding:14px 16px;font-size:13px;color:#64748b;font-weight:600;">📅 Date</td>
        <td style="padding:14px 16px;font-size:13px;color:#0f172a;font-weight:700;">${dateStr}</td>
      </tr>
      ${timeSlot ? `<tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:14px 16px;font-size:13px;color:#64748b;font-weight:600;">🕐 Time Slot</td><td style="padding:14px 16px;font-size:13px;color:#0f172a;font-weight:700;">${timeSlot}</td></tr>` : ""}
      ${address ? `<tr style="background:#f8fafc;"><td style="padding:14px 16px;font-size:13px;color:#64748b;font-weight:600;">📍 Address</td><td style="padding:14px 16px;font-size:13px;color:#0f172a;font-weight:700;">${address}</td></tr>` : ""}
    </table>
  </div>

  <!-- What to expect -->
  <div style="margin:24px 40px 0;background:#fffbeb;border:1px solid #fde68a;border-radius:16px;padding:20px;">
    <p style="margin:0 0 10px;font-size:12px;font-weight:800;color:#92400e;text-transform:uppercase;letter-spacing:1px;">What to expect</p>
    <p style="margin:0 0 6px;font-size:13px;color:#78350f;line-height:1.6;">✅ Your cleaner will contact you if they need access instructions</p>
    <p style="margin:0 0 6px;font-size:13px;color:#78350f;line-height:1.6;">✅ You'll receive another email when they arrive at your property</p>
    <p style="margin:0;font-size:13px;color:#78350f;line-height:1.6;">✅ You'll be notified once the job is complete with a full summary</p>
  </div>

  <!-- CTA -->
  <div style="text-align:center;padding:32px 40px 0;">
    <a href="https://cleaniqservices.com/account/dashboard" style="display:inline-block;background:linear-gradient(135deg,#0A5C43,#059669);color:#ffffff;padding:16px 40px;border-radius:14px;text-decoration:none;font-weight:800;font-size:15px;letter-spacing:0.3px;">View My Booking →</a>
  </div>

  <!-- Footer -->
  <div style="padding:28px 40px;margin-top:32px;border-top:1px solid #f1f5f9;text-align:center;">
    <p style="margin:0 0 4px;font-size:11px;color:#94a3b8;">© 2026 Cleaniq Services · Professional Cleaning You Can Trust</p>
    <p style="margin:0;font-size:11px;color:#cbd5e1;">Questions? Email us at <a href="mailto:info@cleaniqservices.com" style="color:#0A5C43;">info@cleaniqservices.com</a></p>
  </div>
</div></body></html>`;
  },

  // Sent when worker marks themselves as arrived
  workerArrived: (booking) => {
    const firstName = booking.customer?.firstName || "there";
    const workerName = booking.assignedWorkerName || "Your cleaner";
    const initials = workerName.split(/\s+/).filter((n) => /^[a-z]/i.test(n)).map((n) => n[0]).join("").slice(0, 2).toUpperCase();
    const service = booking.service || "Cleaning Service";
    const ref = booking.bookingId || "";
    const address = [booking.details?.address, booking.details?.postcode].filter(Boolean).join(", ");
    const mapsLink = address ? `https://www.google.com/maps/search/${encodeURIComponent(address)}` : null;
    const arrivedAt = new Date(booking.jobArrivedTime || Date.now()).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const arrivedDate = new Date(booking.jobArrivedTime || Date.now()).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>Your cleaner has arrived — Cleaniq</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f0f4f8; -webkit-text-size-adjust: 100%; }
    table { border-collapse: collapse; }
    img { display: block; border: 0; outline: none; }
    a { color: inherit; }
    @media only screen and (max-width: 600px) {
      .outer { width: 100% !important; border-radius: 0 !important; }
      .pad { padding: 28px 20px !important; }
      .header-pad { padding: 36px 20px 32px !important; }
      .stat-td { display: block !important; width: 100% !important; padding: 0 0 12px 0 !important; }
      .stat-td:last-child { padding-bottom: 0 !important; }
      .two-col td { display: block !important; width: 100% !important; padding: 0 0 12px 0 !important; }
      .two-col td:last-child { padding: 0 !important; }
      .hide-mobile { display: none !important; }
      h1.main-title { font-size: 26px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f0f4f8;">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f0f4f8;padding:32px 16px;">
  <tr><td align="center">
    <table class="outer" width="600" cellpadding="0" cellspacing="0" role="presentation" style="width:600px;max-width:600px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 4px 32px rgba(0,0,0,0.10);">

      <!-- ── HEADER ── -->
      <tr>
        <td class="header-pad" style="background-color:#0A5C43;padding:40px 48px 36px;text-align:center;">
          <!-- Logo -->
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin:0 auto 24px;">
            <tr><td style="background-color:#ffffff;border-radius:14px;padding:10px 18px;">
              <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" width="120" style="height:36px;width:120px;object-fit:contain;display:block;" />
            </td></tr>
          </table>
          <!-- Badge -->
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin:0 auto 20px;">
            <tr><td style="background-color:rgba(110,231,183,0.15);border:1px solid rgba(110,231,183,0.4);border-radius:100px;padding:6px 20px;">
              <span style="color:#6EE7B7;font-size:11px;font-weight:800;letter-spacing:2px;text-transform:uppercase;font-family:Arial,sans-serif;">&#128205; Cleaner Arrived</span>
            </td></tr>
          </table>
          <h1 class="main-title" style="color:#ffffff;margin:0 0 10px;font-size:28px;font-weight:900;letter-spacing:-0.5px;line-height:1.25;font-family:Arial,Helvetica,sans-serif;">Your cleaner is here!</h1>
          <p style="color:#a7f3d0;margin:0;font-size:15px;line-height:1.5;font-family:Arial,sans-serif;">They've arrived at your property and are ready to start &#128682;</p>
        </td>
      </tr>

      <!-- ── ARRIVED TIME BADGE ── -->
      <tr>
        <td style="padding:32px 48px 0;text-align:center;">
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin:0 auto;">
            <tr><td style="background-color:#f0fdf4;border:2px solid #6EE7B7;border-radius:16px;padding:18px 40px;text-align:center;">
              <p style="margin:0 0 4px;font-size:11px;font-weight:800;color:#059669;text-transform:uppercase;letter-spacing:2px;font-family:Arial,sans-serif;">Arrived at</p>
              <p style="margin:0 0 2px;font-size:36px;font-weight:900;color:#0A5C43;letter-spacing:-1px;font-family:Arial,Helvetica,sans-serif;">${arrivedAt}</p>
              <p style="margin:0;font-size:13px;color:#059669;font-weight:600;font-family:Arial,sans-serif;">${arrivedDate}</p>
            </td></tr>
          </table>
        </td>
      </tr>

      <!-- ── GREETING ── -->
      <tr>
        <td class="pad" style="padding:28px 48px 0;">
          <p style="margin:0 0 8px;font-size:17px;font-weight:700;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">Hi ${firstName},</p>
          <p style="margin:0;font-size:15px;line-height:1.75;color:#475569;font-family:Arial,sans-serif;"><strong style="color:#0A5C43;">${workerName}</strong> has arrived at your property and is ready to begin your <strong style="color:#0f172a;">${service}</strong>. Please open the door to let them in.</p>
        </td>
      </tr>

      <!-- ── WORKER + ADDRESS CARDS ── -->
      <tr>
        <td class="pad" style="padding:20px 48px 0;">
          <table class="two-col" width="100%" cellpadding="0" cellspacing="0" role="presentation">
            <tr>
              <!-- Worker card -->
              <td style="vertical-align:top;width:50%;padding-right:8px;">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f0fdf4;border:1.5px solid #a7f3d0;border-radius:16px;">
                  <tr><td style="padding:20px;">
                    <p style="margin:0 0 14px;font-size:10px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:1.5px;font-family:Arial,sans-serif;">Your Cleaner</p>
                    <!-- Avatar -->
                    <table cellpadding="0" cellspacing="0" role="presentation" style="margin-bottom:12px;">
                      <tr><td style="width:48px;height:48px;background:linear-gradient(135deg,#0A5C43,#059669);border-radius:50%;text-align:center;vertical-align:middle;">
                        <span style="color:#ffffff;font-size:17px;font-weight:900;font-family:Arial,sans-serif;line-height:48px;display:block;">${initials}</span>
                      </td></tr>
                    </table>
                    <p style="margin:0 0 4px;font-size:15px;font-weight:800;color:#064e3b;font-family:Arial,Helvetica,sans-serif;">${workerName}</p>
                    <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#059669;font-family:Arial,sans-serif;">&#10003; Verified Professional</p>
                    <p style="margin:0;font-size:11px;color:#94a3b8;font-family:Arial,sans-serif;">Ref: ${ref}</p>
                  </td></tr>
                </table>
              </td>
              <!-- Address card -->
              <td style="vertical-align:top;width:50%;padding-left:8px;">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f8fafc;border:1.5px solid #e2e8f0;border-radius:16px;">
                  <tr><td style="padding:20px;">
                    <p style="margin:0 0 10px;font-size:10px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:1.5px;font-family:Arial,sans-serif;">&#128205; Property</p>
                    <p style="margin:0 0 14px;font-size:13px;font-weight:600;color:#0f172a;line-height:1.6;font-family:Arial,sans-serif;">${address || "Your registered address"}</p>
                    ${mapsLink ? `<a href="${mapsLink}" style="display:inline-block;background-color:#0A5C43;color:#ffffff;padding:9px 16px;border-radius:10px;text-decoration:none;font-weight:800;font-size:12px;font-family:Arial,sans-serif;">View on Maps &#8594;</a>` : ""}
                  </td></tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- ── TIPS ── -->
      <tr>
        <td class="pad" style="padding:20px 48px 0;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:16px;">
            <tr><td style="padding:22px 24px;">
              <p style="margin:0 0 14px;font-size:11px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:1.5px;font-family:Arial,sans-serif;">For a great clean</p>
              <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
                <tr><td style="padding:5px 0;font-size:14px;color:#334155;font-family:Arial,sans-serif;">&#128273;&nbsp;&nbsp;Show your cleaner where supplies are kept</td></tr>
                <tr><td style="padding:5px 0;font-size:14px;color:#334155;font-family:Arial,sans-serif;">&#128062;&nbsp;&nbsp;Secure any pets so the team can work safely</td></tr>
                <tr><td style="padding:5px 0;font-size:14px;color:#334155;font-family:Arial,sans-serif;">&#128172;&nbsp;&nbsp;Mention any areas that need extra attention</td></tr>
                <tr><td style="padding:5px 0;font-size:14px;color:#334155;font-family:Arial,sans-serif;">&#9749;&nbsp;&nbsp;Then relax — we'll email you when it's done!</td></tr>
              </table>
            </td></tr>
          </table>
        </td>
      </tr>

      <!-- ── CTA ── -->
      <tr>
        <td class="pad" style="padding:28px 48px 0;text-align:center;">
          <a href="https://cleaniqservices.com/booking" style="display:inline-block;background-color:#0A5C43;color:#ffffff;padding:16px 44px;border-radius:12px;text-decoration:none;font-weight:800;font-size:15px;font-family:Arial,Helvetica,sans-serif;letter-spacing:0.3px;">View My Booking &#8594;</a>
        </td>
      </tr>

      <!-- ── FOOTER ── -->
      <tr>
        <td style="padding:32px 48px 36px;margin-top:28px;border-top:1px solid #f1f5f9;text-align:center;">
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin:0 auto 16px;">
            <tr><td style="background-color:#0A5C43;border-radius:10px;padding:8px 16px;">
              <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq" width="80" style="height:24px;width:80px;object-fit:contain;display:block;" />
            </td></tr>
          </table>
          <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:#0f172a;font-family:Arial,sans-serif;">Cleaniq Services Limited</p>
          <p style="margin:0 0 4px;font-size:12px;color:#64748b;font-family:Arial,sans-serif;">info@cleaniqservices.com &nbsp;&middot;&nbsp; cleaniqservices.com &nbsp;&middot;&nbsp; +44 7846 726428</p>
          <p style="margin:0 0 4px;font-size:12px;color:#64748b;font-family:Arial,sans-serif;">Greater Manchester, UK</p>
          <p style="margin:12px 0 0;font-size:11px;color:#94a3b8;font-family:Arial,sans-serif;">&#169; 2026 Cleaniq Services &nbsp;&middot;&nbsp; Professional Cleaning You Can Trust</p>
        </td>
      </tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
  },

  // Sent when worker marks the job as complete
  jobCompleted: (booking) => {
    const firstName = booking.customer?.firstName || "there";
    const workerName = booking.assignedWorkerName || "Your cleaner";
    const initials = workerName.split(/\s+/).filter((n) => /^[a-z]/i.test(n)).map((n) => n[0]).join("").slice(0, 2).toUpperCase();
    const service = booking.service || "Cleaning Service";
    const ref = booking.bookingId || "";
    const address = [booking.details?.address, booking.details?.postcode].filter(Boolean).join(", ");
    const durationMins = booking.jobDurationActual || 0;
    const durationHrs = durationMins > 0
      ? durationMins >= 60
        ? `${Math.floor(durationMins / 60)}h${durationMins % 60 > 0 ? ` ${durationMins % 60}m` : ""}`
        : `${durationMins}m`
      : null;
    const startTime = booking.jobStartTime ? new Date(booking.jobStartTime).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : null;
    const endTime   = booking.jobEndTime   ? new Date(booking.jobEndTime).toLocaleTimeString("en-GB",   { hour: "2-digit", minute: "2-digit" }) : null;
    const completedDate = new Date(booking.jobEndTime || Date.now()).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

    const statsHtml = (durationHrs || startTime || endTime) ? `
      <tr>
        <td class="pad" style="padding:20px 48px 0;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
            <tr>
              ${durationHrs ? `<td class="stat-td" style="text-align:center;vertical-align:top;padding-right:6px;">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f0fdf4;border:1.5px solid #6EE7B7;border-radius:14px;">
                  <tr><td style="padding:16px 8px;text-align:center;">
                    <p style="margin:0 0 4px;font-size:26px;font-weight:900;color:#0A5C43;font-family:Arial,Helvetica,sans-serif;">${durationHrs}</p>
                    <p style="margin:0;font-size:10px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:1.5px;font-family:Arial,sans-serif;">Duration</p>
                  </td></tr>
                </table>
              </td>` : ""}
              ${startTime ? `<td class="stat-td" style="text-align:center;vertical-align:top;padding-right:6px;padding-left:6px;">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f8fafc;border:1.5px solid #e2e8f0;border-radius:14px;">
                  <tr><td style="padding:16px 8px;text-align:center;">
                    <p style="margin:0 0 4px;font-size:26px;font-weight:900;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">${startTime}</p>
                    <p style="margin:0;font-size:10px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:1.5px;font-family:Arial,sans-serif;">Started</p>
                  </td></tr>
                </table>
              </td>` : ""}
              ${endTime ? `<td class="stat-td" style="text-align:center;vertical-align:top;padding-left:6px;">
                <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f8fafc;border:1.5px solid #e2e8f0;border-radius:14px;">
                  <tr><td style="padding:16px 8px;text-align:center;">
                    <p style="margin:0 0 4px;font-size:26px;font-weight:900;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">${endTime}</p>
                    <p style="margin:0;font-size:10px;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:1.5px;font-family:Arial,sans-serif;">Finished</p>
                  </td></tr>
                </table>
              </td>` : ""}
            </tr>
          </table>
        </td>
      </tr>` : "";

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>Your clean is complete! — Cleaniq</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f0f4f8; -webkit-text-size-adjust: 100%; }
    table { border-collapse: collapse; }
    img { display: block; border: 0; outline: none; }
    a { color: inherit; }
    @media only screen and (max-width: 600px) {
      .outer { width: 100% !important; border-radius: 0 !important; }
      .pad { padding: 24px 20px !important; }
      .header-pad { padding: 36px 20px 32px !important; }
      .stat-td { display: block !important; width: 100% !important; padding: 0 0 10px 0 !important; }
      .stat-td:last-child { padding-bottom: 0 !important; }
      .rebook-btn-td { display: block !important; text-align: center !important; padding-top: 14px !important; padding-left: 0 !important; }
      h1.main-title { font-size: 26px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#f0f4f8;">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f0f4f8;padding:32px 16px;">
  <tr><td align="center">
    <table class="outer" width="600" cellpadding="0" cellspacing="0" role="presentation" style="width:600px;max-width:600px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 4px 32px rgba(0,0,0,0.10);">

      <!-- ── HEADER ── -->
      <tr>
        <td class="header-pad" style="background-color:#0A5C43;padding:40px 48px 36px;text-align:center;">
          <!-- Logo pill -->
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin:0 auto 28px;">
            <tr><td style="background-color:#ffffff;border-radius:14px;padding:10px 20px;">
              <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Services" width="120" style="height:36px;width:120px;object-fit:contain;display:block;" />
            </td></tr>
          </table>
          <!-- Checkmark circle -->
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin:0 auto 20px;">
            <tr><td style="width:68px;height:68px;background-color:rgba(110,231,183,0.18);border:2.5px solid #6EE7B7;border-radius:50%;text-align:center;vertical-align:middle;">
              <span style="color:#6EE7B7;font-size:30px;line-height:68px;display:block;font-weight:900;font-family:Arial,sans-serif;">&#10003;</span>
            </td></tr>
          </table>
          <h1 class="main-title" style="color:#ffffff;margin:0 0 10px;font-size:28px;font-weight:900;letter-spacing:-0.5px;line-height:1.25;font-family:Arial,Helvetica,sans-serif;">All done — spotless! &#10024;</h1>
          <p style="color:#a7f3d0;margin:0 0 6px;font-size:15px;font-family:Arial,sans-serif;">Your ${service} is complete</p>
          <p style="color:#6EE7B7;margin:0;font-size:13px;font-weight:600;font-family:Arial,sans-serif;">${completedDate}</p>
        </td>
      </tr>

      <!-- ── GREETING ── -->
      <tr>
        <td class="pad" style="padding:32px 48px 0;">
          <p style="margin:0 0 8px;font-size:17px;font-weight:700;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">Hi ${firstName} &#127881;</p>
          <p style="margin:0;font-size:15px;line-height:1.75;color:#475569;font-family:Arial,sans-serif;">Your property has been professionally cleaned by <strong style="color:#0A5C43;">${workerName}</strong>. We hope it looks and smells amazing!</p>
        </td>
      </tr>

      <!-- ── STATS ── -->
      ${statsHtml}

      <!-- ── JOB SUMMARY TABLE ── -->
      <tr>
        <td class="pad" style="padding:24px 48px 0;">
          <p style="margin:0 0 12px;font-size:10px;font-weight:800;color:#94a3b8;text-transform:uppercase;letter-spacing:2px;font-family:Arial,sans-serif;">Job Summary</p>
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
            <tr style="background-color:#f8fafc;">
              <td style="padding:14px 18px;font-size:13px;color:#64748b;font-weight:600;width:38%;border-bottom:1px solid #e2e8f0;font-family:Arial,sans-serif;">&#128203; Booking Ref</td>
              <td style="padding:14px 18px;font-size:13px;color:#0f172a;font-weight:800;border-bottom:1px solid #e2e8f0;font-family:Arial,Helvetica,sans-serif;">${ref}</td>
            </tr>
            <tr>
              <td style="padding:14px 18px;font-size:13px;color:#64748b;font-weight:600;border-bottom:1px solid #e2e8f0;font-family:Arial,sans-serif;">&#129529; Service</td>
              <td style="padding:14px 18px;font-size:13px;color:#0f172a;font-weight:700;border-bottom:1px solid #e2e8f0;font-family:Arial,sans-serif;">${service}</td>
            </tr>
            <tr style="background-color:#f8fafc;">
              <td style="padding:14px 18px;font-size:13px;color:#64748b;font-weight:600;${address ? "border-bottom:1px solid #e2e8f0;" : ""}font-family:Arial,sans-serif;">&#128100; Cleaned by</td>
              <td style="padding:14px 18px;font-size:13px;color:#0f172a;font-weight:700;${address ? "border-bottom:1px solid #e2e8f0;" : ""}font-family:Arial,sans-serif;">
                <table cellpadding="0" cellspacing="0" role="presentation">
                  <tr>
                    <td style="width:30px;height:30px;background:linear-gradient(135deg,#0A5C43,#059669);border-radius:50%;text-align:center;vertical-align:middle;padding-right:10px;">
                      <span style="color:#fff;font-size:11px;font-weight:900;line-height:30px;display:block;font-family:Arial,sans-serif;">${initials}</span>
                    </td>
                    <td style="font-size:13px;color:#0f172a;font-weight:700;font-family:Arial,sans-serif;">${workerName}</td>
                  </tr>
                </table>
              </td>
            </tr>
            ${address ? `<tr>
              <td style="padding:14px 18px;font-size:13px;color:#64748b;font-weight:600;font-family:Arial,sans-serif;">&#128205; Address</td>
              <td style="padding:14px 18px;font-size:13px;color:#0f172a;font-weight:700;font-family:Arial,sans-serif;">${address}</td>
            </tr>` : ""}
          </table>
        </td>
      </tr>

      <!-- ── REVIEW CTA ── -->
      <tr>
        <td class="pad" style="padding:20px 48px 0;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f0fdf4;border:2px solid #6EE7B7;border-radius:18px;">
            <tr><td style="padding:28px 28px;text-align:center;">
              <p style="margin:0 0 6px;font-size:22px;font-family:Arial,sans-serif;">&#11088;&#11088;&#11088;&#11088;&#11088;</p>
              <p style="margin:0 0 8px;font-size:17px;font-weight:800;color:#064e3b;font-family:Arial,Helvetica,sans-serif;">How was your clean?</p>
              <p style="margin:0 0 20px;font-size:14px;color:#065f46;line-height:1.6;font-family:Arial,sans-serif;">Your review helps us reward great cleaners and helps other customers find us. Takes just 30 seconds!</p>
              <a href="https://g.page/r/cleaniqservices/review" style="display:inline-block;background-color:#0A5C43;color:#ffffff;padding:15px 40px;border-radius:12px;text-decoration:none;font-weight:800;font-size:15px;font-family:Arial,Helvetica,sans-serif;letter-spacing:0.3px;">Leave a Review &#8594;</a>
            </td></tr>
          </table>
        </td>
      </tr>

      <!-- ── REBOOK NUDGE ── -->
      <tr>
        <td class="pad" style="padding:14px 48px 0;">
          <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;">
            <tr>
              <td style="padding:18px 20px;vertical-align:middle;">
                <p style="margin:0 0 4px;font-size:15px;font-weight:800;color:#0f172a;font-family:Arial,Helvetica,sans-serif;">&#127968; Want a regular clean?</p>
                <p style="margin:0;font-size:13px;color:#64748b;font-family:Arial,sans-serif;">Save up to 10% when you book recurring cleans with us.</p>
              </td>
              <td class="rebook-btn-td" style="padding:18px 20px 18px 8px;vertical-align:middle;text-align:right;white-space:nowrap;">
                <a href="https://cleaniqservices.com/booking" style="display:inline-block;background-color:#0A5C43;color:#ffffff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:800;font-size:13px;font-family:Arial,Helvetica,sans-serif;">Book Again</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- ── FOOTER ── -->
      <tr>
        <td style="padding:32px 48px 36px;border-top:1px solid #f1f5f9;margin-top:28px;text-align:center;">
          <table cellpadding="0" cellspacing="0" role="presentation" style="margin:0 auto 16px;">
            <tr><td style="background-color:#0A5C43;border-radius:10px;padding:8px 16px;">
              <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq" width="80" style="height:24px;width:80px;object-fit:contain;display:block;" />
            </td></tr>
          </table>
          <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:#0f172a;font-family:Arial,sans-serif;">Cleaniq Services Limited</p>
          <p style="margin:0 0 4px;font-size:12px;color:#64748b;font-family:Arial,sans-serif;">info@cleaniqservices.com &nbsp;&middot;&nbsp; cleaniqservices.com &nbsp;&middot;&nbsp; +44 7846 726428</p>
          <p style="margin:0 0 4px;font-size:12px;color:#64748b;font-family:Arial,sans-serif;">Greater Manchester, UK</p>
          <p style="margin:12px 0 0;font-size:11px;color:#94a3b8;font-family:Arial,sans-serif;">&#169; 2026 Cleaniq Services &nbsp;&middot;&nbsp; Professional Cleaning You Can Trust</p>
        </td>
      </tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
  },

  bookingStatusUpdate: buildBookingStatusUpdateEmail,
};

module.exports = {
  sendEmail,
  templates,
  automationTemplates,
  workerEventEmails,
  buildBookingStatusUpdateEmail,
};
