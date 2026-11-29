// "Join our team" (recruitment) page blocks. The application form always works the same way (it
// sends the CV to /api/recruitment); the editor changes the text, photos, pay rate and lists.
import { useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { Upload, CheckCircle2, User, Mail, Phone, FileText, ShieldCheck, AlertCircle, ArrowRight, MapPin, Heart } from "lucide-react";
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
export function JobsHeroBlock({ badge, heading, text, image1, alt1, image2, alt2, hourlyRate, applyLabel, calculatorNote }) {
  const { region } = useRegion();
  const isUK = region.id === "UK";
  const rate = Number(hourlyRate) || 15;
  return (
    <section className="bg-primary/[0.06] pt-36 md:pt-44 pb-16 md:pb-24 px-6">
      <div className="max-w-7xl mx-auto grid lg:grid-cols-[1fr_440px] gap-10 lg:gap-16 items-center">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-primary text-[10px] font-black uppercase tracking-[0.3em] mb-6 shadow-sm">
            {isUK ? badge : "Now hiring"}
          </div>
          <h1 className="text-4xl md:text-6xl font-black text-primary-dark mb-6 tracking-tighter leading-[1.05]">{isUK ? heading : "Join our cleaning team."}</h1>
          <p className="text-lg text-slate-600 max-w-xl font-medium leading-relaxed mb-10">
            {isUK ? <RichText text={text} /> : "Join Nigeria's premier cleaning network. High pay, flexible hours, and professional growth."}
          </p>
          <div className="grid grid-cols-2 gap-4 max-w-lg">
            <img src={imageUrl(image1)} alt={alt1 || ""} className="w-full aspect-[5/6] object-cover rounded-3xl border border-white shadow-lg" width="640" height="760" />
            <img src={imageUrl(image2)} alt={alt2 || ""} className="w-full aspect-[5/6] object-cover rounded-3xl border border-white shadow-lg mt-8" width="640" height="760" loading="lazy" />
          </div>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
          {isUK ? (
            <EarningsCalculator rate={rate} applyLabel={applyLabel} note={calculatorNote} />
          ) : (
            <a href="#apply" className="btn-primary w-full py-5 text-lg flex items-center justify-center gap-2">{applyLabel || "Apply now"} <ArrowRight size={18} /></a>
          )}
        </motion.div>
      </div>
    </section>
  );
}

/* ── Cards with an icon (e.g. "Why clean with Cleaniq?") ─────────── */
export function BenefitCardsBlock({ heading, cards, background }) {
  const items = list(cards);
  return (
    <section className={`py-20 md:py-28 px-6 ${BG[background] || "bg-white"}`}>
      <div className="max-w-7xl mx-auto">
        {heading && <h2 className="text-3xl md:text-5xl font-black text-primary-dark text-center tracking-tighter mb-14">{heading}</h2>}
        <div className={`grid gap-6 ${items.length === 4 ? "md:grid-cols-2 lg:grid-cols-4" : items.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
          {items.map((b, i) => (
            <div key={i} className="p-8 rounded-[32px] bg-slate-50 border border-slate-100">
              <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-6"><PickedIcon name={b.icon} size={24} /></div>
              <h3 className="text-xl font-black text-primary-dark mb-3 tracking-tight">{b.title}</h3>
              <p className="text-slate-500 font-medium leading-relaxed"><RichText text={b.text} /></p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ── Numbered steps in a row ─────────────────────────────────────── */
export function NumberedStepsBlock({ heading, steps, background }) {
  const items = list(steps);
  return (
    <section className={`py-20 md:py-28 px-6 ${BG[background] || "bg-slate-50/60"}`}>
      <div className="max-w-7xl mx-auto">
        {heading && <h2 className="text-3xl md:text-5xl font-black text-primary-dark text-center tracking-tighter mb-14">{heading}</h2>}
        <ol className={`grid sm:grid-cols-2 gap-6 ${items.length >= 5 ? "lg:grid-cols-5" : items.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
          {items.map((s, i) => (
            <li key={i} className="p-6 rounded-3xl bg-white border border-slate-100 shadow-sm">
              <span className="w-10 h-10 rounded-full bg-primary text-white font-black flex items-center justify-center mb-5">{i + 1}</span>
              <h3 className="text-lg font-black text-primary-dark mb-2 tracking-tight">{s.title}</h3>
              <p className="text-sm text-slate-500 font-medium leading-relaxed"><RichText text={s.text} /></p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ── Photo grid with labels ──────────────────────────────────────── */
export function PhotoGridBlock({ heading, text, photos, background }) {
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
    <section className={`py-20 md:py-28 px-6 ${BG[background] || "bg-primary/[0.04]"}`}>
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
    <section className="py-20 md:py-28 px-6">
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
                <div key={p.slug} className="rounded-3xl overflow-hidden bg-slate-50 border border-slate-100">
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
          <div className="p-8 md:p-10 rounded-[32px] bg-slate-50 border border-slate-100">
            <h3 className="text-2xl font-black text-primary-dark tracking-tight mb-3">{areasTitle}</h3>
            {areasText && <p className="text-slate-500 font-medium mb-6">{areasText}</p>}
            <div className="flex flex-wrap gap-2">
              {AREAS.map((a) => (
                <span key={a.slug} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-100 text-sm font-bold text-primary-dark">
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

const input = "w-full p-4 rounded-2xl bg-white text-slate-800 placeholder:text-slate-300 border border-slate-100 focus:border-primary outline-none transition-all shadow-sm font-bold";
const label = "text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex items-center gap-1.5";
const Section = ({ title }) => <h4 className="text-lg font-black text-primary-dark tracking-tight pt-6 border-t border-slate-200/70">{title}</h4>;
const Field = ({ text, icon: Icon, children, wide, required }) => (
  <div className={`space-y-2 ${wide ? "sm:col-span-2" : ""}`}>
    <label className={label}>{Icon && <Icon size={10} />} {text}{required && <span className="text-rose-400">*</span>}</label>
    {children}
  </div>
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
  const yesNo = (k) => choose(k, ["Yes", "No"]);

  return (
    <section ref={sectionRef} id="apply" className="py-20 md:py-28 px-6 scroll-mt-28">
      {isSubmitting && <LoadingOverlay message="Sending your application..." />}
      {submitted ? (
        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="max-w-md mx-auto w-full p-6 md:p-12 text-center rounded-4xl md:rounded-[48px] bg-slate-50 border border-slate-100 shadow-xl">
          <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", damping: 12 }} className="w-20 h-20 bg-primary text-white rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-lg shadow-primary/20 rotate-3">
            <CheckCircle2 size={40} />
          </motion.div>
          <h2 className="text-3xl md:text-4xl font-black text-primary-dark mb-4 tracking-tighter">{successTitle}</h2>
          <p className="text-slate-500 mb-10 leading-relaxed font-medium">{successText}</p>
          <Link to="/" className="btn-primary w-full py-5 text-lg shadow-xl shadow-primary/20">{successButton || "Return to Home"}</Link>
        </motion.div>
      ) : (
        <div className="max-w-3xl mx-auto">
          <div className="text-center mb-10">
            {heading && <h2 className="text-3xl md:text-5xl font-black text-primary-dark tracking-tighter mb-4">{heading}</h2>}
            {text && <p className="text-lg text-slate-500 font-medium">{text}</p>}
          </div>
          <div className="bg-slate-50 rounded-[32px] md:rounded-[48px] p-6 md:p-12 border border-slate-100 shadow-sm relative overflow-hidden">
            <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-[100px]" />
            <form onSubmit={handleSubmit} noValidate className="relative z-10 space-y-6">
              <div className="flex items-center gap-4 mb-2">
                <div className="w-12 h-12 rounded-2xl bg-white shadow-sm flex items-center justify-center text-primary"><FileText size={24} /></div>
                <div>
                  <h3 className="text-2xl font-black text-primary-dark tracking-tight">{formTitle}</h3>
                  <p className="text-xs text-slate-400 font-bold">Fields marked <span className="text-rose-400">*</span> are required.</p>
                </div>
              </div>

              <h4 className="text-lg font-black text-primary-dark tracking-tight">Contact details</h4>
              <div className="grid sm:grid-cols-2 gap-5">
                <Field text="Full name" icon={User} required><input type="text" autoComplete="name" placeholder="John Doe" className={input} value={f.fullName} onChange={set("fullName")} /></Field>
                <Field text="Email address" icon={Mail} required><input type="email" autoComplete="email" placeholder="john@example.com" className={input} value={f.email} onChange={set("email")} /></Field>
                <Field text="Phone number" icon={Phone} required><input type="tel" autoComplete="tel" placeholder={isUK ? "+44 7..." : "+234 8..."} className={input} value={f.phone} onChange={set("phone")} /></Field>
                <Field text="Date of birth"><input type="date" autoComplete="bday" className={input} value={f.dateOfBirth} onChange={set("dateOfBirth")} /></Field>
                <Field text="Address" icon={MapPin} wide><textarea rows={2} autoComplete="street-address" placeholder="House number and street, town" className={`${input} resize-none`} value={f.address} onChange={set("address")} /></Field>
                <Field text="Postcode" required><input type="text" autoComplete="postal-code" placeholder={isUK ? "M1 1AA" : ""} className={input} value={f.postcode} onChange={set("postcode")} /></Field>
              </div>

              <Section title="Work information" />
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
                      <button type="button" key={t} onClick={() => toggleTravel(t)} className={`px-4 py-2.5 rounded-2xl border text-sm font-bold transition-all cursor-pointer ${f.travel.includes(t) ? "bg-primary text-white border-primary" : "bg-white text-slate-500 border-slate-200 hover:border-primary"}`}>{t}</button>
                    ))}
                  </div>
                </Field>
                <Field text="Can you iron?">{yesNo("canIron")}</Field>
                <Field text="Happy to work in homes with pets?">{yesNo("okWithPets")}</Field>
                <Field text="Languages you speak"><input type="text" placeholder="e.g. English, Polish" className={input} value={f.languages} onChange={set("languages")} /></Field>
                <Field text="Can you provide references?">{yesNo("canProvideReferences")}</Field>
              </div>

              <Section title="When can you work?" />
              <p className="text-sm text-slate-500 font-medium -mt-3">Type the times you're free each day. Leave a day empty if you can't work it.</p>
              <div className="space-y-4">
                {DAYS.map((day) => (
                  <div key={day} className="grid grid-cols-2 gap-3">
                    <Field text={`${day}: From`}><input type="text" placeholder="e.g. 9am" className={input} value={f.availability[day].from} onChange={setDay(day, "from")} /></Field>
                    <Field text={`${day}: To`}><input type="text" placeholder="e.g. 5pm" className={input} value={f.availability[day].to} onChange={setDay(day, "to")} /></Field>
                  </div>
                ))}
              </div>

              <Section title="Your history" />
              <Field text="Jobs in the past 5 years"><textarea rows={4} placeholder="Employer, job, and dates for each job" className={`${input} resize-none`} value={f.jobHistory} onChange={set("jobHistory")} /></Field>

              {isUK && (
                <>
                  <Section title="Right to work & tax" />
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
                </>
              )}

              <Section title="Your CV" />
              <p className="text-sm text-slate-500 font-medium -mt-3">Just your CV for now. After you apply, we'll email you a link to send your ID and other documents.</p>
              <div className="space-y-3">
                {FILES.map((d) => (
                  <div key={d.key} className="relative group">
                    <input type="file" accept={d.accept} aria-label={d.label} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" onChange={(e) => setFiles((o) => ({ ...o, [d.key]: e.target.files[0] || null }))} />
                    <div className={`p-4 border-2 border-dashed rounded-3xl flex items-center gap-4 transition-all ${files[d.key] ? "border-primary bg-primary/5" : "border-slate-200 bg-white group-hover:border-primary group-hover:bg-primary/5"}`}>
                      <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${files[d.key] ? "bg-white text-primary" : "bg-slate-50 text-slate-300 group-hover:text-primary"}`}>
                        {files[d.key] ? <CheckCircle2 size={22} /> : <Upload size={22} />}
                      </div>
                      <div className="min-w-0">
                        <p className="font-black text-primary-dark text-sm">{d.label}{d.required && <span className="text-rose-400">*</span>}</p>
                        <p className="text-xs text-slate-400 font-bold truncate">{files[d.key] ? files[d.key].name : "Tap to upload · PDF or Word, max 10MB"}</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <Section title="Anything else" />
              <div className="grid sm:grid-cols-2 gap-5">
                <Field text="How did you hear about us?">{choose("heardAboutUs", HEARD)}</Field>
                <Field text="Message (optional)" wide><textarea rows={3} placeholder="Anything else you'd like us to know" className={`${input} resize-none`} value={f.additionalNotes} onChange={set("additionalNotes")} /></Field>
              </div>

              {note && (
                <div className="p-6 rounded-3xl bg-primary/5 border border-primary/10 flex gap-4">
                  <ShieldCheck className="text-primary shrink-0 mt-0.5" size={20} />
                  <p className="text-sm text-slate-600 font-medium leading-relaxed"><RichText text={note} /></p>
                </div>
              )}
              <label className="flex items-start gap-3 text-sm text-slate-600 font-medium cursor-pointer">
                <input type="checkbox" checked={f.consent} onChange={(e) => setF((o) => ({ ...o, consent: e.target.checked }))} className="mt-1 w-4 h-4 accent-primary" />
                <span>I agree that Cleaniq Services can keep these details to review my application, as explained in the <Link to="/privacy" className="text-primary font-bold underline">privacy policy</Link>.<span className="text-rose-400">*</span></span>
              </label>
              <button type="submit" disabled={isSubmitting} className="btn-primary w-full py-5 text-base shadow-2xl shadow-primary/20 disabled:opacity-70">{buttonLabel || "Submit Application"}</button>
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
  ApplyForm: ApplyFormBlock,
};
