// Live prices and links for a service page (/services/<slug>), from the booking system's price list.
import { useEffect, useState } from "react";
import { priceNote } from "../../utils/serviceRules";
import { SERVICE_PAGES } from "../../utils/servicePages";

const slugify = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/** The booking-system service that belongs to a page (the main "Base" service, never an add-on). */
export const matchServiceForSlug = (slug, services) => {
  const matches = services.filter((s) => {
    const nameSlug = slugify(s.name);
    return slug.includes(nameSlug) || nameSlug.includes(slug.split("-")[0]);
  });
  return matches.find((s) => s.category === "Base") || matches[0] || null;
};

export const formatPrice = (s) => `£${Number(s.rate).toFixed(2)}${s.type === "hourly" ? " per hour" : ""}`;

/** Price list options whose names contain any of the keywords, cheapest first. */
export const priceListFor = (keywords, services) => {
  const words = (keywords || []).map((k) => String(typeof k === "string" ? k : k?.text || "").toLowerCase()).filter(Boolean);
  if (!words.length) return [];
  const seen = new Set();
  return services
    .filter((s) => Number(s.rate) > 0 && words.some((k) => s.name.toLowerCase().includes(k)))
    .filter((s) => {
      const key = slugify(s.name);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => Number(a.rate) - Number(b.rate));
};

/** Words that pick each page's extra price list options (e.g. carpet: rooms, stairs, upholstery). */
export const PRICE_KEYWORDS = {
};

// The lowest price a service has: one-off or any regular price set in admin (e.g. weekly £18.50).
const lowestRate = (s) => {
  const all = [s?.rate, s?.weeklyRate, s?.fortnightlyRate, s?.monthlyRate, s?.quarterlyRate].map(Number).filter((n) => n > 0);
  return all.length ? Math.min(...all) : null;
};
const cheapestForPage = (slug, services, keywords = PRICE_KEYWORDS[slug]) => {
  const main = matchServiceForSlug(slug, services);
  const options = priceListFor(keywords, services.filter((s) => s !== main));
  return [main, ...options].filter((s) => s && lowestRate(s) != null).sort((a, b) => lowestRate(a) - lowestRate(b))[0];
};
const formatFromPrice = (s) => (s && lowestRate(s) != null ? `From £${lowestRate(s).toFixed(2)}${s.type === "hourly" ? "/hr" : ""}` : null);
export const fromPriceForPage = (slug, services, keywords) => formatFromPrice(cheapestForPage(slug, services, keywords));

/** Prices built into the page at build time (scripts/prerender.mjs), then refreshed live. */
export function useLiveServices() {
  const [services, setServices] = useState(() => (typeof window !== "undefined" && window.__SERVICES__) || globalThis.__SERVICES__ || []);
  useEffect(() => {
    let active = true;
    fetch(`${import.meta.env.VITE_API_URL}/services?region=UK&booking=1&shown=1`)
      .then((res) => res.json())
      .then((data) => { if (active && Array.isArray(data)) setServices(data); })
      .catch((err) => console.error("Failed to fetch prices", err));
    return () => { active = false; };
  }, []);
  return services;
}

// How often a service can be booked, and which admin price each one uses.
export const FREQUENCIES = [
  ["Once", "One-off", "rate"],
  ["Weekly", "Weekly", "weeklyRate"],
  ["Fortnightly", "Every 2 weeks", "fortnightlyRate"],
  ["Monthly", "Monthly", "monthlyRate"],
  ["Quarterly", "Every 3 months", "quarterlyRate"],
];
const words = (v) => (Array.isArray(v) ? v : []).map((x) => (typeof x === "string" ? x : x?.text || "")).map((x) => x.trim()).filter(Boolean);

/** Everything a service page's blocks need: prices, booking/quote links, related pages. */
export function serviceInfo(slug, services, { priceKeywords, serviceName, frequencies, bookFrequency, leadFrequency } = {}) {
  const keywords = priceKeywords?.length ? priceKeywords : PRICE_KEYWORDS[slug];
  // "Service in admin": the page's price list service, by name (e.g. Standard Regular Cleaning).
  const byName = serviceName
    ? services.find((s) => s.category === "Base" && s.name.trim().toLowerCase() === String(serviceName).trim().toLowerCase())
    : null;
  const main = byName || matchServiceForSlug(slug, services);
  const pageInfo = SERVICE_PAGES.find((p) => p.slug === slug);
  // The prices this page shows (e.g. Weekly, Every 2 weeks, Monthly), only those set in admin.
  const wanted = words(frequencies);
  const plans = main
    ? FREQUENCIES.filter(([id]) => (wanted.length ? wanted.includes(id) : true))
        .map(([id, label, field]) => ({ id, label, rate: Number(main[field]) || 0 }))
        .filter((p) => p.rate > 0)
    : [];
  const cheapest = plans.length ? Math.min(...plans.map((p) => p.rate)) : null;
  // "Price shown first" (e.g. One-off for Deep Cleaning): that price instead of the cheapest.
  const lead = plans.find((p) => p.id === leadFrequency);
  const supply = services.find((s) => /^cleaning suppl/i.test(s.name || ""));
  const freq = FREQUENCIES.some(([id]) => id === bookFrequency) ? bookFrequency : "";
  return {
    slug,
    services,
    pageInfo,
    main,
    plans,
    suppliesRate: Number(supply?.rate) || 0,
    price: lead && byName
      ? `£${lead.rate.toFixed(2)}${main.type === "hourly" ? "/hr" : ""} ${lead.label.toLowerCase()}`
      : cheapest != null && byName ? `${plans.length > 1 ? "From " : ""}£${cheapest.toFixed(2)}${main.type === "hourly" ? "/hr" : ""}` : fromPriceForPage(slug, services, keywords),
    priceNote: priceNote(cheapestForPage(slug, services, keywords)?.name),
    // Uses the page's service name even before live prices load, so "Book" never lands on the service list.
    bookingLink: (main?.name || serviceName) ? `/booking?service=${encodeURIComponent(main?.name || serviceName)}${freq ? `&frequency=${freq}` : ""}` : "/booking",
    // "Get a quote" opens the quote page with this service already chosen.
    quoteLink: (main?.name || serviceName) ? `/get-a-quote?service=${encodeURIComponent(main?.name || serviceName)}` : "/get-a-quote",
    priceList: priceListFor(keywords, services.filter((s) => s !== main)),
    related: SERVICE_PAGES.filter((p) => p.slug !== slug),
  };
}
