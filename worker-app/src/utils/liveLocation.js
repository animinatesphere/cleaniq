// The cleaner's live location for one job, from "On my way" until the job is finished. It keeps
// going while they move around the app (one at a time, never stored on the phone). It only works
// while the app is open: phones don't allow it in the background without "Always" permission.
//
// Accuracy: if the cleaner has "Precise Location" off (iPhone) or "approximate" location (Android),
// the phone only gives a rough position (often hundreds of metres out), so we ask them to turn it
// on. Each position is sent with how accurate the phone says it is, so the map can show it.
import * as Location from "expo-location";
import { Alert, Linking } from "react-native";
import axios from "axios";
import { API_URL } from "../context/AuthContext";

let sub = null;
let current = null; // { workerId, bookingId }
let last = null;    // last position sent: { lat, lng, accuracy, at }
let askedPrecise = false;
const listeners = new Set();
const tell = () => listeners.forEach((fn) => fn(current));

export const sharingFor = (bookingId) => !!current && String(current.bookingId) === String(bookingId);
export function onSharingChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

const isPrecise = (perm) => perm?.ios?.accuracy !== "reduced" && perm?.android?.accuracy !== "coarse";

// Precise Location is off: explain once per app session and offer the settings page.
function askForPrecise() {
  if (askedPrecise) return;
  askedPrecise = true;
  Alert.alert(
    "Turn on Precise Location",
    "Your phone is only sharing a rough location, so the customer and office see you in the wrong place. Please turn on Precise Location for Cleaniq Services Pro.\n\niPhone: Settings → Cleaniq Services Pro → Location → Precise Location.\nAndroid: Settings → Apps → Cleaniq Services Pro → Permissions → Location → Use precise location.",
    [{ text: "Not now", style: "cancel" }, { text: "Open Settings", onPress: () => Linking.openSettings().catch(() => {}) }],
  );
}

async function permission() {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== "granted") return null;
  return { precise: isPrecise(perm) };
}

const metres = (a, b) => {
  const R = 6371000, r = (d) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const pointOf = (pos, precise) => ({
  lat: pos.coords.latitude,
  lng: pos.coords.longitude,
  accuracy: Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null,
  precise,
});

/** Ask for location. Returns the first position (with its accuracy), or null if the cleaner said no. */
export async function hereNow() {
  const p = await permission();
  if (!p) return null;
  if (!p.precise) askForPrecise();
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => Location.getLastKnownPositionAsync());
  return pos ? pointOf(pos, p.precise) : null;
}

export async function startSharing(workerId, bookingId) {
  if (sharingFor(bookingId) && sub) return true;
  await stopSharing({ quiet: true });
  const p = await permission();
  if (!p) return false;
  if (!p.precise) askForPrecise();
  last = null;
  const send = (pt) => {
    last = { ...pt, at: Date.now() };
    axios.put(`${API_URL}/workers/${workerId}/location`, { ...pt, sharing: true, bookingId }).catch(() => {});
  };
  // The phone reports often (even standing still, as GPS settles indoors); we send when they've
  // moved, when the fix got clearly more accurate, or once a minute so the office sees it's live.
  sub = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 5000, distanceInterval: 0 },
    (pos) => {
      const pt = pointOf(pos, p.precise);
      if (!last) return send(pt);
      // A much rougher reading than the last one (indoors the phone sometimes falls back to wifi
      // or mast positions) doesn't replace a good one, unless it's all we've had for 2 minutes.
      const worse = pt.accuracy != null && last.accuracy != null && pt.accuracy > Math.max(50, last.accuracy * 2);
      if (worse && Date.now() - last.at < 120000) return;
      const moved = metres(last, pt);
      const better = pt.accuracy != null && last.accuracy != null && pt.accuracy < last.accuracy * 0.7 && last.accuracy - pt.accuracy > 10;
      if (moved > 15 || better || Date.now() - last.at > 60000) send(pt);
    },
  );
  current = { workerId, bookingId };
  tell();
  return true;
}

export async function stopSharing({ quiet = false } = {}) {
  const was = current;
  if (sub) { sub.remove(); sub = null; }
  current = null;
  last = null;
  if (was && !quiet) await axios.put(`${API_URL}/workers/${was.workerId}/location`, { sharing: false }).catch(() => {});
  if (was) tell();
}
