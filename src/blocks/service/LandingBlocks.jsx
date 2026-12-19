// "Simple" service page design (page setting Design → Simple). Made for people arriving from ads:
// a clear top banner with the live price, then short sections — prices, what's included, the rules,
// the terms in short, how to book, questions. Prices, "What's included" and the cleaning products
// price come live from admin → Services, the same as the customer app.
import { useContext, useEffect, useState } from "react";
import { feeForService } from "../../utils/setupFee";
import { Link } from "react-router-dom";
import { ArrowRight, Check, ShieldCheck, Clock, RefreshCw, MessageCircle, FileText, ChevronRight, ChevronDown, Home as HomeIcon } from "lucide-react";
import { ServiceContext } from "./serviceContext";

const list = (v) => (Array.isArray(v) ? v : []);
const str = (p) => (typeof p === "string" ? p : p?.text || "");
const money = (n) => `£${Number(n).toFixed(2)}`;
const API = import.meta.env.VITE_API_URL;

/** The set-up fee for a new regular clean (admin → Regular Cleans), e.g. £4 per hour of the first clean. */
function useSetupFee() {
  const [fee, setFee] = useState(null);
  useEffect(() => {
    let on = true;
    fetch(`${API}/subscriptions/setup-fee`)
      .then((r) => r.json())
      .then((d) => { if (on && d) setFee(d); })
      .catch(() => {});
    return () => { on = false; };
  }, []);
  return fee;
}

/** Fills in {price}, {supplies} and {setupFee} with the live values from admin. */
function useFill() {
  const ctx = useContext(ServiceContext);
  // This service's own set-up fee (admin → Services), or the main one.
  const fee = feeForService(useSetupFee(), ctx.main);
  const feeText = fee?.enabled && Number(fee.amount) > 0
    ? `${money(fee.amount)}${fee.per === "clean" ? "" : " per hour of your first clean"}`
    : "no set-up fee";
  return (s) =>
    String(s ?? "")
      .replaceAll("{price}", ctx.price || "")
      .replaceAll("{supplies}", ctx.suppliesRate ? money(ctx.suppliesRate) : "£2.50")
      .replaceAll("{setupFee}", feeText);
}

function Label({ children }) {
  if (!children) return null;
  return <p className="text-[11px] font-black uppercase tracking-[0.2em] text-primary mb-3">{children}</p>;
}
function Heading({ children, className = "" }) {
  return <h2 className={`text-2xl sm:text-3xl md:text-4xl font-extrabold text-primary-dark tracking-tight leading-tight ${className}`}>{children}</h2>;
}

