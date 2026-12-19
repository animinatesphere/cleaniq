// "Join our team" (recruitment) page blocks. The application form always works the same way (it
// sends the CV to /api/recruitment); the editor changes the text, photos, pay rate and lists.
import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { Link } from "react-router-dom";
import { Upload, CheckCircle2, User, Mail, FileText, ShieldCheck, AlertCircle, ArrowRight, MapPin, Heart, Smartphone } from "lucide-react";
import LoadingOverlay from "../component/LoadingOverlay";
import { useRegion } from "../context/RegionContext";
import { SERVICE_PAGES } from "../utils/servicePages";
import { AREAS } from "../utils/areas";
import { imageUrl } from "./blockUtils";
import { PickedIcon } from "./icons";
import { RichText } from "./BlockLink";

const list = (v) => (Array.isArray(v) ? v : []);
const str = (p) => (typeof p === "string" ? p : p?.text || "");
const BG = { white: "bg-white", light: "bg-slate-50/60", grey: "bg-slate-50", green: "bg-primary/[0.04]", mint: "bg-secondary/10" };
const WEEKS_PER_MONTH = 52 / 12;
const MIN_HOURS = 5;
const MAX_HOURS = 40;
const money = (n) => `£${Math.round(n).toLocaleString("en-GB")}`;
const DARK = "#04130E";

// Fade-and-rise as a part scrolls into view (off with Reduce Motion).
const rise = (still, i = 0) => (still ? {} : { initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: "-60px" }, transition: { duration: 0.6, delay: i * 0.08, ease: [0.2, 0.7, 0.2, 1] } });

// A photo that drifts slowly as the page scrolls.
function DriftPhoto({ src, alt, className = "", strength = 8, eager = false }) {
  const ref = useRef(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], still ? ["0%", "0%"] : [`-${strength}%`, `${strength}%`]);
  return (
    <div ref={ref} className={`${/\b(absolute|fixed)\b/.test(className) ? "" : "relative "}overflow-hidden ${className}`}>
      <motion.img src={src} alt={alt} loading={eager ? "eager" : "lazy"} style={{ y }} className="absolute inset-x-0 -top-[10%] h-[120%] w-full object-cover" />
    </div>
  );
}

// Soft lit background for the dark bands: colour glows, a dot grid that fades out, and a faint
// vignette, so dark sections feel deep rather than flat.
function Ambient({ glow = "rgba(16,185,129,0.22)", glow2 = "rgba(45,212,191,0.12)", grid = true }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 transition-[background] duration-1000" style={{ background: `radial-gradient(60% 55% at 78% 30%, ${glow}, transparent 70%), radial-gradient(45% 50% at 8% 85%, ${glow2}, transparent 70%)` }} />
      {grid && (
        <div className="absolute inset-0 opacity-[0.22]"
          style={{ backgroundImage: "radial-gradient(rgba(255,255,255,0.55) 1px, transparent 1px)", backgroundSize: "28px 28px", maskImage: "radial-gradient(ellipse 70% 60% at 50% 40%, #000 20%, transparent 75%)", WebkitMaskImage: "radial-gradient(ellipse 70% 60% at 50% 40%, #000 20%, transparent 75%)" }} />
      )}
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/15 to-transparent" />
      <div className="absolute inset-0" style={{ background: "radial-gradient(120% 90% at 50% 50%, transparent 55%, rgba(0,0,0,0.45))" }} />
    </div>
  );
}

const SCREEN_RATIO = "600 / 1278";

