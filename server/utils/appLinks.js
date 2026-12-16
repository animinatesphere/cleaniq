// Where cleaners download the worker app (Cleaniq Service Pro).
// Android: emails and the website use our own permanent link (/api/app/worker/android), which
// forwards to the app on Google Play. WORKER_ANDROID_APK_URL in .env overrides it (leave it unset).
const WORKER_ANDROID_APK_URL =
  process.env.WORKER_ANDROID_APK_URL ||
  "https://play.google.com/store/apps/details?id=com.cleaniq.worker";
const WORKER_IOS_URL = "https://apps.apple.com/gb/app/cleaniq-service-pro/id6784165706";

const API_BASE = (process.env.PUBLIC_API_URL || "https://api.cleaniqservices.com").replace(/\/+$/, "");

module.exports = {
  workerAndroidApk: () => WORKER_ANDROID_APK_URL,
  workerIos: () => WORKER_IOS_URL,
  // The links we hand out (stable).
  workerAndroidLink: () => `${API_BASE}/api/app/worker/android`,
  workerDownloadPage: () => "https://cleaniqservices.com/cleaner-app",
};
