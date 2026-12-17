// /app: the link behind our "download the app" QR code. iPhones go straight to the App Store;
// Android phones go to Google Play once it's live (until then they see the download button and
// how to install). Computers see both.
import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { motion, useReducedMotion } from "framer-motion";
import { Download, Settings2, ShieldCheck, CalendarCheck, UserCheck, BellRing, CreditCard, Copy, Check, MapPin } from "lucide-react";
import { CUSTOMER_IOS, CUSTOMER_PLAY, CUSTOMER_APK } from "../utils/appStores";
import { AppleMark, PlayMark } from "../component/StoreIcons";
import heroPhoto from "../assets/our-work/regular-2.jpg";
import appWelcome from "../assets/app/onboard-door.jpg";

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

// What the app does (the same promises as the app's own welcome screens).
const FEATURES = [
  { icon: CalendarCheck, title: "Book in 60 seconds", text: "Choose your clean, pick a day and time, and you're booked. No calls, no back and forth." },
  { icon: UserCheck, title: "Know who's coming", text: "See your cleaner before they arrive and message them directly with any instructions." },
  { icon: BellRing, title: "Updates every step", text: "Get told when your booking is confirmed, when your cleaner is on the way, and when the job is done." },
  { icon: CreditCard, title: "Secure payments", text: "Pay safely in the app and keep every receipt and booking in one place." },
];
const STEPS = [
  ["Download", "Get Cleaniq Services from the App Store or for Android."],
  ["Create your account", "Sign up with your email address."],
  ["Book your clean", "Choose the service, the time, and relax. We'll handle the rest."],
];

