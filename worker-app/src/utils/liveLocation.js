// The cleaner's live location for one job, from "On my way" until the job is finished. It keeps
// going while they move around the app (one at a time, never stored on the phone). It only works
// while the app is open: phones don't allow it in the background without "Always" permission.
import * as Location from "expo-location";
import axios from "axios";
import { API_URL } from "../context/AuthContext";

let sub = null;
let current = null; // { workerId, bookingId }
const listeners = new Set();
const tell = () => listeners.forEach((fn) => fn(current));

export const sharingFor = (bookingId) => !!current && String(current.bookingId) === String(bookingId);
export function onSharingChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Ask for location. Returns the first position, or null if the cleaner said no. */
export async function hereNow() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") return null;
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => Location.getLastKnownPositionAsync());
  return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude } : null;
}

export async function startSharing(workerId, bookingId) {
  if (sharingFor(bookingId) && sub) return true;
  await stopSharing({ quiet: true });
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== "granted") return false;
  const send = (lat, lng) => axios.put(`${API_URL}/workers/${workerId}/location`, { lat, lng, sharing: true, bookingId }).catch(() => {});
  sub = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.High, timeInterval: 10000, distanceInterval: 20 },
    (p) => send(p.coords.latitude, p.coords.longitude),
  );
  current = { workerId, bookingId };
  tell();
  return true;
}

export async function stopSharing({ quiet = false } = {}) {
  const was = current;
  if (sub) { sub.remove(); sub = null; }
  current = null;
  if (was && !quiet) await axios.put(`${API_URL}/workers/${was.workerId}/location`, { sharing: false }).catch(() => {});
  if (was) tell();
}
