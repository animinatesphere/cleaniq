// Opens a business's website in a real (headless) Chrome — the free version of what Firecrawl does —
// for sites whose email only appears after their scripts run (Wix/Squarespace/React sites, contact
// forms that write the address in with JavaScript). Slower than a plain fetch, so it's only used
// overnight (lead bank) and by "Look again" (routes/cold-email.js), never on the instant button.
//
// Safety: every request the page makes is checked — only public internet addresses (never the
// server itself, n8n, or the private network); pictures, fonts and video aren't downloaded.
// One shared browser, at most 2 pages at a time, closed after 2 minutes unused. Tests replace `lib`.
const lib = {
  launch: async () => {
    const puppeteer = require("puppeteer");
    const paths = [undefined, "/usr/bin/chromium-browser", "/usr/bin/chromium", "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome"];
    let last;
    for (const executablePath of paths) {
      try {
        return await puppeteer.launch({
          headless: true,
          ...(executablePath ? { executablePath } : {}),
          args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
        });
      } catch (err) {
        last = err;
      }
    }
    throw last || new Error("No browser found");
  },
};

const MAX_PAGES = 2;
let browser = null;
let closing = null;
let idleTimer = null;
let active = 0;
const queue = [];

async function getBrowser() {
  if (closing) await closing;
  if (!browser || !browser.connected) browser = await lib.launch();
  return browser;
}

function scheduleClose() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    if (active || !browser) return;
    const b = browser;
    browser = null;
    closing = b.close().catch(() => {}).finally(() => { closing = null; });
  }, 120000);
  idleTimer.unref?.();
}

async function slot(fn) {
  if (active >= MAX_PAGES) await new Promise((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
    scheduleClose();
  }
}

/** The page's HTML after its scripts ran (and its links), or null. url must be http(s). */
async function render(url, { timeout = 15000 } = {}) {
  const { safeHostOk } = require("./leadFinder");
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !(await safeHostOk(u.hostname))) return null;
  return slot(async () => {
    let page;
    try {
      const b = await getBrowser();
      page = await b.newPage();
      await page.setRequestInterception(true);
      page.on("request", async (req) => {
        try {
          if (["image", "media", "font"].includes(req.resourceType())) return req.abort();
          const r = new URL(req.url());
          if (r.protocol === "data:" || r.protocol === "blob:") return req.continue();
          if (!/^https?:$/.test(r.protocol) || (r.port && !["80", "443"].includes(r.port))) return req.abort();
          if (!(await safeHostOk(r.hostname))) return req.abort();
          return req.continue();
        } catch {
          return req.abort().catch(() => {});
        }
      });
      await page.goto(u.href, { waitUntil: "networkidle2", timeout }).catch(() => null);
      // A moment for late scripts that write the email in.
      await new Promise((r) => setTimeout(r, 800));
      const html = await page.content();
      const finalUrl = page.url();
      return { url: finalUrl, html: String(html || "").slice(0, 1_500_000) };
    } catch {
      return null;
    } finally {
      if (page) await page.close().catch(() => {});
    }
  });
}

/**
 * Emails (and a phone) from a website opened in the browser: the home page, then up to 2 of its
 * contact/about/privacy pages. → { emails: [...], phone, website } (empty if nothing found).
 */
async function emailsFromSite(website) {
  const lf = require("./leadFinder");
  const start = /^https?:/i.test(website) ? website : `https://${website}`;
  const home = await render(start);
  if (!home) return { emails: [], phone: null, website: null };
  let emails = lf.emailsIn(home.html);
  let phones = lf.phonesIn(home.html);
  const domain = new URL(home.url).hostname.replace(/^www\./, "");
  if (!emails.some((e) => e.endsWith(`@${domain}`))) {
    for (const link of lf.contactLinks(home.html, home.url).slice(0, 2)) {
      const page = await render(link, { timeout: 12000 });
      if (!page) continue;
      emails = emails.concat(lf.emailsIn(page.html));
      if (!phones.length) phones = lf.phonesIn(page.html);
      if (emails.some((e) => e.endsWith(`@${domain}`))) break;
    }
  }
  return { emails: lf.rankEmails(emails, domain), phone: phones[0] || null, website: `https://${domain}` };
}

module.exports = { render, emailsFromSite, lib };