/** Top banner: heading, one line, live price, book + WhatsApp buttons, photo. */
export function LandingHero({ s }) {
  const ctx = useContext(ServiceContext);
  const fill = useFill();
  const info = ctx.pageInfo;
  const photo = info ? info.image(1600) : null;
  const points = list(s.heroPoints).map(str).filter(Boolean);
  return (
    <section className="bg-gradient-to-b from-emerald-50/80 to-white pt-28 sm:pt-32 md:pt-36 pb-12 sm:pb-16">
      <div className="max-w-6xl mx-auto px-5 sm:px-8">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 mb-6">
          <Link to="/" className="flex items-center gap-1 hover:text-primary"><HomeIcon size={12} /> Home</Link>
          <ChevronRight size={12} />
          <Link to="/services" className="hover:text-primary">Services</Link>
          <ChevronRight size={12} />
          <span className="text-slate-700">{s.heading}</span>
        </nav>
        <div className="grid md:grid-cols-2 gap-10 md:gap-14 items-center">
          <div>
            {s.badge && <span className="inline-block rounded-full bg-primary/10 text-primary text-xs font-bold px-3.5 py-1.5 mb-5">{fill(s.badge)}</span>}
            <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-dark tracking-tight leading-[1.05]">{fill(s.heading)}</h1>
            {s.tagline && <p className="mt-5 text-lg text-slate-600 leading-relaxed max-w-xl">{fill(s.tagline)}</p>}
            {ctx.price && (
              <p className="mt-6 text-slate-500 font-semibold">
                <span className="text-3xl font-extrabold text-primary-dark">{ctx.price.replace(/^From /, "")}</span>
                {/^From /.test(ctx.price) && <span className="ml-2">from</span>}
              </p>
            )}
            <div className="mt-6 flex flex-col sm:flex-row gap-3">
              <Link to={ctx.bookingLink} className="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary text-white font-bold px-7 py-4 shadow-lg shadow-primary/25 hover:bg-primary-dark transition-colors">
                {fill(s.bookLabel || "Book in 60 seconds")} <ArrowRight size={18} />
              </Link>
              <a href={ctx.quoteLink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-slate-200 bg-white text-slate-700 font-bold px-7 py-4 hover:border-primary hover:text-primary transition-colors">
                <MessageCircle size={18} /> {fill(s.quoteLabel || "Ask us on WhatsApp")}
              </a>
            </div>
            {points.length > 0 && (
              <ul className="mt-7 grid sm:grid-cols-3 gap-2.5">
                {points.map((p, i) => (
                  <li key={i} className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-white"><Check size={12} strokeWidth={3} /></span>
                    {fill(p)}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {photo && (
            <img src={photo} alt={info.imageAlt || ""} width="1200" height="900" className="w-full aspect-[4/3] object-cover rounded-[2rem] shadow-2xl shadow-emerald-900/10" />
          )}
        </div>
      </div>
    </section>
  );
}

/** Live prices for each way the service can be booked (only the ones set in admin). */
export function SvcPrices({ label, heading, text, note }) {
  const ctx = useContext(ServiceContext);
  const fill = useFill();
  const plans = list(ctx.plans);
  const cheapest = plans.length ? Math.min(...plans.map((p) => p.rate)) : 0;
  const hourly = ctx.main?.type !== "flat";
  const book = (id) => (ctx.main?.name ? `/booking?service=${encodeURIComponent(ctx.main.name)}&frequency=${id}` : "/booking");
  return (
    <section>
      <Label>{label}</Label>
      <Heading>{heading}</Heading>
      {text && <p className="mt-3 text-slate-600 text-lg max-w-2xl">{fill(text)}</p>}
      {plans.length > 0 ? (
        <div className={`mt-8 grid gap-4 ${plans.length === 1 ? "max-w-sm" : plans.length === 2 ? "sm:grid-cols-2 max-w-2xl" : "sm:grid-cols-3"}`}>
          {plans.map((p) => {
            const best = plans.length > 1 && p.rate === cheapest;
            return (
              <div key={p.id} className={`relative rounded-3xl p-6 border-2 ${best ? "border-primary bg-primary/[0.04]" : "border-slate-200 bg-white"}`}>
                {best && <span className="absolute -top-3 left-6 rounded-full bg-primary text-white text-[11px] font-black uppercase tracking-wider px-3 py-1">Best price</span>}
                <p className="font-bold text-slate-600">{p.label}</p>
                <p className="mt-2 text-4xl font-extrabold text-primary-dark">{money(p.rate)}<span className="text-base font-bold text-slate-400">{hourly ? " /hour" : ""}</span></p>
                <Link to={book(p.id)} className={`mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl font-bold py-3 transition-colors ${best || plans.length === 1 ? "bg-primary text-white hover:bg-primary-dark" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                  Book {p.label.toLowerCase()} <ArrowRight size={16} />
                </Link>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-6 text-slate-500">Prices are shown when you book.</p>
      )}
      <div className="mt-6 space-y-1.5 text-sm text-slate-500">
        {ctx.suppliesRate > 0 && <p>Want your cleaner to bring cleaning products? Add them for {money(ctx.suppliesRate)} per hour.</p>}
        {note && <p>{fill(note)}</p>}
      </div>
    </section>
  );
}

/** What's included: the same list customers see in the app (admin → Services → What's included). */
export function SvcIncluded({ label, heading, text, items }) {
  const ctx = useContext(ServiceContext);
  const fill = useFill();
  const live = list(ctx.main?.spec).filter((r) => r && (r.title || r.text));
  const rows = live.length ? live : list(items).filter((r) => r && (r.title || r.text));
  return (
    <section>
      <Label>{label}</Label>
      <Heading>{heading}</Heading>
      {text && <p className="mt-3 text-slate-600 text-lg max-w-2xl">{fill(text)}</p>}
      <div className="mt-8 grid sm:grid-cols-2 gap-4">
        {rows.map((r, i) => (
          <div key={i} className="flex gap-4 rounded-2xl bg-slate-50 border border-slate-100 p-5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-white"><Check size={16} strokeWidth={3} /></span>
            <div>
              {r.title && <p className="font-extrabold text-primary-dark">{r.title}</p>}
              {r.text && <p className="text-slate-600 text-sm leading-relaxed mt-0.5">{r.text}</p>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

const RULE_ICONS = [Clock, ShieldCheck, RefreshCw, Check];

/** The rules of the service, as short numbered cards. {supplies} and {setupFee} are filled in live. */
export function SvcRules({ label, heading, text, items }) {
  const fill = useFill();
  const rows = list(items).filter((r) => r && (r.title || r.text));
  return (
    <section>
      <Label>{label}</Label>
      <Heading>{heading}</Heading>
      {text && <p className="mt-3 text-slate-600 text-lg max-w-2xl">{fill(text)}</p>}
      <div className="mt-8 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {rows.map((r, i) => {
          const Icon = RULE_ICONS[i % RULE_ICONS.length];
          return (
            <div key={i} className="rounded-2xl bg-white border border-slate-200 p-6 shadow-sm">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary mb-4"><Icon size={20} /></span>
              {r.title && <p className="font-extrabold text-primary-dark">{fill(r.title)}</p>}
              {r.text && <p className="text-slate-600 text-sm leading-relaxed mt-1.5">{fill(r.text)}</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The terms and conditions in short, with a link to the full Terms page. */
export function SvcTerms({ label, heading, items, linkText }) {
  const fill = useFill();
  const rows = list(items).map(str).filter(Boolean);
  return (
    <section className="rounded-3xl bg-slate-900 text-white p-7 sm:p-10">
      <p className="text-[11px] font-black uppercase tracking-[0.2em] text-emerald-300 mb-3">{label}</p>
      <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{heading}</h2>
      <ul className="mt-6 space-y-3">
        {rows.map((t, i) => (
          <li key={i} className="flex gap-3 text-white/85 leading-relaxed">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-300" />
            <span>{fill(t)}</span>
          </li>
        ))}
      </ul>
      <Link to="/terms" className="mt-7 inline-flex items-center gap-2 font-bold text-emerald-300 hover:text-white">
        <FileText size={16} /> {linkText || "Read our full Terms and Conditions"} <ArrowRight size={16} />
      </Link>
    </section>
  );
}

/** How to book, in a few steps. */
export function SvcSteps({ label, heading, items }) {
  const fill = useFill();
  const rows = list(items).filter((r) => r && (r.title || r.text));
  return (
    <section>
      <Label>{label}</Label>
      <Heading>{heading}</Heading>
      <ol className="mt-8 grid sm:grid-cols-3 gap-4">
        {rows.map((r, i) => (
          <li key={i} className="rounded-2xl bg-emerald-50/70 border border-emerald-100 p-6">
            <span className="text-sm font-black text-primary">0{i + 1}</span>
            <p className="mt-2 font-extrabold text-primary-dark">{fill(r.title)}</p>
            <p className="text-slate-600 text-sm leading-relaxed mt-1">{fill(r.text)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Question({ q, a }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-slate-200 last:border-b-0">
      <button type="button" onClick={() => setOpen(!open)} className="w-full flex items-center justify-between gap-4 py-5 text-left" aria-expanded={open}>
        <span className="font-bold text-slate-800">{q}</span>
        <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform ${open ? "rotate-180 text-primary" : ""}`} />
      </button>
      {/* Always in the HTML (hidden until opened) so Google can read the answer. */}
      <p className="pb-5 text-slate-600 leading-relaxed" hidden={!open}>{a}</p>
    </div>
  );
}

/** Questions and answers with a heading (Google also reads them). */
export function SvcQuestions({ label, heading, items }) {
  const fill = useFill();
  const faqs = list(items).filter((f) => f?.q);
  return (
    <section className="max-w-3xl">
      <Label>{label}</Label>
      <Heading>{heading}</Heading>
      <div className="mt-4">{faqs.map((f, i) => <Question key={i} q={fill(f.q)} a={fill(f.a)} />)}</div>
    </section>
  );
}

/** Last call to book. */
export function SvcCta({ heading, text, buttonLabel }) {
  const ctx = useContext(ServiceContext);
  const fill = useFill();
  return (
    <section className="rounded-3xl bg-primary text-white p-8 sm:p-12 text-center">
      <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight">{fill(heading)}</h2>
      {text && <p className="mt-3 text-white/80 text-lg">{fill(text)}</p>}
      <Link to={ctx.bookingLink} className="mt-7 inline-flex items-center justify-center gap-2 rounded-2xl bg-white text-primary-dark font-bold px-8 py-4 hover:bg-emerald-50 transition-colors">
        {fill(buttonLabel || "Book now")} <ArrowRight size={18} />
      </Link>
    </section>
  );
}
