// /app: the link behind our "download the app" QR code. iPhones go straight to the App Store;
// Android phones go to Google Play once it's live (until then they see the download button and
// how to install). Computers see both.
import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { Apple, Smartphone, Download, Settings2, ShieldCheck } from "lucide-react";
import { CUSTOMER_IOS, CUSTOMER_PLAY, CUSTOMER_APK } from "../utils/appStores";

const phoneOf = () => {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "";
};

// A discount QR code adds ?code=WELCOME10: the page shows the code (to type in the app) instead
// of jumping straight to the store.
const codeOf = () => {
  if (typeof window === "undefined") return "";
  const c = new URLSearchParams(window.location.search).get("code") || "";
  return /^[A-Za-z0-9-]{3,30}$/.test(c) ? c.toUpperCase() : "";
};

export default function GetApp() {
  const [phone, setPhone] = useState("");
  const [code] = useState(codeOf);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const p = phoneOf();
    const go = p === "ios" ? CUSTOMER_IOS : p === "android" && CUSTOMER_PLAY ? CUSTOMER_PLAY : "";
    if (go && !codeOf()) window.location.replace(go);
    const t = setTimeout(() => setPhone(p), 0);
    return () => clearTimeout(t);
  }, []);
  const android = CUSTOMER_PLAY || CUSTOMER_APK;
  return (
    <section className="bg-slate-50 pt-36 pb-20 px-4">
      <Helmet>
        <title>Get the Cleaniq Services app</title>
        <meta name="description" content="Book and manage your cleans with the Cleaniq Services app for iPhone and Android." />
        <link rel="canonical" href="https://www.cleaniqservices.com/app" />
      </Helmet>
      <div className="max-w-2xl mx-auto">
        <div className="text-center">
          <img src="/apple-touch-icon.png" alt="" className="w-20 h-20 rounded-3xl mx-auto shadow-lg" />
          <h1 className="mt-6 text-3xl md:text-5xl font-black text-primary-dark tracking-tight">Get the Cleaniq Services app</h1>
          <p className="mt-4 text-slate-600 md:text-lg">Book a clean in minutes, see when your cleaner is on the way, and manage your bookings.</p>
        </div>
        {code && (
          <div className="mt-8 rounded-3xl border-2 border-dashed border-primary bg-white p-6 text-center">
            <p className="text-slate-600 font-semibold">Your discount code for your first clean</p>
            <p className="mt-3 text-4xl font-black tracking-widest text-primary-dark font-mono">{code}</p>
            <button type="button" onClick={() => { navigator.clipboard?.writeText(code).then(() => setCopied(true)).catch(() => {}); }}
              className="mt-4 rounded-full bg-primary text-white px-6 py-2.5 font-bold text-sm">{copied ? "Copied" : "Copy code"}</button>
            <p className="mt-4 text-sm text-slate-500">Download the app below, then enter this code when you book. For new customers.</p>
          </div>
        )}
        <div className="mt-10 grid sm:grid-cols-2 gap-4">
          {phone !== "android" && (
            <a href={CUSTOMER_IOS} className="rounded-3xl bg-slate-900 text-white p-6 flex items-center gap-4 hover:-translate-y-0.5 transition-transform shadow-lg">
              <Apple size={36} />
              <span><span className="block text-lg font-black">iPhone</span><span className="block text-sm text-slate-300">Download on the App Store</span></span>
            </a>
          )}
          {phone !== "ios" && (
            <a href={android} className="rounded-3xl bg-primary text-white p-6 flex items-center gap-4 hover:-translate-y-0.5 transition-transform shadow-lg">
              <Smartphone size={36} />
              <span><span className="block text-lg font-black">Android</span><span className="block text-sm text-emerald-100">{CUSTOMER_PLAY ? "Get it on Google Play" : "Download the app"}</span></span>
            </a>
          )}
        </div>
        {!CUSTOMER_PLAY && phone !== "ios" && (
          <div className="mt-10 bg-white rounded-3xl border border-slate-200 p-6 md:p-8">
            <h2 className="text-xl font-black text-primary-dark">Installing on Android</h2>
            <ol className="mt-5 space-y-4 text-slate-600 text-sm leading-relaxed">
              <li className="flex gap-3"><Download size={18} className="text-primary shrink-0" /> <span>Tap <strong>Android</strong>. If your phone asks, tap <strong>Download anyway</strong>.</span></li>
              <li className="flex gap-3"><Settings2 size={18} className="text-primary shrink-0" /> <span>Open the downloaded file. If it says the app is from an unknown source, tap <strong>Settings</strong>, turn on <strong>Allow from this source</strong>, then go back.</span></li>
              <li className="flex gap-3"><ShieldCheck size={18} className="text-primary shrink-0" /> <span>Tap <strong>Install</strong>, then open Cleaniq.</span></li>
            </ol>
          </div>
        )}
      </div>
    </section>
  );
}
