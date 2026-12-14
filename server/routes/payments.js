const express = require("express");
const router = express.Router();
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const Worker = require("../models/Worker");
const Booking = require("../models/Booking");
const Withdrawal = require("../models/Withdrawal");
const { sendEmail, templates } = require("../utils/emailService");

// Who may use these addresses. Admin pages send the admin login automatically; the cleaner app
// sends the cleaner's login (its own pay only). Customers pay through create-intent / checkout.
const adminAuth = require("../middleware/adminAuth");
const ownWorker = (req, res, next) => require("./workers").ownWorker(req, res, next);
router.use("/admin", adminAuth);
for (const p of ["/wallet/:workerId/add-test-earnings", "/create-payout/:workerId", "/capture/:bookingId", "/additional-hours-checkout", "/send-additional-hours-email"]) router.use(p, adminAuth);
for (const p of ["/wallet/:workerId", "/upcoming-payments/:workerId", "/withdrawal-history/:workerId", "/received/:workerId", "/withdrawals/:workerId", "/withdraw/:workerId"]) router.use(p, ownWorker);

router.post("/create-intent", async (req, res) => {
  const { amount, currency, customerName, service, bookingId, deferCapture, saveCard, customerEmail, customerPhone } =
    req.body;

  try {
    // Safety: Ensure we have a valid amount
    if (!amount || amount <= 0) {
      return res.status(400).json({ message: "Invalid amount" });
    }

    // Create a PaymentIntent. When deferCapture is set (customer self-service
    // bookings on the website), the card is only authorized here — the hold
    // is captured for real later, when the job is marked Completed. Admin
    // payment links keep the existing immediate-capture behaviour.
    // Regular cleans (saveCard): charge the first visit now and save the card with a Stripe
    // customer, so later visits can be charged 24 hours before each clean.
    let savedCard = {};
    if (saveCard) {
      if (!customerEmail) return res.status(400).json({ message: "Email is needed to set up a regular clean." });
      const { getOrCreateStripeCustomer } = require("../utils/subscriptions");
      const customer = await getOrCreateStripeCustomer({ email: customerEmail, name: customerName, phone: customerPhone });
      savedCard = { customer, setup_future_usage: "off_session" };
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(amount * 100), // Stripe uses cents/pence
      currency: currency.toLowerCase(),
      automatic_payment_methods: {
        enabled: true,
      },
      ...(deferCapture && !saveCard ? { capture_method: "manual" } : {}),
      ...savedCard,
      metadata: Object.assign(
        {
          company: "Cleaniq Services",
          customer: customerName || "Unknown",
          service: service || "Cleaning Service",
        },
        bookingId ? { bookingId } : {},
      ),
    });

    res.json({
      clientSecret: paymentIntent.client_secret,
    });
  } catch (error) {
    console.error("❌ STRIPE ERROR:", error.message);

    // Better user-facing error messages
    let userMessage = "Could not initialize payment.";
    if (error.message.includes("currency")) {
      userMessage = `Payment failed: The currency ${currency.toUpperCase()} is not supported by your account.`;
    }

    res.status(500).json({ message: userMessage });
  }
});

// Create Stripe Checkout Session Link for Admin-Created Bookings
router.post("/create-checkout-session", async (req, res) => {
  const { bookingId, amount, currency, customerEmail, service, customerName } =
    req.body;

  try {
    if (!amount || amount <= 0) {
      return res.status(400).json({ message: "Invalid amount" });
    }

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      customer_email: customerEmail,
      payment_intent_data: {
        capture_method: "manual", // Authorize but don't capture - money held pending
        metadata: {
          bookingId,
          company: "Cleaniq Services",
        },
      },
      line_items: [
        {
          price_data: {
            currency: currency.toLowerCase(),
            product_data: {
              name: `Cleaniq - ${service || "Cleaning Service"}`,
              description: `Booking Reference: ${bookingId}`,
            },
            unit_amount: Math.round(amount * 100), // Stripe uses cents/pence
          },
          quantity: 1,
        },
      ],
      metadata: {
        bookingId,
        company: "Cleaniq Services",
      },
      success_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/payment/success?bookingId=${bookingId}`,
      cancel_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/`,
    });

    res.json({
      sessionId: session.id,
      checkoutUrl: session.url,
    });
  } catch (error) {
    console.error("❌ STRIPE CHECKOUT ERROR:", error.message);
    res.status(500).json({ message: "Failed to create payment link" });
  }
});

// ==================== WORKER WITHDRAWAL ENDPOINTS ====================

