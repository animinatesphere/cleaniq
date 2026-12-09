// /cleaner-app — where cleaners download Cleaniq Services Pro (shared in the staff welcome email and
// from admin → Staff; the old /worker-app address redirects here). The Android button uses our
// permanent link, which always points to the latest APK (server/utils/appLinks.js).
import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import {
  Apple, Smartphone, Download, Settings2, ShieldCheck, LogIn, MapPin, CheckCircle2,
  MessageCircle, Camera, CalendarDays, LifeBuoy, Bell, Mail, ArrowRight,
} from "lucide-react";
import icon from "../assets/cleaner-app/icon.png";

const ANDROID = "https://api.cleaniqservices.com/api/app/worker/android";
const IOS = "https://apps.apple.com/gb/app/cleaniq-service-pro/id6784165706";

const phoneOf = () => {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "";
};

// What the app does (only what's really in it).
const FEATURES = [
  { icon: Bell, title: "New jobs come to you", text: "Get a notification when a job near you is ready, see the pay first, and accept in one tap." },
  { icon: MapPin, title: "Find the home easily", text: "Address, map and directions, plus parking, how to get in and any pets." },
  { icon: CheckCircle2, title: "Checklist for every room", text: "Tick off each task as you go, so nothing is missed." },
  { icon: Camera, title: "Before and after photos", text: "Take or choose several photos at once, sent straight to the job." },
  { icon: MessageCircle, title: "Message the customer", text: "Tell them you're on your way and chat without sharing your number." },
  { icon: CalendarDays, title: "Your schedule", text: "All your upcoming jobs in one place, with the pay for each one." },
];

