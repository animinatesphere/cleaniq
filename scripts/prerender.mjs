// After `vite build`: write a real HTML file for every page in the sitemap (dist/<path>/index.html)
// with that page's own <title>, description, canonical, Open Graph tags and rendered content.
// Vercel serves these files before the SPA rewrite, so crawlers get per-page HTML.
// Any page that fails to render keeps the normal SPA index.html — the build never fails here.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const SITE = "https://www.cleaniqservices.com";

// Tags the page sets itself (react-helmet-async) replace the template's homepage ones.
const TEMPLATE_TAGS = [
  /<title\b[^>]*>[\s\S]*?<\/title>/i,
  /<meta\s+name="description"[\s\S]*?\/?>/i,
  /<link\s+rel="canonical"[\s\S]*?\/?>/i,
  /<meta\s+property="og:url"[\s\S]*?\/?>/i,
  /<meta\s+property="og:title"[\s\S]*?\/?>/i,
  /<meta\s+property="og:description"[\s\S]*?\/?>/i,
  /<meta\s+name="twitter:title"[\s\S]*?\/?>/i,
  /<meta\s+name="twitter:description"[\s\S]*?\/?>/i,
];

// sitemap.xml for the pre-rendered pages (blog posts are in /sitemap-blog.xml, served live).
function writeSitemap(routes) {
  const today = new Date().toISOString().slice(0, 10);
  const priority = (r) => (r === "/" ? "1.0" : /^\/(services|locations)\//.test(r) || r === "/services" ? "0.8" : r === "/privacy" || r === "/terms" ? "0.3" : "0.6");
  const urls = routes
    .map((r) => `  <url>\n    <loc>${SITE}${r === "/" ? "/" : r}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>${priority(r)}</priority>\n  </url>`)
    .join("\n");
  fs.writeFileSync(path.join(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
}

function routesFromSitemap() {
  const xml = fs.readFileSync(path.join(root, "public", "sitemap.xml"), "utf8");
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((m) => new URL(m[1].trim()).pathname.replace(/\/+$/, "") || "/")
    .filter((p, i, a) => a.indexOf(p) === i);
}

const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;");

// React 19 emits a page's <title>/<meta>/<link> (from react-helmet-async) at the start of the
// rendered output; they belong in <head>.
const LEADING_HEAD_TAGS = /^(?:\s*(?:<title>[\s\S]*?<\/title>|<meta\b[^>]*\/?>|<link\b[^>]*\/?>|<script\b[^>]*>[\s\S]*?<\/script>))+/i;

function buildPage(template, route, rendered) {
  let html = rendered.html;
  let head = rendered.head || "";
  const lead = html.match(LEADING_HEAD_TAGS);
  if (lead) {
    head += lead[0];
    html = html.slice(lead[0].length);
  }
  let page = template;
  const has = (re) => re.test(head);
  // Only drop a template tag when the page provides its own.
  const own = {
    title: has(/<title/i), description: has(/name="description"/i), canonical: has(/rel="canonical"/i),
    ogUrl: has(/property="og:url"/i), ogTitle: has(/property="og:title"/i), ogDesc: has(/property="og:description"/i),
    twTitle: has(/name="twitter:title"/i), twDesc: has(/name="twitter:description"/i),
  };
  const flags = [own.title, own.description, own.canonical, own.ogUrl, own.ogTitle, own.ogDesc, own.twTitle, own.twDesc];
  TEMPLATE_TAGS.forEach((re, i) => { if (flags[i]) page = page.replace(re, ""); });

  const url = SITE + (route === "/" ? "/" : route);
  const extra = [];
  // Every page gets a canonical (and og:url) pointing to itself, never to the homepage.
  if (!own.canonical) { page = page.replace(TEMPLATE_TAGS[2], ""); extra.push(`<link rel="canonical" href="${attr(url)}" />`); }
  if (!own.ogUrl) { page = page.replace(TEMPLATE_TAGS[3], ""); extra.push(`<meta property="og:url" content="${attr(url)}" />`); }

  // Twitter cards fall back to the page's own title/description instead of the homepage defaults.
  const ogTitle = head.match(/property="og:title"\s+content="([^"]*)"/i)?.[1] || head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const ogDesc = head.match(/property="og:description"\s+content="([^"]*)"/i)?.[1] || head.match(/name="description"\s+content="([^"]*)"/i)?.[1];
  if (!own.twTitle && ogTitle) { page = page.replace(TEMPLATE_TAGS[6], ""); extra.push(`<meta name="twitter:title" content="${ogTitle}" />`); }
  if (!own.twDesc && ogDesc) { page = page.replace(TEMPLATE_TAGS[7], ""); extra.push(`<meta name="twitter:description" content="${ogDesc}" />`); }
  page = page.replace(/<meta\s+name="twitter:url"[\s\S]*?\/?>/i, `<meta name="twitter:url" content="${attr(url)}" />`);

  // Mark everything this page put in <head> so src/main.jsx can remove it before React adds the
  // same tags again in the browser (otherwise every page ends up with two titles, descriptions…).
  const mark = (tags) => tags.replace(/<(title|meta|link|script)\b([^>]*?)(\s*\/?)>/gi, (m, tag, attrs, close) => `<${tag}${attrs} data-ssr${close}>`);
  page = page.replace("</head>", `${mark(head)}\n${mark(extra.join("\n"))}\n</head>`);
  page = page.replace('<div id="root"></div>', `<div id="root">${html}</div>`);
  return page;
}

// The 3 newest blog posts for the homepage "latest articles" section, so its links are in the HTML.
// Only the fields the homepage shows. If the API can't be reached, the section loads in the browser as before.
async function latestPosts() {
  const api = (process.env.VITE_API_URL || "https://api.cleaniqservices.com/api").replace(/\/+$/, "");
  try {
    const res = await fetch(`${api}/blog?limit=3&page=1`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`blog API ${res.status}`);
    const { posts = [] } = await res.json();
    console.log(`[prerender] homepage: ${posts.length} latest blog posts built in`);
    return posts.map((p) => ({
      _id: p._id, slug: p.slug, title: p.title, description: p.description, image: p.image,
      readTime: Math.max(5, Math.ceil(String(p.content || "").trim().split(/\s+/).length / 200)),
    }));
  } catch (err) {
    console.warn(`[prerender] homepage blog posts not built in: ${err.message}`);
    return null;
  }
}

// The real UK services and prices from the booking system, for the /services page HTML.
// If the API can't be reached, the page shows placeholder cards until it loads in the browser.
async function liveServices() {
  const api = (process.env.VITE_API_URL || "https://api.cleaniqservices.com/api").replace(/\/+$/, "");
  try {
    const res = await fetch(`${api}/services?region=UK&booking=1&shown=1`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`services API ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error("unexpected response");
    console.log(`[prerender] services page: ${data.length} live services built in`);
    return data;
  } catch (err) {
    console.warn(`[prerender] services not built in: ${err.message}`);
    return null;
  }
}

async function main() {
  const templatePath = path.join(dist, "index.html");
  const serverEntry = path.join(root, "dist-ssr", "entry-server.js");
  if (!fs.existsSync(templatePath) || !fs.existsSync(serverEntry)) {
    console.warn("[prerender] skipped: build output not found");
    return;
  }

  // Services removed from the website in admin (src/content/servicePages.json) are also taken out
  // of the list of services Google reads (the template's structured data).
  const hiddenSlugs = (() => {
    try {
      const list = JSON.parse(fs.readFileSync(path.join(root, "src", "content", "servicePages.json"), "utf8")).pages || [];
      return list.filter((p) => p.hidden).map((p) => p.slug);
    } catch { return []; }
  })();
  const withoutHidden = (html) => html.replace(/(<script type="application\/ld\+json"[^>]*>)([\s\S]*?)(<\/script>)/g, (all, open, body, close) => {
    try {
      const drop = (v) => {
        if (Array.isArray(v)) return v.filter((x) => !(x && x["@type"] === "Service" && hiddenSlugs.some((s) => String(x.url || x["@id"] || "").includes(`/services/${s}`)))).map(drop);
        if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, drop(x)]));
        return v;
      };
      return `${open}\n${JSON.stringify(drop(JSON.parse(body)), null, 2)}\n${close}`;
    } catch { return all; }
  });
  const template = withoutHidden(fs.readFileSync(templatePath, "utf8"));
  // Some admin-only libraries (e.g. html2pdf.js) reference `self` when loaded.
  globalThis.self ??= globalThis;
  // Pages render as a first-time visitor sees them: empty browser storage.
  const memoryStorage = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
  };
  globalThis.localStorage ??= memoryStorage();
  globalThis.sessionStorage ??= memoryStorage();
  const homeBlog = await latestPosts();
  globalThis.__HOME_BLOG__ = homeBlog;
  const services = await liveServices();
  globalThis.__SERVICES__ = services;

  const { render, PRERENDER_ROUTES } = await import(pathToFileURL(serverEntry).href);
  // The page list comes from the app's own area/service data (src/entry-server.jsx); the old
  // public/sitemap.xml is only a fallback for older builds.
  const routes = PRERENDER_ROUTES?.length ? PRERENDER_ROUTES : routesFromSitemap();
  let ok = 0;
  for (const route of routes) {
    try {
      const result = await render(route);
      if (!result.html || result.html.length < 500) throw new Error("page rendered almost nothing");
      const out = route === "/" ? templatePath : path.join(dist, route, "index.html");
      fs.mkdirSync(path.dirname(out), { recursive: true });
      let page = buildPage(template, route, result);
      if (route === "/" && homeBlog?.length) {
        const json = JSON.stringify(homeBlog).replace(/</g, "\\u003c");
        page = page.replace("</head>", `<script>window.__HOME_BLOG__=${json}</script>\n</head>`);
      }
      // Live services and prices built into the Services page and every service page.
      if ((route === "/services" || route.startsWith("/services/")) && services?.length) {
        const json = JSON.stringify(services).replace(/</g, "\\u003c");
        page = page.replace("</head>", `<script>window.__SERVICES__=${json}</script>\n</head>`);
      }
      fs.writeFileSync(out, page);
      ok++;
    } catch (err) {
      console.warn(`[prerender] ${route} kept as SPA: ${err.message.split("\n")[0]}`);
    }
  }
  console.log(`[prerender] ${ok}/${routes.length} pages written with their own HTML`);
  if (PRERENDER_ROUTES?.length) {
    // Legal pages are noindex, so they're left out of the sitemap.
    const inSitemap = routes.filter((r) => !["/privacy", "/terms"].includes(r));
    writeSitemap(inSitemap);
    console.log(`[prerender] sitemap.xml written with ${inSitemap.length} pages`);
  }
}

main().catch((err) => {
  console.warn("[prerender] skipped:", err.message);
});
