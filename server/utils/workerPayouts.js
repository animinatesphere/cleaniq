// Cleaner pay through Stripe Connect.
//
// A cleaner links their own Stripe account in the worker app (Earnings → "Get paid by Stripe").
// Every finished job makes a payout record (Withdrawal) due 48 hours after the job is done. Once
// that time comes, this sends the money from Cleaniq's Stripe balance straight to the cleaner's
// Stripe account (a Stripe "transfer"); Stripe then pays it into their bank.
//
// Cleaners who haven't linked Stripe are left as before: admin → Finance → Disbursement pays them by
// bank and presses "Approve". Each record is sent at most once (it's locked while sending, and the
// transfer uses the record's id as Stripe's idempotency key), and every transfer id is saved on
// the record so admin can trace it.
const Withdrawal = require("../models/Withdrawal");
const Worker = require("../models/Worker");

let stripeClient = null;
const stripe = () => stripeClient || (stripeClient = require("stripe")(process.env.STRIPE_SECRET_KEY));
function setStripeForTests(fake) { stripeClient = fake; }

const API_BASE = () => (process.env.PUBLIC_API_URL || "https://api.cleaniqservices.com").replace(/\/+$/, "");
const WAITING = ["upcoming", "pending"];
const STALE_LOCK_MS = 30 * 60 * 1000;
// Cleaners are paid 48 hours after the job is done (owner's rule).
const PAYOUT_DELAY_HOURS = 48;
/** When a job finished at `doneAt` is due to be paid. */
const payoutDueDate = (doneAt = new Date()) => new Date(new Date(doneAt).getTime() + PAYOUT_DELAY_HOURS * 3600 * 1000);

/** Stripe "Express" account for this cleaner (made once), and a Stripe page to fill in their details. */
async function onboardingLink(worker) {
  if (!worker.stripeAccountId) {
    const acct = await stripe().accounts.create({
      type: "express",
      country: "GB",
      email: worker.email || undefined,
      business_type: "individual",
      capabilities: { transfers: { requested: true } },
      metadata: { workerId: String(worker._id) },
    });
    worker.stripeAccountId = acct.id;
    worker.stripeLinkedAt = new Date();
    await Worker.updateOne({ _id: worker._id }, { stripeAccountId: acct.id, stripeLinkedAt: worker.stripeLinkedAt });
  }
  const link = await stripe().accountLinks.create({
    account: worker.stripeAccountId,
    refresh_url: `${API_BASE()}/api/workers/stripe/refresh`,
    return_url: `${API_BASE()}/api/workers/stripe/return`,
    type: "account_onboarding",
  });
  return link.url;
}

/** Ask Stripe whether this cleaner can be paid yet, and save the answer. */
async function refreshStatus(worker) {
  if (!worker?.stripeAccountId) return { linked: false, payoutsEnabled: false, detailsSubmitted: false };
  const acct = await stripe().accounts.retrieve(worker.stripeAccountId);
  const payoutsEnabled = !!acct.payouts_enabled && acct.capabilities?.transfers === "active";
  const detailsSubmitted = !!acct.details_submitted;
  await Worker.updateOne({ _id: worker._id }, { stripePayoutsEnabled: payoutsEnabled, stripeDetailsSubmitted: detailsSubmitted });
  worker.stripePayoutsEnabled = payoutsEnabled;
  worker.stripeDetailsSubmitted = detailsSubmitted;
  return { linked: true, payoutsEnabled, detailsSubmitted, needs: acct.requirements?.currently_due || [] };
}

/** A link to the cleaner's own Stripe page (their payouts and bank). */
async function dashboardLink(worker) {
  if (!worker?.stripeAccountId) return null;
  const l = await stripe().accounts.createLoginLink(worker.stripeAccountId);
  return l.url;
}

/**
 * Send one payout record to the cleaner's Stripe account now. Returns the updated record.
 * Throws with a plain message if it can't be sent (the record is left waiting, with the reason).
 */