const STEPS = {
  android: [
    { icon: Download, title: "Tap Download for Android", text: <>Your phone downloads the app file. If it asks, tap <b>Download</b> or <b>Download anyway</b>.</> },
    { icon: Settings2, title: "Allow the install", text: <>Open the file. If your phone says it's from an unknown source, tap <b>Settings</b>, turn on <b>Allow from this source</b>, then go back.</> },
    { icon: ShieldCheck, title: "Tap Install", text: <>The app appears as <b>Cleaniq Pro</b>. Updates arrive by themselves after this.</> },
    { icon: LogIn, title: "Log in", text: <>Use the email and temporary password from your welcome message, then choose your own password.</> },
  ],
  ios: [
    { icon: Apple, title: "Tap Download for iPhone", text: <>The App Store opens on <b>Cleaniq Service Pro</b>.</> },
    { icon: Download, title: "Tap Get", text: <>Confirm with Face ID, Touch ID or your Apple password.</> },
    { icon: Bell, title: "Allow notifications", text: <>When the app asks, tap <b>Allow</b> so you hear about new jobs straight away.</> },
    { icon: LogIn, title: "Log in", text: <>Use the email and temporary password from your welcome message, then choose your own password.</> },
  ],
};

function StoreButton({ kind, big }) {
  const ios = kind === "ios";
  return (
    <a
      href={ios ? IOS : ANDROID}
      {...(ios ? { target: "_blank", rel: "noreferrer" } : {})}
      className={`flex items-center gap-3 rounded-2xl px-5 ${big ? "py-4" : "py-3.5"} font-bold transition-all hover:-translate-y-0.5 ${
        ios ? "bg-white text-slate-900 shadow-lg shadow-black/20" : "bg-emerald-400 text-emerald-950 shadow-lg shadow-emerald-900/30"
      }`}
    >
      {ios ? <Apple size={26} /> : <Smartphone size={26} />}
      <span className="text-left leading-tight">
        <span className="block text-[11px] font-semibold opacity-70">{ios ? "Download on the App Store" : "Download the app file (APK)"}</span>
        <span className="block text-base font-black">{ios ? "iPhone" : "Android"}</span>
      </span>
      <ArrowRight size={18} className="ml-auto opacity-60" />
    </a>
  );
}

export default function CleanerApp() {
  const [phone, setPhone] = useState("");
  const [tab, setTab] = useState("android");
  useEffect(() => {
    const t = setTimeout(() => {
      const p = phoneOf();
      setPhone(p);
      if (p) setTab(p);
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const order = phone === "android" ? ["android", "ios"] : ["ios", "android"];

  return (
    <main className="bg-slate-50">
      <Helmet>
        <title>Cleaniq Services Pro – the app for Cleaniq cleaners</title>
        <meta name="description" content="Download Cleaniq Services Pro, the app Cleaniq cleaners use to get jobs, find the home and manage their day. iPhone and Android." />
        <meta name="robots" content="noindex" />
        <link rel="canonical" href="https://www.cleaniqservices.com/cleaner-app" />
      </Helmet>

      {/* Hero */}
      <section className="relative overflow-hidden bg-[#03251a] text-white pt-40 md:pt-48 pb-16 md:pb-24 px-5">
        <div className="pointer-events-none absolute -top-40 -right-32 w-[520px] h-[520px] rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 -left-32 w-[480px] h-[480px] rounded-full bg-emerald-300/10 blur-3xl" />
        <div className="relative max-w-5xl mx-auto grid md:grid-cols-[1.2fr_1fr] gap-12 items-center">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-emerald-300">
              For Cleaniq cleaners
            </p>
            <h1 className="mt-5 text-4xl md:text-6xl font-black tracking-tight leading-[1.05]">
              Your jobs, all in<br className="hidden sm:block" /> one app.
            </h1>
            <p className="mt-5 text-lg text-emerald-50/75 max-w-md">
              Cleaniq Services Pro shows you new jobs near you, gets you to the door, and keeps everything for the clean in your pocket.
            </p>
            <div className="mt-8 grid sm:grid-cols-2 gap-3 max-w-lg">
              {order.map((k) => <StoreButton key={k} kind={k} big={k === phone} />)}
            </div>
            <p className="mt-4 text-sm text-emerald-50/50">Free for Cleaniq cleaners. You log in with the details from your welcome message.</p>
          </div>

          {/* App card */}
          <div className="relative mx-auto w-full max-w-[300px]">
            <div className="rounded-[2.5rem] bg-white/[0.06] border border-white/10 p-3 shadow-2xl backdrop-blur">
              <div className="rounded-[2rem] bg-white text-slate-900 p-6">
                <div className="flex items-center gap-3">
                  <img src={icon} alt="Cleaniq Services Pro app icon" className="w-14 h-14 rounded-2xl shadow" />
                  <div>
                    <p className="font-black leading-tight">Cleaniq Services Pro</p>
                    <p className="text-xs text-slate-500">Cleaniq Services</p>
                  </div>
                </div>
                <div className="mt-6 rounded-2xl bg-emerald-50 border border-emerald-100 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">New job near you</p>
                  <p className="mt-1 font-black">Standard House Clean · 3 hours</p>
                  <p className="text-sm text-slate-500">Pay shown before you accept</p>
                  <div className="mt-3 rounded-xl bg-emerald-700 text-white text-center text-sm font-bold py-2">Accept</div>
                </div>
                <ul className="mt-4 space-y-2 text-sm">
                  {["Directions to the door", "Room-by-room checklist", "Before and after photos"].map((t) => (
                    <li key={t} className="flex items-center gap-2 text-slate-600"><CheckCircle2 size={16} className="text-emerald-600" />{t}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="px-5 py-16 md:py-24">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl md:text-4xl font-black text-slate-900 tracking-tight">Everything for the job</h2>
          <p className="mt-3 text-slate-600 max-w-xl">From the moment a job is offered to the last photo, it's all in the app.</p>
          <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map(({ icon: I, title, text }) => (
              <div key={title} className="rounded-3xl bg-white border border-slate-200 p-6 hover:shadow-lg hover:-translate-y-0.5 transition-all">
                <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center"><I size={20} /></div>
                <p className="mt-4 font-black text-slate-900">{title}</p>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How to install */}
      <section className="px-5 pb-16 md:pb-24">
        <div className="max-w-3xl mx-auto rounded-[2rem] bg-white border border-slate-200 p-6 md:p-10">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <h2 className="text-2xl font-black text-slate-900">How to install</h2>
            <div className="inline-flex rounded-full bg-slate-100 p-1 self-start" role="tablist">
              {[["android", "Android"], ["ios", "iPhone"]].map(([k, label]) => (
                <button
                  key={k}
                  role="tab"
                  aria-selected={tab === k}
                  onClick={() => setTab(k)}
                  className={`px-5 py-2 rounded-full text-sm font-bold transition-all cursor-pointer ${tab === k ? "bg-white shadow text-slate-900" : "text-slate-500 hover:text-slate-800"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <ol className="mt-8 space-y-6">
            {STEPS[tab].map(({ icon: I, title, text }, i) => (
              <li key={title} className="flex gap-4">
                <div className="shrink-0 w-10 h-10 rounded-full bg-emerald-700 text-white flex items-center justify-center font-black">{i + 1}</div>
                <div className="pt-1">
                  <p className="font-black text-slate-900 flex items-center gap-2"><I size={16} className="text-emerald-700" />{title}</p>
                  <p className="mt-1 text-sm text-slate-600 leading-relaxed">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-8"><StoreButton kind={tab} /></div>
        </div>
      </section>

      {/* Help */}
      <section className="px-5 pb-20">
        <div className="max-w-3xl mx-auto rounded-[2rem] bg-[#03251a] text-white p-6 md:p-8 flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center shrink-0"><LifeBuoy size={22} className="text-emerald-300" /></div>
          <div className="flex-1">
            <p className="font-black text-lg">Can't log in or install?</p>
            <p className="text-emerald-50/70 text-sm mt-1">Lost your welcome message or temporary password? Email us and we'll sort it.</p>
          </div>
          <a href="mailto:info@cleaniqservices.com" className="inline-flex items-center gap-2 rounded-xl bg-white text-slate-900 font-bold px-5 py-3 hover:bg-emerald-50">
            <Mail size={16} /> info@cleaniqservices.com
          </a>
        </div>
      </section>
    </main>
  );
}
