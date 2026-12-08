// The website's service pages have the services and prices built in when the site is published
// (scripts/prerender.mjs), so they open fast and Google can read them. After a change in admin
// (a service added, changed or deleted), the website is published again so that built-in list is
// never out of date. Uses a Vercel "Deploy Hook" (VERCEL_DEPLOY_HOOK_URL in server/.env); without
// it nothing happens. Several changes close together start one publish, 3 minutes after the last.
const lib = { fetch: (...a) => fetch(...a) };
const WAIT_MS = 3 * 60000;
let timer = null;

function soon(reason = "") {
  const url = process.env.VERCEL_DEPLOY_HOOK_URL || "";
  if (!/^https:\/\/api\.vercel\.com\//.test(url)) return false;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    try {
      const res = await lib.fetch(url, { method: "POST", signal: AbortSignal.timeout(20000) });
      console.log(`[site rebuild] ${res.ok ? "started" : `failed (${res.status})`}${reason ? ` after ${reason}` : ""}`);
    } catch (err) {
      console.error("[site rebuild]", err.message);
    }
  }, WAIT_MS);
  timer.unref?.();
  return true;
}

module.exports = { soon, lib };