async function sendPayout(withdrawalId, { by = "auto" } = {}) {
  // Lock it so two runs (or admin and the timer) can never send it twice.
  const w = await Withdrawal.findOneAndUpdate(
    {
      _id: withdrawalId,
      status: { $in: WAITING },
      stripeTransferId: { $in: [null, ""] },
      $or: [{ payoutLockedAt: null }, { payoutLockedAt: { $lt: new Date(Date.now() - STALE_LOCK_MS) } }],
    },
    { payoutLockedAt: new Date() },
    { new: true },
  );
  if (!w) throw new Error("This payout is already paid, being sent, or cancelled.");

  const unlock = async (reason) => {
    await Withdrawal.updateOne({ _id: w._id }, {
      payoutLockedAt: null,
      lastPayoutError: reason,
      lastPayoutAttemptAt: new Date(),
      $inc: { payoutAttempts: 1 },
    });
  };

  const worker = await Worker.findById(w.workerId);
  if (!worker?.stripeAccountId) { await unlock("Cleaner hasn't linked Stripe yet"); throw new Error("This cleaner hasn't linked a Stripe account yet."); }
  let status;
  try { status = await refreshStatus(worker); } catch (e) { await unlock(`Stripe: ${e.message}`); throw e; }
  if (!status.payoutsEnabled) { await unlock("Cleaner's Stripe account isn't ready to receive money yet"); throw new Error("This cleaner's Stripe account isn't ready to receive money yet (they need to finish their details in the app)."); }

  const pence = Math.round(Number(w.amount) * 100);
  if (!(pence > 0)) { await unlock("Amount is £0"); throw new Error("Nothing to pay (£0)."); }

  let transfer;
  try {
    transfer = await stripe().transfers.create({
      amount: pence,
      currency: "gbp",
      destination: worker.stripeAccountId,
      description: `Cleaniq pay: ${(w.completedJobs || []).map((j) => `${j.service || "Cleaning"} ${j.bookingId || ""}`.trim()).join(", ") || "cleaning"}`.slice(0, 350),
      transfer_group: (w.completedJobs || [])[0]?.bookingId || String(w._id),
      metadata: { withdrawalId: String(w._id), workerId: String(worker._id), bookingIds: (w.completedJobs || []).map((j) => j.bookingId).filter(Boolean).join(",").slice(0, 450), sentBy: by },
    }, { idempotencyKey: `worker-payout-${w._id}` });
  } catch (e) {
    const reason = e.code === "balance_insufficient"
      ? "Not enough available money in Cleaniq's Stripe balance yet; it will try again"
      : `Stripe: ${e.message}`;
    await unlock(reason);
    throw new Error(reason);
  }

  const done = await Withdrawal.findByIdAndUpdate(w._id, {
    status: "completed",
    paidVia: "stripe",
    stripeTransferId: transfer.id,
    stripeAccountId: worker.stripeAccountId,
    transactionRef: transfer.id,
    completedAt: new Date(),
    approvedAt: new Date(),
    payoutLockedAt: null,
    lastPayoutError: "",
    lastPayoutAttemptAt: new Date(),
    $inc: { payoutAttempts: 1 },
  }, { new: true });

  // Move the money from "waiting" to "paid out" in the cleaner's wallet.
  const wallet = worker.wallet || {};
  const onHold = Math.max(0, (wallet.onHold || 0) - w.amount);
  const withdrawn = (wallet.withdrawn || 0) + w.amount;
  await Worker.updateOne({ _id: worker._id }, {
    "wallet.onHold": onHold,
    "wallet.withdrawn": withdrawn,
    "wallet.balance": (wallet.totalEarned || 0) - onHold - withdrawn,
    "wallet.lastUpdated": new Date(),
  });

  console.log(`[payouts] £${Number(w.amount).toFixed(2)} sent to ${w.workerName} by Stripe (${transfer.id})`);
  tellWorker(worker, w, transfer.id).catch((e) => console.error("[payouts] tell worker:", e.message));
  return done;
}

async function tellWorker(worker, w, transferId) {
  const amount = `£${Number(w.amount).toFixed(2)}`;
  const jobs = (w.completedJobs || []).map((j) => `<li>${j.service || "Cleaning"}${j.bookingId ? ` (${j.bookingId})` : ""}: £${Number(j.amount || 0).toFixed(2)}</li>`).join("");
  if (worker.email) {
    await require("./emailService").sendEmail({
      to: worker.email,
      subject: `${amount} sent to your Stripe account - Cleaniq Services`,
      html: `<h2>You've been paid ${amount}</h2><p>Hi ${worker.firstName || "there"},</p><p>We've sent ${amount} to your Stripe account. Stripe pays it into your bank on your Stripe payout schedule.</p>${jobs ? `<ul>${jobs}</ul>` : ""}<p>Reference: ${transferId}</p><p>Thank you,<br/>Cleaniq Services</p>`,
    });
  }
  const message = `${amount} sent to your Stripe account.`;
  await require("../models/Notification").create({ workerId: worker._id, title: "You've been paid", message, type: "info" }).catch(() => {});
  try {
    const { tokensOf, sendWorkersPush } = require("./pushNotifications");
    if (tokensOf(worker).length) await sendWorkersPush(tokensOf(worker), { title: "You've been paid", body: message, data: { type: "payout" } });
  } catch { /* push is a bonus */ }
}

/** Every payout whose 48 hours are up, for cleaners who have linked Stripe. Payouts made before the
 *  48-hour rule still carry an 8-day date, so the job's own finish time counts too. */
async function payDue() {
  const linked = await Worker.find({ stripeAccountId: { $nin: [null, ""] } }).select("_id").lean();
  if (!linked.length) return { sent: 0, failed: 0 };
  const due = await Withdrawal.find({
    workerId: { $in: linked.map((x) => x._id) },
    status: { $in: WAITING },
    payoutType: "fixed_8days",
    $or: [
      { expectedPayoutDate: { $lte: new Date() } },
      { "completedJobs.0.completedDate": { $lte: new Date(Date.now() - PAYOUT_DELAY_HOURS * 3600 * 1000) } },
    ],
    stripeTransferId: { $in: [null, ""] },
  }).select("_id").lean();
  let sent = 0, failed = 0;
  for (const d of due) {
    try { await sendPayout(d._id); sent++; } catch (e) { failed++; console.error(`[payouts] ${d._id}: ${e.message}`); }
  }
  return { sent, failed };
}

function startPayoutScheduler() {
  if (!process.env.STRIPE_SECRET_KEY) return;
  const run = () => payDue().catch((e) => console.error("[payouts] run:", e.message));
  setTimeout(run, 60 * 1000);
  setInterval(run, 60 * 60 * 1000); // every hour
}

module.exports = { PAYOUT_DELAY_HOURS, payoutDueDate, onboardingLink, refreshStatus, dashboardLink, sendPayout, payDue, startPayoutScheduler, setStripeForTests };
