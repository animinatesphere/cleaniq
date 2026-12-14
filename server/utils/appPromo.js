// "Get the app" in customer emails: shown only to customers who haven't got the app yet, with the
// coupon the admin picked for it (Admin → Coupons → App download offer), if it's still usable.
const Customer = require("../models/Customer");
const Coupon = require("../models/Coupon");
const SystemSetting = require("../models/SystemSetting");

const KEY = "appPromo";

// Has the customer got the app? (logged in on a phone, so we can send them notifications)
async function customerHasApp(email) {
  if (!email) return false;
  const c = await Customer.findOne({ email: String(email).toLowerCase().trim() }).select("pushTokens expoPushToken").lean().catch(() => null);
  return !!(c && ((c.pushTokens || []).length || c.expoPushToken));
}

async function getPromoCode() {
  const s = await SystemSetting.findOne({ key: KEY }).lean().catch(() => null);
  return String(s?.value?.code || "").toUpperCase().trim();
}

async function setPromoCode(code) {
  const value = { code: String(code || "").toUpperCase().trim() };
  await SystemSetting.updateOne({ key: KEY }, { $set: { value, updatedAt: new Date() } }, { upsert: true });
  return value;
}

// The coupon to put in the email, or null if none is set or it can't be used any more.
async function usableCoupon(email) {
  const code = await getPromoCode();
  if (!code) return null;
  const c = await Coupon.findOne({ code }).lean().catch(() => null);
  if (!c || !c.isActive) return null;
  if (c.maxUses != null && c.usedCount >= c.maxUses) return null;
  if (c.type === "personal" && c.usedCount >= 1) return null;
  const e = String(email || "").trim().toLowerCase();
  if (c.oncePerCustomer && e && (c.usedBy || []).some((u) => String(u.email || "").toLowerCase() === e)) return null;
  return { code: c.code, percent: c.discountPercent };
}

// { hasApp, code, percent } for one customer's email.
async function appPromoFor(email) {
  try {
    const hasApp = await customerHasApp(email);
    if (hasApp) return { hasApp: true };
    const coupon = await usableCoupon(email);
    return { hasApp: false, ...(coupon || {}) };
  } catch {
    return { hasApp: true }; // never block an email over this
  }
}

module.exports = { appPromoFor, customerHasApp, getPromoCode, setPromoCode, KEY };