// GET worker wallet balance — worked out from completed jobs and payout records each time
// (see utils/workerStats.js), so it can't drift.
router.get("/wallet/:workerId", async (req, res) => {
  try {
    const { workerStats } = require("../utils/workerStats");
    const stats = await workerStats(req.params.workerId);
    if (!stats) return res.json({ totalEarned: 0, balance: 0, onHold: 0, withdrawn: 0 });
    // Store the figures on the worker too, for admin pages that read them.
    await Worker.updateOne(
      { _id: req.params.workerId },
      { wallet: { totalEarned: stats.totalEarned, balance: stats.balance, onHold: stats.onHold, withdrawn: stats.withdrawn, lastUpdated: new Date() } },
    );
    res.json({ ...stats, lastUpdated: new Date() });
  } catch (error) {
    console.error("Error fetching wallet:", error);
    res.status(500).json({ error: "Couldn't load your earnings" });
  }
});

// GET upcoming payments for worker (earnings pending for next payout)
router.get("/upcoming-payments/:workerId", async (req, res) => {
  try {
    const { workerId } = req.params;
    console.log(`📊 Fetching upcoming payments for worker: ${workerId}`);

    const worker = await Worker.findById(workerId);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    // Get actual scheduled withdrawals
    const upcomingWithdrawals = await Withdrawal.find({
      workerId,
      status: { $in: ["upcoming", "pending"] },
    }).sort({ expectedPayoutDate: 1 });

    let totalEarnings = 0;
    let jobsList = [];
    let nextPayoutDate = null;

    if (upcomingWithdrawals.length > 0) {
      // The earliest date still to come (overdue ones are being checked by the office).
      const today = new Date(); today.setHours(0, 0, 0, 0);
      nextPayoutDate = upcomingWithdrawals.find((w) => w.expectedPayoutDate && new Date(w.expectedPayoutDate) >= today)?.expectedPayoutDate || null;
      upcomingWithdrawals.forEach((withdrawal) => {
        totalEarnings += withdrawal.amount;
        if (withdrawal.completedJobs && withdrawal.completedJobs.length > 0) {
          jobsList = [...jobsList, ...withdrawal.completedJobs];
        }
      });
    }

    const payoutType = worker.payoutPreference || "fixed_8days";

    res.json({
      totalEarnings,
      jobsList,
      nextPayoutDate,
      payoutType,
      workerName: `${worker.firstName} ${worker.lastName}`,
    });
  } catch (error) {
    console.error("❌ Error fetching upcoming payments:", error);
    res.status(500).json({ error: error.message });
  }
});

// GET withdrawal history (pending, approved, completed)
router.get("/withdrawal-history/:workerId", async (req, res) => {
  try {
    const { workerId } = req.params;
    console.log(`📋 Fetching withdrawal history for worker: ${workerId}`);

    const withdrawals = await Withdrawal.find({ workerId })
      .select(
        "-bankDetails.accountNumber -bankDetails.sortCode -transactionRef",
      )
      .sort({ createdAt: -1 });

    res.json(withdrawals || []);
  } catch (error) {
    console.error("❌ Error fetching withdrawal history:", error);
    res.status(500).json({ error: error.message });
  }
});

// GET received payments (completed/paid out)
router.get("/received/:workerId", async (req, res) => {
  try {
    const { workerId } = req.params;
    console.log(`💰 Fetching received payments for worker: ${workerId}`);

    const received = await Withdrawal.find({
      workerId,
      status: "completed",
    })
      .select("-bankDetails")
      .sort({ completedAt: -1 });

    const totalReceived = received.reduce((sum, w) => sum + w.amount, 0);

    res.json({
      payments: received,
      totalReceived,
    });
  } catch (error) {
    console.error("❌ Error fetching received payments:", error);
    res.status(500).json({ error: error.message });
  }
});

