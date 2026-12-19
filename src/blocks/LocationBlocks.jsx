// Location page blocks (/locations/<area>). Each area's page is a list of these blocks in
// src/content/locations/<area>.json, edited with drag and drop in /content-admin. "{area}" in any
// text is replaced with the area's name (e.g. "Cleaners in {area}" → "Cleaners in Salford").
import { useContext, useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { Link } from "react-router-dom";
import { MapPin, CheckCircle2, ArrowRight, Home as HomeIcon, Repeat, CalendarCheck, Sparkles } from "lucide-react";
import { SERVICE_PAGES, servicePagePath } from "../utils/servicePages";
import { AREAS } from "../utils/areas";
import { useGoogleReviews } from "../utils/googleReviews";
import BeforeAfter from "../component/BeforeAfter";
import { BlockButton, RichText } from "./BlockLink";
import { imageUrl } from "./blockUtils";
import { PickedIcon } from "./icons";

import { AreaContext } from "./areaContext";

const list = (v) => (Array.isArray(v) ? v : []);
const str = (p) => (typeof p === "string" ? p : p?.text || "");

/** Replaces {area} (and {rating}) in the block's text. */
function useArea() {
  const area = useContext(AreaContext);
  const g = useGoogleReviews();
  // Text typed straight into the page in the editor arrives as an editable element: leave it as is.
  const t = (s) => (s != null && typeof s === "object" ? s : String(s ?? "").replaceAll("{area}", area.name).replaceAll("{rating}", g.rating));
  return { ...area, t };
}

// Every location block sits in the page's centred column, 48px apart.
const Box = ({ children, className = "" }) => <div className={`max-w-5xl mx-auto px-6 mb-12 ${className}`}>{children}</div>;

/* ── Breadcrumb + top banner ─────────────────────────────────────── */
// Each area page picks one of these designs (content admin → Area page top → Design) and shows a
// real photo of the area, credited to its photographer (free licence photos from Wikimedia Commons).
// eslint-disable-next-line react-refresh/only-export-components
export const AREA_DESIGNS = [
  ["cinema", "Cinematic: full photo, text in the middle"],
  ["cinema-left", "Cinematic: full photo, text on the left"],
  ["cinema-mosaic", "Cinematic: dark, text beside three area photos"],
  ["card", "Card: white box, points on the right"],
  ["banner", "Banner: full-width area photo"],
  ["split", "Split: text left, area photo right"],
  ["stacked", "Stacked: area photo on top, text box below"],
  ["dark", "Dark: green box with an arched area photo"],
];

function Crumbs({ name, light }) {
  return (
    <div className={`flex items-center gap-2 text-xs font-black uppercase tracking-widest ${light ? "text-white/70" : "text-slate-400"}`}>
      <Link to="/" className={`${light ? "hover:text-white" : "hover:text-primary"} transition-colors flex items-center gap-1`}><HomeIcon size={12} /> Home</Link>
      <span>/</span>
      <span className={light ? "text-white" : "text-primary-dark"}>Locations</span>
      <span>/</span>
      <span className={`${light ? "text-white/80" : "text-slate-500"} truncate max-w-[200px]`}>{name}</span>
    </div>
  );
}

function PhotoCredit({ credit, creditUrl, light, className = "" }) {
  if (!credit) return null;
  const cls = `text-[10px] leading-tight ${light ? "text-white/60 hover:text-white" : "text-slate-400 hover:text-slate-600"} ${className}`;
  return creditUrl
    ? <a href={creditUrl} target="_blank" rel="noopener noreferrer nofollow" className={cls}>Photo: {credit}</a>
    : <p className={cls}>Photo: {credit}</p>;
}

// Each area page has its own accent colour (content admin → Area page top → Accent colour).
// eslint-disable-next-line react-refresh/only-export-components
export const AREA_ACCENTS = [["emerald", "Emerald"], ["teal", "Teal"], ["amber", "Gold"], ["lime", "Lime"]];
const ACCENT = {
  emerald: { text: "text-emerald-300", bg: "bg-emerald-400", soft: "bg-emerald-400/15 text-emerald-200", dark: "text-emerald-700", ring: "ring-emerald-300/40", btn: "!bg-emerald-500 hover:!bg-emerald-400" },
  teal: { text: "text-teal-300", bg: "bg-teal-400", soft: "bg-teal-400/15 text-teal-100", dark: "text-teal-700", ring: "ring-teal-300/40", btn: "!bg-teal-500 hover:!bg-teal-400" },
  amber: { text: "text-amber-300", bg: "bg-amber-400", soft: "bg-amber-400/15 text-amber-100", dark: "text-amber-700", ring: "ring-amber-300/40", btn: "!bg-emerald-500 hover:!bg-emerald-400" },
  lime: { text: "text-lime-300", bg: "bg-lime-400", soft: "bg-lime-400/15 text-lime-100", dark: "text-lime-700", ring: "ring-lime-300/40", btn: "!bg-emerald-500 hover:!bg-emerald-400" },
};
const accentOf = (a) => ACCENT[a] || ACCENT.emerald;
// Fade-and-rise as a part scrolls into view (once); nothing moves with reduced motion.
const rise = (still, i = 0) => (still ? {} : {
  initial: { opacity: 0, y: 40 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, amount: 0.2 },
  transition: { duration: 0.75, delay: i * 0.1, ease: [0.22, 1, 0.36, 1] },
});
/** A photo that drifts slowly inside its frame as the page scrolls. */
function DriftPhoto({ src, alt, className = "", strength = 8 }) {
  const ref = useRef(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], still ? ["0%", "0%"] : [`-${strength}%`, `${strength}%`]);
  return (
    <div ref={ref} className={`relative overflow-hidden ${className}`}>
      <motion.img src={src} alt={alt} loading="lazy" style={{ y }} className="absolute inset-x-0 -top-[10%] h-[120%] w-full object-cover" />
    </div>
  );
}

