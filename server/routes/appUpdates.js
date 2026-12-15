// Telling app users to update from the App Store (admin → Settings → App updates).
//
// 1. "Send update message": a push notification to every phone that has the worker app and/or the
//    customer app. Tapping it opens the store (iPhone: App Store; Android: our download link).
//    Works on every app version that has notifications on, because the phone shows it, not the app.
// 2. "Latest version": admin types the newest store version (e.g. 1.5.0). App versions that
//    include the update banner compare themselves with it on opening and show "Update available"
//    (or a screen that can't be closed if admin ticks "Must update").
const express = require("express");
const router = express.Router();
const adminAuth = require("../middleware/adminAuth");
const SystemSetting = require("../models/SystemSetting");
const { sendToTokens } = require("../utils/pushNotifications");

const API_BASE = () => (process.env.PUBLIC_API_URL || "https://api.cleaniqservices.com").replace(/\/+$/, "");
const APPS = {
  worker: {
    name: "Cleaniq Service Pro",
    ios: () => require("../utils/appLinks").workerIos(),
    android: () => `${API_BASE()}/api/app/worker/android`,
  },
  customer: {
    name: "Cleaniq Services",
    ios: () => "https://apps.apple.com/gb/app/cleaniq-services/id6787302038",
    android: () => "https://www.cleaniqservices.com/app",
  },
};
const KEY = (app) => `appUpdate:${app}`;
const HISTORY_KEY = "appUpdate:history";

async function getSetting(key, fallback) {
  const s = await SystemSetting.findOne({ key }).lean();
  return s?.value ?? fallback;
}
async function setSetting(key, value) {
  await SystemSetting.findOneAndUpdate({ key }, { value, updatedAt: new Date() }, { upsert: true });
}
const cleanVersion = (v) => (/^\d+(\.\d+){0,2}$/.test(String(v || "").trim()) ? String(v).trim() : "");

// GET /api/app-updates/latest/:app — what the app compares itself with (no login needed).
router.get("/latest/:app", async (req, res) => {
  const app = APPS[req.params.app];
  if (!app) return res.status(404).json({ error: "Unknown app" });
  const s = await getSetting(KEY(req.params.app), {});
  res.json({
    latestVersion: s.latestVersion || "",
    mustUpdate: !!s.mustUpdate,
    message: s.message || `A new version of ${app.name} is ready. Please update to keep everything working.`,
    iosUrl: app.ios(),
    androidUrl: app.android(),
  });
});

router.use("/admin", adminAuth);

// Phones per app and platform, so admin knows how many will get the message.
async function devices(app) {
  const Model = app === "worker" ? require("../models/Worker") : require("../models/Customer");
  const users = await Model.find({ $or: [{ "pushTokens.0": { $exists: true } }, { expoPushToken: { $nin: [null, ""] } }] })
    .select("_id pushTokens expoPushToken").lean();
  const out = { ios: [], android: [], unknown: [], users };
  for (const u of users) {
    const seen = new Set();
    for (const t of u.pushTokens || []) {
      if (!t?.token || seen.has(t.token)) continue;
      seen.add(t.token);
      (out[t.platform === "ios" ? "ios" : t.platform === "android" ? "android" : "unknown"]).push({ token: t.token, userId: u._id });
    }
    if (u.expoPushToken && !seen.has(u.expoPushToken)) out.unknown.push({ token: u.expoPushToken, userId: u._id });
  }
  return out;
}