// POST create automatic withdrawal when job completed
router.post("/create-payout/:workerId", async (req, res) => {
  try {
    const { workerId } = req.params;
    const { bookingId } = req.body;

    let worker = await Worker.findById(workerId);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    // Check if bank details exist
    if (
      !worker.bankDetails?.accountName ||
      !worker.bankDetails?.accountNumber
    ) {
      return res.status(400).json({
        error: "Bank details required for automatic payouts",
      });
    }

    // Initialize wallet if needed
    if (!worker.wallet) {
      worker.wallet = {
        totalEarned: 0,
        balance: 0,
        onHold: 0,
        withdrawn: 0,
      };
    }

    // Get all completed jobs and calculate earnings
    const Booking = require("../models/Booking");
    const completedBookings = await Booking.find({
      assignedWorker: workerId,
      status: "Completed",
    });

    let totalEarnings = 0;
    let jobsList = [];

    completedBookings.forEach((booking) => {
      const earnings =
        (booking.workerRate || 0) *
        (booking.details?.duration || booking.workerDuration || 0);
      totalEarnings += earnings;
      jobsList.push({
        bookingId: booking.bookingId,
        service: booking.service,
        amount: earnings,
        completedDate: booking.updatedAt,
      });
    });

    if (totalEarnings <= 0) {
      return res.status(400).json({ error: "No earnings to withdraw" });
    }

    // Calculate next payout date
    const payoutType = worker.payoutPreference || "weekly";
    let expectedPayoutDate = new Date();

    if (payoutType === "weekly") {
      const daysUntilMonday = (1 - expectedPayoutDate.getDay() + 7) % 7 || 7;
      expectedPayoutDate.setDate(
        expectedPayoutDate.getDate() + daysUntilMonday,
      );
    } else if (payoutType === "monthly") {
      expectedPayoutDate.setMonth(expectedPayoutDate.getMonth() + 1);
      expectedPayoutDate.setDate(1);
    }

    // Create withdrawal record
    const withdrawal = new Withdrawal({
      workerId,
      workerName: `${worker.firstName} ${worker.lastName}`,
      workerEmail: worker.email,
      workerPhone: worker.phone,
      workerAddress: worker.address,
      workerPostcode: worker.postcode,
      amount: totalEarnings,
      completedJobs: jobsList,
      bankDetails: {
        accountName: worker.bankDetails.accountName,
        accountNumber: worker.bankDetails.accountNumber,
        sortCode: worker.bankDetails.sortCode,
        bankName: worker.bankDetails.bankName,
      },
      status: "upcoming",
      payoutType,
      expectedPayoutDate,
    });

    await withdrawal.save();

    // Update wallet onHold
    worker.wallet.onHold += totalEarnings;
    worker.wallet.lastUpdated = new Date();
    await worker.save();

    console.log(
      `✅ Automatic payout created: £${totalEarnings.toFixed(2)} scheduled for ${payoutType}`,
    );

    // Send email to worker
    try {
      await sendEmail({
        to: worker.email,
        subject: "✅ Payment Scheduled - Cleaniq",
        html: `
          <h2>Payment Scheduled</h2>
          <p>Hi ${worker.firstName},</p>
          <p>Your completed cleaning work has been recorded and a payment of <strong>£${totalEarnings.toFixed(
            2,
          )}</strong> is scheduled.</p>
          <p><strong>Payout Schedule:</strong> ${payoutType}</p>
          <p><strong>Expected Payment Date:</strong> ${expectedPayoutDate.toLocaleDateString()}</p>
          <p>You'll receive another email confirmation when payment has been processed.</p>
          <p>Thank you for your hard work!</p>
        `,
      });
    } catch (emailErr) {
      console.error("⚠️ Failed to send email:", emailErr);
    }

    res.json({
      message: "Payout scheduled successfully",
      withdrawal,
    });
  } catch (error) {
    console.error("❌ Error creating payout:", error);
    res.status(500).json({ error: error.message });
  }
});
// DEBUG: Add test earnings to worker wallet
router.post("/wallet/:workerId/add-test-earnings", async (req, res) => {
  try {
    const workerId = req.params.workerId;
    const { amount = 100 } = req.body;

    console.log(
      `💰 [DEBUG] Adding £${amount} test earnings to worker: ${workerId}`,
    );

    let worker = await Worker.findById(workerId);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    if (!worker.wallet) {
      worker.wallet = {
        totalEarned: 0,
        balance: 0,
        onHold: 0,
        withdrawn: 0,
      };
    }

    worker.wallet.totalEarned += amount;
    worker.wallet.balance += amount;
    worker.wallet.lastUpdated = new Date();
    await worker.save();

    console.log(
      `✅ [DEBUG] Updated wallet. New balance: £${worker.wallet.balance}`,
    );
    res.json({
      message: "Test earnings added successfully",
      wallet: worker.wallet,
    });
  } catch (error) {
    console.error("❌ [DEBUG] Error adding test earnings:", error);
    res.status(500).json({ error: error.message });
  }
});

// GET withdrawal history
router.get("/withdrawals/:workerId", async (req, res) => {
  try {
    const workerId = req.params.workerId;
    console.log(`📋 Fetching withdrawal history for worker: ${workerId}`);

    const withdrawals = await Withdrawal.find({ workerId: workerId })
      .sort({ createdAt: -1 })
      .select("-bankDetails.accountNumber"); // Don't expose full account numbers

    res.json(withdrawals || []);
  } catch (error) {
    console.error("Error fetching withdrawals:", error);
    // Return empty array instead of error
    res.json([]);
  }
});

