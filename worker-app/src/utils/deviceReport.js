// Tells the office which app version this phone has and whether location is allowed, so admin →
// App updates can show who still has to update or turn location on. Sent when the app opens and
// when it comes back to the screen (at most every 30 minutes). Never asks for permission itself.
import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Updates from "expo-updates";
import * as Location from "expo-location";
import axios from "axios";
import { API_URL } from "../context/AuthContext";

let lastSent = 0;

export async function reportDevice(token, { force = false } = {}) {
  if (!token || token === "undefined") return;
  if (!force && Date.now() - lastSent < 30 * 60 * 1000) return;
  lastSent = Date.now();
  try {
    let location = "not asked", precise = null;
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      location = perm.status === "granted" ? "on" : perm.status === "denied" ? "off" : "not asked";
      if (location === "on") precise = perm?.ios?.accuracy !== "reduced" && perm?.android?.accuracy !== "coarse";
    } catch { /* leave as not asked */ }
    await axios.post(`${API_URL}/workers/me/device`, {
      version: Constants.expoConfig?.version || "",
      updateId: Updates.updateId || "",
      platform: Platform.OS,
      location,
      precise,
    }, { headers: { Authorization: `Bearer ${token}` } });
  } catch {
    lastSent = 0; // try again next time
  }
}