export function AreaHeroBlock({ design, photo, photoAlt, photoCredit, photoCreditUrl, badge, heading, highlight, tagline, text, buttons, whyTitle, whyPoints, accent, photo2, photo2Alt, photo3, photo3Alt }) {
  const { name, t } = useArea();
  const img = imageUrl(photo);
  const kind = img && AREA_DESIGNS.some(([k]) => k === design) ? design : "card";
  const alt = t(photoAlt) || `${name}, Greater Manchester`;
  const title = (dark) => (
    <h1 className={`text-3xl md:text-5xl font-extrabold tracking-tight leading-tight ${dark ? "text-white" : "text-primary-dark"}`}>
      {t(heading)}{highlight ? <> <span className={dark ? "text-emerald-300" : "text-primary"}>{t(highlight)}</span></> : null}
    </h1>
  );
  const badgeEl = (dark) => badge && (
    <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-black uppercase tracking-widest ${dark ? "bg-white/15 text-white backdrop-blur" : "bg-primary/10 text-primary"}`}>
      <MapPin size={14} /> {t(badge)}
    </div>
  );
  const copy = (dark) => (
    <>
      {tagline && <p className={`text-sm md:text-base font-extrabold uppercase tracking-wider ${dark ? "text-white/70" : "text-slate-500"}`}>{t(tagline)}</p>}
      {text && <p className={`font-medium leading-relaxed ${dark ? "text-white/85" : "text-slate-600"}`}><RichText text={t(text)} /></p>}
      {list(buttons).length > 0 && (
        <div className="flex flex-col sm:flex-row gap-3">
          {list(buttons).map((b, i) => <BlockButton key={i} button={{ ...b, label: t(b.label), link: t(b.link), ...(dark && b.style && b.style !== "primary" ? { style: "light" } : {}) }} size="py-4 px-7 text-sm" />)}
        </div>
      )}
    </>
  );
  const points = (dark, row) => list(whyPoints).length > 0 && (
    <div className={row ? "flex flex-wrap gap-2" : "space-y-3 text-left"}>
      {list(whyPoints).map((w, i) => row ? (
        <span key={i} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold ${dark ? "bg-white/10 text-white" : "bg-slate-50 border border-slate-200 text-slate-700"}`}>
          <PickedIcon name={w.icon} size={14} className={dark ? "text-emerald-300" : "text-emerald-500"} />{t(w.text)}
        </span>
      ) : (
        <div key={i} className="flex items-center gap-3"><PickedIcon name={w.icon} size={16} className={dark ? "text-emerald-300" : "text-emerald-500"} /><span className={`text-xs font-bold ${dark ? "text-white/90" : "text-slate-600"}`}>{t(w.text)}</span></div>
      ))}
    </div>
  );

  const ac = accentOf(accent);
  const cinemaButtons = list(buttons).length > 0 && (
    <div className="flex flex-col sm:flex-row gap-3">
      {list(buttons).map((b, i) => (
        <BlockButton key={i} size="py-4 px-8 text-base shadow-2xl shadow-black/40"
          className={!b.style || b.style === "primary" ? ac.btn : ""}
          button={{ ...b, label: t(b.label), link: t(b.link), ...(b.style && b.style !== "primary" ? { style: "light" } : {}) }} />
      ))}
    </div>
  );
  const cinemaTitle = (
    <h1 className="text-[2.4rem] leading-[1.02] sm:text-6xl md:text-7xl font-extrabold tracking-tighter text-white [text-shadow:0_4px_30px_rgba(0,0,0,0.55)]">
      {t(heading)}{highlight ? <> <span className={ac.text}>{t(highlight)}</span></> : null}
    </h1>
  );
  const cinemaBadge = badge && (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/30 px-4 py-2 text-[11px] font-black uppercase tracking-[0.2em] text-white backdrop-blur-md">
      <MapPin size={14} className={ac.text} /> {t(badge)}
    </span>
  );
  const cinemaPills = list(whyPoints).length > 0 && (
    <div className="flex flex-wrap gap-2">
      {list(whyPoints).map((w, i) => (
        <span key={i} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white backdrop-blur-md">
          <PickedIcon name={w.icon} size={14} className={ac.text} />{t(w.text)}
        </span>
      ))}
    </div>
  );

  if (kind === "cinema" || kind === "cinema-left") {
    const left = kind === "cinema-left";
    return (
      <div className="-mt-36 mb-0">
        <section className="relative min-h-[92vh] flex items-end overflow-hidden bg-[#03241a]">
          <DriftPhoto src={img} alt={alt} className="!absolute inset-0" strength={6} />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#03241a] via-[#03241a]/55 to-black/35" />
          {left && <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#03241a]/90 via-[#03241a]/40 to-transparent" />}
          <div className={`relative w-full max-w-6xl mx-auto px-5 md:px-6 pt-44 pb-16 md:pb-24 ${left ? "" : "text-center"}`}>
            <div className={`space-y-6 ${left ? "max-w-2xl" : "max-w-4xl mx-auto"}`}>
              <div className={left ? "" : "flex justify-center"}><Crumbs name={name} light /></div>
              {cinemaBadge}
              {cinemaTitle}
              {tagline && <p className="text-sm md:text-base font-extrabold uppercase tracking-[0.2em] text-white/75">{t(tagline)}</p>}
              {text && <p className={`text-base md:text-xl leading-relaxed text-white/90 [text-shadow:0_2px_18px_rgba(0,0,0,0.5)] ${left ? "" : "max-w-2xl mx-auto"}`}><RichText text={t(text)} linkClass={`font-bold ${ac.text} hover:underline`} /></p>}
              <div className={left ? "" : "flex justify-center"}>{cinemaButtons}</div>
              <div className={left ? "" : "flex justify-center"}>{cinemaPills}</div>
            </div>
            <PhotoCredit credit={photoCredit} creditUrl={photoCreditUrl} light className={`mt-10 inline-block ${left ? "" : ""}`} />
          </div>
        </section>
      </div>
    );
  }

  if (kind === "cinema-mosaic") {
    const p2 = imageUrl(photo2);
    const p3 = imageUrl(photo3);
    return (
      <div className="-mt-36 mb-0">
        <section className="relative overflow-hidden bg-[#03241a] pt-44 pb-16 md:pb-24">
          <div className="pointer-events-none absolute -left-40 top-20 h-[30rem] w-[30rem] rounded-full bg-emerald-500/15 blur-3xl" />
          <div className="relative max-w-6xl mx-auto px-5 md:px-6 grid lg:grid-cols-[1.05fr_1fr] gap-12 items-center">
            <div className="space-y-6">
              <Crumbs name={name} light />
              {cinemaBadge}
              {cinemaTitle}
              {tagline && <p className="text-sm md:text-base font-extrabold uppercase tracking-[0.2em] text-white/70">{t(tagline)}</p>}
              {text && <p className="text-base md:text-lg leading-relaxed text-white/85"><RichText text={t(text)} linkClass={`font-bold ${ac.text} hover:underline`} /></p>}
              {cinemaButtons}
              {cinemaPills}
            </div>
            <div className="grid grid-cols-2 grid-rows-2 gap-3 h-[26rem] md:h-[34rem]">
              <DriftPhoto src={img} alt={alt} className="row-span-2 rounded-[32px] shadow-2xl shadow-black/50" />
              {p2 ? <DriftPhoto src={p2} alt={t(photo2Alt) || name} className="rounded-[32px] shadow-2xl shadow-black/50" /> : <div className="rounded-[32px] bg-white/5" />}
              {p3 ? <DriftPhoto src={p3} alt={t(photo3Alt) || name} className="rounded-[32px] shadow-2xl shadow-black/50" /> : <div className="rounded-[32px] bg-white/5" />}
            </div>
          </div>
          <div className="relative max-w-6xl mx-auto px-5 md:px-6"><PhotoCredit credit={photoCredit} creditUrl={photoCreditUrl} light className="mt-8 inline-block" /></div>
        </section>
      </div>
    );
  }

  if (kind === "banner") {
    return (
      <div className="-mt-36 mb-12">
        <div className="relative min-h-[620px] flex items-end bg-slate-900 bg-cover bg-center pt-40 pb-14"
          style={{ backgroundImage: `linear-gradient(to top, rgba(3, 30, 22, 0.95), rgba(3, 30, 22, 0.55) 55%, rgba(3, 30, 22, 0.35)), url(${img})` }}>
          <span role="img" aria-label={alt} />
          <div className="max-w-5xl mx-auto px-6 w-full">
            <div className="mb-10"><Crumbs name={name} light /></div>
            <div className="grid md:grid-cols-[1.6fr_1fr] gap-8 items-end">
              <div className="space-y-6">{badgeEl(true)}{title(true)}{copy(true)}</div>
              {list(whyPoints).length > 0 && (
                <div className="rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-md">
                  {whyTitle && <h3 className="text-sm font-black text-white uppercase tracking-widest mb-4">{t(whyTitle)}</h3>}
                  {points(true)}
                </div>
              )}
            </div>
            <PhotoCredit credit={photoCredit} creditUrl={photoCreditUrl} light className="mt-8 inline-block" />
          </div>
        </div>
      </div>
    );
  }

  if (kind === "split") {
    return (
      <Box className="space-y-10">
        <Crumbs name={name} />
        <div className="grid md:grid-cols-2 gap-10 items-center">
          <div className="space-y-6">{badgeEl(false)}{title(false)}{copy(false)}</div>
          <figure>
            <img src={img} alt={alt} width="1200" height="900" className="w-full aspect-[4/3] object-cover rounded-[40px] shadow-xl shadow-slate-300/50" />
            <PhotoCredit credit={photoCredit} creditUrl={photoCreditUrl} className="mt-2 block text-right" />
          </figure>
        </div>
        {list(whyPoints).length > 0 && (
          <div className="flex flex-col md:flex-row md:items-center gap-4 rounded-3xl bg-white border border-slate-200 p-5 shadow-sm">
            {whyTitle && <h3 className="text-sm font-black text-primary-dark uppercase tracking-widest shrink-0">{t(whyTitle)}</h3>}
            {points(false, true)}
          </div>
        )}
      </Box>
    );
  }

  if (kind === "stacked") {
    return (
      <Box className="space-y-8">
        <Crumbs name={name} />
        <figure className="relative">
          <img src={img} alt={alt} width="1600" height="700" className="w-full h-72 md:h-[26rem] object-cover rounded-[40px]" />
          <div className="absolute left-6 top-6">{badgeEl(true)}</div>
          <PhotoCredit credit={photoCredit} creditUrl={photoCreditUrl} light className="absolute right-6 bottom-24 md:bottom-28" />
        </figure>
        <div className="relative -mt-24 mx-3 md:mx-10 bg-white border border-slate-200 rounded-[36px] p-8 md:p-12 shadow-xl shadow-slate-200/60 grid md:grid-cols-[1.5fr_1fr] gap-8">
          <div className="space-y-6">{title(false)}{copy(false)}</div>
          {list(whyPoints).length > 0 && (
            <div className="self-start bg-emerald-50/60 border border-emerald-100 rounded-3xl p-6">
              {whyTitle && <h3 className="text-sm font-black text-primary-dark uppercase tracking-widest mb-4">{t(whyTitle)}</h3>}
              {points(false)}
            </div>
          )}
        </div>
      </Box>
    );
  }

  if (kind === "dark") {
    return (
      <Box className="space-y-8">
        <Crumbs name={name} />
        <div className="relative overflow-hidden rounded-[48px] bg-gradient-to-br from-[#04261c] via-[#0b4433] to-[#04261c] p-8 md:p-14 text-white grid md:grid-cols-[1.4fr_1fr] gap-10 items-center">
          <div aria-hidden="true" className="absolute -top-24 -left-24 h-72 w-72 rounded-full bg-emerald-400/15 blur-3xl" />
          <div className="relative space-y-6">
            {badgeEl(true)}{title(true)}{copy(true)}
            {list(whyPoints).length > 0 && <div className="pt-2">{points(true, true)}</div>}
          </div>
          <figure className="relative">
            <img src={img} alt={alt} width="900" height="1100" className="w-full aspect-[4/5] object-cover rounded-t-[999px] rounded-b-[36px] ring-4 ring-white/10" />
            <PhotoCredit credit={photoCredit} creditUrl={photoCreditUrl} light className="mt-2 block text-center" />
          </figure>
        </div>
      </Box>
    );
  }

  // card (the original look)
  return (
    <Box className="space-y-12">
      <Crumbs name={name} />
      <div className="bg-white border border-slate-200 rounded-[48px] p-8 md:p-16 shadow-xl shadow-slate-100/50 relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-8">
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-bl-[100px] pointer-events-none" />
        <div className="space-y-6 relative z-10 md:w-2/3">{badgeEl(false)}{title(false)}{copy(false)}</div>
        {list(whyPoints).length > 0 && (
          <div className="md:w-1/3 w-full bg-slate-50 p-6 rounded-3xl border border-slate-100 relative z-10 text-center">
            {whyTitle && <h3 className="text-sm font-black text-primary-dark uppercase tracking-widest mb-4">{t(whyTitle)}</h3>}
            {points(false)}
          </div>
        )}
      </div>
    </Box>
  );
}