const words = (text, delay = 0, reduce = false, cls = "") =>
  text.split(" ").map((w, i) => (
    <motion.span key={i} className={`inline-block mr-[0.25em] pb-[0.08em] ${cls}`}
      initial={reduce ? false : { opacity: 0, y: "0.6em", filter: "blur(8px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.7, delay: delay + i * 0.08, ease: [0.22, 1, 0.36, 1] }}>
      {w}
    </motion.span>
  ));

const reveal = {
  hidden: { opacity: 0, y: 28 },
  show: (i = 0) => ({ opacity: 1, y: 0, transition: { duration: 0.7, delay: i * 0.1, ease: [0.22, 1, 0.36, 1] } }),
};

// Same look as the download buttons in the website footer: glass box, store mark, small caps line.
function StoreButtons({ phone, android }) {
  const btn = "group flex min-w-[220px] items-center gap-4 rounded-2xl border border-white/15 bg-white/[0.06] px-6 py-3.5 text-white backdrop-blur transition-all hover:-translate-y-0.5 hover:border-white/30 hover:bg-white/[0.12]";
  return (
    <div className="flex flex-col sm:flex-row gap-3">
      {phone !== "android" && (
        <a href={CUSTOMER_IOS} target="_blank" rel="noopener noreferrer" aria-label="Download on the App Store" className={btn}>
          <AppleMark className="h-7 w-7 text-white" />
          <span className="flex flex-col items-start leading-none">
            <span className="text-[10px] font-medium uppercase tracking-wider text-white/60">Download on the</span>
            <span className="mt-1 text-lg font-semibold">App Store</span>
          </span>
        </a>
      )}
      {phone !== "ios" && (
        <a href={android} target="_blank" rel="noopener noreferrer" aria-label="Download for Android" className={btn}>
          <PlayMark className="h-7 w-7" />
          <span className="flex flex-col items-start leading-none">
            <span className="text-[10px] font-medium uppercase tracking-wider text-white/60">Download for</span>
            <span className="mt-1 text-lg font-semibold">Android</span>
          </span>
        </a>
      )}
    </div>
  );
}

// An iPhone-style frame showing the app's real welcome screen.
function PhoneMock({ reduce }) {
  return (
    <motion.div className="relative mx-auto w-[280px] md:w-[310px]"
      initial={reduce ? false : { opacity: 0, y: 60, rotate: 4 }} animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ duration: 1.1, delay: 0.5, ease: [0.22, 1, 0.36, 1] }}>
      <motion.div animate={reduce ? undefined : { y: [0, -12, 0] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}>
        <div className="relative rounded-[3.2rem] p-[5px] bg-gradient-to-br from-zinc-500 via-zinc-800 to-zinc-600 shadow-[0_50px_120px_-20px_rgba(0,0,0,0.8)]">
          <span className="absolute -left-[3px] top-28 h-8 w-[3px] rounded-l bg-zinc-600" />
          <span className="absolute -left-[3px] top-40 h-14 w-[3px] rounded-l bg-zinc-600" />
          <span className="absolute -right-[3px] top-36 h-20 w-[3px] rounded-r bg-zinc-600" />
          <div className="rounded-[2.9rem] bg-black p-[9px]">
            <div className="relative aspect-[9/19.5] overflow-hidden rounded-[2.4rem] bg-slate-900">
              <img src={appWelcome} alt="The Cleaniq Services app welcome screen" className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-[#000066]/95" />
              <div className="absolute left-1/2 top-2.5 h-7 w-24 -translate-x-1/2 rounded-full bg-black" />
              <div className="absolute inset-x-0 top-0 flex justify-between px-7 pt-3 text-[11px] font-semibold text-white"><span>9:41</span><span className="flex items-center gap-1"><span className="h-2.5 w-4 rounded-[3px] border border-white/70" /></span></div>
              <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                <p className="text-[10px] font-bold tracking-[0.2em] text-sky-300">FULL TRANSPARENCY</p>
                <p className="mt-2 text-2xl font-black leading-tight">Know exactly who's coming</p>
                <p className="mt-2 text-[12px] leading-snug text-white/75">See your cleaner's profile before they arrive and message them directly with any instructions.</p>
                <div className="mt-4 flex gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-white/40" /><span className="h-1.5 w-5 rounded-full bg-white" /><span className="h-1.5 w-1.5 rounded-full bg-white/40" /><span className="h-1.5 w-1.5 rounded-full bg-white/40" /></div>
                <div className="mt-4 rounded-full bg-white py-3 text-center text-sm font-bold text-[#000066]">Next</div>
              </div>
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-transparent" />
            </div>
          </div>
        </div>
      </motion.div>
      {/* floating cards */}
      <motion.div className="absolute -left-16 md:-left-28 top-16 hidden sm:flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-white shadow-2xl backdrop-blur-xl"
        initial={reduce ? false : { opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.8, delay: 1.3 }}>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-400/20 text-emerald-300"><MapPin size={18} /></span>
        <span className="text-left"><span className="block text-[11px] text-white/60">Live update</span><span className="block text-sm font-bold">Your cleaner is on the way</span></span>
      </motion.div>
      <motion.div className="absolute -right-10 md:-right-16 -bottom-6 hidden sm:flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-white shadow-2xl backdrop-blur-xl"
        initial={reduce ? false : { opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.8, delay: 1.6 }}>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-sky-400/20 text-sky-300"><CalendarCheck size={18} /></span>
        <span className="text-left"><span className="block text-[11px] text-white/60">Booking confirmed</span><span className="block text-sm font-bold">Regular clean · Thursday</span></span>
      </motion.div>
    </motion.div>
  );
}

export default function GetApp() {
  const reduce = useReducedMotion();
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
    <div className="bg-slate-950">
      <Helmet>
        <title>Get the Cleaniq Services app</title>
        <meta name="description" content="Book and manage your cleans with the Cleaniq Services app for iPhone and Android. See when your cleaner is on the way and pay securely." />
        <link rel="canonical" href="https://www.cleaniqservices.com/app" />
      </Helmet>

      {/* ── Hero ─────────────────────────────────────────────── */}
      <section className="relative overflow-hidden pt-40 pb-24 md:pt-48 md:pb-32 px-4">
        <motion.img src={heroPhoto} alt="" aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover opacity-40"
          initial={reduce ? false : { scale: 1.2 }} animate={{ scale: 1.05 }} transition={{ duration: 14, ease: "easeOut" }} />
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950 via-slate-950/85 to-slate-950/40" />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-slate-950/60" />
        <div className="absolute -top-40 -right-40 h-[38rem] w-[38rem] rounded-full bg-emerald-500/20 blur-[120px]" />
        <div className="absolute -bottom-40 -left-40 h-[30rem] w-[30rem] rounded-full bg-sky-500/10 blur-[120px]" />

        <div className="relative mx-auto grid max-w-7xl items-center gap-16 lg:grid-cols-[1.35fr_1fr]">
          <div className="text-center lg:text-left">
            <motion.p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.3em] text-emerald-300 backdrop-blur"
              initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" /> The Cleaniq Services app
            </motion.p>
            <h1 className="mt-7 text-5xl font-black leading-[1] tracking-tight text-white md:text-6xl xl:text-7xl">
              <span className="block">{words("Book in 60 Seconds", 0.15, reduce)}</span>
              {/* <span className="block">{words("right in your pocket.", 0.5, reduce, "bg-gradient-to-r from-emerald-300 via-teal-200 to-sky-300 bg-clip-text text-transparent")}</span> */}
            </h1>
            <motion.p className="mx-auto mt-7 max-w-xl text-lg leading-relaxed text-slate-300 md:text-xl lg:mx-0"
              initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 1.0 }}>
              Book a clean in 60 seconds, see when your cleaner is on the way, and manage every booking from one place.
            </motion.p>

            {code && (
              <motion.div className="mx-auto mt-8 max-w-md rounded-3xl border border-emerald-400/40 bg-emerald-400/10 p-5 text-center backdrop-blur lg:mx-0 lg:text-left"
                initial={reduce ? false : { opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.6, delay: 1.1 }}>
                <p className="text-sm font-semibold text-emerald-200">Your discount code for your first clean</p>
                <div className="mt-2 flex items-center justify-center gap-3 lg:justify-start">
                  <p className="font-mono text-3xl font-black tracking-widest text-white">{code}</p>
                  <button type="button" onClick={() => { navigator.clipboard?.writeText(code).then(() => setCopied(true)).catch(() => {}); }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-400 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-300">
                    {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="mt-2 text-xs text-emerald-100/70">Download the app below, then enter this code when you book. For new customers.</p>
              </motion.div>
            )}

            <motion.div className="mt-10 flex justify-center lg:justify-start"
              initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 1.2 }}>
              <StoreButtons phone={phone} android={android} />
            </motion.div>
            <motion.p className="mt-5 text-sm text-slate-400" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.5 }}>
              Free to download · iPhone and Android
            </motion.p>
          </div>
          <PhoneMock reduce={reduce} />
        </div>
      </section>

      {/* ── Features ─────────────────────────────────────────── */}
      <section className="relative px-4 py-24 md:py-32">
        <div className="mx-auto max-w-6xl">
          <motion.div className="mx-auto max-w-2xl text-center" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.4 }} variants={reveal}>
            <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-emerald-400">Why use the app</p>
            <h2 className="mt-4 text-4xl font-black tracking-tight text-white md:text-5xl">Everything about your clean, <span className="text-slate-400">in one place.</span></h2>
          </motion.div>
          <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, text }, i) => (
              <motion.div key={title} custom={i} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.3 }} variants={reveal}
                className="group relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.07] to-white/[0.02] p-7 transition-colors hover:border-emerald-400/40">
                <div className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-emerald-400/0 blur-2xl transition-colors duration-500 group-hover:bg-emerald-400/20" />
                <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-400/15 text-emerald-300"><Icon size={22} /></span>
                <h3 className="mt-6 text-xl font-bold text-white">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{text}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Steps ────────────────────────────────────────────── */}
      <section className="relative border-y border-white/5 bg-gradient-to-b from-slate-900/60 to-slate-950 px-4 py-24 md:py-28">
        <div className="mx-auto max-w-5xl">
          <motion.h2 className="text-center text-4xl font-black tracking-tight text-white md:text-5xl" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.5 }} variants={reveal}>
            Up and running in three steps
          </motion.h2>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {STEPS.map(([title, text], i) => (
              <motion.div key={title} custom={i} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.4 }} variants={reveal} className="relative">
                <span className="bg-gradient-to-b from-white/25 to-white/0 bg-clip-text text-8xl font-black leading-none text-transparent">0{i + 1}</span>
                <h3 className="-mt-6 text-2xl font-bold text-white">{title}</h3>
                <p className="mt-2 text-slate-400">{text}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Android install help (until it's on Google Play) ─── */}
      {!CUSTOMER_PLAY && phone !== "ios" && (
        <section className="px-4 py-20">
          <motion.div className="mx-auto max-w-3xl rounded-3xl border border-white/10 bg-white/[0.04] p-7 md:p-10" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.3 }} variants={reveal}>
            <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-emerald-400">Android</p>
            <h2 className="mt-3 text-2xl font-black text-white md:text-3xl">Installing on Android</h2>
            <ol className="mt-7 space-y-5 text-slate-300 leading-relaxed">
              {[
                [Download, <>Tap <strong className="text-white">Android</strong> above. If your phone asks, tap <strong className="text-white">Download anyway</strong>.</>],
                [Settings2, <>Open the downloaded file. If it says the app is from an unknown source, tap <strong className="text-white">Settings</strong>, turn on <strong className="text-white">Allow from this source</strong>, then go back.</>],
                [ShieldCheck, <>Tap <strong className="text-white">Install</strong>, then open Cleaniq.</>],
              ].map(([Icon, text], i) => (
                <li key={i} className="flex gap-4">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-400/15 text-emerald-300"><Icon size={18} /></span>
                  <span className="pt-2">{text}</span>
                </li>
              ))}
            </ol>
          </motion.div>
        </section>
      )}

      {/* ── Final call ───────────────────────────────────────── */}
      <section className="relative overflow-hidden px-4 pb-28 pt-10">
        <motion.div className="relative mx-auto max-w-5xl overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-700 px-8 py-16 text-center md:px-16 md:py-20"
          initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.4 }} variants={reveal}>
          <div className="absolute -left-20 -top-20 h-72 w-72 rounded-full bg-white/15 blur-3xl" />
          <div className="absolute -bottom-24 -right-10 h-80 w-80 rounded-full bg-sky-300/20 blur-3xl" />
          <h2 className="relative text-4xl font-black tracking-tight text-white md:text-6xl">Your next clean is a tap away.</h2>
          <p className="relative mx-auto mt-5 max-w-xl text-lg text-emerald-50/90">Download the Cleaniq Services app and book in 60 seconds.</p>
          <div className="relative mt-9 flex justify-center"><StoreButtons phone={phone} android={android} /></div>
        </motion.div>
      </section>
    </div>
  );
}
