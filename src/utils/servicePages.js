// The service pages (src/pages/ServiceDetail.jsx) and which Services-page cards they belong to.
// Photos are our own from real jobs, except office (a free public-domain photo) until we have our own.
// Our own photos from real jobs.
import regularPhoto from "../assets/our-work/regular-5.jpg"; // bedroom: One-off is the kitchen, Deep the living room
import airbnbPhoto from "../assets/our-work/airbnb-5.jpg";
import oneOffPhoto from "../assets/our-work/regular-1.jpg";
// Our own photo from a real job (original: src/images/IMG_6025.DNG, converted for the web).
import deepSmall from "../assets/service-deep-600.webp";
import deepLarge from "../assets/service-deep-1200.webp";
// Office: a free public-domain photo (Wikimedia Commons, CC0).
import officePhotoSmall from "../assets/service-office-photo-600.webp";
import officePhotoLarge from "../assets/service-office-photo-1200.webp";
import pageList from "../content/servicePages.json";
const local = (small, large) => (width) => (width > 600 ? large : small);

// Every service page the website has (photo, card keys). Names, short descriptions, order and which
// pages are shown come from src/content/servicePages.json, edited in admin → Services → Website
// service pages. A hidden page is gone from the menu, footer, links and Google's list, and its
// address goes to /services.
export const ALL_SERVICE_PAGES = [
  {
    slug: "one-off-cleaning-manchester",
    image: local(oneOffPhoto, oneOffPhoto),
    imageAlt: "Clean kitchen with worktop, sink and oven after a one-off clean by Cleaniq Services",
    name: "Standard One-off Cleaning",
    blurb: "A single clean of your home, whenever you need it.",
    layoutKeys: ["oneoff"],
  },
  {
    slug: "deep-cleaning-manchester",
    image: local(deepSmall, deepLarge),
    imageAlt: "Bright city-centre apartment living room with sofas and big windows after a deep clean by Cleaniq Services",
    name: "Deep Cleaning",
    blurb: "A thorough top-to-bottom refresh for your home.",
    layoutKeys: ["move"],
  },
  {
    slug: "airbnb-cleaning-manchester",
    image: local(airbnbPhoto, airbnbPhoto),
    imageAlt: "Guest-ready living room with sofa and TV after an Airbnb turnover clean by Cleaniq Services",
    name: "Airbnb Cleaning",
    blurb: "Guest-ready turnovers for short-let properties.",
    layoutKeys: ["airbnb"],
  },
  {
    slug: "office-cleaning-manchester",
    image: local(officePhotoSmall, officePhotoLarge),
    imageAlt: "Tidy office desk with a computer, plant and chairs, ready for the working day",
    name: "Office Cleaning",
    blurb: "Clean, healthy workspaces for your team.",
    layoutKeys: ["commercial"],
  },
  {
    slug: "standard-house-cleaning-manchester",
    image: local(regularPhoto, regularPhoto),
    imageAlt: "Living room with big windows and city views after a regular house clean by Cleaniq Services",
    name: "Regular House Cleaning",
    blurb: "Weekly, fortnightly or monthly visits from local house cleaners.",
    layoutKeys: ["residential"],
  },
];

const listed = Array.isArray(pageList?.pages) ? pageList.pages : [];
const rank = (slug) => { const i = listed.findIndex((p) => p.slug === slug); return i < 0 ? 999 : i; };
const settingsFor = (slug) => listed.find((p) => p.slug === slug) || {};

/** Service pages shown on the website, in the chosen order, with the names and descriptions from admin. */
export const SERVICE_PAGES = ALL_SERVICE_PAGES
  .filter((p) => !settingsFor(p.slug).hidden)
  .map((p) => {
    const s = settingsFor(p.slug);
    return { ...p, name: String(s.name || "").trim() || p.name, blurb: String(s.blurb || "").trim() || p.blurb };
  })
  .sort((a, b) => rank(a.slug) - rank(b.slug));

// Services we no longer offer. Their pages are gone for good (content kept in
// src/content/services/_archive); old links to them go to /services.
export const REMOVED_SERVICE_SLUGS = [
  "end-of-tenancy-cleaning-manchester",
  "post-construction-cleaning-manchester",
  "general-cleaning-manchester",
  "oven-cleaning-manchester",
  "carpet-cleaning-manchester",
];

/** A page that was removed from the website (hidden in admin, or a service we no longer offer). */
export const isHiddenServicePage = (slug) =>
  REMOVED_SERVICE_SLUGS.includes(slug) || Boolean(settingsFor(slug).hidden && ALL_SERVICE_PAGES.some((p) => p.slug === slug));

export const servicePagePath = (slug) => `/services/${slug}`;

// Pages whose address changed: old slug → new slug. Old addresses are 301-redirected in vercel.json.
export const MOVED_SERVICE_SLUGS = { "regular-house-cleaning-manchester": "standard-house-cleaning-manchester" };
/** An old service address (/service/<slug>) as its current one; any other path is returned as it is. */
export const currentServicePath = (path) => String(path).replace(/^\/services?\/([a-z0-9-]+)/, (_, slug) => servicePagePath(MOVED_SERVICE_SLUGS[slug] || slug));

// Services-page card key (e.g. "tenancy") → its service page path, or null if there isn't one.
export const pathForLayoutKey = (key) => {
  const page = SERVICE_PAGES.find((p) => p.layoutKeys.includes(key));
  return page ? servicePagePath(page.slug) : null;
};
