// /cleaner-app — where cleaners download Cleaniq Services Pro (shared in the staff welcome email and
// from admin → Staff; the old /worker-app address redirects here). Same look as the customer /app page.
import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { motion, useReducedMotion } from "framer-motion";
import {
  Download, ShieldCheck, LogIn, MapPin, CheckCircle2, MessageCircle, Camera, CalendarDays,
  LifeBuoy, Bell, Mail, BadgePoundSterling,
} from "lucide-react";
import { WORKER_PLAY } from "../utils/appStores";
import { AppleMark, PlayMark } from "../component/StoreIcons";
import heroPhoto from "../assets/service-general-photo-1200.webp";
// The real Jobs screen from the cleaner app (sample jobs).
import jobsScreen from "../assets/cleaner-app/jobs-screen.jpg";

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
    { icon: Download, title: "Tap Android", text: <>Google Play opens on <b className="text-white">Cleaniq Services Pro</b>. Tap <b className="text-white">Install</b>.</> },
    { icon: Bell, title: "Allow notifications and location", text: <>When the app asks, tap <b className="text-white">Allow</b> so you hear about new jobs and customers can see you're on the way.</> },
    { icon: LogIn, title: "Log in", text: <>Use the email and temporary password from your welcome message, then choose your own password.</> },
  ],
  ios: [
    { icon: Download, title: "Tap App Store", text: <>The App Store opens on <b className="text-white">Cleaniq Service Pro</b>. Tap <b className="text-white">Get</b>.</> },
    { icon: Bell, title: "Allow notifications", text: <>When the app asks, tap <b className="text-white">Allow</b> so you hear about new jobs straight away.</> },
    { icon: LogIn, title: "Log in", text: <>Use the email and temporary password from your welcome message, then choose your own password.</> },
  ],
};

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

// Same look as the /app page and the website footer: glass box, store mark, small caps line.
function StoreButtons({ phone }) {
  const btn = "group flex min-w-[220px] items-center gap-4 rounded-2xl border border-white/15 bg-white/[0.06] px-6 py-3.5 text-white backdrop-blur transition-all hover:-translate-y-0.5 hover:border-white/30 hover:bg-white/[0.12]";
  return (
    <div className="flex flex-col sm:flex-row gap-3">
      {phone !== "android" && (
        <a href={IOS} target="_blank" rel="noopener noreferrer" aria-label="Download Cleaniq Service Pro on the App Store" className={btn}>
          <AppleMark className="h-7 w-7 text-white" />
          <span className="flex flex-col items-start leading-none">
            <span className="text-[10px] font-medium uppercase tracking-wider text-white/60">Download on the</span>
            <span className="mt-1 text-lg font-semibold">App Store</span>
          </span>
        </a>
      )}
      {phone !== "ios" && (
        <a href={WORKER_PLAY} target="_blank" rel="noopener noreferrer" aria-label="Get Cleaniq Services Pro on Google Play" className={btn}>
          <PlayMark className="h-7 w-7" />
          <span className="flex flex-col items-start leading-none">
            <span className="text-[10px] font-medium uppercase tracking-wider text-white/60">Get it on</span>
            <span className="mt-1 text-lg font-semibold">Google Play</span>
          </span>
        </a>
      )}
    </div>
  );
}

// An iPhone-style frame showing the cleaner app's real Jobs screen.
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
            <div className="relative aspect-[9/19.5] overflow-hidden rounded-[2.4rem] bg-[#F5F6FB]">
              <img src={jobsScreen} alt="The Jobs screen in the Cleaniq Services Pro app, showing new jobs nearby with the pay for each" width="640" height="1385" className="absolute inset-x-0 top-11 w-full" />
              <div className="absolute inset-x-0 top-0 h-11 bg-[#F5F6FB]" />
              <div className="absolute left-1/2 top-2.5 h-7 w-24 -translate-x-1/2 rounded-full bg-black" />
              <div className="absolute inset-x-0 top-0 flex justify-between px-7 pt-3 text-[11px] font-semibold text-slate-900"><span>9:41</span><span className="flex items-center gap-1"><span className="h-2.5 w-4 rounded-[3px] border border-slate-900/70" /></span></div>
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/15 via-transparent to-transparent" />
            </div>
          </div>
        </div>
      </motion.div>
      {/* floating cards */}
      <motion.div className="absolute -left-16 md:-left-28 top-16 hidden sm:flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-white shadow-2xl backdrop-blur-xl"
        initial={reduce ? false : { opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.8, delay: 1.3 }}>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-400/20 text-emerald-300"><Bell size={18} /></span>
        <span className="text-left"><span className="block text-[11px] text-white/60">New job near you</span><span className="block text-sm font-bold">See the pay before you accept</span></span>
      </motion.div>
      <motion.div className="absolute -right-10 md:-right-16 -bottom-6 hidden sm:flex items-center gap-3 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-white shadow-2xl backdrop-blur-xl"
        initial={reduce ? false : { opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.8, delay: 1.6 }}>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-sky-400/20 text-sky-300"><BadgePoundSterling size={18} /></span>
        <span className="text-left"><span className="block text-[11px] text-white/60">Your schedule</span><span className="block text-sm font-bold">Every job and its pay</span></span>
      </motion.div>
    </motion.div>
  );
}

