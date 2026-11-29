// Read-only: why cold email opens or bounces might not be showing. Changes nothing.
// Contact addresses are shortened (j***@company.com) so the output is safe to share.
//
//   cd ~/cleaniq/server && node scripts/cold-check.js
require("dotenv").config();
const mongoose = require("mongoose");
const ColdSend = require("../models/ColdSend");
const ColdEvent = require("../models/ColdEvent");
const ColdMailbox = require("../models/ColdMailbox");
const ColdCampaign = require("../models/ColdCampaign");

const mask = (e) => String(e || "").replace(/^(.)[^@]*@/, "$1***@");
const t = (d) => (d ? new Date(d).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
const line = (s = "") => console.log(s);

(async () => {
  await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/cleaniq");

  line("── 1. Tracking address (needed for opens and clicks) ──");
  const base = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
  if (!base) line("✗ BACKEND_URL is NOT set in server/.env → the open tracker points to localhost, so opens can never count.");
  else if (!/^https:\/\//.test(base)) line(`✗ BACKEND_URL is "${base}" → it must start with https:// and be the public API address.`);
  else {
    line(`✓ BACKEND_URL = ${base}`);
    try {
      const r = await fetch(`${base}/api/cold-email/t/o/check.gif`, { signal: AbortSignal.timeout(10000) });
      line(r.ok && /image\/gif/.test(r.headers.get("content-type") || "") ? "✓ The open tracker can be reached from the internet." : `✗ The open tracker answered HTTP ${r.status} (${r.headers.get("content-type")}).`);
    } catch (e) {
      line(`✗ Couldn't reach the open tracker: ${e.message}`);
    }
  }

  line("\n── 2. Campaigns ──");
  for (const c of await ColdCampaign.find().sort({ createdAt: -1 }).limit(8).lean()) {
    line(`${c.name} [${c.status}] · open tracking ${c.trackOpens === false ? "OFF ✗" : "on"} · click tracking ${c.trackClicks === false ? "off" : "on"} · style ${c.emailStyle || "html"}`);
  }

  line("\n── 3. Mailboxes (bounces are found by reading these) ──");
  for (const m of await ColdMailbox.find().lean()) {
    line(`${m.email} (${m.provider || "gmail"}) · ${m.status}${m.errorMessage ? ` · problem: ${m.errorMessage}` : ""}`);
  }

  line("\n── 4. Last 15 emails sent ──");
  const sends = await ColdSend.find({ sentAt: { $ne: null } }).sort({ sentAt: -1 }).limit(15).lean();
  for (const s of sends) {
    line(`${t(s.sentAt)} → ${mask(s.contactEmail)} · ${s.status} · opens ${s.opens || 0}${s.trackToken ? "" : " (no tracker in this email)"}${s.bounceReason ? ` · bounce: ${s.bounceReason.slice(0, 80)}` : ""}${s.error ? ` · ${s.error.slice(0, 80)}` : ""}`);
  }
  if (!sends.length) line("(none yet)");

  line("\n── 5. Open events in the last 14 days ──");
  const since = new Date(Date.now() - 14 * 864e5);
  const [real, bot] = await Promise.all([
    ColdEvent.countDocuments({ type: "opened", bot: { $ne: true }, at: { $gte: since } }),
    ColdEvent.countDocuments({ type: "opened", bot: true, at: { $gte: since } }),
  ]);
  line(`Counted as real opens: ${real} · Ignored as scanner/too soon after sending: ${bot}`);
  for (const e of await ColdEvent.find({ type: "opened", at: { $gte: since } }).sort({ at: -1 }).limit(6).lean()) {
    line(`  ${t(e.at)} ${e.bot ? "ignored" : "COUNTED"} · ${String(e.detail || "").slice(0, 90)}`);
  }

  line("\n── 6. Bounces and skipped addresses (last 14 days) ──");
  const [bounced, skippedInvalid] = await Promise.all([
    ColdSend.countDocuments({ status: "bounced", bouncedAt: { $gte: since } }),
    ColdSend.countDocuments({ status: "skipped", error: /can't receive mail/i, scheduledAt: { $gte: since } }),
  ]);
  line(`Bounced: ${bounced} · Not sent because the address was checked and found invalid: ${skippedInvalid}`);

  await mongoose.disconnect();
})().catch((e) => {
  console.error("Check failed:", e.message);
  process.exit(1);
});