// GET /api/app-updates/admin — settings for both apps, phone counts and what was sent before.
router.get("/admin", async (req, res) => {
  try {
    const result = { apps: {}, history: await getSetting(HISTORY_KEY, []) };
    for (const app of Object.keys(APPS)) {
      const d = await devices(app);
      result.apps[app] = {
        name: APPS[app].name,
        ...(await getSetting(KEY(app), {})),
        devices: { ios: d.ios.length, android: d.android.length, unknown: d.unknown.length },
        iosUrl: APPS[app].ios(),
        androidUrl: APPS[app].android(),
      };
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/app-updates/admin/:app — newest store version, "must update", and the banner message.
router.put("/admin/:app", async (req, res) => {
  if (!APPS[req.params.app]) return res.status(404).json({ error: "Unknown app" });
  const latestVersion = req.body.latestVersion ? cleanVersion(req.body.latestVersion) : "";
  if (req.body.latestVersion && !latestVersion) return res.status(400).json({ error: "Version must look like 1.5.0" });
  const value = { latestVersion, mustUpdate: !!req.body.mustUpdate, message: String(req.body.message || "").slice(0, 300) };
  await setSetting(KEY(req.params.app), value);
  res.json({ message: "Saved.", ...value });
});

// POST /api/app-updates/admin/notify — push "please update" to every phone with the app.
//   { app: "worker"|"customer"|"both", platform: "ios"|"android"|"all", title, message }
router.post("/admin/notify", async (req, res) => {
  try {
    const apps = req.body.app === "both" ? Object.keys(APPS) : [req.body.app];
    if (!apps.every((a) => APPS[a])) return res.status(400).json({ error: "Choose the worker app, the customer app or both." });
    const platform = ["ios", "android"].includes(req.body.platform) ? req.body.platform : "all";
    const title = String(req.body.title || "").trim().slice(0, 80) || "Update available";
    const message = String(req.body.message || "").trim().slice(0, 300);
    if (!message) return res.status(400).json({ error: "Write the message first." });

    const totals = { sent: 0, failed: 0, phones: 0 };
    const perApp = {};
    for (const app of apps) {
      const d = await devices(app);
      const groups = platform === "all" ? ["ios", "android", "unknown"] : [platform];
      let sent = 0, failed = 0, phones = 0;
      for (const g of groups) {
        const tokens = d[g].map((x) => x.token);
        if (!tokens.length) continue;
        phones += tokens.length;
        // Unknown phone type: our download page sends each phone to the right store.
        const url = g === "ios" ? APPS[app].ios() : g === "android" ? APPS[app].android() : (app === "worker" ? require("../utils/appLinks").workerDownloadPage() : APPS.customer.android());
        const r = await sendToTokens(tokens, { title, body: message, data: { type: "app_update", url } });
        sent += r.sent; failed += r.failed;
      }
      // Cleaners also see it in the app's notifications list.
      if (app === "worker") {
        const ids = [...new Set(groups.flatMap((g) => d[g].map((x) => String(x.userId))))];
        if (ids.length) await require("../models/Notification").insertMany(ids.map((workerId) => ({ workerId, title, message, type: "info" }))).catch(() => {});
      }
      perApp[app] = { sent, failed, phones };
      totals.sent += sent; totals.failed += failed; totals.phones += phones;
    }

    const history = await getSetting(HISTORY_KEY, []);
    history.unshift({ at: new Date(), app: req.body.app, platform, title, message, ...totals, perApp });
    await setSetting(HISTORY_KEY, history.slice(0, 30));
    res.json({ message: `Sent to ${totals.sent} phone${totals.sent === 1 ? "" : "s"}${totals.failed ? ` (${totals.failed} couldn't be reached)` : ""}.`, ...totals, perApp });
  } catch (err) {
    console.error("[app-updates] notify:", err.message);
    res.status(500).json({ error: "Couldn't send. Please try again." });
  }
});

// ── Cleaners: who has updated and who has location on ────────────────────────────────────────
const newer = (a, b) => { // is version a at least b?
  const x = String(a || "0").split(".").map(Number), y = String(b || "0").split(".").map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return true;
};
const phoneOf = (w) => w.appInfo?.platform || (w.pushTokens || []).map((t) => t.platform).find((p) => p === "ios" || p === "android") || "";

// GET /api/app-updates/admin/workers — every cleaner with app access: app version, location, phone.
//   updated: the app has told us it's the newest version (admin's "latest", or the newest seen)
//   old:     they've used the app, but it's an older version (older apps can't tell us at all)
//   never:   never logged in to the app
router.get("/admin/workers", async (req, res) => {
  try {
    const Worker = require("../models/Worker");
    const list = await Worker.find({ status: { $ne: "Suspended" }, appAccessGranted: true })
      .select("firstName lastName email phone appInfo pushTokens expoPushToken lastLoginAt lastActiveAt").lean();
    const seen = list.map((w) => w.appInfo?.version).filter(Boolean);
    const latest = (await getSetting(KEY("worker"), {})).latestVersion || seen.reduce((m, v) => (newer(v, m) ? v : m), "") || "";
    const workers = list.map((w) => {
      const v = w.appInfo?.version || "";
      const usedApp = !!(w.lastLoginAt || w.lastActiveAt || w.pushTokens?.length || w.expoPushToken);
      const app = v && latest && newer(v, latest) ? "updated" : usedApp || v ? "old" : "never";
      return {
        _id: w._id,
        name: `${w.firstName || ""} ${w.lastName || ""}`.trim(),
        email: w.email || "",
        phone: phoneOf(w),
        version: v,
        app,
        location: w.appInfo?.location || "", // "" = the app hasn't told us (older app)
        precise: w.appInfo?.precise ?? null,
        reportedAt: w.appInfo?.reportedAt || null,
        lastActiveAt: w.lastActiveAt || w.lastLoginAt || null,
        canPush: !!(w.pushTokens?.length || w.expoPushToken),
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    res.json({ latest, workers });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/app-updates/admin/message-workers — { workerIds, title, message, email }
// A phone notification (if they have the app), the app's notifications list, and an email.
router.post("/admin/message-workers", async (req, res) => {
  try {
    const Worker = require("../models/Worker");
    const ids = (Array.isArray(req.body.workerIds) ? req.body.workerIds : []).filter((id) => require("mongoose").isValidObjectId(String(id)));
    if (!ids.length) return res.status(400).json({ error: "Pick at least one cleaner." });
    const title = String(req.body.title || "").trim().slice(0, 80) || "Message from Cleaniq";
    const message = String(req.body.message || "").trim().slice(0, 1000);
    if (!message) return res.status(400).json({ error: "Write the message first." });
    const workers = await Worker.find({ _id: { $in: ids } }).select("firstName email pushTokens expoPushToken").lean();

    const tokens = [...new Set(workers.flatMap((w) => [...(w.pushTokens || []).map((t) => t.token), w.expoPushToken]).filter(Boolean))];
    const push = tokens.length ? await sendToTokens(tokens, { title, body: message.slice(0, 300), data: { type: "info" } }) : { sent: 0, failed: 0 };
    await require("../models/Notification").insertMany(workers.map((w) => ({ workerId: w._id, title, message, type: "info" }))).catch(() => {});

    let emailed = 0;
    if (req.body.email !== false) {
      const { sendEmail } = require("../utils/emailService");
      const tpl = require("../utils/cleaniqEmailTemplates");
      for (const w of workers) {
        if (!w.email) continue;
        try { await sendEmail({ to: w.email, subject: title, html: tpl.cleanerNotice({ firstName: w.firstName, title, message }) }); emailed++; }
        catch (e) { console.error("[app-updates] email:", e.message); }
      }
    }
    res.json({
      message: `Sent to ${workers.length} cleaner${workers.length === 1 ? "" : "s"}: ${push.sent} phone notification${push.sent === 1 ? "" : "s"}, ${emailed} email${emailed === 1 ? "" : "s"}.`,
      cleaners: workers.length, pushed: push.sent, pushFailed: push.failed, emailed,
    });
  } catch (err) {
    console.error("[app-updates] message-workers:", err.message);
    res.status(500).json({ error: "Couldn't send. Please try again." });
  }
});

module.exports = router;
