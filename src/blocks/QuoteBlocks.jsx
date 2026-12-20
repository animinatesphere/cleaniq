// Get a Quote form block: the 4-step quote form (sends to /api/contact/quote and emails the quote).
// The form always works the same way; the editor changes the headings, trust points and messages.
import { useState, useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  BedDouble, Flame, Layers, SprayCan,
  House, Building, Building2, DoorOpen, Warehouse, Bath, Sofa, Refrigerator, Footprints,
  CalendarDays, User, Mail, Phone, MapPin, BadgeCheck, Clock,
  Minus, Plus, Check, Send, Loader2, AlertCircle, CheckCircle2, Lock, MessageCircle, ArrowRight,
  ArrowLeft, CookingPot, WashingMachine, Sun, DoorClosed, PawPrint, SprayCan as Supplies,
} from "lucide-react";
import { PHONE_NUMBER, whatsappLink } from "../utils/contact";
import { getCreatorRef } from "../utils/creatorRef";
import { PickedIcon } from "./icons";
import { serviceRank } from "../utils/serviceOrder";

const API = import.meta.env.VITE_API_URL;

// Keep these in step with QUOTE_OPTIONS in server/routes/contact.js.
const CARPET_WITH = "With Carpet Cleaning (Save 60%)";
const CARPET_WITHOUT = "Without Carpet Cleaning";
const OVEN_TYPES = ["Single oven", "Double oven", "Range oven"];
// 2 hrs to 12 hrs in half hours (the most a quote can be for).
const HOUR_CHOICES = Array.from({ length: 21 }, (_, i) => 2 + i * 0.5);
const fmtHours = (h) => {
  const n = Number(h) || 0;
  if (!n) return "";
  const whole = Math.floor(n);
  return `${whole} hr${whole === 1 ? "" : "s"}${n % 1 ? " 30 mins" : ""}`;
};
// Same rule as the booking page: 1 hr, then 30 mins for every room except the first kitchen and
// the first living room; deep cleans take 1.5 times as long. Between 2 and 12 hrs.
const ROOM_FIELDS = ["bedrooms", "bathrooms", "kitchens", "livingRooms", "utilityRooms", "conservatories", "cloakrooms", "stairs"];
const recommendedHours = (f, extraMinutes = 0) => {
  const qty = (k) => Number(f[k]) || 0;
  const rooms = ROOM_FIELDS.reduce((t, k) => t + qty(k), 0);
  if (!rooms) return 0;
  let h = 1 + 0.5 * (rooms - Math.min(1, qty("kitchens")) - Math.min(1, qty("livingRooms")));
  if (/deep/i.test(f.service)) h *= 1.5;
  h += extraMinutes / 60; // extras that need longer, e.g. a very dirty oven
  return Math.min(12, Math.max(2, Math.ceil(h * 2 - 1e-9) / 2));
};
const PROPERTY_TYPES = [
  { name: "Studio", icon: DoorOpen },
  { name: "Flat", icon: Building2 },
  { name: "House", icon: House },
  { name: "Townhouse", icon: Building },
  { name: "Bungalow", icon: Warehouse },
];
// Carpet and oven cleaning are fixed-price jobs: no hours — priced per carpet / per oven type.
const flatKindOf = (service) => {
  const n = String(service || "").toLowerCase();
  if (n.includes("carpet")) return "carpet";
  if (n.includes("oven")) return "oven";
  return null;
};
// The lowest hourly price of a service: one-off or any repeat price set in admin (e.g. weekly £18.50).
const lowestPrice = (s) => {
  const all = [s?.rate, s?.weeklyRate, s?.fortnightlyRate, s?.monthlyRate, s?.quarterlyRate].map(Number).filter((n) => n > 0);
  return all.length ? Math.min(...all) : Infinity;
};
// The carpet add-on is switched off for now (not offered). Set to true to bring it back.
const SHOW_CARPET = false;

