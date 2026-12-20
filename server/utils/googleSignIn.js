// "Continue with Google" for customers (website and customer app). Runs through our server, so the
// app needs no Google code of its own: the app/website opens /api/customer-auth/google/start, Google
// sends the person back to /google/callback, we find or create their Cleaniq Services account, then
// send them back with a one-time code that the app/website swaps for a normal login (POST /google/exchange).
//
// Needs, in server/.env on the VPS (Google Cloud → APIs & Services → Credentials → OAuth client, Web application):
//   GOOGLE_LOGIN_CLIENT_ID, GOOGLE_LOGIN_CLIENT_SECRET
//   Authorised redirect URI: https://api.cleaniqservices.com/api/customer-auth/google/callback
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const API_BASE = () => (process.env.PUBLIC_API_URL || "https://api.cleaniqservices.com").replace(/\/+$/, "");
const SITE = () => (process.env.FRONTEND_URL || "https://www.cleaniqservices.com").replace(/\/+$/, "");
const APP_RETURN = "cleaniqcustomer://auth";
const CALLBACK_PATH = "/api/customer-auth/google/callback";
const clientId = () => String(process.env.GOOGLE_LOGIN_CLIENT_ID || "").trim();
const clientSecret = () => String(process.env.GOOGLE_LOGIN_CLIENT_SECRET || "").trim();
const isOn = () => Boolean(clientId() && clientSecret());
const secret = () => process.env.JWT_SECRET || "cleaniq_customer_secret_2024";

// A website page to land on after signing in: only our own pages ("/booking?step=3"), never another site.
const safeNext = (n) => {
  const s = String(n || "");
  return /^\/(?!\/)[^\s\\]*$/.test(s) && s.length < 300 ? s : "/account/dashboard";
};

/** Where to send the person back to, with ?key=value added (app or website). */
function backTo(state, params) {
  const q = new URLSearchParams(params).toString();
  if (state?.to === "app") return `${APP_RETURN}?${q}`;
  return `${SITE()}/account/login?${new URLSearchParams({ ...params, returnTo: safeNext(state?.next) }).toString()}`;
}

/** Google's sign-in page address. `to` is "app" or "web"; `next` is the website page to return to. */
function startUrl({ to, next }) {
  const state = jwt.sign({ to: to === "app" ? "app" : "web", next: safeNext(next), n: crypto.randomBytes(8).toString("hex") }, secret(), { expiresIn: "15m" });
  const q = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: API_BASE() + CALLBACK_PATH,
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

const readState = (s) => { try { return jwt.verify(String(s || ""), secret()); } catch { return null; } };

/** Swaps Google's code for the person's verified email and name. */
async function googleProfile(code, fetchImpl = fetch) {
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: clientId(), client_secret: clientSecret(), redirect_uri: API_BASE() + CALLBACK_PATH, grant_type: "authorization_code" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id_token) throw new Error("Google didn't confirm the sign-in. Please try again.");
  // The token comes straight from Google over HTTPS with our secret, so its contents can be read
  // directly (Google's guidance); we still check who it was made for and that the email is verified.
  const p = JSON.parse(Buffer.from(String(data.id_token).split(".")[1] || "", "base64url").toString("utf8") || "{}");
  if (p.aud !== clientId() || !["accounts.google.com", "https://accounts.google.com"].includes(p.iss)) throw new Error("Google sign-in didn't match. Please try again.");
  if (!p.email || p.email_verified === false || p.email_verified === "false") throw new Error("Your Google email isn't verified yet. Please verify it with Google or sign up with email.");
  return { googleId: String(p.sub || ""), email: String(p.email).toLowerCase().trim(), firstName: String(p.given_name || "").trim(), lastName: String(p.family_name || "").trim(), name: String(p.name || "").trim() };
}

// One-time codes: the app/website swaps one for a login within 2 minutes, once.
const codes = new Map();
function makeCode(customerId) {
  for (const [k, v] of codes) if (v.expires < Date.now()) codes.delete(k);
  const code = crypto.randomBytes(24).toString("base64url");
  codes.set(code, { customerId: String(customerId), expires: Date.now() + 2 * 60 * 1000 });
  return code;
}
function useCode(code) {
  const hit = codes.get(String(code || ""));
  codes.delete(String(code || ""));
  return hit && hit.expires >= Date.now() ? hit.customerId : null;
}

module.exports = { isOn, startUrl, readState, backTo, googleProfile, makeCode, useCode, safeNext, CALLBACK_PATH };
