// Finds a company's website and email address from its name and town (for the n8n lead finder,
// routes/leadFeed.js). Companies House gives names and addresses but no websites or emails, so:
//  1. Website: a Brave web search when BRAVE_SEARCH_KEY is set, otherwise (free) guesses from the
//     name (e.g. "Smith Lettings Ltd" → smithlettings.co.uk / .com), kept only when the page
//     really mentions the company.
//  2. Email: read from the home page, up to 3 contact/about pages and a privacy/terms page (mailto
//     links, plain text, "[at] [dot]" and Cloudflare-hidden addresses). Sites with no email are opened again later in
//     a real browser (utils/browserLook.js, utils/lookAgain.js). Addresses on the company's own domain come first, then a
//     director's name (sarah@…), then shared ones (info@, hello@, enquiries@…).
// Only public http(s) sites are fetched (never our own network). Tests replace `lib`.
const dns = require("dns").promises;
const net = require("net");

const lib = {
  fetch: (...a) => fetch(...a),
  lookup: (host) => dns.lookup(host, { all: true }),
};

const UA = "Mozilla/5.0 (compatible; CleaniqLeadFinder/1.0; +https://www.cleaniqservices.com)";
const MAX_BYTES = 700_000; // enough for contact details; keeps memory low with many sites at once

// Sites that list companies but aren't the company's own website.
const DIRECTORIES = /(^|\.)(companieshouse\.gov\.uk|gov\.uk|opencorporates\.com|endole\.co\.uk|companycheck\.co\.uk|checkcompany\.co\.uk|bizdb\.co\.uk|companiesintheuk\.co\.uk|find-and-update\.company-information\.service\.gov\.uk|yell\.com|yelp\.co\.uk|yelp\.com|facebook\.com|instagram\.com|linkedin\.com|twitter\.com|x\.com|tiktok\.com|youtube\.com|tripadvisor\.co\.uk|tripadvisor\.com|rightmove\.co\.uk|zoopla\.co\.uk|onthemarket\.com|trustpilot\.com|dnb\.com|zoominfo\.com|192\.com|thomsonlocal\.com|cylex-uk\.co\.uk|freeindex\.co\.uk|scoot\.co\.uk|wikipedia\.org|google\.com|bing\.com|airbnb\.co\.uk|airbnb\.com|booking\.com|indeed\.com|glassdoor\.co\.uk|companieslist\.co\.uk|ukcompanieslist\.com|company-information\.service\.gov\.uk)$/i;

// Email providers and tools whose addresses show up on websites but aren't the company's.
const NOT_THEIRS = /(example\.(com|org)|sentry\.io|sentry-next\.wixpress\.com|wixpress\.com|wix\.com|godaddy\.com|squarespace\.com|domain\.com|email\.com|yourdomain|yourname|mysite|test\.com|png|jpe?g|gif|webp|svg)$/i;
const ROLE = ["info", "hello", "enquiries", "enquiry", "contact", "office", "admin", "bookings", "booking", "lettings", "sales", "team", "mail", "reception", "accounts", "support", "help"];
const NEVER = /^(no-?reply|donotreply|privacy|gdpr|dpo|abuse|postmaster|webmaster|unsubscribe|careers|jobs|recruitment|complaints|legal)@/i;

const STOP = new Set(["ltd", "limited", "llp", "plc", "uk", "the", "and", "co", "company", "group", "services", "service", "holdings", "of", "&", "lp", "cic", "trading", "as", "t/a"]);
const words = (name) => String(name || "").toLowerCase().replace(/&/g, " and ").replace(/\(.*?\)/g, " ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
const keyWords = (name) => words(name).filter((w) => !STOP.has(w));

/** Domain guesses from a company name: joined and hyphenated words on .co.uk / .com / .uk. */
function guessDomains(name) {
  const all = words(name).filter((w) => !["ltd", "limited", "llp", "plc", "cic", "the"].includes(w));
  const key = keyWords(name);
  // Most likely first; each guess is only kept if the page mentions the company (see findWebsite).
  const stems = [...new Set([key.join(""), all.join(""), key.slice(0, 2).join(""), key[0] && key[0].length >= 4 ? key[0] : "", all.join("-")].filter((s) => s.length >= 3 && s.length <= 40))];
  const out = [];
  for (const s of stems) for (const tld of ["co.uk", "com", "uk"]) out.push(`${s}.${tld}`);
  return [...new Set(out)].slice(0, 12);
}

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:127.") || v.startsWith("::ffff:10.") || v.startsWith("::ffff:192.168.");
}

