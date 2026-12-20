// Booking data (services and prices, tax, sign-up fee) kept on the phone so the Book screen opens
// straight away. The last copy shows at once, a fresh copy is fetched in the background, and the
// Home screen starts that fetch early so it is usually ready before the customer presses Book.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_URL } from "../context/AuthContext";

const PATHS = {
  services: "/services?booking=1&shown=1",
  tax: "/settings/tax",
  setupFee: "/subscriptions/setup-fee",
  quoteAddons: "/contact/quote-addons",
};
const KEY = (name) => `@cleaniq_booking_${name}_v1`;
const memory = {};
const inflight = {};

/** fetch that gives up after `ms` (mobile data can stall without failing). */
export async function fetchWithTimeout(url, opts = {}, ms = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** The copy saved on the phone, or null. */
export async function cached(name) {
  if (memory[name] !== undefined) return memory[name];
  try {
    const raw = await AsyncStorage.getItem(KEY(name));
    if (raw) memory[name] = JSON.parse(raw);
  } catch {
    // a broken saved copy is ignored; the fresh one replaces it
  }
  return memory[name] ?? null;
}

/** A fresh copy from the server (tries twice), saved for next time. Shared by everyone asking at once. */
export function fresh(name) {
  if (inflight[name]) return inflight[name];
  const url = API_URL + PATHS[name];
  inflight[name] = (async () => {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await fetchWithTimeout(url, {}, attempt ? 20000 : 10000);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        memory[name] = data;
        AsyncStorage.setItem(KEY(name), JSON.stringify(data)).catch(() => {});
        return data;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  })().finally(() => { delete inflight[name]; });
  return inflight[name];
}

/** Calls onData with the saved copy straight away (if any), then again with the fresh one. */
export async function load(name, onData) {
  const saved = await cached(name);
  if (saved != null) onData(saved, { fromCache: true });
  try {
    onData(await fresh(name), { fromCache: false });
  } catch (e) {
    if (saved == null) throw e;
  }
}

/** Start fetching everything the Book screen needs (call from Home). */
export function prefetchBookingData() {
  for (const name of Object.keys(PATHS)) fresh(name).catch(() => {});
}