/* ── Life in the area: lifestyle, culture and green spaces, with real photos of the area ── */
// eslint-disable-next-line react-refresh/only-export-components
export const AREA_LIFE_DESIGNS = [
  ["zigzag", "Zig-zag: big photos and text taking turns"],
  ["bands", "Photo bands: each part over a full-width photo"],
  ["dark", "Dark cards: photo cards side by side"],
];
export function AreaLifeBlock({ design, accent, label, heading, intro, chapters }) {
  const { t } = useArea();
  const still = useReducedMotion();
  const ac = accentOf(accent);
  const items = list(chapters).filter((c) => c?.title || c?.text);
  const credit = (c, light) => <PhotoCredit credit={c.photoCredit} creditUrl={c.photoCreditUrl} light={light} className="mt-2 inline-block" />;
  const head = (dark) => (
    <motion.div {...rise(still)} className="max-w-3xl mx-auto text-center mb-14 md:mb-20 px-5">
      {label && <p className={`text-xs font-black uppercase tracking-[0.35em] mb-4 ${dark ? ac.text : ac.dark}`}>{t(label)}</p>}
      <h2 className={`text-[2rem] leading-[1.05] md:text-6xl font-extrabold tracking-tighter ${dark ? "text-white" : "text-primary-dark"}`}>{t(heading)}</h2>
      {intro && <p className={`mt-5 text-base md:text-xl leading-relaxed ${dark ? "text-white/75" : "text-slate-600"}`}><RichText text={t(intro)} /></p>}
    </motion.div>
  );

  if (design === "bands") {
    return (
      <section className="bg-[#03241a] pt-20 md:pt-28">
        {head(true)}
        {items.map((c, i) => {
          const right = i % 2 === 1;
          return (
            <div key={i} className="relative min-h-[80vh] flex items-center overflow-hidden">
              {imageUrl(c.photo) && <DriftPhoto src={imageUrl(c.photo)} alt={t(c.photoAlt) || t(c.title)} className="!absolute inset-0" strength={10} />}
              <div className={`pointer-events-none absolute inset-0 ${right ? "bg-gradient-to-l" : "bg-gradient-to-r"} from-[#03241a]/95 via-[#03241a]/50 to-transparent`} />
              <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[#03241a] to-transparent" />
              <div className={`relative w-full max-w-6xl mx-auto px-5 md:px-6 py-20 flex ${right ? "justify-end" : ""}`}>
                <motion.div {...rise(still)} className="max-w-lg rounded-[32px] border border-white/15 bg-black/30 p-8 md:p-10 backdrop-blur-md shadow-2xl shadow-black/40">
                  {c.tag && <span className={`inline-flex rounded-full px-3.5 py-1.5 text-[11px] font-black uppercase tracking-[0.2em] ${ac.soft}`}>{t(c.tag)}</span>}
                  <h3 className="mt-5 text-3xl md:text-4xl font-extrabold tracking-tight text-white">{t(c.title)}</h3>
                  <p className="mt-4 text-base md:text-lg leading-relaxed text-white/85"><RichText text={t(c.text)} linkClass={`font-bold ${ac.text} hover:underline`} /></p>
                  {credit(c, true)}
                </motion.div>
              </div>
            </div>
          );
        })}
      </section>
    );
  }

  if (design === "dark") {
    return (
      <section className="relative overflow-hidden bg-[#03241a] py-20 md:py-28">
        <div className="pointer-events-none absolute left-1/2 top-0 h-96 w-[60rem] -translate-x-1/2 rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="relative">
          {head(true)}
          <div className={`max-w-6xl mx-auto px-5 md:px-6 grid gap-6 ${items.length >= 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
            {items.map((c, i) => (
              <motion.article key={i} {...rise(still, i)} className="group">
                <div className="relative overflow-hidden rounded-[32px] shadow-2xl shadow-black/50">
                  {imageUrl(c.photo)
                    ? <img src={imageUrl(c.photo)} alt={t(c.photoAlt) || t(c.title)} loading="lazy" className="h-80 md:h-[26rem] w-full object-cover transition-transform duration-[1.2s] group-hover:scale-105" />
                    : <div className="h-80 md:h-[26rem] bg-white/5" />}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
                  {c.tag && <span className={`absolute left-5 top-5 rounded-full px-3.5 py-1.5 text-[11px] font-black uppercase tracking-[0.2em] backdrop-blur-md ${ac.soft}`}>{t(c.tag)}</span>}
                  <h3 className="absolute inset-x-6 bottom-6 text-2xl md:text-3xl font-extrabold tracking-tight text-white [text-shadow:0_2px_20px_rgba(0,0,0,0.6)]">{t(c.title)}</h3>
                </div>
                <p className="mt-5 text-base leading-relaxed text-white/80"><RichText text={t(c.text)} linkClass={`font-bold ${ac.text} hover:underline`} /></p>
                {credit(c, true)}
              </motion.article>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // zigzag
  return (
    <section className="relative overflow-hidden bg-slate-50 py-20 md:py-28">
      {head(false)}
      <div className="max-w-6xl mx-auto px-5 md:px-6 space-y-20 md:space-y-28">
        {items.map((c, i) => (
          <div key={i} className={`grid md:grid-cols-2 gap-10 md:gap-16 items-center ${i % 2 ? "md:[&>*:first-child]:order-2" : ""}`}>
            <motion.figure {...rise(still)}>
              {imageUrl(c.photo) && <DriftPhoto src={imageUrl(c.photo)} alt={t(c.photoAlt) || t(c.title)} className="aspect-[4/3] rounded-[36px] shadow-2xl shadow-slate-400/40" />}
              {credit(c, false)}
            </motion.figure>
            <motion.div {...rise(still, 1)}>
              <span className="block text-7xl md:text-8xl font-black leading-none tracking-tighter text-slate-100">{String(i + 1).padStart(2, "0")}</span>
              {c.tag && <p className={`-mt-4 text-xs font-black uppercase tracking-[0.3em] ${ac.dark}`}>{t(c.tag)}</p>}
              <h3 className="mt-3 text-3xl md:text-4xl font-extrabold tracking-tight text-primary-dark">{t(c.title)}</h3>
              <p className="mt-4 text-base md:text-lg leading-relaxed text-slate-600"><RichText text={t(c.text)} /></p>
            </motion.div>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── The rest of the area page: one cinematic style, full-width sections ── */
// Small label + big heading used by every section below.
function Head({ label, heading, text, dark, center, still }) {
  return (
    <motion.div {...rise(still)} className={`mb-12 md:mb-16 ${center ? "text-center max-w-3xl mx-auto" : "max-w-3xl"}`}>
      {label && <p className={`text-xs font-black uppercase tracking-[0.35em] mb-4 ${dark ? "text-emerald-300" : "text-emerald-700"}`}>{label}</p>}
      <h2 className={`text-[2rem] leading-[1.05] md:text-5xl lg:text-6xl font-extrabold tracking-tighter ${dark ? "text-white" : "text-primary-dark"}`}>{heading}</h2>
      {text && <p className={`mt-5 text-base md:text-xl leading-relaxed ${dark ? "text-white/75" : "text-slate-600"}`}>{text}</p>}
    </motion.div>
  );
}
const Wide = ({ children, className = "" }) => <div className={`max-w-6xl mx-auto px-5 md:px-6 ${className}`}>{children}</div>;

// Text, services and the booking card. Area pages show photos of the area only, not of our jobs.
export function AreaAboutBlock({ heading, paragraphs, servicesTitle, services, cardTitle, cardText, cardButton, helpLabel, phone }) {
  const { t } = useArea();
  const still = useReducedMotion();
  const paras = list(paragraphs).map((p) => t(str(p))).filter(Boolean);
  return (
    <section className="bg-white py-20 md:py-28">
      <Wide className="grid lg:grid-cols-[1.5fr_1fr] gap-12 lg:gap-16 items-start">
        <div>
          <motion.h2 {...rise(still)} className="text-[2rem] leading-[1.05] md:text-6xl font-extrabold tracking-tighter text-primary-dark">{t(heading)}</motion.h2>
          {paras[0] && <motion.p {...rise(still, 1)} className="mt-8 text-xl md:text-2xl leading-relaxed text-slate-800 font-medium"><RichText text={paras[0]} /></motion.p>}
          <div className="mt-6 space-y-5 border-l-4 border-emerald-400 pl-6">
            {paras.slice(1).map((p, i) => <motion.p key={i} {...rise(still, i + 2)} className="text-base md:text-lg leading-relaxed text-slate-600"><RichText text={p} /></motion.p>)}
          </div>
          {list(services).length > 0 && (
            <motion.div {...rise(still, 3)} className="mt-10">
              {servicesTitle && <p className="text-xs font-black uppercase tracking-[0.3em] text-emerald-700 mb-4">{t(servicesTitle).replace(/:$/, "")}</p>}
              <div className="flex flex-wrap gap-2.5">
                {list(services).map((svc, i) => (
                  <span key={i} className="inline-flex items-center gap-2 rounded-full bg-primary-dark px-5 py-3 text-sm font-bold text-white">
                    <CheckCircle2 size={16} className="text-emerald-300" />{t(str(svc))}
                  </span>
                ))}
              </div>
            </motion.div>
          )}
        </div>
        <motion.aside {...rise(still, 1)} className="lg:sticky lg:top-32 space-y-4">
          <div className="relative overflow-hidden rounded-[36px] bg-[#03241a] p-8 md:p-10 text-white shadow-2xl shadow-[#03241a]/30">
            <div aria-hidden="true" className="absolute -right-20 -top-20 h-60 w-60 rounded-full bg-emerald-400/20 blur-3xl" />
            <p className="relative text-xs font-black uppercase tracking-[0.3em] text-emerald-300">Book in 60 seconds</p>
            <h3 className="relative mt-3 text-3xl font-extrabold tracking-tight">{t(cardTitle)}</h3>
            {cardText && <p className="relative mt-2 text-white/75">{t(cardText)}</p>}
            {cardButton && <BlockButton button={{ ...cardButton, label: t(cardButton.label), style: "primary" }} size="relative mt-8 w-full py-4 text-base" className="!bg-emerald-500 hover:!bg-emerald-400" />}
            {phone && (
              <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="relative mt-6 flex items-center justify-between gap-3 border-t border-white/10 pt-6 text-white/80 hover:text-white">
                <span className="text-xs font-black uppercase tracking-[0.2em]">{t(helpLabel) || "Need help?"}</span>
                <span className="text-lg font-extrabold">{phone}</span>
              </a>
            )}
          </div>
        </motion.aside>
      </Wide>
    </section>
  );
}

/* Every service, linking to its page (kept for older pages; the services band below replaces it). */
const SERVICE_ICONS = [Repeat, CalendarCheck, Sparkles];
export function AreaServicesBlock({ heading, text, linkText }) {
  const { t } = useArea();
  const still = useReducedMotion();
  return (
    <section className="bg-white py-20 md:py-28">
      <Wide>
        <Head heading={t(heading)} text={t(text)} still={still} />
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {SERVICE_PAGES.map((p, i) => {
            const Icon = SERVICE_ICONS[i % SERVICE_ICONS.length];
            return (
              <Link key={p.slug} to={servicePagePath(p.slug)} className="group flex flex-col rounded-[28px] border border-slate-200 p-7 hover:border-emerald-300 transition-colors">
                <Icon size={26} className="text-emerald-600" />
                <span className="mt-5 text-xl font-extrabold text-primary-dark">{t(String(linkText || "{service} in {area}").replaceAll("{service}", p.name))}</span>
              </Link>
            );
          })}
        </div>
      </Wide>
    </section>
  );
}

/* Dark services band: every service with why it suits homes here, plus good-to-know points. */
export function AreaGuideBlock({ popularTitle, popularText, popular, goodTitle, goodToKnow }) {
  const { name, t } = useArea();
  const still = useReducedMotion();
  const why = Object.fromEntries(list(popular).map((p) => [p.slug, t(p.why)]));
  return (
    <section className="relative overflow-hidden bg-[#03241a] py-20 md:py-28">
      <div aria-hidden="true" className="pointer-events-none absolute -left-40 top-0 h-[32rem] w-[32rem] rounded-full bg-emerald-500/10 blur-3xl" />
      <Wide className="relative">
        <Head dark label={`Cleaners in ${name}`} heading={t(popularTitle)} text={t(popularText)} still={still} />
        <div className="grid md:grid-cols-3 gap-5">
          {SERVICE_PAGES.map((svc, i) => {
            const Icon = SERVICE_ICONS[i % SERVICE_ICONS.length];
            return (
              <motion.div key={svc.slug} {...rise(still, i)}>
                <Link to={servicePagePath(svc.slug)} className="group flex h-full flex-col rounded-[32px] border border-white/10 bg-white/[0.05] p-8 backdrop-blur-md hover:border-emerald-300/50 hover:bg-white/[0.09] transition-all">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-400 text-[#03241a]"><Icon size={26} /></span>
                  <h3 className="mt-6 text-2xl font-extrabold tracking-tight text-white">{svc.name} in {name}</h3>
                  <p className="mt-3 text-base leading-relaxed text-white/75">{why[svc.slug] || `Book our ${name} cleaners for ${svc.name.toLowerCase()}.`}</p>
                  <span className="mt-auto pt-8 inline-flex items-center gap-2 text-sm font-bold text-emerald-300">Prices and what&apos;s included <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" /></span>
                </Link>
              </motion.div>
            );
          })}
        </div>
        {list(goodToKnow).length > 0 && (
          <motion.div {...rise(still, 3)} className="mt-14 rounded-[32px] border border-white/10 bg-black/20 p-8 md:p-10">
            <h3 className="text-xl md:text-2xl font-extrabold text-white">{t(goodTitle)}</h3>
            <ul className="mt-6 grid md:grid-cols-2 gap-x-10 gap-y-4">
              {list(goodToKnow).map((x, i) => (
                <li key={i} className="flex gap-4 text-base leading-relaxed text-white/80">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-400/15 text-xs font-black text-emerald-300">{i + 1}</span>
                  <span>{t(str(x))}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </Wide>
    </section>
  );
}

/* Homes here and what they need: editorial text, numbered tips, postcode chips. */
export function AreaHomesBlock({ heading, text, tipsTitle, tips, postcodesLabel, postcodes }) {
  const { t } = useArea();
  const still = useReducedMotion();
  return (
    <section className="bg-white py-20 md:py-28">
      <Wide className="grid lg:grid-cols-2 gap-12 lg:gap-20">
        <div>
          <Head heading={t(heading)} still={still} />
          {text && <motion.p {...rise(still, 1)} className="-mt-6 text-lg md:text-xl leading-relaxed text-slate-600"><RichText text={t(text)} /></motion.p>}
          {list(postcodes).length > 0 && (
            <motion.div {...rise(still, 2)} className="mt-10">
              <p className="text-xs font-black uppercase tracking-[0.3em] text-emerald-700 mb-4">{t(postcodesLabel).replace(/:$/, "")}</p>
              <div className="flex flex-wrap gap-2">
                {list(postcodes).map((pc, i) => <span key={i} className="rounded-xl border-2 border-primary-dark px-4 py-2 text-base font-black text-primary-dark">{str(pc)}</span>)}
              </div>
            </motion.div>
          )}
        </div>
        {list(tips).length > 0 && (
          <div>
            <motion.h3 {...rise(still)} className="text-xs font-black uppercase tracking-[0.3em] text-emerald-700 mb-6">{t(tipsTitle)}</motion.h3>
            <ol className="space-y-4">
              {list(tips).map((tip, i) => (
                <motion.li key={i} {...rise(still, i + 1)} className="flex gap-5 rounded-[28px] bg-slate-50 p-6 md:p-7">
                  <span className="text-4xl font-black leading-none tracking-tighter text-emerald-500">{String(i + 1).padStart(2, "0")}</span>
                  <span className="text-base md:text-lg leading-relaxed text-slate-700">{t(str(tip))}</span>
                </motion.li>
              ))}
            </ol>
          </div>
        )}
      </Wide>
    </section>
  );
}

/* Before & after photos (no longer used on area pages: they show the area, not our jobs). */
export function AreaBeforeAfterBlock({ title, limit }) {
  const { t } = useArea();
  return <Wide className="py-16"><BeforeAfter {...(title ? { title: t(title) } : {})} limit={Number(limit) || 3} /></Wide>;
}

/* Nearby neighbourhoods. */
export function AreaNearbyBlock({ heading, text, prefix, places }) {
  const { t } = useArea();
  const still = useReducedMotion();
  if (!list(places).length) return null;
  return (
    <section className="bg-slate-50 py-20 md:py-28">
      <Wide>
        <Head heading={t(heading)} text={t(text)} center still={still} />
        <div className="flex flex-wrap justify-center gap-3">
          {list(places).map((n, i) => (
            <motion.span key={i} {...rise(still, i % 6)} className="inline-flex items-center gap-2.5 rounded-full bg-white px-6 py-4 text-base font-bold text-primary-dark shadow-lg shadow-slate-200/60">
              <MapPin size={18} className="text-emerald-600" /> {t(prefix ?? "Cleaners in")} {str(n)}
            </motion.span>
          ))}
        </div>
      </Wide>
    </section>
  );
}

/* FAQs: heading on the left, questions on the right (also tells Google about them). */
export function AreaFaqBlock({ label, heading, faqs }) {
  const { t } = useArea();
  const still = useReducedMotion();
  const items = list(faqs).filter((f) => f?.q);
  return (
    <section className="bg-white py-20 md:py-28">
      <script type="application/ld+json">
        {JSON.stringify({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: items.map((f) => ({ "@type": "Question", name: t(f.q), acceptedAnswer: { "@type": "Answer", text: t(f.a).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replaceAll("**", "") } })),
        })}
      </script>
      <Wide className="grid lg:grid-cols-[1fr_1.4fr] gap-10 lg:gap-16 items-start">
        <div className="lg:sticky lg:top-32"><Head label={t(label)} heading={t(heading)} still={still} /></div>
        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {items.map((faq, i) => (
            <details key={i} className="group py-2">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-lg md:text-xl font-bold text-primary-dark">
                <span>{t(faq.q)}</span>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-xl font-black text-emerald-700 transition-transform group-open:rotate-45">+</span>
              </summary>
              <div className="pb-6 pr-14 text-base md:text-lg leading-relaxed text-slate-600"><RichText text={t(faq.a)} /></div>
            </details>
          ))}
        </div>
      </Wide>
    </section>
  );
}

/* Links to the other area pages, then a closing photo band to book. */
export function OtherAreasBlock({ heading, prefix }) {
  const { slug, name, t } = useArea();
  const still = useReducedMotion();
  return (
    <section className="relative overflow-hidden bg-[#03241a] pt-20 md:pt-28 pb-24 md:pb-32 -mb-12">
      <Wide className="relative">
        <Head dark heading={t(heading)} still={still} />
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {AREAS.filter((a) => a.slug !== slug).map((a) => (
            <Link key={a.slug} to={`/locations/${a.slug}`} className="group flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-sm md:text-base font-bold text-white hover:border-emerald-300/50 hover:bg-white/[0.08] transition-all">
              <span>{t(prefix ?? "Cleaners in")} {a.name}</span>
              <ArrowRight size={16} className="shrink-0 text-emerald-300 group-hover:translate-x-1 transition-transform" />
            </Link>
          ))}
        </div>
        <motion.div {...rise(still)} className="mt-20 md:mt-28 text-center">
          <h2 className="text-[2.25rem] leading-[1.05] md:text-6xl font-extrabold tracking-tighter text-white">Ready for a cleaner in {name}?</h2>
          <p className="mt-5 text-lg md:text-xl text-white/75">Choose your hours and time, and a vetted local cleaner comes to you.</p>
          <div className="mt-10 flex flex-col sm:flex-row gap-3 justify-center">
            <Link to="/booking" className="inline-flex items-center justify-center gap-2 rounded-full bg-emerald-500 px-10 py-5 text-lg font-bold text-white shadow-2xl shadow-emerald-500/30 hover:bg-emerald-400 transition-colors">Book a cleaner <ArrowRight size={18} /></Link>
            <Link to="/get-a-quote" className="inline-flex items-center justify-center gap-2 rounded-full border-2 border-white/25 px-10 py-5 text-lg font-bold text-white hover:border-white transition-colors">Get a quote</Link>
          </div>
        </motion.div>
      </Wide>
    </section>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const LOCATION_BLOCKS = {
  AreaHero: AreaHeroBlock,
  AreaLife: AreaLifeBlock,
  AreaAbout: AreaAboutBlock,
  AreaServices: AreaServicesBlock,
  AreaGuide: AreaGuideBlock,
  AreaHomes: AreaHomesBlock,
  AreaBeforeAfter: AreaBeforeAfterBlock,
  AreaNearby: AreaNearbyBlock,
  AreaFaq: AreaFaqBlock,
  OtherAreas: OtherAreasBlock,
};
