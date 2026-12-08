/**
 * Notification Service
 * Checks the backend for new notifications (every 15 seconds while the app is open; paused in the
 * background, where real push notifications arrive instead). The one place the app polls them:
 * NotificationContext listens here instead of asking the server separately.
 * On first poll, seeds existing IDs silently (no alert) so we only
 * show local notifications for genuinely new arrivals.
 */

import axios from "axios";
import { AppState } from "react-native";
import { API_URL } from "../context/AuthContext";

// Safely import expo-notifications
let Notifications = null;
try {
  const Constants = require("expo-constants").default;
  const isExpoGo = Constants.appOwnership === "expo";
  if (!isExpoGo) {
    Notifications = require("expo-notifications");
  } else {
    console.log("🛡️ notificationService: Skipping expo-notifications in Expo Go");
  }
} catch (err) {
  console.log("notificationService: expo-notifications not available:", err.message);
}

class NotificationService {
  constructor() {
    this.pollInterval   = null;
    this.seenIds        = new Set();   // IDs already shown as local alerts
    this.seeded         = false;       // true after the first poll seeds existing IDs
    this.pollingActive  = false;
    this.Notifications  = Notifications;
    this.listeners      = new Set();   // (notifications) => void, after every check
    this.workerId       = null;
    this.ms             = 15000;
    this.appStateSub    = null;
    this.busy           = false;
  }

  /** Called with the full list after every check. Returns an unsubscribe function. */
  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Check now (e.g. after marking something read). */
  refresh() {
    if (this.workerId) this._poll(this.workerId);
  }

  _startTimer() {
    if (this.pollInterval || !this.workerId) return;
    this.pollInterval = setInterval(() => this._poll(this.workerId), this.ms);
  }

  _stopTimer() {
    if (this.pollInterval) clearInterval(this.pollInterval);
    this.pollInterval = null;
  }

  startPolling(workerId, pollIntervalMs = 15000) {
    if (this.pollingActive && this.workerId === workerId) return;
    this.stopPolling();
    this.pollingActive = true;
    this.seeded = false;
    this.workerId = workerId;
    this.ms = Math.max(10000, pollIntervalMs);
    console.log(`🔔 Notification polling started for worker ${workerId}`);
    this._poll(workerId);
    this._startTimer();
    // Pause while the app is in the background; check straight away when it comes back.
    this.appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") { this._poll(this.workerId); this._startTimer(); }
      else this._stopTimer();
    });
  }

  stopPolling() {
    this._stopTimer();
    this.appStateSub?.remove?.();
    this.appStateSub = null;
    this.workerId = null;
    this.pollingActive = false;
    console.log("🔕 Notification polling stopped");
  }

  reset() {
    this.seenIds.clear();
    this.seeded = false;
  }

  async _poll(workerId) {
    if (this.busy || !workerId) return; // never two checks at once
    this.busy = true;
    try {
      const response = await axios.get(`${API_URL}/notifications/${workerId}`, { timeout: 15000 });
      const notifications = response.data || [];
      for (const fn of this.listeners) { try { fn(notifications); } catch {} }

      if (!this.seeded) {
        // First poll — seed all existing IDs silently so we don't spam on launch
        notifications.forEach(n => this.seenIds.add(n._id));
        this.seeded = true;
        console.log(`🔔 Seeded ${this.seenIds.size} existing notification IDs`);
        return;
      }

      // Subsequent polls — only act on IDs we haven't seen yet
      for (const n of notifications) {
        if (!this.seenIds.has(n._id)) {
          this.seenIds.add(n._id);
          console.log(`🆕 New notification: ${n.title}`);
          await this._showLocal(n);
        }
      }
    } catch (err) {
      // Silently skip network errors — the next check tries again
    } finally {
      this.busy = false;
    }
  }

  async _showLocal(notification) {
    try {
      if (!this.Notifications) return;

      const isJob = notification.type === "job";
      const channelId = isJob ? "cleaniq-jobs" : "cleaniq-general";

      await this.Notifications.scheduleNotificationAsync({
        content: {
          title: notification.title || "Cleaniq Services",
          body:  notification.message || "",
          sound: "default",
          badge: 1,
          data: {
            notificationId: notification._id,
            type: notification.type,
            bookingId: notification.bookingId,
          },
          android: {
            channelId,
            sound:   "default",
            priority: isJob ? "max" : "high",
            vibrate: [0, 250, 250, 250],
            color:   "#0A5C43",
          },
        },
        trigger: null, // show immediately
      });

      console.log(`📣 Local notification shown [${channelId}]: ${notification.title}`);
    } catch (err) {
      console.error("Error showing local notification:", err.message);
    }
  }

  clearStoredNotifications() {
    this.reset();
  }
}

export default new NotificationService();