export default function CleanerApp() {
  const reduce = useReducedMotion();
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

  return (
    <div className="bg-slate-950">
      <Helmet>
        <title>Cleaniq Services Pro – the app for Cleaniq cleaners</title>
        <meta name="description" content="Download Cleaniq Services Pro, the app Cleaniq cleaners use to get jobs, find the home and manage their day. iPhone and Android." />
        <meta name="robots" content="noindex" />
        <link rel="canonical" href="https://www.cleaniqservices.com/cleaner-app" />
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
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" /> For Cleaniq cleaners
            </motion.p>
            <h1 className="mt-7 text-5xl font-black leading-[1] tracking-tight text-white md:text-6xl xl:text-7xl">
              <span className="block">{words("Your jobs,", 0.15, reduce)}</span>
              <span className="block">{words("all in one app.", 0.4, reduce, "bg-gradient-to-r from-emerald-300 via-teal-200 to-sky-300 bg-clip-text text-transparent")}</span>
            </h1>
            <motion.p className="mx-auto mt-7 max-w-xl text-lg leading-relaxed text-slate-300 md:text-xl lg:mx-0"
              initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 1.0 }}>
              Cleaniq Services Pro shows you new jobs near you, gets you to the door, and keeps everything for the clean in your pocket.
            </motion.p>
            <motion.div className="mt-10 flex justify-center lg:justify-start"
              initial={reduce ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 1.2 }}>
              <StoreButtons phone={phone} />
            </motion.div>
            <motion.p className="mt-5 text-sm text-slate-400" initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.5 }}>
              Free for Cleaniq cleaners · Log in with the details from your welcome message
            </motion.p>
          </div>
          <PhoneMock reduce={reduce} />
        </div>
      </section>

      {/* ── Features ─────────────────────────────────────────── */}
      <section className="relative px-4 py-24 md:py-32">
        <div className="mx-auto max-w-6xl">
          <motion.div className="mx-auto max-w-2xl text-center" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.4 }} variants={reveal}>
            <p className="text-[11px] font-bold uppercase tracking-[0.3em] text-emerald-400">What's in the app</p>
            <h2 className="mt-4 text-4xl font-black tracking-tight text-white md:text-5xl">Everything for the job, <span className="text-slate-400">in one place.</span></h2>
          </motion.div>
          <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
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
          <motion.div className="flex flex-col items-center gap-6 text-center" initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.5 }} variants={reveal}>
            <h2 className="text-4xl font-black tracking-tight text-white md:text-5xl">Up and running in three steps</h2>
            <div className="inline-flex rounded-full border border-white/10 bg-white/5 p-1" role="tablist" aria-label="Your phone">
              {[["android", "Android"], ["ios", "iPhone"]].map(([k, label]) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`cursor-pointer rounded-full px-6 py-2 text-sm font-bold transition-all ${tab === k ? "bg-emerald-400 text-slate-950" : "text-slate-300 hover:text-white"}`}>
                  {label}
                </button>
              ))}
            </div>
          </motion.div>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {STEPS[tab].map(({ title, text }, i) => (
              <motion.div key={`${tab}-${title}`} custom={i} initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.4 }} variants={reveal} className="relative">
                <span className="bg-gradient-to-b from-white/25 to-white/0 bg-clip-text text-8xl font-black leading-none text-transparent">0{i + 1}</span>
                <h3 className="-mt-6 text-2xl font-bold text-white">{title}</h3>
                <p className="mt-2 text-slate-400">{text}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Help ─────────────────────────────────────────────── */}
      <section className="px-4 py-20">
        <motion.div className="mx-auto flex max-w-3xl flex-col gap-5 rounded-3xl border border-white/10 bg-white/[0.04] p-7 sm:flex-row sm:items-center md:p-10"
          initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.3 }} variants={reveal}>
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-emerald-400/15 text-emerald-300"><LifeBuoy size={22} /></span>
          <div className="flex-1">
            <p className="text-lg font-black text-white">Can't log in or install?</p>
            <p className="mt-1 text-sm text-slate-400">Lost your welcome message or temporary password? Email us and we'll sort it.</p>
          </div>
          <a href="mailto:info@cleaniqservices.com" className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-5 py-3 font-bold text-slate-900 hover:bg-emerald-50">
            <Mail size={16} /> info@cleaniqservices.com
          </a>
        </motion.div>
      </section>

      {/* ── Final call ───────────────────────────────────────── */}
      <section className="relative overflow-hidden px-4 pb-28 pt-4">
        <motion.div className="relative mx-auto max-w-5xl overflow-hidden rounded-[2.5rem] bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-700 px-8 py-16 text-center md:px-16 md:py-20"
          initial="hidden" whileInView="show" viewport={{ once: true, amount: 0.4 }} variants={reveal}>
          <div className="absolute -left-20 -top-20 h-72 w-72 rounded-full bg-white/15 blur-3xl" />
          <div className="absolute -bottom-24 -right-10 h-80 w-80 rounded-full bg-sky-300/20 blur-3xl" />
          <h2 className="relative text-4xl font-black tracking-tight text-white md:text-6xl">Your next job is a tap away.</h2>
          <p className="relative mx-auto mt-5 max-w-xl text-lg text-emerald-50/90">Download Cleaniq Services Pro and log in with your welcome details.</p>
          <div className="relative mt-9 flex justify-center"><StoreButtons phone={phone} /></div>
          <p className="relative mt-6 inline-flex items-center gap-2 text-sm text-emerald-50/80"><ShieldCheck size={16} /> Only for Cleaniq cleaners</p>
        </motion.div>
      </section>
    </div>
  );
}