// Remembered for 10 minutes so redirects and repeat visits don't look the name up again.
const hostCache = new Map();
async function safeHost(host) {
  if (!host || net.isIP(host) || /localhost$|\.local$|\.internal$/i.test(host)) return false;
  const hit = hostCache.get(host);
  if (hit && hit.until > Date.now()) return hit.ok;
  let ok = false;
  try {
    const addrs = await lib.lookup(host);
    ok = addrs.length > 0 && addrs.every((a) => !isPrivateIp(a.address));
  } catch {
    ok = false;
  }
  if (hostCache.size > 5000) hostCache.clear();
  hostCache.set(host, { ok, until: Date.now() + 10 * 60000 });
  return ok;
}

/** GET a public web page (follows up to 4 redirects, each checked). Returns { url, html } or null. */
async function getPage(startUrl, timeout = 8000) {
  let url = startUrl;
  for (let hop = 0; hop < 5; hop++) {
    let u;
    try { u = new URL(url); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || (u.port && !["80", "443"].includes(u.port))) return null;
    if (!(await safeHost(u.hostname))) return null;
    let res;
    try {
      res = await lib.fetch(u.href, { redirect: "manual", headers: { "User-Agent": UA, Accept: "text/html" }, signal: AbortSignal.timeout(timeout) });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location"), u).href;
      continue;
    }
    if (!res.ok || !/html|text\/plain|xml/i.test(res.headers.get("content-type") || "text/html")) return null;
    const text = await res.text().catch(() => "");
    return { url: u.href, html: text.slice(0, MAX_BYTES) };
  }
  return null;
}

const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const textOf = (html) => html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").toLowerCase();

/** Does this page look like the company's own site? (most of its name words, or its postcode). */
function mentionsCompany(html, company, postcode) {
  const t = textOf(html);
  const key = keyWords(company).filter((w) => w.length > 2);
  if (postcode && t.includes(String(postcode).toLowerCase().replace(/\s+/g, " "))) return true;
  if (!key.length) return false;
  const hits = key.filter((w) => t.includes(w)).length;
  return hits / key.length >= (key.length <= 2 ? 1 : 0.6);
}

// Cloudflare "email protection" hides addresses as hex in data-cfemail.
function cfDecode(hex) {
  const k = parseInt(hex.slice(0, 2), 16);
  let s = "";
  for (let i = 2; i < hex.length; i += 2) s += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ k);
  return s;
}

