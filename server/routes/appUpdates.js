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

module.exports = router;