// Arrival times, like the admin booking form: 8am–8pm on the hour and half hour.
const ARRIVAL_TIMES = Array.from({ length: 25 }, (_, i) => {
  const mins = 8 * 60 + i * 30;
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${mins % 60 ? "30" : "00"}`;
});
const ampm = (t) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
};

// The same three steps as the booking page (the last one sends the quote instead of paying).
const STEPS = [
  { n: 1, label: "Your clean", icon: SprayCan },
  { n: 2, label: "When & where", icon: MapPin },
  { n: 3, label: "Your details", icon: User },
];

const ONE_OFF = "One-off Cleaning";
const EMPTY = {
  service: "", oneOff: false, name: "", email: "", phone: "", postcode: "", address: "", hours: "", carpets: null,
  supplies: "", time: "", hasPet: "",
  bedrooms: null, bathrooms: null, livingRooms: null, stairs: null, property: "",
  kitchens: null, utilityRooms: null, conservatories: null, cloakrooms: null,
  date: "", notes: "", carpet: "",
  extras: { oven: false, ovenType: "", fridge: false, fridgeType: "" },
  addons: {}, // { "Oven Cleaning": "Very dirty" }: the dirt level, or "" when it has none
  consent: false, website: "", ref: "",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

const inputBase =
  "w-full rounded-2xl border border-slate-200 bg-slate-50/70 py-3.5 pr-4 text-base sm:text-sm font-semibold text-slate-800 placeholder:text-slate-400 transition focus:border-primary focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/10";
const fieldLabel = "mb-1.5 block text-[11px] font-black uppercase tracking-widest text-slate-500";

// ── Small building blocks (outside the page so inputs keep focus while typing) ──

function Section({ title, hint, children }) {
  return (
    <section className="border-t border-slate-100 px-5 py-6 first:border-t-0 sm:px-8 sm:py-7">
      <div className="mb-4">
        <h2 className="text-lg font-extrabold leading-tight tracking-tight text-slate-900 md:text-xl">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-slate-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Choice({ selected, onClick, children, className = "", tick = true }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`relative rounded-2xl border-2 text-left transition-all focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 ${
        selected
          ? "border-primary bg-primary/[0.06] shadow-lg shadow-primary/10"
          : "border-slate-200 bg-white hover:border-primary/40 hover:bg-slate-50"
      } ${className}`}
    >
      {selected && tick && (
        <span className="absolute right-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-white">
          <Check size={12} strokeWidth={3.5} />
        </span>
      )}
      {children}
    </button>
  );
}

function Stepper({ label, icon: Icon, value, max, onChange }) {
  const v = value ?? null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-col sm:items-stretch sm:p-4">
      <div className="flex min-w-0 items-center gap-2.5 sm:justify-center">
        <Icon size={18} className="shrink-0 text-primary" />
        <span className="truncate text-sm font-bold text-slate-700">{label}</span>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-1 sm:mt-3">
        <button
          type="button"
          onClick={() => onChange(v === null || v <= 0 ? null : v - 1)}
          disabled={v === null}
          aria-label={`Fewer ${label.toLowerCase()}`}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition hover:bg-slate-200 disabled:opacity-40"
        >
          <Minus size={16} strokeWidth={3} />
        </button>
        <span className="w-10 text-center text-lg font-black tabular-nums text-slate-900" aria-live="polite">
          {v === null ? "–" : v}
        </span>
        <button
          type="button"
          onClick={() => onChange(v === null ? 1 : Math.min(max, v + 1))}
          disabled={v !== null && v >= max}
          aria-label={`More ${label.toLowerCase()}`}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-white shadow-md shadow-primary/20 transition hover:bg-primary-dark disabled:opacity-40"
        >
          <Plus size={16} strokeWidth={3} />
        </button>
      </div>
    </div>
  );
}

function IconInput({ icon: Icon, label, ...props }) {
  return (
    <label className="block">
      <span className={fieldLabel}>{label}</span>
      <span className="relative block">
        <Icon size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
        <input {...props} className={`${inputBase} pl-11 ${props.className || ""}`} />
      </span>
    </label>
  );
}

function SummaryRow({ label, value, later }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className={`text-right font-bold ${value ? "text-slate-900" : "font-semibold text-slate-400"}`}>{value || (later ? "Next step" : "—")}</dd>
    </div>
  );
}

// ── Page ──

export function QuoteFormBlock({ badge, heading, highlight, text, trustPoints, successTitle, successTitlePending, successSteps, successStepsPending, helpTitle, helpText, whatsappMessage }) {
  const [form, setForm] = useState(() => ({ ...EMPTY, ref: getCreatorRef() }));
  // Only services that exist in admin → Services (nothing built in, so removed ones never show).
  const [services, setServices] = useState([]);
  const [servicesError, setServicesError] = useState(false);
  // Extras with today's prices, dirt levels and % off (admin → Services).
  const [addons, setAddons] = useState([]);
  useEffect(() => {
    fetch(`${API}/contact/quote-addons`)
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => setAddons(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);
  const [step, setStep] = useState(1);
  // Hours follow the rooms until the customer picks hours themselves.
  const [hoursTouched, setHoursTouched] = useState(false);
  const [status, setStatus] = useState("idle"); // idle | loading | success | error
  const [errorMsg, setErrorMsg] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [instantQuote, setInstantQuote] = useState(false);
  const cardRef = useRef(null);

  useEffect(() => {
    fetch(`${API}/services?region=UK&shown=1`)
      .then((r) => r.json())
      .then((data) => {
        // Only main services — not the room/extra lines from the price list.
        const bases = (Array.isArray(data) ? data : []).filter((s) => s.category === "Base");
        const low = (n) => Math.min(...bases.filter((s) => s.name === n).map(lowestPrice));
        const names = [...new Set(bases.map((s) => s.name))];
        // Always: Standard House Cleaning, Deep Cleaning, Airbnb Cleaning, Office Cleaning.
        // Coming from a service page (?service=Deep Cleaning): that service is already chosen.
        const wanted = new URLSearchParams(window.location.search).get("service");
        if (wanted && names.includes(wanted)) setForm((f) => ({ ...f, service: wanted }));
        if (names.length) setServices(names.sort((a, b) => serviceRank(a) - serviceRank(b) || low(a) - low(b) || a.localeCompare(b)).map((name) => ({ name, low: low(name), rate: Number(bases.find((s) => s.name === name)?.rate) })));
        else setServicesError(true);
      })
      .catch(() => setServicesError(true));
  }, []);

  const set = (name, value) => setForm((f) => ({ ...f, [name]: value }));
  const flat = flatKindOf(form.service);
  const carpetDiscountActive = form.carpet === CARPET_WITH && Number(form.carpets || 0) >= 2;
  // "One-off Cleaning", like booking: Standard House Cleaning booked once (not a service of its own in admin).
  const standardName = services.find((s) => /standard|regular/i.test(s.name) && !/one.?off/i.test(s.name))?.name;
  const hasRealOneOff = services.some((s) => /one.?off/i.test(s.name));
  const levelOf = (a, chosenAddons) => a.levels.find((l) => l.name === chosenAddons[a.name]);
  const minutesOf = (chosenAddons) => addons.reduce((sum, a) => sum + (levelOf(a, chosenAddons)?.minutes || 0), 0);
  const chosenAddons = flat ? [] : addons.filter((a) => form.addons[a.name] !== undefined);
  // Adding an extra (or its dirt level) moves the hours too, unless they chose hours themselves.
  const setAddon = (name, level) => {
    setErrorMsg("");
    if (status === "error") setStatus("idle");
    setForm((f) => {
      const picked = { ...f.addons };
      if (level === undefined) delete picked[name]; else picked[name] = level;
      const rec = recommendedHours(f, minutesOf(picked));
      return { ...f, addons: picked, ...(!hoursTouched && rec ? { hours: rec } : {}) };
    });
  };
  // Switching service: carpet/oven jobs have no hours or supplies question.
  const chooseService = (choice) => setForm((f) => {
    const oneOff = choice === ONE_OFF;
    const name = oneOff ? standardName : choice;
    const kind = flatKindOf(name);
    const wasFlat = flatKindOf(f.service);
    const rec = recommendedHours({ ...f, service: name }, minutesOf(f.addons));
    return {
      ...f,
      service: name,
      oneOff,
      hours: kind ? "" : !hoursTouched && rec ? rec : f.hours,
      supplies: kind ? "" : f.supplies,
      carpet: kind || wasFlat ? "" : f.carpet,
      carpets: kind || wasFlat === "carpet" ? null : f.carpets,
      extras: kind === "carpet" ? { oven: false, ovenType: "", fridge: false, fridgeType: "" }
        : kind === "oven" ? { oven: true, ovenType: wasFlat === "oven" ? f.extras.ovenType : "", fridge: false, fridgeType: "" }
        : wasFlat === "oven" ? { ...f.extras, oven: false, ovenType: "" } : f.extras,
    };
  });
  // Changing a room count moves the hours to the new suggestion (unless they chose hours themselves).
  const setRoom = (name, value) => setForm((f) => {
    const next = { ...f, [name]: value };
    const rec = recommendedHours(next, minutesOf(f.addons));
    return !hoursTouched && rec && !flatKindOf(f.service) ? { ...next, hours: rec } : next;
  });
  const pickHours = (h) => { setHoursTouched(true); set("hours", h); };
  const recommended = flat ? 0 : recommendedHours(form, minutesOf(form.addons));
  const setExtra = (patch) => setForm((f) => ({ ...f, extras: { ...f.extras, ...patch } }));
  const onChange = (e) => set(e.target.name, e.target.value);
  // Bookings start from tomorrow (same as the accept page).
  const tomorrow = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); })();

  const fail = (msg) => {
    setErrorMsg(msg);
    setStatus("error");
    return false;
  };

  // What each step needs before moving on.
  const checkStep = (n) => {
    if (n === 1) {
      if (!form.service) return fail("Please choose a service.");
      if (flat === "carpet" && !(form.carpets > 0)) return fail("Please tell us how many carpets / rooms to clean.");
      if (flat === "oven" && !form.extras.ovenType) return fail("Please choose the type of oven.");
      if (!flat && !form.hours) return fail("Please choose how many hours you'd like.");
      if (!flat && !form.supplies) return fail("Please choose who provides the cleaning supplies.");
      if (!flat && form.carpet === CARPET_WITH && !(form.carpets > 0)) return fail("Please tell us how many carpets to clean.");
      if (form.extras.oven && !form.extras.ovenType) return fail("Please confirm the type of oven.");
      const noLevel = chosenAddons.find((a) => a.levels.length && !levelOf(a, form.addons));
      if (noLevel) return fail(`Please choose how dirty it is for ${noLevel.name}.`);
    }
    if (n === 2) {
      if (form.address.trim().length < 5) return fail("Please enter the full address of the property.");
      if (!POSTCODE_RE.test(form.postcode.trim())) return fail("Please enter a valid UK postcode, e.g. M1 1AA.");
    }
    if (n === 3) {
      if (form.name.trim().length < 2) return fail("Please enter your full name.");
      if (!EMAIL_RE.test(form.email.trim())) return fail("Please enter a valid email address.");
      if (!form.consent) return fail("Please tick the box so we can store your details and reply.");
    }
    setErrorMsg("");
    if (status === "error") setStatus("idle");
    return true;
  };

  const goTo = (n) => {
    setStep(n);
    requestAnimationFrame(() => cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const next = () => { if (checkStep(step)) goTo(step + 1); };
  const back = () => { setErrorMsg(""); setStatus("idle"); goTo(step - 1); };
  // Chips: go back freely; forward only through steps that are complete.
  const jump = (n) => {
    if (n < step) { setErrorMsg(""); setStatus("idle"); return goTo(n); }
    for (let i = step; i < n; i++) if (!checkStep(i)) return;
    goTo(n);
  };

  const extrasText = [
    flat !== "carpet" && form.carpet === CARPET_WITH && form.carpets && `${form.carpets} carpet${form.carpets === 1 ? "" : "s"}`,
    ...chosenAddons.map((a) => `${a.name}${form.addons[a.name] ? ` (${form.addons[a.name].toLowerCase()})` : ""}`),
  ].filter(Boolean).join(", ");

  const rooms = [
    form.bedrooms !== null && `${form.bedrooms} bed`,
    form.bathrooms !== null && `${form.bathrooms} bath`,
    form.kitchens !== null && `${form.kitchens} kitchen`,
    form.livingRooms !== null && `${form.livingRooms} living`,
    form.stairs !== null && `${form.stairs} stairs`,
  ].filter(Boolean).join(" · ");

  const prettyDate = form.date
    ? new Date(`${form.date}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    : "";

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (step < STEPS.length) return next();
    for (const n of [1, 2, 3]) if (!checkStep(n)) { if (n !== step) goTo(n); return; }
    setStatus("loading");
    setErrorMsg("");
    try {
      const res = await fetch(`${API}/contact/quote-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, notes: [form.oneOff && ONE_OFF, form.notes.trim()].filter(Boolean).join("\n"), addons: chosenAddons.map((a) => ({ name: a.name, level: form.addons[a.name] })) }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setInstantQuote(Boolean(data.instantQuote));
        setSentTo(form.email.trim());
        setStatus("success");
        setForm({ ...EMPTY, ref: getCreatorRef() });
        setStep(1);
        setHoursTouched(false);
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        const data = await res.json().catch(() => ({}));
        fail(data.message || "Something went wrong. Please try again.");
      }
    } catch {
      fail("Network error. Please check your connection and try again.");
    }
  };

  const addonCard = (a) => {
    const on = form.addons[a.name] !== undefined;
    const Icon = /oven|cooker/i.test(a.name) ? Flame : /fridge|freezer/i.test(a.name) ? Refrigerator : SprayCan;
    const off = (price) => `£${(price * (1 - a.discountPercent / 100)).toFixed(2)}`;
    const from = a.levels.length ? Math.min(...a.levels.map((l) => l.price)) : a.price;
    return (
      <div
        key={a.name}
        className={`rounded-2xl border-2 transition-all ${on ? "border-primary bg-primary/[0.06] shadow-lg shadow-primary/10" : "border-slate-200 bg-white hover:border-primary/40"}`}
      >
        <button
          type="button"
          aria-pressed={on}
          onClick={() => setAddon(a.name, on ? undefined : "")}
          className="flex w-full items-center gap-3 p-4 text-left focus:outline-none"
        >
          <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${on ? "bg-primary text-white" : "bg-slate-100 text-primary"}`}>
            <Icon size={20} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-black text-slate-900">{a.name}</span>
            <span className="block text-xs font-semibold text-slate-500">{a.levels.length ? "from " : ""}<s>£{from.toFixed(2)}</s> <span className="font-black text-slate-800">{off(from)}</span></span>
            {a.discountPercent > 0 && <span className="block text-xs font-bold text-emerald-600">{a.discountPercent}% off with your clean</span>}
          </span>
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 ${on ? "border-primary bg-primary text-white" : "border-slate-300"}`}>
            {on && <Check size={14} strokeWidth={3.5} />}
          </span>
        </button>
        <AnimatePresence initial={false}>
          {on && a.levels.length > 0 && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="px-4 pb-4">
                <p className="mb-2 text-[11px] font-black uppercase tracking-widest text-slate-500">How dirty is it? *</p>
                <div className="flex flex-wrap gap-2">
                  {a.levels.map((l) => (
                    <button
                      key={l.name}
                      type="button"
                      aria-pressed={form.addons[a.name] === l.name}
                      onClick={() => setAddon(a.name, l.name)}
                      className={`rounded-full border px-3.5 py-2 text-xs font-bold transition ${
                        form.addons[a.name] === l.name ? "border-primary bg-primary text-white" : "border-slate-200 bg-white text-slate-600 hover:border-primary/50"
                      }`}
                    >
                      {l.name} · {off(l.price)}
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  const errorBox = (
    <AnimatePresence>
      {status === "error" && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
          role="alert" className="mx-5 mb-2 flex items-start gap-3 rounded-2xl border border-rose-100 bg-rose-50 p-4 sm:mx-8">
          <AlertCircle size={20} className="mt-0.5 shrink-0 text-rose-500" />
          <p className="text-sm font-bold text-rose-700">{errorMsg}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>

      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#04140F] via-[#073B2A] to-[#036847] pb-28 pt-40 sm:pb-32 sm:pt-36 md:pb-40 md:pt-44">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-emerald-400/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-sky-400/10 blur-3xl" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{ backgroundImage: "radial-gradient(circle at 1px 1px, white 1px, transparent 0)", backgroundSize: "28px 28px" }}
        />
        <div className="relative mx-auto max-w-4xl px-4 text-center sm:px-6">
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-[11px] font-black uppercase tracking-widest text-emerald-200 backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-emerald-400" /> {badge}
            </span>
            <h1 className="mt-5 text-[2rem] font-black leading-[1.05] tracking-tighter text-white sm:text-5xl md:text-6xl">
              {heading}{highlight ? <> <span className="text-emerald-300">{highlight}</span></> : null}
            </h1>
            <p className="mx-auto mt-4 max-w-xl text-base font-medium leading-relaxed text-white/70 md:text-lg">
              {text}
            </p>
          </motion.div>
          <motion.ul
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.15 }}
            className="mx-auto mt-8 grid max-w-2xl grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3"
          >
            {(Array.isArray(trustPoints) ? trustPoints : []).map((t, i) => (
              <li key={i} className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.07] px-3 py-3 text-xs font-bold text-white/85 backdrop-blur sm:text-sm">
                <PickedIcon name={t.icon} size={16} className="shrink-0 text-emerald-300" /> {t.text}
              </li>
            ))}
          </motion.ul>
        </div>
      </section>

      <div className="relative z-10 mx-auto -mt-20 max-w-6xl px-4 pb-16 sm:px-6 md:-mt-28 md:pb-24">
        <AnimatePresence mode="wait">
          {status === "success" ? (
            <motion.div
              key="done"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mx-auto max-w-2xl rounded-[28px] bg-white p-6 text-center shadow-2xl shadow-slate-900/10 sm:p-12"
            >
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CheckCircle2 size={34} />
              </span>
              <h2 className="mt-5 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
                {instantQuote ? successTitle : successTitlePending}
              </h2>
              <p className="mt-3 text-base font-medium text-slate-500">
                {instantQuote ? "We've emailed your quote to " : "We've sent a confirmation to "}
                <span className="font-bold text-slate-700 break-all">{sentTo}</span>.
              </p>
              <ol className="mx-auto mt-8 max-w-md space-y-3 text-left">
                {(Array.isArray(instantQuote ? successSteps : successStepsPending) ? (instantQuote ? successSteps : successStepsPending) : [])
                  .map((t) => (typeof t === "string" ? t : t?.text || ""))
                  .map((t, i) => (
                  <li key={t} className="flex items-start gap-3 rounded-2xl bg-slate-50 p-4">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-black text-white">{i + 1}</span>
                    <span className="text-sm font-semibold text-slate-700">{t}</span>
                  </li>
                ))}
              </ol>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
                <Link to="/" className="btn-primary px-8 py-4">Back to home</Link>
                <button type="button" onClick={() => setStatus("idle")} className="btn-outline px-8 py-4">Request another quote</button>
              </div>
            </motion.div>
          ) : (
            <motion.div key="form" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
              <form ref={cardRef} onSubmit={handleSubmit} noValidate className="scroll-mt-28 overflow-hidden rounded-[28px] bg-white shadow-2xl shadow-slate-900/10">
                {/* Step chips */}
                <div className="border-b border-slate-100 px-4 py-4 sm:px-8">
                  <p className="mb-3 text-center text-[11px] font-black uppercase tracking-widest text-slate-400 sm:text-left">
                    Step {step} of {STEPS.length} — {STEPS[step - 1].label}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                    {STEPS.map(({ n, label, icon: Icon }) => (
                      <button key={n} type="button" onClick={() => jump(n)}
                        className={`flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-2.5 text-[11px] font-black transition sm:flex-row sm:gap-2 sm:text-xs ${
                          step === n ? "bg-primary text-white shadow-lg shadow-primary/25"
                            : step > n ? "bg-primary/10 text-primary"
                            : "bg-slate-50 text-slate-400"
                        }`}>
                        {step > n ? <CheckCircle2 size={15} /> : <Icon size={15} />}
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 h-1 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${(step / STEPS.length) * 100}%` }} />
                  </div>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div key={step} initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
                    {step === 1 && (
                      <>
                        <Section title="What type of cleaning?" hint="Choose the service you'd like a quote for.">
                          {!services.length ? (
                            <p className="text-sm text-slate-500">{servicesError ? "Services couldn't be loaded. Please refresh the page." : "Loading services…"}</p>
                          ) : (
                            <span className="relative block">
                              <SprayCan size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-primary" />
                              <select value={form.oneOff ? ONE_OFF : form.service} onChange={(e) => chooseService(e.target.value)} aria-label="Type of cleaning"
                                className={`${inputBase} min-h-[56px] appearance-none pl-11 pr-10 text-base`}>
                                <option value="">Choose a service</option>
                                {services.flatMap((s) => (s.name === standardName && !hasRealOneOff ? [s, { name: ONE_OFF, low: s.rate, fixed: true }] : [s])).map(({ name, low, fixed }) => (
                                  <option key={name} value={name}>
                                    {name}{Number.isFinite(low) ? ` · ${fixed ? "" : "from "}£${low.toFixed(2)}${flatKindOf(name) ? "" : "/hr"}` : ""}
                                  </option>
                                ))}
                              </select>
                              <ArrowRight size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 rotate-90 text-slate-400" />
                            </span>
                          )}
                        </Section>

                        {flat === "carpet" ? (
                          <Section title="How many carpets / rooms?" hint="Fixed price per carpet or room — no hourly charge.">
                            <div className="sm:max-w-sm">
                              <Stepper label="Carpets / rooms" icon={Layers} value={form.carpets} max={20} onChange={(v) => set("carpets", v)} />
                            </div>
                          </Section>
                        ) : flat === "oven" ? (
                          <Section title="Which oven?" hint="Fixed price for your type of oven — no hourly charge.">
                            <div className="grid gap-2.5 sm:grid-cols-3">
                              {OVEN_TYPES.map((t) => (
                                <Choice key={t} selected={form.extras.ovenType === t} onClick={() => setExtra({ oven: true, ovenType: t })} className="flex items-center gap-3 p-4">
                                  <Flame size={20} className={form.extras.ovenType === t ? "text-primary" : "text-slate-400"} />
                                  <span className="text-sm font-black text-slate-900">{t}</span>
                                </Choice>
                              ))}
                            </div>
                          </Section>
                        ) : (
                          <>
                            <Section title="About your home" hint="Count the rooms and we'll suggest how many hours you need.">
                              <p className={fieldLabel}>Property type</p>
                              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                                {PROPERTY_TYPES.map(({ name, icon: Icon }) => (
                                  <Choice key={name} tick={false} selected={form.property === name} onClick={() => set("property", form.property === name ? "" : name)}
                                    className="flex flex-col items-center gap-1.5 px-2 py-3">
                                    <Icon size={20} className={form.property === name ? "text-primary" : "text-slate-500"} />
                                    <span className="text-xs font-black text-slate-800">{name}</span>
                                  </Choice>
                                ))}
                              </div>
                              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                                <Stepper label="Bedrooms" icon={BedDouble} value={form.bedrooms} max={8} onChange={(v) => setRoom("bedrooms", v)} />
                                <Stepper label="Bathrooms" icon={Bath} value={form.bathrooms} max={8} onChange={(v) => setRoom("bathrooms", v)} />
                                <Stepper label="Kitchens" icon={CookingPot} value={form.kitchens} max={4} onChange={(v) => setRoom("kitchens", v)} />
                                <Stepper label="Living / reception" icon={Sofa} value={form.livingRooms} max={6} onChange={(v) => setRoom("livingRooms", v)} />
                                <Stepper label="Utility rooms" icon={WashingMachine} value={form.utilityRooms} max={4} onChange={(v) => setRoom("utilityRooms", v)} />
                                <Stepper label="Conservatories" icon={Sun} value={form.conservatories} max={4} onChange={(v) => setRoom("conservatories", v)} />
                                <Stepper label="Toilet / WC" icon={DoorClosed} value={form.cloakrooms} max={4} onChange={(v) => setRoom("cloakrooms", v)} />
                                <Stepper label="Stairs and landing" icon={Footprints} value={form.stairs} max={6} onChange={(v) => setRoom("stairs", v)} />
                              </div>
                              <p className={`${fieldLabel} mt-5`}>Pets at the property?</p>
                              <div className="grid grid-cols-2 gap-2.5 sm:max-w-sm">
                                {["No", "Yes"].map((v) => (
                                  <Choice key={v} tick={false} selected={form.hasPet === v} onClick={() => set("hasPet", v)} className="flex items-center justify-center gap-2 py-3.5">
                                    {v === "Yes" && <PawPrint size={16} className="text-primary" />}
                                    <span className="text-sm font-black text-slate-900">{v}</span>
                                  </Choice>
                                ))}
                              </div>
                            </Section>

                            <Section title="How many hours?" hint="How long you'd like your cleaner for. Prices are per hour.">
                              {recommended > 0 && (
                                <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                                  <p className="text-sm text-emerald-900">
                                    <span className="font-black">We suggest {fmtHours(recommended)}</span>
                                    <span className="block text-xs font-medium text-emerald-800/80">Based on the rooms you chose{/deep/i.test(form.service) ? " (deep cleans take longer)" : ""}.</span>
                                  </p>
                                  {Number(form.hours) !== recommended && (
                                    <button type="button" onClick={() => pickHours(recommended)}
                                      className="shrink-0 rounded-xl bg-primary px-4 py-2.5 text-xs font-black text-white shadow-md shadow-primary/20 hover:bg-primary-dark">
                                      Use {fmtHours(recommended)}
                                    </button>
                                  )}
                                </div>
                              )}
                              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                                {HOUR_CHOICES.map((h) => (
                                  <Choice key={h} tick={false} selected={Number(form.hours) === h} onClick={() => pickHours(h)}
                                    className="relative flex h-14 items-center justify-center px-1">
                                    {h === recommended && (
                                      <span className="absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-400 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-amber-950">Best fit</span>
                                    )}
                                    <span className="text-[13px] font-black text-slate-900">{fmtHours(h)}</span>
                                  </Choice>
                                ))}
                              </div>
                            </Section>

                            <Section title="Cleaning supplies" hint="We don't provide equipment (such as a vacuum cleaner and mop), so please have it ready at the property.">
                              <div className="grid gap-2.5 sm:grid-cols-2">
                                {[["Cleaniq", "Cleaniq Services brings supplies", "£2.50 per hour of your clean"], ["Customer", "I'll provide supplies", "No extra charge"]].map(([v, title, note]) => (
                                  <Choice key={v} selected={form.supplies === v} onClick={() => set("supplies", v)} className="flex items-center gap-3 p-4">
                                    <Supplies size={20} className={form.supplies === v ? "text-primary" : "text-slate-400"} />
                                    <span>
                                      <span className="block text-sm font-black text-slate-900">{title}</span>
                                      <span className="block text-xs font-semibold text-slate-500">{note}</span>
                                    </span>
                                  </Choice>
                                ))}
                              </div>
                            </Section>
                          </>
                        )}

                        {SHOW_CARPET && flat !== "carpet" && (
                          <Section title="Carpet cleaning" hint="Add it to your clean and save 60% when you book 2+ carpets.">
                            <div className="grid gap-3 sm:grid-cols-2">
                              <Choice selected={form.carpet === CARPET_WITH} onClick={() => set("carpet", form.carpet === CARPET_WITH ? "" : CARPET_WITH)} className="p-4 sm:p-5">
                                {carpetDiscountActive && <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-amber-700">Save 60%</span>}
                                <span className="mt-3 block text-base font-black text-slate-900">With carpet cleaning</span>
                              </Choice>
                              <Choice selected={form.carpet === CARPET_WITHOUT} onClick={() => set("carpet", form.carpet === CARPET_WITHOUT ? "" : CARPET_WITHOUT)} className="flex items-end p-4 sm:p-5">
                                <span className="text-base font-black text-slate-900">Without carpet cleaning</span>
                              </Choice>
                            </div>
                            {form.carpet === CARPET_WITH && (
                              <div className="mt-3 sm:max-w-sm">
                                <Stepper label="How many carpets?" icon={Layers} value={form.carpets} max={20} onChange={(v) => set("carpets", v)} />
                              </div>
                            )}
                          </Section>
                        )}
                        {!flat && addons.length > 0 && (
                          <Section title="Extras" hint="Optional. Cheaper when you add them to your clean.">
                            <div className="grid gap-3">
                              {addons.map(addonCard)}
                            </div>
                          </Section>
                        )}
                      </>
                    )}

                    {step === 2 && (
                      <>
                        <Section title="Your address" hint="Where would you like us to clean?">
                          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_180px]">
                            <IconInput icon={House} label="Full address *" name="address" value={form.address} onChange={onChange} placeholder="House number, street, town" autoComplete="street-address" />
                            <IconInput icon={MapPin} label="Post code *" name="postcode" value={form.postcode} onChange={onChange} placeholder="M1 1AA" autoComplete="postal-code" className="uppercase" />
                          </div>
                        </Section>
                        <Section title="When would you like us?" hint="Optional — you'll confirm the exact date and time when you accept your quote.">
                          <div className="grid gap-4 sm:grid-cols-2">
                            <label className="block">
                              <span className={fieldLabel}>Preferred date</span>
                              <span className="relative block">
                                <CalendarDays size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                                <input type="date" name="date" min={tomorrow} value={form.date} onChange={onChange}
                                  className={`${inputBase} min-h-[52px] appearance-none pl-11`} />
                              </span>
                            </label>
                            <label className="block">
                              <span className={fieldLabel}>Preferred arrival time</span>
                              <span className="relative block">
                                <Clock size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
                                <select name="time" value={form.time} onChange={onChange} className={`${inputBase} min-h-[52px] appearance-none pl-11`}>
                                  <option value="">Any time</option>
                                  {ARRIVAL_TIMES.map((t) => <option key={t} value={t}>{ampm(t)}</option>)}
                                </select>
                              </span>
                            </label>
                          </div>
                        </Section>
                        <Section title="Anything we should know?">
                          <textarea name="notes" rows={3} value={form.notes} onChange={onChange} maxLength={2000}
                            placeholder="Parking, how we get in, special requirements… (optional)"
                            className={`${inputBase} resize-none px-4`} />
                        </Section>
                      </>
                    )}

                    {step === 3 && (
                      <Section title="Where should we send your quote?" hint="Your quote is emailed to you — free and with no obligation.">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <IconInput icon={User} label="Full name *" name="name" value={form.name} onChange={onChange} placeholder="John Smith" autoComplete="name" />
                          <IconInput icon={Mail} label="Email address *" type="email" name="email" value={form.email} onChange={onChange} placeholder="you@example.com" autoComplete="email" inputMode="email" />
                          <IconInput icon={Phone} label="Phone number" type="tel" name="phone" value={form.phone} onChange={onChange} placeholder="07700 900000" autoComplete="tel" inputMode="tel" />
                          <IconInput icon={BadgeCheck} label="Referral code" name="ref" value={form.ref}
                            onChange={(e) => set("ref", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="Optional" className="uppercase" />
                        </div>

                        {/* Hidden from people; only bots fill it in. */}
                        <input type="text" name="website" value={form.website} onChange={onChange} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />

                        <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl bg-slate-50 p-4">
                          <input type="checkbox" checked={form.consent} onChange={(e) => set("consent", e.target.checked)}
                            className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-primary" />
                          <span className="text-sm font-medium leading-relaxed text-slate-600">
                            I consent to having this website store my submitted information so they can respond to my enquiry.
                          </span>
                        </label>
                      </Section>
                    )}
                  </motion.div>
                </AnimatePresence>

                {errorBox}

                {/* Back / Next */}
                <div className="flex gap-3 border-t border-slate-100 px-5 py-5 sm:px-8">
                  {step > 1 && (
                    <button type="button" onClick={back}
                      className="flex items-center justify-center gap-2 rounded-2xl border-2 border-slate-200 px-5 py-4 text-sm font-black text-slate-600 transition hover:bg-slate-50 sm:px-7">
                      <ArrowLeft size={17} /> Back
                    </button>
                  )}
                  {step < STEPS.length ? (
                    <button type="button" onClick={next}
                      className="group flex flex-1 items-center justify-center gap-2 rounded-2xl bg-primary py-4 text-sm font-black uppercase tracking-widest text-white shadow-xl shadow-primary/25 transition hover:bg-primary-dark active:scale-[0.99]">
                      Next: {STEPS[step].label} <ArrowRight size={18} className="transition-transform group-hover:translate-x-1" />
                    </button>
                  ) : (
                    <button type="submit" disabled={status === "loading"}
                      className="group flex flex-1 items-center justify-center gap-2 rounded-2xl bg-primary py-4 text-sm font-black uppercase tracking-widest text-white shadow-xl shadow-primary/25 transition hover:bg-primary-dark active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70">
                      {status === "loading"
                        ? <><Loader2 size={18} className="animate-spin" /> Sending…</>
                        : <><Send size={18} /> Get my quote</>}
                    </button>
                  )}
                </div>
                {step === STEPS.length && (
                  <p className="-mt-2 flex items-center justify-center gap-1.5 px-5 pb-5 text-xs font-semibold text-slate-400">
                    <Lock size={12} /> Your details are only used for your quote and booking.
                  </p>
                )}
              </form>

              {/* Summary (desktop) */}
              <aside className="hidden space-y-4 lg:sticky lg:top-28 lg:block">
                <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-200/60">
                  <p className="text-xs font-black uppercase tracking-widest text-[#10B981]">Your quote</p>
                  <h3 className="mt-1 text-xl font-extrabold leading-tight text-slate-900">{(form.oneOff ? ONE_OFF : form.service) || "Choose a service"}</h3>
                  <dl className="mt-4 divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-slate-50/60">
                    {flat === "carpet" ? (
                      <SummaryRow label="Carpets" value={form.carpets ? `${form.carpets} · fixed price` : ""} />
                    ) : flat === "oven" ? (
                      <SummaryRow label="Oven" value={form.extras.ovenType ? `${form.extras.ovenType} · fixed price` : ""} />
                    ) : (
                      <SummaryRow label="Hours" value={fmtHours(form.hours)} />
                    )}
                    <SummaryRow label="Home" value={[form.property, rooms].filter(Boolean).join(" · ")} />
                    {!flat && <SummaryRow label="Supplies" value={form.supplies === "Cleaniq" ? "Cleaniq Services brings" : form.supplies === "Customer" ? "Your own" : ""} />}
                    {extrasText && <SummaryRow label="Extras" value={extrasText} />}
                    <SummaryRow label="When" later value={[prettyDate, form.time && ampm(form.time)].filter(Boolean).join(", ")} />
                    <SummaryRow label="Where" later value={[form.address, form.postcode.toUpperCase()].filter(Boolean).join(", ")} />
                  </dl>
                  <div className="mt-5 flex items-start gap-3 border-t border-slate-200 pt-5">
                    <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-600" />
                    <p className="text-sm font-semibold leading-relaxed text-slate-600">Free and no obligation. Your quote is emailed to you — accept it, pick a time, and you&apos;re booked.</p>
                  </div>
                </div>
                <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xl shadow-slate-200/40">
                  <p className="text-sm font-black text-slate-900">{helpTitle}</p>
                  <p className="mt-1 text-sm font-medium text-slate-500">{helpText}</p>
                  <div className="mt-4 space-y-2">
                    <a href={`tel:${PHONE_NUMBER.replace(/\s/g, "")}`}
                      className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3 text-sm font-bold text-slate-700 transition hover:bg-primary/5 hover:text-primary">
                      <Phone size={17} className="text-primary" /> {PHONE_NUMBER}
                    </a>
                    <a href={whatsappLink(whatsappMessage || "Hi Cleaniq! I'd like a cleaning quote.")} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-3 rounded-2xl bg-slate-50 p-3 text-sm font-bold text-slate-700 transition hover:bg-primary/5 hover:text-primary">
                      <MessageCircle size={17} className="text-primary" /> Chat on WhatsApp
                    </a>
                  </div>
                </div>
              </aside>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Help (phones and tablets) */}
        {status !== "success" && (
          <div className="mt-6 grid grid-cols-2 gap-3 lg:hidden">
            <a href={`tel:${PHONE_NUMBER.replace(/\s/g, "")}`}
              className="flex items-center justify-center gap-2 rounded-2xl bg-white p-4 text-sm font-bold text-slate-700 shadow-lg shadow-slate-900/5">
              <Phone size={17} className="text-primary" /> Call us
            </a>
            <a href={whatsappLink(whatsappMessage || "Hi Cleaniq! I'd like a cleaning quote.")} target="_blank" rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 rounded-2xl bg-white p-4 text-sm font-bold text-slate-700 shadow-lg shadow-slate-900/5">
              <MessageCircle size={17} className="text-primary" /> WhatsApp
            </a>
          </div>
        )}
      </div>
    </>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const QUOTE_BLOCKS = { QuoteForm: QuoteFormBlock };
