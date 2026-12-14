// Paying with Stripe: opens Stripe's secure page inside the app. When the customer has paid, the
// page sends them back (cleaniqcustomer://payment?paid=1) and the in-app browser closes by itself.
// App builds without the in-app browser open Safari instead. Card details never touch the app.
import { Linking } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_URL } from "../context/AuthContext";

let browser;
function webBrowser() {
  if (browser !== undefined) return browser;
  try { browser = require("expo-web-browser"); } catch { browser = null; } // eslint-disable-line no-undef
  return browser;
}

/** Opens the page. Resolves "paid", "closed" (they came back without paying) or "outside" (Safari). */
export async function openPayment(url) {
  const WB = webBrowser();
  if (!WB) { await Linking.openURL(url).catch(() => {}); return "outside"; }
  let paid = false;
  const sub = Linking.addEventListener("url", ({ url: back }) => {
    if (!String(back || "").startsWith("cleaniqcustomer://payment")) return;
    paid = /[?&]paid=1/.test(back);
    try { WB.dismissBrowser(); } catch { /* already closed */ }
  });
  try {
    await WB.openBrowserAsync(url, { dismissButtonStyle: "close", presentationStyle: WB.WebBrowserPresentationStyle?.PAGE_SHEET });
  } catch {
    await Linking.openURL(url).catch(() => {});
    sub.remove();
    return "outside";
  }
  sub.remove();
  return paid ? "paid" : "closed";
}

/** A fresh payment page for an unpaid booking ("Pay now"). Throws with a message to show. */
export async function paymentPageFor(bookingId) {
  const token = await AsyncStorage.getItem("customerToken");
  const r = await fetch(`${API_URL}/customer-bookings/${bookingId}/pay`, { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const b = await r.json().catch(() => ({}));
  if (!r.ok || !b.url) throw new Error(b.message || "We couldn't open the payment page. Please try again.");
  return b.url;
}

/** The booking's payment status from the server, checked a few times (Stripe tells us within seconds). */
export async function waitForPaid(bookingId, tries = 5) {
  const token = await AsyncStorage.getItem("customerToken");
  if (!token || !bookingId) return null;
  let last = null;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`${API_URL}/customer-bookings`, { headers: { Authorization: `Bearer ${token}` } });
      const list = r.ok ? await r.json() : [];
      last = (list || []).find((b) => b._id === bookingId || b.bookingId === bookingId) || last;
      if (["Authorized", "Completed", "Paid", "Processing"].includes(last?.payment?.status)) return last;
    } catch { /* try again */ }
    await new Promise((res) => setTimeout(res, 2000));
  }
  return last;
}