// REQUEST withdrawal
router.post("/withdraw/:workerId", async (req, res) => {
  try {
    const { amount } = req.body;
    const workerId = req.params.workerId;

    // Validation
    if (!amount || amount <= 0) {
      return res.status(400).json({ error: "Invalid withdrawal amount" });
    }

    const MIN_WITHDRAWAL = 20;
    const MAX_WITHDRAWAL = 1000;

    if (amount < MIN_WITHDRAWAL) {
      return res.status(400).json({
        error: `Minimum withdrawal amount is £${MIN_WITHDRAWAL}`,
      });
    }

    if (amount > MAX_WITHDRAWAL) {
      return res.status(400).json({
        error: `Maximum withdrawal amount is £${MAX_WITHDRAWAL}`,
      });
    }

    let worker = await Worker.findById(workerId);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    if (
      !worker.bankDetails?.accountName ||
      !worker.bankDetails?.accountNumber
    ) {
      return res.status(400).json({
        error: "Please add bank details before withdrawing",
      });
    }

    // Initialize wallet if it doesn't exist
    if (!worker.wallet) {
      worker.wallet = {
        totalEarned: 0,
        balance: 0,
        onHold: 0,
        withdrawn: 0,
        lastUpdated: new Date(),
      };
    }

    // Available = earned − paid − payouts still waiting (same figures as the wallet).
    const { workerStats } = require("../utils/workerStats");
    const stats = await workerStats(workerId);
    const availableBalance = stats?.balance || 0;

    if (availableBalance < amount) {
      return res.status(400).json({
        error: `Insufficient balance. Available: £${availableBalance.toFixed(
          2,
        )}`,
      });
    }

    // Create withdrawal record
    const withdrawal = new Withdrawal({
      workerId: workerId,
      workerName: `${worker.firstName} ${worker.lastName}`,
      workerEmail: worker.email,
      workerPhone: worker.phone,
      workerAddress: worker.address,
      workerPostcode: worker.postcode,
      amount: amount,
      bankDetails: {
        accountName: worker.bankDetails.accountName,
        accountNumber: worker.bankDetails.accountNumber,
        sortCode: worker.bankDetails.sortCode,
        bankName: worker.bankDetails.bankName,
      },
      status: "pending",
    });

    await withdrawal.save();

    // The new pending withdrawal now counts as on hold.
    const after = await workerStats(workerId);
    worker.wallet = { totalEarned: after.totalEarned, balance: after.balance, onHold: after.onHold, withdrawn: after.withdrawn, lastUpdated: new Date() };
    await worker.save();

    // Send confirmation email to worker
    try {
      await sendEmail({
        to: worker.email,
        subject: "Withdrawal Request Confirmed - Cleaniq Services",
        html: templates.withdrawalRequestWorker(worker, amount),
      });
      console.log(`✅ Confirmation email sent to worker: ${worker.email}`);
    } catch (emailError) {
      console.error("❌ Failed to send worker email:", emailError);
    }

    // Send notification email to admin
    try {
      const adminEmail = process.env.ADMIN_EMAIL || "admin@cleaniqservices.com";
      await sendEmail({
        to: adminEmail,
        subject: `New Withdrawal Request - £${amount} from ${worker.firstName} ${worker.lastName}`,
        html: templates.withdrawalRequestAdmin(
          worker,
          amount,
          worker.bankDetails,
          withdrawal._id,
        ),
      });
      console.log(`✅ Admin notification email sent to: ${adminEmail}`);
    } catch (emailError) {
      console.error("❌ Failed to send admin email:", emailError);
    }

    console.log(
      `✅ Withdrawal request created: £${amount} for worker ${worker.workerId}`,
    );

    res.status(201).json({
      message: "Withdrawal request submitted successfully",
      withdrawal: withdrawal,
      newBalance: worker.wallet.balance,
    });
  } catch (error) {
    console.error("Error creating withdrawal:", error);
    res.status(500).json({ error: "Failed to create withdrawal request" });
  }
});

// ADMIN: Get all pending withdrawals
router.get("/admin/withdrawals/pending", async (req, res) => {
  try {
    const withdrawals = await Withdrawal.find({ status: "pending" }).sort({
      createdAt: 1,
    });

    res.json(withdrawals);
  } catch (error) {
    console.error("Error fetching pending withdrawals:", error);
    res.status(500).json({ error: "Failed to fetch withdrawals" });
  }
});

// ADMIN: Get all withdrawals (with all statuses)
router.get("/admin/withdrawals/all", async (req, res) => {
  try {
    const withdrawals = await Withdrawal.find({}).sort({ createdAt: -1 }).lean();
    // Whether each cleaner can be paid by Stripe, so admin sees it on every payout.
    const ids = [...new Set(withdrawals.map((w) => String(w.workerId)))];
    const workers = await Worker.find({ _id: { $in: ids } }).select("stripeAccountId stripePayoutsEnabled").lean();
    const byId = Object.fromEntries(workers.map((w) => [String(w._id), w]));
    res.json(withdrawals.map((w) => {
      const wk = byId[String(w.workerId)] || {};
      return { ...w, workerStripeLinked: !!wk.stripeAccountId, workerStripeReady: !!wk.stripePayoutsEnabled };
    }));
  } catch (error) {
    console.error("Error fetching all withdrawals:", error);
    res.status(500).json({ error: "Failed to fetch withdrawals" });
  }
});