// A realistic phone around a real app screenshot: metal edge, side buttons, thin black bezel,
// glass glare and a soft shadow on the "floor". Pass several screens to cross-fade between them.
function Device({ screens, active = 0, className = "", tilt = false }) {
  const ref = useRef(null);
  const still = useReducedMotion();
  const [rot, setRot] = useState({ x: 0, y: 0 });
  const onMove = (e) => {
    if (!tilt || still || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    setRot({ x: -py * 8, y: px * 10 });
  };
  const btn = "absolute w-[3px] rounded-full bg-gradient-to-b from-zinc-500 via-zinc-300 to-zinc-600";
  return (
    <div className={`relative [perspective:1600px] ${className}`} onMouseMove={onMove} onMouseLeave={() => setRot({ x: 0, y: 0 })}>
      {/* floor shadow */}
      <div aria-hidden="true" className="absolute left-[12%] right-[12%] -bottom-8 h-10 rounded-[50%] bg-black/70 blur-2xl" />
      <div ref={ref} className="relative transition-transform duration-300 ease-out [transform-style:preserve-3d]" style={{ transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)` }}>
        {/* side buttons */}
        <span aria-hidden="true" className={`${btn} -left-[2px] top-[17%] h-[4%]`} />
        <span aria-hidden="true" className={`${btn} -left-[2px] top-[25%] h-[8%]`} />
        <span aria-hidden="true" className={`${btn} -left-[2px] top-[35%] h-[8%]`} />
        <span aria-hidden="true" className={`${btn} -right-[2px] top-[27%] h-[12%]`} />
        {/* metal edge */}
        <div className="rounded-[3.1rem] p-[3px] bg-[linear-gradient(145deg,#d4d4d8_0%,#52525b_18%,#a1a1aa_40%,#3f3f46_62%,#d4d4d8_82%,#71717a_100%)] shadow-[0_50px_100px_-25px_rgba(0,0,0,0.85),0_30px_60px_-30px_rgba(16,185,129,0.35)]">
          {/* black bezel */}
          <div className="rounded-[2.95rem] bg-[#0b0b0c] p-[10px] ring-1 ring-inset ring-white/10">
            <div className="relative overflow-hidden rounded-[2.35rem] bg-[#111]" style={{ aspectRatio: SCREEN_RATIO }}>
              {screens.map((sc, i) => (
                <img key={i} src={sc.src} alt={active === i ? sc.alt : ""} aria-hidden={active === i ? undefined : "true"} loading="lazy" decoding="async" width="600" height="1278"
                  className={`absolute inset-0 h-full w-full object-cover object-top transition-[opacity,transform] duration-700 ease-out ${active === i ? "opacity-100 scale-100" : "opacity-0 scale-[1.04]"}`} />
              ))}
              {/* glass glare */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,rgba(255,255,255,0.16)_0%,rgba(255,255,255,0.04)_28%,transparent_42%)]" />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-[2.35rem] ring-1 ring-inset ring-black/20" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function EarningsCalculator({ rate, applyLabel, note }) {
  const [hours, setHours] = useState(25);
  const weekly = hours * rate;
  const monthly = weekly * WEEKS_PER_MONTH;
  const fill = ((hours - MIN_HOURS) / (MAX_HOURS - MIN_HOURS)) * 100;
  return (
    <div className="bg-white rounded-[32px] p-6 md:p-8 shadow-2xl shadow-primary/10 border border-slate-100">
      <div className="flex items-baseline justify-between mb-4">
        <label htmlFor="hours" className="text-sm font-black text-primary-dark">Your availability</label>
        <p className="text-sm font-bold text-primary-dark"><span className="text-2xl font-black text-primary">{hours}</span> hrs per week</p>
      </div>
      <input
        id="hours"
        type="range"
        min={MIN_HOURS}
        max={MAX_HOURS}
        step={1}
        value={hours}
        onChange={(e) => setHours(Number(e.target.value))}
        className="w-full h-3 rounded-full appearance-none cursor-pointer accent-primary"
        style={{ background: `linear-gradient(to right, var(--color-primary, #0A5C43) ${fill}%, #e2e8f0 ${fill}%)` }}
        aria-valuetext={`${hours} hours per week`}
      />
      <div className="flex justify-between text-[10px] font-bold text-slate-400 mt-1.5"><span>{MIN_HOURS} hrs</span><span>{MAX_HOURS} hrs</span></div>
      <div className="mt-6 grid grid-cols-3 gap-2 p-4 rounded-2xl border-2 border-primary/15 bg-primary/[0.03]" aria-live="polite">
        <div>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Pay</p>
          <p className="text-xl md:text-2xl font-black text-primary-dark">£{rate}<span className="text-xs font-bold text-slate-400">/hr</span></p>
        </div>
        <div>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Per week</p>
          <p className="text-xl md:text-2xl font-black text-primary-dark">{money(weekly)}</p>
        </div>
        <div>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Per month</p>
          <p className="text-xl md:text-2xl font-black text-primary">{money(monthly)}</p>
        </div>
      </div>
      <a href="#apply" className="mt-6 btn-primary w-full py-4 text-base flex items-center justify-center gap-2 shadow-xl shadow-primary/20">
        {applyLabel || "Apply now"} <ArrowRight size={18} />
      </a>
      <p className="text-[11px] text-slate-400 mt-3 leading-relaxed">{String(note || "").replaceAll("{rate}", `£${rate}`)}</p>
    </div>
  );
}

/* ── Top of the page: photos + earnings calculator ───────────────── */
export function JobsHeroBlock({ badge, heading, text, image1, alt1, hourlyRate, applyLabel, calculatorNote }) {
  const { region } = useRegion();
  const isUK = region.id === "UK";
  const rate = Number(hourlyRate) || 15;
  return (
    <section className="relative isolate overflow-hidden text-white" style={{ backgroundColor: DARK }}>
      <DriftPhoto src={imageUrl(image1)} alt={alt1 || ""} eager strength={6} className="absolute inset-0 -z-10" />
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#04130E] via-[#04130E]/85 to-[#04130E]/30" />
      <div className="absolute inset-x-0 bottom-0 h-40 -z-10 bg-gradient-to-t from-[#04130E] to-transparent" />
      <div className="max-w-7xl mx-auto px-6 pt-36 md:pt-44 pb-20 md:pb-28 grid lg:grid-cols-[1fr_440px] gap-12 lg:gap-16 items-center min-h-[92vh]">
        <div>
          <p className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 border border-white/20 backdrop-blur text-emerald-300 text-[11px] font-black uppercase tracking-[0.3em] mb-6">
            {isUK ? badge : "Now hiring"}
          </p>
          <h1 className="text-5xl md:text-7xl font-black tracking-tighter leading-[0.98] mb-6">{isUK ? heading : "Join our cleaning team."}</h1>
          <p className="text-lg md:text-xl text-slate-200 max-w-xl font-medium leading-relaxed mb-9">
            {isUK ? <RichText text={text} /> : "Join Nigeria's premier cleaning network. High pay, flexible hours, and professional growth."}
          </p>
          <div className="flex flex-wrap gap-3">
            <a href="#apply" className="inline-flex items-center gap-2 rounded-full bg-emerald-500 hover:bg-emerald-400 px-7 py-4 text-base font-black text-white shadow-xl shadow-emerald-500/30 transition-colors">{applyLabel || "Apply now"} <ArrowRight size={18} /></a>
            {isUK && <a href="#app" className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/5 hover:bg-white/15 px-7 py-4 text-base font-black text-white backdrop-blur transition-colors"><Smartphone size={18} /> See the cleaner app</a>}
          </div>
          {isUK && (
            <div className="mt-10 flex flex-wrap gap-x-8 gap-y-4">
              {[[`£${rate}`, "an hour"], ["Your", "hours"], ["One", "app"]].map(([big, small]) => (
                <div key={small}><p className="text-3xl font-black text-white">{big}</p><p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-300/90">{small}</p></div>
              ))}
            </div>
          )}
        </div>
        <div>
          {isUK ? (
            <EarningsCalculator rate={rate} applyLabel={applyLabel} note={calculatorNote} />
          ) : (
            <a href="#apply" className="btn-primary w-full py-5 text-lg flex items-center justify-center gap-2">{applyLabel || "Apply now"} <ArrowRight size={18} /></a>
          )}
        </div>
      </div>
    </section>
  );
}

/* ── Cards with an icon (e.g. "Why clean with Cleaniq?") ─────────── */
export function BenefitCardsBlock({ heading, cards, background }) {
  const items = list(cards);
  const still = useReducedMotion();
  return (
    <section className={`py-24 md:py-32 px-6 ${BG[background] || "bg-white"}`}>
      <div className="max-w-7xl mx-auto">
        {heading && <motion.h2 {...rise(still)} className="text-4xl md:text-6xl font-black text-primary-dark text-center tracking-tighter mb-16">{heading}</motion.h2>}
        <div className={`grid gap-6 ${items.length === 4 ? "md:grid-cols-2 lg:grid-cols-4" : items.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
          {items.map((b, i) => (
            <motion.div key={i} {...rise(still, i)} className="group relative p-8 md:p-10 rounded-[32px] bg-white border border-slate-200/80 shadow-[0_20px_50px_-30px_rgba(4,19,14,0.35)] hover:-translate-y-1 transition-transform overflow-hidden">
              <span aria-hidden="true" className="absolute -right-3 -top-6 text-[120px] font-black leading-none text-slate-100 select-none">{i + 1}</span>
              <div className="relative w-14 h-14 rounded-2xl bg-emerald-500 text-white flex items-center justify-center mb-7 shadow-lg shadow-emerald-500/30"><PickedIcon name={b.icon} size={24} /></div>
              <h3 className="relative text-2xl font-black text-primary-dark mb-3 tracking-tight">{b.title}</h3>
              <p className="relative text-slate-600 font-medium leading-relaxed"><RichText text={b.text} /></p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── The cleaner app, screen by screen (real screenshots) ────────── */
// eslint-disable-next-line react-refresh/only-export-components
export const APP_TOUR_DEFAULT_STEPS = [
  { title: "Cleaning jobs in your area", text: "New offers near you, with the pay, date and distance.", image: "cleaner-app/screens/jobs.webp", alt: "Jobs screen in the Cleaniq cleaner app" },
  { title: "Know the pay before you accept", text: "Pay, hours and what's included, all up front.", image: "cleaner-app/screens/pay.webp", alt: "Job details with the pay in the Cleaniq cleaner app" },
  { title: "Work the hours that suit you", text: "Pick your days and times. You only get offers that fit.", image: "cleaner-app/screens/hours.webp", alt: "Choosing working hours in the Cleaniq cleaner app" },
  { title: "Your whole month in one place", text: "Jobs, hours and estimated pay at a glance.", image: "cleaner-app/screens/schedule.webp", alt: "Monthly schedule in the Cleaniq cleaner app" },
  { title: "Every step of the job, simple", text: "On my way, arrived, photos, checklist and done.", image: "cleaner-app/screens/on-the-day.webp", alt: "Job in progress in the Cleaniq cleaner app" },
  { title: "Track every pound you earn", text: "See what you're owed and your next payout.", image: "cleaner-app/screens/earnings.webp", alt: "Earnings screen in the Cleaniq cleaner app" },
];

// Glow colour behind the phone for each step.
const TOUR_GLOWS = [
  ["rgba(16,185,129,0.30)", "rgba(45,212,191,0.14)"],
  ["rgba(52,211,153,0.28)", "rgba(132,204,22,0.12)"],
  ["rgba(20,184,166,0.30)", "rgba(56,189,248,0.12)"],
  ["rgba(16,185,129,0.26)", "rgba(250,204,21,0.10)"],
  ["rgba(34,197,94,0.30)", "rgba(45,212,191,0.14)"],
  ["rgba(5,150,105,0.32)", "rgba(163,230,53,0.12)"],
];

function TourStep({ step, i, active, onSeen }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) onSeen(i); }, { rootMargin: "-45% 0px -45% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [i, onSeen]);
  return (
    <div ref={ref} className="relative lg:min-h-[72vh] flex flex-col justify-center py-10 lg:py-0 lg:pl-12">
      {/* rail dot (desktop) */}
      <span aria-hidden="true" className={`hidden lg:block absolute left-0 top-1/2 -translate-y-1/2 -translate-x-[5px] h-3 w-3 rounded-full ring-4 transition-all duration-500 ${active ? "bg-emerald-300 ring-emerald-400/25 scale-125" : "bg-white/20 ring-transparent"}`} />
      <div className={`transition-all duration-500 ${active ? "lg:translate-x-0 opacity-100" : "lg:-translate-x-1 lg:opacity-40"}`}>
        <p className="inline-flex items-center gap-3 text-xs font-black uppercase tracking-[0.3em] text-emerald-300">
          <span className="grid h-8 w-8 place-items-center rounded-full border border-emerald-300/40 bg-emerald-400/10 tracking-normal text-[13px]">{String(i + 1).padStart(2, "0")}</span>
          Screen {i + 1}
        </p>
        <h3 className="mt-5 text-3xl md:text-5xl font-black tracking-tighter leading-[1.05] text-white">{step.title}</h3>
        <p className="mt-4 max-w-md text-lg font-medium leading-relaxed text-slate-300">{step.text}</p>
      </div>
      {/* On phones each step shows its own screen */}
      <div className="lg:hidden relative mt-10 mx-auto w-[250px]">
        <div aria-hidden="true" className="absolute -inset-10 rounded-full bg-emerald-400/20 blur-3xl" />
        <Device screens={[{ src: imageUrl(step.image), alt: step.alt || step.title }]} />
      </div>
    </div>
  );
}

export function AppTourBlock({ label, heading, text, steps }) {
  const items = list(steps).length ? list(steps) : APP_TOUR_DEFAULT_STEPS;
  const [active, setActive] = useState(0);
  const still = useReducedMotion();
  const [g1, g2] = TOUR_GLOWS[active % TOUR_GLOWS.length];
  const screens = items.map((st) => ({ src: imageUrl(st.image), alt: st.alt || st.title }));
  return (
    <section id="app" className="relative px-6 py-24 md:py-36 text-white scroll-mt-24 overflow-clip" style={{ backgroundColor: DARK }}>
      <Ambient glow={g1} glow2={g2} />
      <div className="relative max-w-7xl mx-auto">
        <motion.div {...rise(still)} className="max-w-3xl">
          {label && (
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-[0.25em] text-emerald-300 backdrop-blur mb-6">
              <Smartphone className="w-4 h-4" aria-hidden="true" /> {label}
            </p>
          )}
          {heading && <h2 className="text-4xl md:text-7xl font-black tracking-tighter leading-[0.98] bg-gradient-to-br from-white via-white to-emerald-200 bg-clip-text text-transparent">{heading}</h2>}
          {text && <p className="mt-6 text-lg md:text-xl text-slate-300 font-medium leading-relaxed max-w-2xl"><RichText text={text} /></p>}
        </motion.div>
        <div className="mt-10 lg:mt-4 grid lg:grid-cols-[1fr_460px] gap-10 lg:gap-16">
          <div className="relative">
            {/* rail */}
            <div aria-hidden="true" className="hidden lg:block absolute left-0 top-[36vh] bottom-[36vh] w-px bg-white/10">
              <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-emerald-300 to-emerald-500 transition-[height] duration-700" style={{ height: `${(active / Math.max(1, items.length - 1)) * 100}%` }} />
            </div>
            {items.map((st, i) => <TourStep key={i} step={st} i={i} active={active === i} onSeen={setActive} />)}
          </div>
          <div className="hidden lg:block">
            <div className="sticky top-[10vh] h-[80vh] flex flex-col items-center justify-center">
              <div className="relative w-[320px]">
                {/* rings behind the phone */}
                <div aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[620px] w-[620px] rounded-full border border-white/[0.06]" />
                <div aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[480px] w-[480px] rounded-full border border-white/[0.08]" />
                <div aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[360px] w-[360px] rounded-full transition-[background] duration-1000 blur-3xl" style={{ background: g1 }} />
                <motion.div animate={still ? undefined : { y: [0, -10, 0] }} transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}>
                  <Device screens={screens} active={active} tilt />
                </motion.div>
              </div>
              <div className="mt-12 flex items-center gap-4" aria-hidden="true">
                <span className="text-xs font-black tracking-[0.25em] text-white/50">{String(active + 1).padStart(2, "0")} / {String(items.length).padStart(2, "0")}</span>
                <div className="flex gap-1.5">
                  {items.map((_, i) => <span key={i} className={`h-1.5 rounded-full transition-all duration-500 ${active === i ? "w-8 bg-emerald-300" : "w-1.5 bg-white/25"}`} />)}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Numbered steps in a row ─────────────────────────────────────── */
export function NumberedStepsBlock({ heading, steps, background }) {
  const items = list(steps);
  const ref = useRef(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 75%", "end 55%"] });
  const fill = useTransform(scrollYProgress, [0, 1], still ? ["100%", "100%"] : ["0%", "100%"]);
  return (
    <section className={`py-24 md:py-32 px-6 ${BG[background] || "bg-slate-50"}`}>
      <div className="max-w-4xl mx-auto">
        {heading && <motion.h2 {...rise(still)} className="text-4xl md:text-6xl font-black text-primary-dark text-center tracking-tighter mb-16">{heading}</motion.h2>}
        <ol ref={ref} className="relative">
          <span aria-hidden="true" className="absolute left-[23px] top-2 bottom-2 w-1 rounded-full bg-slate-200" />
          <motion.span aria-hidden="true" style={{ height: fill }} className="absolute left-[23px] top-2 w-1 rounded-full bg-emerald-500 origin-top" />
          {items.map((s, i) => (
            <motion.li key={i} {...rise(still, 0)} className="relative pl-20 pb-10 last:pb-0">
              <span className="absolute left-0 top-0 w-12 h-12 rounded-full bg-white border-4 border-emerald-500 text-primary-dark font-black flex items-center justify-center shadow-sm">{i + 1}</span>
              <div className="p-6 md:p-7 rounded-3xl bg-white border border-slate-200/80 shadow-sm">
                <h3 className="text-xl md:text-2xl font-black text-primary-dark mb-2 tracking-tight">{s.title}</h3>
                <p className="text-slate-600 font-medium leading-relaxed"><RichText text={s.text} /></p>
              </div>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ── Photo grid with labels ──────────────────────────────────────── */
export function PhotoGridBlock({ heading, text, photos, background, design }) {
  const still = useReducedMotion();
  if (design === "cinematic") {
    const ph = list(photos);
    return (
      <section className="relative overflow-hidden py-24 md:py-32 px-6 text-white" style={{ backgroundColor: DARK }}>
        <Ambient glow="rgba(16,185,129,0.18)" glow2="rgba(45,212,191,0.10)" />
        <div className="relative max-w-7xl mx-auto">
          <motion.div {...rise(still)} className="max-w-3xl mb-12">
            {heading && <h2 className="text-4xl md:text-6xl font-black tracking-tighter mb-5">{heading}</h2>}
            {text && <p className="text-lg md:text-xl text-slate-300 font-medium leading-relaxed"><RichText text={text} /></p>}
          </motion.div>
          <div className="grid md:grid-cols-3 md:grid-rows-2 gap-4 md:gap-5 md:h-[620px]">
            {ph.map((p, i) => (
              <motion.figure key={i} {...rise(still, i)} className={`relative rounded-[28px] overflow-hidden ${i === 0 ? "md:col-span-2 md:row-span-2 aspect-[4/3] md:aspect-auto" : "aspect-[4/3] md:aspect-auto"}`}>
                <DriftPhoto src={imageUrl(p.image)} alt={p.alt || p.label || ""} className="absolute inset-0" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                {p.label && <figcaption className="absolute left-5 bottom-5 text-2xl md:text-3xl font-black tracking-tight">{p.label}</figcaption>}
              </motion.figure>
            ))}
          </div>
        </div>
      </section>
    );
  }
  return (
    <section className={`py-20 md:py-28 px-6 ${BG[background] || "bg-white"}`}>
      <div className="max-w-7xl mx-auto">
        <div className="text-center max-w-3xl mx-auto mb-12">
          {heading && <h2 className="text-3xl md:text-5xl font-black text-primary-dark tracking-tighter mb-5">{heading}</h2>}
          {text && <p className="text-lg text-slate-500 font-medium leading-relaxed"><RichText text={text} /></p>}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5">
          {list(photos).map((ph, i) => (
            <figure key={i} className="relative rounded-[28px] overflow-hidden aspect-[4/3] group">
              <img src={imageUrl(ph.image)} alt={ph.alt || ph.label || ""} loading="lazy" decoding="async" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" />
              {ph.label && (
                <figcaption className="absolute left-3 bottom-3 md:left-4 md:bottom-4 px-3 py-1.5 rounded-full bg-white/90 backdrop-blur text-xs md:text-sm font-black text-primary-dark">{ph.label}</figcaption>
              )}
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── Big photo beside a heading, text and small icon cards ───────── */
export function ImageCardsBlock({ image, imageAlt, imageSide, heading, text, cards, background }) {
  const right = imageSide === "right";
  return (
    <section className={`py-24 md:py-32 px-6 ${BG[background] || "bg-white"}`}>
      <div className="max-w-7xl mx-auto grid lg:grid-cols-2 gap-12 lg:gap-16 items-center">
        <img src={imageUrl(image)} alt={imageAlt || ""} loading="lazy" decoding="async" className={`w-full aspect-[4/3] object-cover rounded-[40px] shadow-xl ${right ? "lg:order-2" : ""}`} />
        <div>
          {heading && <h2 className="text-3xl md:text-5xl font-black text-primary-dark tracking-tighter mb-5">{heading}</h2>}
          {text && <p className="text-lg text-slate-600 font-medium leading-relaxed mb-8"><RichText text={text} /></p>}
          <div className="grid sm:grid-cols-2 gap-4">
            {list(cards).map((x, i) => (
              <div key={i} className="p-5 rounded-3xl bg-white border border-slate-100 shadow-sm">
                <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-4"><PickedIcon name={x.icon} size={22} /></div>
                <h3 className="font-black text-primary-dark mb-1">{x.title}</h3>
                <p className="text-sm text-slate-500 font-medium leading-relaxed">{x.text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Jobs across Greater Manchester: the work, what we look for, areas ─ */
export function JobsInfoBlock({ heading, paragraphs, workTitle, showServices, lookingTitle, lookingFor, areasTitle, areasText, areaPrefix }) {
  return (
    <section className="py-24 md:py-32 px-6 bg-slate-50">
      <div className="max-w-7xl mx-auto">
        <div className="max-w-3xl mb-12">
          {heading && <h2 className="text-3xl md:text-5xl font-black text-primary-dark tracking-tighter mb-6">{heading}</h2>}
          {list(paragraphs).map((p, i, all) => (
            <p key={i} className={`text-lg text-slate-600 font-medium leading-relaxed ${i < all.length - 1 ? "mb-4" : ""}`}><RichText text={str(p)} /></p>
          ))}
        </div>
        {showServices !== "no" && (
          <>
            {workTitle && <h3 className="text-xl font-black text-primary-dark mb-6">{workTitle}</h3>}
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mb-16">
              {SERVICE_PAGES.map((p) => (
                <div key={p.slug} className="rounded-3xl overflow-hidden bg-white border border-slate-200/80 shadow-sm">
                  <div className="aspect-[16/9] overflow-hidden"><img src={p.image(600)} alt={p.imageAlt} loading="lazy" decoding="async" className="w-full h-full object-cover" /></div>
                  <div className="p-5">
                    <h4 className="text-lg font-black text-primary-dark mb-1">{p.name}</h4>
                    <p className="text-sm text-slate-500 font-medium leading-relaxed">{p.blurb}</p>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="grid lg:grid-cols-2 gap-10">
          <div className="p-8 md:p-10 rounded-[32px] bg-primary text-white">
            <h3 className="text-2xl font-black tracking-tight mb-6 flex items-center gap-3"><Heart size={24} className="text-secondary" /> {lookingTitle}</h3>
            <ul className="space-y-4">
              {list(lookingFor).map((item, i) => (
                <li key={i} className="flex gap-3 font-medium text-white/90"><CheckCircle2 size={20} className="text-secondary shrink-0 mt-0.5" />{str(item)}</li>
              ))}
            </ul>
          </div>
          <div className="p-8 md:p-10 rounded-[32px] bg-white border border-slate-200/80 shadow-sm">
            <h3 className="text-2xl font-black text-primary-dark tracking-tight mb-3">{areasTitle}</h3>
            {areasText && <p className="text-slate-500 font-medium mb-6">{areasText}</p>}
            <div className="flex flex-wrap gap-2">
              {AREAS.map((a) => (
                <span key={a.slug} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-50 border border-slate-100 text-sm font-bold text-primary-dark">
                  <MapPin size={13} className="text-primary" /> {areaPrefix ?? "Cleaning jobs in"} {a.name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Application form ─────────────────────────────────────────────── */
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TRAVEL = ["Car", "Public transport", "Walk / cycle"];
const HEARD = ["Google", "Facebook", "Instagram", "TikTok", "Indeed", "A friend", "Other"];
const EMPTY_FORM = {
  fullName: "", email: "", phone: "", dateOfBirth: "", address: "", postcode: "",
  currentlyWorking: "", currentJob: "", experience: "", selfEmployed: "", longTerm: "", hoursPerWeek: "", areas: "",
  drives: "", drivingLicence: "", travel: [], canIron: "", okWithPets: "", languages: "", canProvideReferences: "",
  availability: Object.fromEntries(DAYS.map((d) => [d, { from: "", to: "" }])),
  jobHistory: "", britishOrIrish: "", rightToWorkUK: "", rightToWorkCode: "", nationalInsurance: "", utr: "",
  heardAboutUs: "", additionalNotes: "", consent: false,
};
const FILES = [{ key: "cv", label: "CV", required: true, accept: ".pdf,.doc,.docx" }];

const input = "w-full min-h-[52px] px-4 py-3 rounded-xl bg-slate-50 text-slate-900 placeholder:text-slate-400 border border-slate-200 hover:border-slate-300 focus:bg-white focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/15 outline-none transition font-semibold";
const label = "text-sm font-bold text-slate-700 flex items-center gap-1.5";
const Field = ({ text, icon: Icon, children, wide, required }) => (
  <div className={`space-y-2 ${wide ? "sm:col-span-2" : ""}`}>
    <label className={label}>{Icon && <Icon size={14} className="text-emerald-600" aria-hidden="true" />} {text}{required && <span className="text-rose-500">*</span>}</label>
    {children}
  </div>
);
// One numbered part of the form.
const FormPart = ({ id, n, icon: Icon, title, sub, children }) => (
  <fieldset id={id} className="scroll-mt-32 pt-10 first:pt-0 border-t first:border-t-0 border-slate-100">
    <legend className="sr-only">{title}</legend>
    <div className="flex items-start gap-4 mb-6">
      <div className="relative shrink-0">
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-600/25"><Icon size={22} aria-hidden="true" /></div>
        <span className="absolute -top-2 -right-2 grid h-6 w-6 place-items-center rounded-full bg-white text-[11px] font-black text-emerald-700 ring-2 ring-emerald-100">{n}</span>
      </div>
      <div>
        <h4 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight">{title}</h4>
        {sub && <p className="mt-1 text-sm text-slate-500 font-medium leading-relaxed">{sub}</p>}
      </div>
    </div>
    {children}
  </fieldset>
);

export function ApplyFormBlock({ heading, text, formTitle, note, buttonLabel, successTitle, successText, successButton }) {
  const { region } = useRegion();
  const isUK = region.id === "UK";
  const sectionRef = useRef(null);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notification, setNotification] = useState(null);
  const [f, setF] = useState(EMPTY_FORM);
  const [files, setFiles] = useState({});
  const set = (k) => (e) => setF((o) => ({ ...o, [k]: e.target.value }));
  const setDay = (day, k) => (e) => setF((o) => ({ ...o, availability: { ...o.availability, [day]: { ...o.availability[day], [k]: e.target.value } } }));
  const toggleTravel = (t) => setF((o) => ({ ...o, travel: o.travel.includes(t) ? o.travel.filter((x) => x !== t) : [...o.travel, t] }));

  const showNotification = (message, type = "error") => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!f.fullName.trim()) return showNotification("Please enter your full name.");
    if (!f.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return showNotification("Please enter a valid email address.");
    if (!f.phone.trim()) return showNotification("Please enter your phone number.");
    if (!f.postcode.trim()) return showNotification("Please enter your postcode.");
    if (isUK && !f.britishOrIrish) return showNotification("Please tell us if you're a British or Irish citizen.");
    if (isUK && f.britishOrIrish === "No" && !f.rightToWorkUK) return showNotification("Please tell us if you have the right to work in the UK.");
    if (!files.cv) return showNotification("Please upload your CV.");
    const big = Object.values(files).find((x) => x && x.size > 10 * 1024 * 1024);
    if (big) return showNotification(`${big.name} is too big. Each file must be under 10MB.`);
    if (!f.consent) return showNotification("Please accept the privacy policy to send your application.");

    setIsSubmitting(true);
    const data = new FormData();
    for (const [k, v] of Object.entries(files)) if (v) data.append(k, v);
    const { availability, ...rest } = f;
    const payload = {
      ...rest,
      availability: DAYS.map((day) => ({ day, from: availability[day].from.trim(), to: availability[day].to.trim() })).filter((a) => a.from || a.to),
      region: region.id,
      source: "Website",
    };
    // British and Irish citizens don't need a right to work share code.
    if (isUK && f.britishOrIrish === "Yes") { delete payload.rightToWorkUK; delete payload.rightToWorkCode; }
    if (!isUK) { delete payload.britishOrIrish; delete payload.rightToWorkUK; delete payload.rightToWorkCode; delete payload.nationalInsurance; delete payload.utr; }
    data.append("data", JSON.stringify(payload));
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL}/recruitment`, { method: "POST", body: data });
      if (response.ok) {
        setSubmitted(true);
        setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
      } else {
        const body = await response.json().catch(() => ({}));
        showNotification(body.message || "Application failed. Please try again.");
      }
    } catch (error) {
      console.error("Error submitting application:", error);
      showNotification("Network error. Please check your connection.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const choose = (k, options) => (
    <select className={`${input} cursor-pointer`} value={f[k]} onChange={set(k)}>
      <option value="">Please choose…</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );
  const yesNo = (k) => (
    <div role="radiogroup" className="grid grid-cols-2 gap-2">
      {["Yes", "No"].map((o) => (
        <button type="button" role="radio" aria-checked={f[k] === o} key={o} onClick={() => setF((x) => ({ ...x, [k]: x[k] === o ? "" : o }))}
          className={`min-h-[52px] rounded-xl border text-sm font-bold transition cursor-pointer ${f[k] === o ? "bg-emerald-600 border-emerald-600 text-white shadow-md shadow-emerald-600/25" : "bg-slate-50 border-slate-200 text-slate-600 hover:border-emerald-400"}`}>{o}</button>
      ))}
    </div>
  );
  const required = [f.fullName.trim(), /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()), f.phone.trim(), f.postcode.trim(), ...(isUK ? [f.britishOrIrish] : []), files.cv, f.consent];
  const done = required.filter(Boolean).length;
  const parts = [
    ["apply-contact", "Contact details"], ["apply-work", "Work information"], ["apply-times", "When you can work"], ["apply-history", "Your history"],
    ...(isUK ? [["apply-rtw", "Right to work & tax"]] : []), ["apply-cv", "Your CV"], ["apply-more", "Anything else"],
  ];
  const nextSteps = [
    ["Send this form", "It only takes a couple of minutes."],
    ["We email you a link", "To send your ID and other documents."],
    ["Start in the app", "Once you're approved, your jobs come through the Cleaniq Services cleaner app."],
  ];

  return (
    <section ref={sectionRef} id="apply" className="relative py-24 md:py-32 px-6 scroll-mt-28 overflow-hidden" style={{ backgroundColor: DARK }}>
      <Ambient glow="rgba(16,185,129,0.20)" glow2="rgba(52,211,153,0.14)" />
      {isSubmitting && <LoadingOverlay message="Sending your application..." />}
      {submitted ? (
        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="relative max-w-md mx-auto w-full p-6 md:p-12 text-center rounded-4xl md:rounded-[48px] bg-slate-50 border border-slate-100 shadow-xl">
          <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", damping: 12 }} className="w-20 h-20 bg-primary text-white rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-lg shadow-primary/20 rotate-3">
            <CheckCircle2 size={40} />
          </motion.div>
          <h2 className="text-3xl md:text-4xl font-black text-primary-dark mb-4 tracking-tighter">{successTitle}</h2>
          <p className="text-slate-500 mb-10 leading-relaxed font-medium">{successText}</p>
          <Link to="/" className="btn-primary w-full py-5 text-lg shadow-xl shadow-primary/20">{successButton || "Return to Home"}</Link>
        </motion.div>
      ) : (
        <div className="relative max-w-7xl mx-auto grid lg:grid-cols-[380px_1fr] gap-10 lg:gap-14 items-start">
          {/* Side panel */}
          <aside className="lg:sticky lg:top-24 text-white">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-[0.25em] text-emerald-300 backdrop-blur mb-6">
              <FileText className="w-4 h-4" aria-hidden="true" /> Apply
            </p>
            {heading && <h2 className="text-4xl md:text-5xl font-black tracking-tighter leading-[0.98] bg-gradient-to-br from-white via-white to-emerald-200 bg-clip-text text-transparent">{heading}</h2>}
            {text && <p className="mt-4 text-lg text-slate-300 font-medium leading-relaxed">{text}</p>}

            <div className="mt-7 rounded-3xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur">
              <div className="flex items-center justify-between text-sm font-bold">
                <span className="text-white">Required answers</span>
                <span className="text-emerald-300">{done} of {required.length}</span>
              </div>
              <div className="mt-3 h-2 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={done} aria-label="Required answers done">
                <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-300 transition-[width] duration-500" style={{ width: `${(done / required.length) * 100}%` }} />
              </div>
              <nav aria-label="Parts of the form" className="hidden lg:block mt-4">
                {parts.map(([id, t], i) => (
                  <a key={id} href={`#${id}`} className="flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm font-semibold text-slate-300 hover:bg-white/5 hover:text-white transition">
                    <span className="grid h-6 w-6 place-items-center rounded-full border border-white/15 text-[11px] font-black text-emerald-300">{i + 1}</span>{t}
                  </a>
                ))}
              </nav>
            </div>

            <div className="mt-5 rounded-3xl border border-white/10 bg-white/[0.04] p-5 backdrop-blur">
              <p className="text-xs font-black uppercase tracking-[0.25em] text-emerald-300">What happens next</p>
              <ol className="mt-4 space-y-4">
                {nextSteps.map(([t, d], i) => (
                  <li key={t} className="relative flex gap-4">
                    {i < nextSteps.length - 1 && <span aria-hidden="true" className="absolute left-[15px] top-9 bottom-[-14px] w-px bg-white/15" />}
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-sm font-black text-emerald-300 ring-1 ring-emerald-300/30">{i + 1}</span>
                    <div><p className="font-bold text-white">{t}</p><p className="text-sm text-slate-400 font-medium leading-relaxed">{d}</p></div>
                  </li>
                ))}
              </ol>
            </div>
          </aside>

          {/* The form */}
          <div className="relative rounded-[32px] md:rounded-[40px] bg-white p-6 md:p-12 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.7)] ring-1 ring-white/10 overflow-hidden">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-emerald-400 via-emerald-500 to-teal-500" />
            <form onSubmit={handleSubmit} noValidate className="relative space-y-10">
              <div className="flex flex-wrap items-end justify-between gap-3 pb-8 border-b border-slate-100">
                <div>
                  <h3 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">{formTitle}</h3>
                  <p className="mt-1 text-sm text-slate-500 font-medium">Fields marked <span className="text-rose-500 font-bold">*</span> are required.</p>
                </div>
                <span className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700"><ShieldCheck size={14} aria-hidden="true" /> Your details are kept private</span>
              </div>

              <FormPart id="apply-contact" n={1} icon={User} title="Contact details" sub="So we can get back to you.">
                <div className="grid sm:grid-cols-2 gap-5">
                  <Field text="Full name" required><input type="text" autoComplete="name" placeholder="John Doe" className={input} value={f.fullName} onChange={set("fullName")} /></Field>
                  <Field text="Email address" required><input type="email" autoComplete="email" placeholder="john@example.com" className={input} value={f.email} onChange={set("email")} /></Field>
                  <Field text="Phone number" required><input type="tel" autoComplete="tel" placeholder={isUK ? "+44 7..." : "+234 8..."} className={input} value={f.phone} onChange={set("phone")} /></Field>
                  <Field text="Date of birth"><input type="date" autoComplete="bday" className={input} value={f.dateOfBirth} onChange={set("dateOfBirth")} /></Field>
                  <Field text="Address" wide><textarea rows={2} autoComplete="street-address" placeholder="House number and street, town" className={`${input} resize-none`} value={f.address} onChange={set("address")} /></Field>
                  <Field text="Postcode" required><input type="text" autoComplete="postal-code" placeholder={isUK ? "M1 1AA" : ""} className={input} value={f.postcode} onChange={set("postcode")} /></Field>
                </div>
              </FormPart>

              <FormPart id="apply-work" n={2} icon={Heart} title="Work information" sub="A little about you and how you'd like to work.">
                <div className="grid sm:grid-cols-2 gap-5">
                  <Field text="Are you working at the moment?">{yesNo("currentlyWorking")}</Field>
                  <Field text="If yes, what do you do?"><input type="text" className={input} value={f.currentJob} onChange={set("currentJob")} /></Field>
                  <Field text="Cleaning experience" wide><textarea rows={2} placeholder="e.g. 2 years cleaning homes and offices" className={`${input} resize-none`} value={f.experience} onChange={set("experience")} /></Field>
                  {isUK && <Field text="Are you registered self-employed?">{choose("selfEmployed", ["Yes", "No, but I'm willing to register", "No"])}</Field>}
                  <Field text="Looking for long-term work?">{yesNo("longTerm")}</Field>
                  <Field text="Hours wanted per week"><input type="text" placeholder="e.g. 20" className={input} value={f.hoursPerWeek} onChange={set("hoursPerWeek")} /></Field>
                  <Field text="Which areas can you work in?"><input type="text" placeholder="e.g. Salford, Stockport, city centre" className={input} value={f.areas} onChange={set("areas")} /></Field>
                  <Field text="Do you drive?">{yesNo("drives")}</Field>
                  <Field text="Do you have a driving licence?">{yesNo("drivingLicence")}</Field>
                  <Field text="How will you get to jobs?" wide>
                    <div className="flex flex-wrap gap-2">
                      {TRAVEL.map((t) => (
                        <button type="button" key={t} aria-pressed={f.travel.includes(t)} onClick={() => toggleTravel(t)} className={`min-h-[44px] px-4 rounded-xl border text-sm font-bold transition cursor-pointer inline-flex items-center gap-2 ${f.travel.includes(t) ? "bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/25" : "bg-slate-50 text-slate-600 border-slate-200 hover:border-emerald-400"}`}>
                          {f.travel.includes(t) && <CheckCircle2 size={16} aria-hidden="true" />}{t}
                        </button>
                      ))}
                    </div>
                  </Field>
                  <Field text="Can you iron?">{yesNo("canIron")}</Field>
                  <Field text="Happy to work in homes with pets?">{yesNo("okWithPets")}</Field>
                  <Field text="Languages you speak"><input type="text" placeholder="e.g. English, Polish" className={input} value={f.languages} onChange={set("languages")} /></Field>
                  <Field text="Can you provide references?">{yesNo("canProvideReferences")}</Field>
                </div>
              </FormPart>

              <FormPart id="apply-times" n={3} icon={Smartphone} title="When can you work?" sub="Type the times you're free each day. Leave a day empty if you can't work it.">
                <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
                  <div className="hidden sm:grid grid-cols-[130px_1fr_1fr] gap-3 px-4 py-2.5 bg-slate-50 text-xs font-black uppercase tracking-widest text-slate-400"><span>Day</span><span>From</span><span>To</span></div>
                  {DAYS.map((day) => {
                    const on = f.availability[day].from || f.availability[day].to;
                    return (
                      <div key={day} className="grid grid-cols-2 sm:grid-cols-[130px_1fr_1fr] gap-3 items-center px-4 py-3">
                        <p className="col-span-2 sm:col-span-1 flex items-center gap-2 font-bold text-slate-800">
                          <span className={`h-2 w-2 rounded-full ${on ? "bg-emerald-500" : "bg-slate-200"}`} aria-hidden="true" />{day}
                        </p>
                        <input type="text" aria-label={`${day}: from`} placeholder="From, e.g. 9am" className={input} value={f.availability[day].from} onChange={setDay(day, "from")} />
                        <input type="text" aria-label={`${day}: to`} placeholder="To, e.g. 5pm" className={input} value={f.availability[day].to} onChange={setDay(day, "to")} />
                      </div>
                    );
                  })}
                </div>
              </FormPart>

              <FormPart id="apply-history" n={4} icon={FileText} title="Your history" sub="Employer, job and dates for each job.">
                <Field text="Jobs in the past 5 years"><textarea rows={4} placeholder="Employer, job, and dates for each job" className={`${input} resize-none`} value={f.jobHistory} onChange={set("jobHistory")} /></Field>
              </FormPart>

              {isUK && (
                <FormPart id="apply-rtw" n={5} icon={ShieldCheck} title="Right to work & tax">
                  <div className="grid sm:grid-cols-2 gap-5">
                    <Field text="Are you a British or Irish citizen?" required wide>{yesNo("britishOrIrish")}</Field>
                    {f.britishOrIrish === "No" && (
                      <>
                        <Field text="Do you have the right to work in the UK?" required>{yesNo("rightToWorkUK")}</Field>
                        <Field text="Share code (if you have one)"><input type="text" placeholder="e.g. W12 345 678" className={input} value={f.rightToWorkCode} onChange={set("rightToWorkCode")} /></Field>
                      </>
                    )}
                    <Field text="National Insurance number"><input type="text" placeholder="e.g. QQ 12 34 56 C" className={input} value={f.nationalInsurance} onChange={set("nationalInsurance")} /></Field>
                    <Field text="Tax UTR (if self-employed)"><input type="text" placeholder="10 digits" className={input} value={f.utr} onChange={set("utr")} /></Field>
                  </div>
                </FormPart>
              )}

              <FormPart id="apply-cv" n={isUK ? 6 : 5} icon={Upload} title="Your CV" sub="Just your CV for now. After you apply, we'll email you a link to send your ID and other documents.">
                <div className="space-y-3">
                  {FILES.map((d) => (
                    <div key={d.key} className="relative group">
                      <input type="file" accept={d.accept} aria-label={d.label} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" onChange={(e) => setFiles((o) => ({ ...o, [d.key]: e.target.files[0] || null }))} />
                      <div className={`px-6 py-8 border-2 border-dashed rounded-3xl flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left transition-all ${files[d.key] ? "border-emerald-500 bg-emerald-50" : "border-slate-200 bg-slate-50 group-hover:border-emerald-400 group-hover:bg-emerald-50/60"}`}>
                        <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${files[d.key] ? "bg-emerald-600 text-white" : "bg-white text-emerald-600"}`}>
                          {files[d.key] ? <CheckCircle2 size={26} /> : <Upload size={26} />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-black text-slate-900">{files[d.key] ? "CV added" : `Upload your ${d.label}`}{d.required && <span className="text-rose-500">*</span>}</p>
                          <p className="text-sm text-slate-500 font-medium truncate">{files[d.key] ? files[d.key].name : "Tap or drop your file here · PDF or Word, max 10MB"}</p>
                        </div>
                        <span className="hidden sm:inline-flex rounded-xl bg-white border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-700 group-hover:border-emerald-400">{files[d.key] ? "Change" : "Choose file"}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </FormPart>

              <FormPart id="apply-more" n={isUK ? 7 : 6} icon={Mail} title="Anything else">
                <div className="grid sm:grid-cols-2 gap-5">
                  <Field text="How did you hear about us?">{choose("heardAboutUs", HEARD)}</Field>
                  <Field text="Message (optional)" wide><textarea rows={3} placeholder="Anything else you'd like us to know" className={`${input} resize-none`} value={f.additionalNotes} onChange={set("additionalNotes")} /></Field>
                </div>
              </FormPart>

              <div className="space-y-5 pt-8 border-t border-slate-100">
                {note && (
                  <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-100 flex gap-4">
                    <ShieldCheck className="text-emerald-600 shrink-0 mt-0.5" size={20} />
                    <p className="text-sm text-slate-600 font-medium leading-relaxed"><RichText text={note} /></p>
                  </div>
                )}
                <label className="flex items-start gap-3 text-sm text-slate-600 font-medium cursor-pointer">
                  <input type="checkbox" checked={f.consent} onChange={(e) => setF((o) => ({ ...o, consent: e.target.checked }))} className="mt-0.5 w-5 h-5 accent-emerald-600" />
                  <span>I agree that Cleaniq Services can keep these details to review my application, as explained in the <Link to="/privacy" className="text-emerald-700 font-bold underline">privacy policy</Link>.<span className="text-rose-500">*</span></span>
                </label>
                <button type="submit" disabled={isSubmitting} className="group w-full min-h-[60px] rounded-2xl bg-gradient-to-r from-emerald-600 to-emerald-500 text-white text-lg font-black shadow-xl shadow-emerald-600/30 hover:shadow-emerald-600/45 hover:-translate-y-0.5 transition disabled:opacity-70 inline-flex items-center justify-center gap-2 cursor-pointer">
                  {buttonLabel || "Submit Application"} <ArrowRight size={20} className="transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AnimatePresence>
        {notification && (
          <motion.div initial={{ opacity: 0, y: -100 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -100 }} className="fixed top-10 left-1/2 -translate-x-1/2 z-100 w-[90%] max-w-md">
            <div className={`p-6 rounded-[32px] border-2 shadow-2xl flex items-center gap-4 bg-white ${notification.type === "error" ? "border-rose-100 text-rose-600" : "border-emerald-100 text-emerald-600"}`}>
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${notification.type === "error" ? "bg-rose-50" : "bg-emerald-50"}`}>
                {notification.type === "error" ? <AlertCircle size={24} /> : <CheckCircle2 size={24} />}
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] opacity-50">{notification.type}</p>
                <p className="font-bold text-sm leading-tight">{notification.message}</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const RECRUIT_BLOCKS = {
  JobsHero: JobsHeroBlock,
  BenefitCards: BenefitCardsBlock,
  NumberedSteps: NumberedStepsBlock,
  PhotoGrid: PhotoGridBlock,
  ImageCards: ImageCardsBlock,
  JobsInfo: JobsInfoBlock,
  AppTour: AppTourBlock,
  ApplyForm: ApplyFormBlock,
};
