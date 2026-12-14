// Stripe's secure payment page for one booking. The card is held, and taken when the clean is
// done (same as the payment links in emails, so the webhook confirms the booking as before).
// Used by the customer app (pay straight after booking, or "Pay now" later) and the booking email.
const API_BASE = () => (process.env.PUBLIC_API_URL || "https://api.cleaniqservices.com").replace(/\/+$/, "");

let stripeOverride = null;
const stripeClient = () => stripeOverride || require("stripe")(process.env.STRIPE_SECRET_KEY);
function setStripeForTests(fake) { stripeOverride = fake; }

const pence = (booking) => Math.round(Number(booking.payment?.amount || 0) * 100);

/** Can the customer pay for this booking now? (one-off bookings still waiting for payment) */
function payable(booking) {
  if (!booking) return { ok: false, why: "Booking not found." };
  if (booking.meta?.subscriptionId) return { ok: false, why: "Regular cleans are charged automatically 24 hours before each clean." };
  if (!["Pending", "Awaiting Payment"].includes(booking.status)) return { ok: false, why: "This booking doesn't need paying now." };
  if (!["Pending", "Failed", undefined, null, ""].includes(booking.payment?.status)) return { ok: false, why: "This booking is already paid." };
  if (pence(booking) < 50) return { ok: false, why: "There's nothing to pay for this booking." };
  return { ok: true };
}

/**
 * A Stripe Checkout page for the booking. An earlier page that's still open (same amount) is
 * reused, so tapping Pay twice never holds the card twice.
 */
async function checkoutUrlFor(booking) {
  const stripe = stripeClient();
  const amount = pence(booking);
  const prev = booking.meta?.lastPaymentSessionId;
  if (prev) {
    try {
      const old = await stripe.checkout.sessions.retrieve(prev);
      if (old?.status === "open" && old.url && old.amount_total === amount) return old.url;
    } catch { /* expired or gone: make a new one */ }
  }
  const back = (paid) => `${API_BASE()}/api/customer-bookings/app-return?paid=${paid ? 1 : 0}&booking=${encodeURIComponent(booking.bookingId || "")}`;
  const session = await stripe.checkout.sessions.create({
    payment_method_types: ["card"],
    mode: "payment",
    customer_email: booking.customer?.email || undefined,
    payment_intent_data: {
      capture_method: "manual", // held on the card, taken when the clean is done
      metadata: { bookingId: String(booking._id), bookingRef: booking.bookingId, company: "Cleaniq Services" },
    },
    line_items: [{
      price_data: {
        currency: String(booking.payment?.currency || "GBP").toLowerCase(),
        product_data: { name: `Cleaniq - ${booking.service}`, description: `Booking Reference: ${booking.bookingId}` },
        unit_amount: amount,
      },
      quantity: 1,
    }],
    metadata: { bookingId: String(booking._id), company: "Cleaniq Services" },
    success_url: back(true),
    cancel_url: back(false),
  });
  const Booking = require("../models/Booking");
  await Booking.updateOne({ _id: booking._id }, { $set: { "meta.lastPaymentSessionId": session.id, "meta.lastPaymentLinkUrl": session.url } });
  return session.url;
}

/** The page Stripe sends the customer back to: closes the in-app browser and opens the app. */
function returnPage({ paid, booking }) {
  const app = `cleaniqcustomer://payment?paid=${paid ? 1 : 0}&booking=${encodeURIComponent(booking || "")}`;
  const title = paid ? "Payment received" : "Payment not finished";
  const text = paid
    ? "Thank you! Your card has been authorised and your booking is being confirmed. The money is only taken once your clean is done."
    : "You haven't been charged. You can pay any time from your booking in the Cleaniq app.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} – Cleaniq Services</title>
<style>body{margin:0;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;background:#F5F7FC;color:#0D1240;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;box-sizing:border-box}
.c{background:#fff;border-radius:24px;padding:32px 24px;max-width:420px;text-align:center;box-shadow:0 20px 50px -30px rgba(0,0,102,.4)}
.i{width:64px;height:64px;border-radius:20px;margin:0 auto 16px;display:flex;align-items:center;justify-content:center;font-size:32px;color:#fff;background:${paid ? "#000066" : "#8A90A8"}}
h1{font-size:24px;margin:0 0 8px}p{color:#5B6380;line-height:1.5;margin:0 0 22px}
a{display:block;background:#000066;color:#fff;text-decoration:none;font-weight:700;padding:15px;border-radius:14px}</style></head>
<body><div class="c"><div class="i">${paid ? "&#10003;" : "&#8592;"}</div><h1>${title}</h1><p>${text}</p><a href="${app}">Back to the Cleaniq app</a><p style="margin:16px 0 0;font-size:13px">Not using the app? <a style="display:inline;background:none;color:#000066;padding:0" href="https://www.cleaniqservices.com">Go to cleaniqservices.com</a></p></div>
<script>setTimeout(function(){location.href=${JSON.stringify(app)}},400)</script></body></html>`;
}

module.exports = { checkoutUrlFor, payable, returnPage, setStripeForTests };