/** All email addresses on a page. */
function emailsIn(html) {
  const found = new Set();
  // "info [at] firm [dot] co [dot] uk", "info(at)firm.co.uk", "&#64;" …
  const decoded = html
    .replace(/&#64;|&#x40;/gi, "@").replace(/%40/g, "@")
    .replace(/\s*[[({]\s*at\s*[\])}]\s*/gi, "@")
    .replace(/\s*[[({]\s*dot\s*[\])}]\s*/gi, ".");
  for (const m of decoded.matchAll(/mailto:([^"'?>\s]+)/gi)) found.add(decodeURIComponent(m[1]));
  for (const m of decoded.matchAll(/[A-Z0-9._%+'-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi)) found.add(m[0]);
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) found.add(cfDecode(m[1]));
  return [...found]
    .map((e) => e.trim().toLowerCase().replace(/^[.'-]+|[.'-]+$/g, ""))
    .filter((e) => /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(e) && !NOT_THEIRS.test(e) && !NEVER.test(e) && e.length < 80);
}

/** UK phone numbers on a page: "tel:" links first, then numbers written near "tel/phone/call". */
function phonesIn(html) {
  const out = [];
  const add = (raw) => {
    let d = String(raw).replace(/[^\d+]/g, "");
    if (d.startsWith("+44")) d = "0" + d.slice(3).replace(/^0/, "");
    else if (d.startsWith("0044")) d = "0" + d.slice(4).replace(/^0/, "");
    if (!/^0[1-37-9]\d{8,9}$/.test(d) || /^0(\d)\1{8,}$/.test(d)) return;
    const f = /^02/.test(d) ? `${d.slice(0, 3)} ${d.slice(3, 7)} ${d.slice(7)}` : /^07/.test(d) ? `${d.slice(0, 5)} ${d.slice(5)}` : `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
    if (!out.includes(f)) out.push(f);
  };
  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) add(decodeURIComponent(m[1]));
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  for (const m of text.matchAll(/(?:tel|telephone|phone|call(?: us)?|t)\s*[:.]?\s*((?:\+44\s?\(?0?\)?|0)[\d\s()-]{9,15}\d)/gi)) add(m[1]);
  return out;
}

/** The website's phone number (home page, then contact pages). → "0161 234 5678" or null */
async function findPhone(website) {
  const url = /^https?:/i.test(website) ? website : `https://${website}`;
  if (DIRECTORIES.test(hostOf(url))) return null;
  const home = await getPage(url, 8000);
  if (!home) return null;
  let phones = phonesIn(home.html);
  for (const link of phones.length ? [] : contactLinks(home.html, home.url)) {
    const page = await getPage(link, 6000);
    if (page) phones = phonesIn(page.html);
    if (phones.length) break;
  }
  return phones[0] || null;
}

/** Best address first: own domain, then director's name, then shared role addresses. */
function rankEmails(emails, domain, people = []) {
  const firsts = people.map((p) => String(p).toLowerCase().split(/\s+/)[0]).filter((f) => f.length > 1);
  const score = (e) => {
    const [local, d] = e.split("@");
    let s = 0;
    if (domain && (d === domain || d.endsWith(`.${domain}`))) s += 100;
    else if (/^(gmail|googlemail|hotmail|outlook|yahoo|icloud|live|btinternet|aol)\./.test(d)) s += 20;
    if (firsts.some((f) => local === f || local.startsWith(`${f}.`) || local.startsWith(f))) s += 30;
    else if (ROLE.includes(local)) s += 20 - ROLE.indexOf(local) * 0.5;
    return s;
  };
  return [...new Set(emails)].sort((a, b) => score(b) - score(a));
}

async function braveSearch(query) {
  const key = process.env.BRAVE_SEARCH_KEY;
  if (!key) return [];
  try {
    const res = await lib.fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&country=gb&count=10`, { headers: { "X-Subscription-Token": key, Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.web?.results || []).map((r) => r.url).filter(Boolean);
  } catch {
    return [];
  }
}

/** The company's website: given, searched (Brave) or guessed. Returns { url, html, source } or null. */
async function findWebsite({ company, town, postcode, website }) {
  if (website && !DIRECTORIES.test(hostOf(/^https?:/i.test(website) ? website : `https://${website}`))) {
    const page = await getPage(/^https?:/i.test(website) ? website : `https://${website}`);
    if (page) return { ...page, source: "given" };
  }
  for (const url of await braveSearch(`"${company.replace(/\b(ltd|limited)\b\.?/gi, "").trim()}" ${town || ""}`.trim())) {
    if (DIRECTORIES.test(hostOf(url))) continue;
    const page = await getPage(new URL("/", url).href);
    if (page && mentionsCompany(page.html, company, postcode)) return { ...page, source: "search" };
  }
  // All guesses at once (most are not real websites and fail fast); the most likely match wins.
  const guesses = guessDomains(company);
  const pages = await Promise.all(guesses.map(async (d) => {
    if (!(await safeHost(d))) return null;
    const page = await getPage(`https://${d}/`, 6000) || await getPage(`http://${d}/`, 5000);
    return page && !DIRECTORIES.test(hostOf(page.url)) && mentionsCompany(page.html, company, postcode) ? page : null;
  }));
  const found = pages.find(Boolean);
  return found ? { ...found, source: "guess" } : null;
}

/** Contact/about page links on the same site (max 3). */
function contactLinks(html, base) {
  const host = hostOf(base);
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = `${m[1]} ${m[2].replace(/<[^>]+>/g, " ")}`.toLowerCase();
    const isContact = /contact|about|get in touch|team|enquir/.test(label);
    // Small businesses often only show their email in the privacy policy or terms.
    const isLegal = /privacy|terms|legal|imprint/.test(label);
    if (!isContact && !isLegal) continue;
    try {
      const u = new URL(m[1], base);
      if (hostOf(u.href) === host && !out.some((o) => o.url === u.href)) out.push({ url: u.href, legal: !isContact });
    } catch {}
  }
  for (const p of ["/contact", "/contact-us"]) {
    const u = new URL(p, base).href;
    if (!out.some((o) => o.url === u)) out.push({ url: u, legal: false });
  }
  // Contact pages first, then one privacy/terms page.
  const contact = out.filter((o) => !o.legal).slice(0, 3).map((o) => o.url);
  const legal = out.filter((o) => o.legal).slice(0, 1).map((o) => o.url);
  return [...contact, ...legal];
}

/**
 * Finds the website and best email for one company.
 * input: { company, town?, postcode?, website?, people?: ["Sarah Jones", …] }
 * → { website, source, emails: [...], best, guessed }
 */
async function findCompanyEmail(input) {
  // Emails already known (e.g. listed on OpenStreetMap) count too.
  const known = (input.knownEmails || []).flatMap((e) => emailsIn(String(e)));
  const site = await findWebsite(input);
  if (!site) {
    const ranked = rankEmails(known, "", input.people || []);
    return { website: null, source: ranked.length ? "listed" : null, emails: ranked.slice(0, 5), best: ranked[0] || null };
  }
  const domain = hostOf(site.url);
  let emails = known.concat(emailsIn(site.html));
  let phones = phonesIn(site.html);
  // Contact/about pages together, only when the home page didn't already have both.
  if (!(emails.some((e) => e.endsWith(`@${domain}`)) && phones.length)) {
    const pages = await Promise.all(contactLinks(site.html, site.url).map((link) => getPage(link, 6000)));
    for (const page of pages.filter(Boolean)) {
      emails = emails.concat(emailsIn(page.html));
      if (!phones.length) phones = phonesIn(page.html);
    }
  }
  const ranked = rankEmails(emails, domain, input.people || []);
  return { website: `https://${domain}`, source: site.source, emails: ranked.slice(0, 5), best: ranked[0] || null, phone: phones[0] || null };
}

/**
 * More of the website (for "Look again"): pages from its sitemap (or the home page's links) that
 * often carry contact details — contact, about, team, FAQ, booking, quote, privacy, terms — read the
 * quick way. → { emails: [...], phones: [...] }
 */
async function deepCrawl(website, max = 8) {
  const start = /^https?:/i.test(website) ? website : `https://${website}`;
  const home = await getPage(start, 8000);
  if (!home) return { emails: [], phones: [], opened: false };
  const host = hostOf(home.url);
  const WANT = /contact|about|team|staff|people|faq|book|quote|enquir|get-?in-?touch|privacy|terms|legal|find-?us|location|imprint/i;
  const urls = new Set();
  const sitemap = await getPage(new URL("/sitemap.xml", home.url).href, 6000);
  const locs = sitemap ? [...sitemap.html.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]) : [];
  // A sitemap index points at more sitemaps: read the first page-sitemap too.
  const sub = locs.find((u) => /sitemap.*\.xml/i.test(u) && /page|post|main/i.test(u)) || locs.find((u) => /\.xml$/i.test(u));
  if (sub && locs.every((u) => /\.xml$/i.test(u))) {
    const more = await getPage(sub, 6000);
    if (more) locs.push(...[...more.html.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1]));
  }
  for (const u of locs) if (WANT.test(u) && !/\.xml$/i.test(u) && hostOf(u) === host) urls.add(u);
  for (const m of home.html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1], home.url).href;
      if (WANT.test(u) && hostOf(u) === host) urls.add(u);
    } catch {}
  }
  let emails = emailsIn(home.html);
  let phones = phonesIn(home.html);
  const pages = await Promise.all([...urls].slice(0, max).map((u) => getPage(u, 6000)));
  for (const page of pages.filter(Boolean)) {
    emails = emails.concat(emailsIn(page.html));
    phones = phones.concat(phonesIn(page.html));
  }
  return { emails: rankEmails(emails, host), phones: [...new Set(phones)], opened: true, website: `https://${host}` };
}

module.exports = { keyWords, hostCache, safeHostOk: safeHost, contactLinks, deepCrawl, getPage, findCompanyEmail, findPhone, phonesIn, findWebsite, guessDomains, emailsIn, rankEmails, mentionsCompany, isPrivateIp, lib };