// ADMIN: send this payout to the cleaner's Stripe account now (instead of waiting for the 48 hours).
router.post("/admin/withdrawals/:withdrawalId/pay-stripe", async (req, res) => {
  try {
    const w = await require("../utils/workerPayouts").sendPayout(req.params.withdrawalId, { by: "admin" });
    res.json({ message: `£${Number(w.amount).toFixed(2)} sent to ${w.workerName}'s Stripe account.`, withdrawal: w });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ADMIN: Approve withdrawal
router.put("/admin/withdrawals/:withdrawalId/approve", async (req, res) => {
  try {
    const { adminId, action = "complete" } = req.body; // Default to complete for immediate payment
    const withdrawal = await Withdrawal.findById(req.params.withdrawalId);

    if (!withdrawal) {
      return res.status(404).json({ error: "Withdrawal not found" });
    }


    if (withdrawal.stripeTransferId || (withdrawal.payoutLockedAt && Date.now() - new Date(withdrawal.payoutLockedAt) < 30 * 60 * 1000)) {
      return res.status(409).json({ error: "This payout is being sent (or was sent) by Stripe." });
    }
    // Allow approval from upcoming or pending status
    const validStatuses = ["upcoming", "pending"];
    if (!validStatuses.includes(withdrawal.status)) {
      return res.status(400).json({
        error: `Cannot approve withdrawal with status: ${withdrawal.status}`,
      });
    }

    // Get worker to update wallet and send email
    const worker = await Worker.findById(withdrawal.workerId);
    if (!worker) {
      return res.status(404).json({ error: "Worker not found" });
    }

    // Generate transaction reference
    const transactionRef = `TXN-${Date.now()}-${withdrawal.workerId.toString().slice(-6)}`;

    // Update withdrawal status and process payment
    withdrawal.status = "completed";
    withdrawal.paidVia = "manual"; // admin paid it by bank
    withdrawal.completedAt = new Date();
    withdrawal.transactionRef = transactionRef;
    withdrawal.approvedBy = adminId;
    withdrawal.approvedAt = new Date();

    // Deduct from onHold, add to withdrawn
    if (!worker.wallet) {
      worker.wallet = {
        totalEarned: 0,
        balance: 0,
        onHold: 0,
        withdrawn: 0,
      };
    }

    // Ensure onHold is at least the withdrawal amount
    worker.wallet.onHold = Math.max(
      0,
      (worker.wallet.onHold || 0) - withdrawal.amount,
    );
    worker.wallet.withdrawn =
      (worker.wallet.withdrawn || 0) + withdrawal.amount;
    worker.wallet.balance =
      (worker.wallet.totalEarned || 0) - worker.wallet.onHold - worker.wallet.withdrawn;
    worker.wallet.lastUpdated = new Date();

    console.log(
      `💳 Processing payment for ${worker.firstName}: £${withdrawal.amount.toFixed(2)}`,
    );
    console.log(
      `💰 Updated wallet - onHold: £${worker.wallet.onHold.toFixed(2)}, withdrawn: £${worker.wallet.withdrawn.toFixed(2)}, balance: £${worker.wallet.balance.toFixed(2)}`,
    );

    await withdrawal.save();
    await worker.save();

    // Send email with transaction reference
    try {
      await sendEmail({
        to: worker.email,
        subject: "✅ Payment Processed - Funds Transferred! Cleaniq Services",
        html: `
          <h2>Payment Successfully Transferred</h2>
          <p>Hi ${worker.firstName},</p>
          <p>Your payment has been successfully processed and transferred to your account.</p>
          <p><strong>Amount:</strong> £${withdrawal.amount.toFixed(2)}</p>
          <p><strong>Transaction Reference:</strong> ${transactionRef}</p>
          <p><strong>Transfer Date:</strong> ${new Date().toLocaleDateString()}</p>
          <p><strong>Expected in Bank:</strong> 1-2 working days</p>
          <p>Completed Services:</p>
          <ul>
            ${withdrawal.completedJobs
              .map(
                (job) =>
                  `<li>${job.service} - £${job.amount.toFixed(2)} (${new Date(job.completedDate).toLocaleDateString()})</li>`,
              )
              .join("")}
          </ul>
          <p>Thank you for your excellent work!</p>
        `,
      });
      console.log(`✅ Payment email sent to: ${worker.email}`);
    } catch (emailError) {
      console.error("⚠️ Failed to send payment email:", emailError);
    }

    console.log(
      `✅ Withdrawal completed: £${withdrawal.amount} for worker ${withdrawal.workerName}`,
    );

    res.json({
      message: "Payment processed and sent successfully",
      withdrawal,
      workerWallet: worker.wallet,
      transactionRef,
    });
  } catch (error) {
    console.error("Error approving withdrawal:", error);
    res.status(500).json({ error: "Failed to approve withdrawal" });
  }
});

// ADMIN: Reject withdrawal
router.put("/admin/withdrawals/:withdrawalId/reject", async (req, res) => {
  try {
    const { reason } = req.body;
    const withdrawal = await Withdrawal.findById(req.params.withdrawalId);

    if (!withdrawal) {
      return res.status(404).json({ error: "Withdrawal not found" });
    }

    if (withdrawal.stripeTransferId || (withdrawal.payoutLockedAt && Date.now() - new Date(withdrawal.payoutLockedAt) < 30 * 60 * 1000)) {
      return res.status(409).json({ error: "This payout is being sent (or was sent) by Stripe." });
    }
    const validStatuses = ["upcoming", "pending", "approved"];
    if (!validStatuses.includes(withdrawal.status)) {
      return res.status(400).json({
        error: `Cannot reject withdrawal with status: ${withdrawal.status}`,
      });
    }

    // Refund to worker's balance
    const worker = await Worker.findById(withdrawal.workerId);
    if (worker) {
      worker.wallet.onHold -= withdrawal.amount;
      worker.wallet.balance =
        worker.wallet.totalEarned - worker.wallet.withdrawn;
      worker.wallet.lastUpdated = new Date();
      await worker.save();
    }

    withdrawal.status = "failed";
    withdrawal.reason = reason || "Rejected by admin";
    await withdrawal.save();

    // Send rejection email to worker
    if (worker) {
      try {
        await sendEmail({
          to: worker.email,
          subject: "⚠️ Payment Request Status Update - Cleaniq Services",
          html: `
            <h2>Payment Request Update</h2>
            <p>Hi ${worker.firstName},</p>
            <p>Your payment request of <strong>£${withdrawal.amount.toFixed(
              2,
            )}</strong> could not be processed at this time.</p>
            <p><strong>Reason:</strong> ${reason || "Rejected by admin"}</p>
            <p>Please contact support for more information or resubmit your request.</p>
          `,
        });
        console.log(`✅ Rejection email sent to: ${worker.email}`);
      } catch (emailError) {
        console.error("⚠️ Failed to send rejection email:", emailError);
      }
    }

    console.log(
      `❌ Withdrawal rejected: £${withdrawal.amount} for worker ${withdrawal.workerName}`,
    );

    res.json({
      message: "Withdrawal rejected and funds refunded to wallet",
      withdrawal,
      workerWallet: worker?.wallet,
    });
  } catch (error) {
    console.error("Error rejecting withdrawal:", error);
    res.status(500).json({ error: "Failed to reject withdrawal" });
  }
});

// ADMIN: Delete withdrawal record
router.delete("/admin/withdrawals/:withdrawalId", async (req, res) => {
  try {
    const withdrawal = await Withdrawal.findByIdAndDelete(req.params.withdrawalId);
    if (!withdrawal) return res.status(404).json({ error: "Withdrawal not found" });
    res.json({ message: "Withdrawal deleted" });
  } catch (error) {
    console.error("Error deleting withdrawal:", error);
    res.status(500).json({ error: "Failed to delete withdrawal" });
  }
});

// CAPTURE AUTHORIZED PAYMENT when booking is completed
// Called when admin or system marks booking as completed
router.post("/capture/:bookingId", async (req, res) => {
  try {
    const { bookingId } = req.params;
    console.log(`💳 Attempting to capture payment for booking: ${bookingId}`);

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    // Check if payment was authorized
    if (
      !booking.payment ||
      !booking.payment.stripePaymentIntentId ||
      booking.payment.status !== "Authorized"
    ) {
      return res.status(400).json({
        error: "Payment is not in authorized state or already captured",
        currentStatus: booking.payment?.status,
      });
    }

    try {
      // Capture the authorized payment
      const paymentIntent = await stripe.paymentIntents.capture(
        booking.payment.stripePaymentIntentId,
      );

      console.log(
        `✅ Payment captured successfully for booking ${bookingId}`,
        paymentIntent.status,
      );

      res.json({
        message: "Payment captured successfully",
        paymentIntentStatus: paymentIntent.status,
        bookingId,
      });
    } catch (stripeErr) {
      console.error("❌ Stripe capture error:", stripeErr.message);
      res.status(400).json({
        error: "Failed to capture payment with Stripe",
        details: stripeErr.message,
      });
    }
  } catch (error) {
    console.error("❌ Error capturing payment:", error);
    res.status(500).json({ error: error.message });
  }
});

// CREATE CHECKOUT SESSION FOR ADDITIONAL HOURS
// Admin creates a payment link for customer to add extra cleaning hours
router.post("/additional-hours-checkout", async (req, res) => {
  const { bookingId, additionalHours, hourlyRate } = req.body;

  try {
    if (!bookingId || !additionalHours || additionalHours <= 0) {
      return res.status(400).json({ message: "Invalid booking ID or additional hours" });
    }

    if (!hourlyRate || hourlyRate <= 0) {
      return res.status(400).json({ message: "Invalid hourly rate" });
    }

    // Fetch the booking to get customer details
    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }

    // Calculate amount for additional hours
    const additionalAmount = parseFloat(hourlyRate) * additionalHours;

    // Create Stripe checkout session for additional hours
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      mode: "payment",
      customer_email: booking.customer.email,
      payment_intent_data: {
        capture_method: "manual", // Authorize but don't capture - money held pending
        metadata: {
          bookingId: booking._id.toString(),
          bookingRef: booking.bookingId,
          additionalHours: additionalHours.toString(),
          type: "additional_hours",
          company: "Cleaniq Services",
        },
      },
      line_items: [
        {
          price_data: {
            currency: (booking.payment?.currency || "GBP").toLowerCase(),
            product_data: {
              name: `Cleaniq - Additional Cleaning Hours`,
              description: `${additionalHours} extra hours for Booking Reference: ${booking.bookingId}`,
            },
            unit_amount: Math.round(additionalAmount * 100), // Stripe uses cents/pence
          },
          quantity: 1,
        },
      ],
      metadata: {
        bookingId: booking._id.toString(),
        bookingRef: booking.bookingId,
        additionalHours: additionalHours.toString(),
        type: "additional_hours",
        company: "Cleaniq Services",
      },
      success_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/payment/success?bookingId=${booking._id}`,
      cancel_url: `${process.env.FRONTEND_URL || "https://cleaniqservices.com"}/`,
    });

    console.log(
      `✅ Additional hours checkout session created for booking ${bookingId}`,
      `Additional Hours: ${additionalHours}, Amount: £${additionalAmount.toFixed(2)}`,
    );

    res.json({
      sessionId: session.id,
      checkoutUrl: session.url,
      additionalHours,
      additionalAmount: parseFloat(additionalAmount.toFixed(2)),
      message: "Payment link created successfully",
    });
  } catch (error) {
    console.error("❌ ADDITIONAL HOURS CHECKOUT ERROR:", error.message);
    res.status(500).json({ message: "Failed to create additional hours payment link" });
  }
});

// SEND ADDITIONAL HOURS PAYMENT LINK EMAIL
router.post("/send-additional-hours-email", async (req, res) => {
  const { bookingId, customerEmail, customerName, checkoutUrl, additionalHours, additionalAmount, bookingRef } = req.body;

  try {
    const emailHtml = `
      <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 700px; margin: auto; border: 1px solid #e2e8f0; border-radius: 24px; overflow: hidden; background-color: #ffffff;">
        <div style="background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); padding: 45px; text-align: center;">
          <img src="https://cleaniqservices.com/preview.jpg" alt="Cleaniq Logo" style="width: 130px; height: auto; margin-bottom: 20px; border-radius: 12px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);" />
          <h1 style="color: #ffffff; margin: 0; font-size: 32px; letter-spacing: -1px; font-weight: 800;">Need More Cleaning Time?</h1>
          <p style="color: #dbeafe; margin-top: 12px; font-weight: 600; font-size: 15px;">Add extra hours to your booking</p>
        </div>
        
        <div style="padding: 50px 45px; color: #1e293b; line-height: 1.8;">
          <h2 style="font-size: 22px; margin-top: 0; margin-bottom: 10px; color: #0F172A;">Hi ${customerName},</h2>
          <p style="font-size: 15px; color: #475569; margin-bottom: 30px;">We've prepared a special offer to extend your cleaning session with additional hours. This will give our team more time to provide an even more thorough clean of your property.</p>
          
          <!-- BOOKING REFERENCE CARD -->
          <div style="background: linear-gradient(135deg, #3b82f6 0%, #2563eb 100%); padding: 32px; border-radius: 24px; margin-bottom: 32px; color: white; box-shadow: 0 8px 24px rgba(59, 130, 246, 0.15);">
            <p style="margin: 0; font-size: 13px; font-weight: 800; color: #dbeafe; text-transform: uppercase; letter-spacing: 2px;">Your Booking Reference:</p>
            <p style="margin: 12px 0 0 0; font-size: 28px; font-weight: 900; letter-spacing: 1px;">${bookingRef}</p>
          </div>

          <!-- ADDITIONAL HOURS DETAILS -->
          <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #3b82f6; padding-left: 12px;">⏱️ Additional Hours Offer</h3>
          
          <div style="padding: 28px; background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%); border-radius: 24px; border: 2px solid #93c5fd; margin-bottom: 32px;">
            <div style="display: flex; justify-content: space-between; margin-bottom: 20px; padding-bottom: 20px; border-bottom: 1px solid #bfdbfe;">
              <span style="font-size: 15px; color: #1e40af; font-weight: 600;">Additional Hours:</span>
              <span style="font-size: 15px; color: #1e40af; font-weight: 700;">${additionalHours} hours</span>
            </div>
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="font-size: 16px; color: #1e40af; font-weight: 800; text-transform: uppercase;">Total Amount:</span>
              <span style="font-size: 28px; color: #1e40af; font-weight: 900;">£${additionalAmount.toFixed(2)}</span>
            </div>
          </div>

          <!-- WHAT'S INCLUDED -->
          <h3 style="font-size: 16px; color: #0F172A; text-transform: uppercase; letter-spacing: 1.5px; margin-bottom: 20px; font-weight: 800; border-left: 4px solid #3b82f6; padding-left: 12px;">✓ What You Get</h3>
          
          <div style="padding: 24px; background-color: #f8fafc; border-radius: 20px; border: 1px solid #e2e8f0; margin-bottom: 32px;">
            <ul style="margin: 0; padding-left: 0; list-style: none;">
              <li style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; font-size: 15px; color: #334155; display: flex; align-items: center;">
                <span style="display: inline-block; width: 6px; height: 6px; background-color: #3b82f6; border-radius: 50%; margin-right: 12px;"></span>
                Extra ${additionalHours} hours of professional cleaning
              </li>
              <li style="padding: 12px 0; border-bottom: 1px solid #e2e8f0; font-size: 15px; color: #334155; display: flex; align-items: center;">
                <span style="display: inline-block; width: 6px; height: 6px; background-color: #3b82f6; border-radius: 50%; margin-right: 12px;"></span>
                More thorough attention to detail
              </li>
              <li style="padding: 12px 0; font-size: 15px; color: #334155; display: flex; align-items: center;">
                <span style="display: inline-block; width: 6px; height: 6px; background-color: #3b82f6; border-radius: 50%; margin-right: 12px;"></span>
                Hours automatically added to your booking upon payment
              </li>
            </ul>
          </div>

          <!-- PAYMENT BUTTON -->
          <div style="text-align: center; margin-bottom: 32px;">
            <a href="${checkoutUrl}" style="display: inline-block; background-color: #3b82f6; color: white; padding: 20px 50px; border-radius: 16px; text-decoration: none; font-weight: 800; font-size: 16px; box-shadow: 0 10px 15px -3px rgba(59, 130, 246, 0.3); cursor: pointer; transition: all 0.3s ease;">💳 Pay Now - £${additionalAmount.toFixed(2)}</a>
          </div>

          <!-- NEXT STEPS -->
          <div style="background: linear-gradient(135deg, #f3f4f6 0%, #e5e7eb 100%); padding: 28px; border-radius: 20px; margin-bottom: 32px;">
            <h3 style="margin-top: 0; margin-bottom: 18px; font-size: 15px; color: #0F172A; font-weight: 800; text-transform: uppercase; letter-spacing: 1px;">✓ What Happens Next</h3>
            <ol style="margin: 0; padding-left: 20px;">
              <li style="margin-bottom: 12px; font-size: 14px; color: #374151; line-height: 1.6;"><strong>Payment:</strong> Securely pay for the additional hours using our Stripe checkout.</li>
              <li style="margin-bottom: 12px; font-size: 14px; color: #374151; line-height: 1.6;"><strong>Confirmation:</strong> Your booking is instantly updated with the new total hours.</li>
              <li style="font-size: 14px; color: #374151; line-height: 1.6;"><strong>Cleaning:</strong> Your cleaner will dedicate the extra time for a more comprehensive clean.</li>
            </ol>
          </div>

          <!-- SUPPORT -->
          <div style="text-align: center; padding-top: 30px; border-top: 2px solid #e2e8f0;">
            <p style="margin: 0 0 20px 0; font-size: 14px; color: #64748b;">Have any questions?</p>
            <a href="https://cleaniqservices.com/contact" style="display: inline-block; background-color: #0F172A; color: white; padding: 16px 36px; border-radius: 16px; text-decoration: none; font-weight: 800; font-size: 14px; box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);">Contact Support</a>
          </div>
        </div>
        
        <div style="background-color: #f8fafc; padding: 24px; text-align: center; border-top: 1px solid #e2e8f0;">
          <p style="margin: 0 0 8px 0; font-size: 12px; color: #94a3b8; font-weight: 600;">&copy; 2026 Cleaniq Services. All rights reserved.</p>
          <p style="margin: 0; font-size: 11px; color: #cbd5e1;">This is an automated message. Please do not reply to this email.</p>
        </div>
      </div>
    `;

    await sendEmail({
      to: customerEmail,
      subject: `💳 Add Extra Hours to Your Cleaniq Booking ${bookingRef}`,
      html: emailHtml,
    });

    console.log(`✅ Additional hours payment link email sent to ${customerEmail}`);
    res.json({ message: "Email sent successfully" });
  } catch (error) {
    console.error("❌ SEND EMAIL ERROR:", error.message);
    res.status(500).json({ message: "Failed to send email" });
  }
});

module.exports = router;
