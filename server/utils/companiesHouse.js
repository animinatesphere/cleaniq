// Companies House directors for the lead finder, looked up by the server while it finds the
// email (so n8n doesn't wait for every company's directors before it starts). Uses the same key as
// n8n (COMPANIES_HOUSE_AUTH="Basic …", written to server/.env by n8n/setup-n8n.sh). Companies House
// allows 600 requests per 5 minutes, so calls are spaced at least 550 ms apart. Tests replace `lib`.
const lib = { fetch: (...a) => fetch(...a) };

const GAP_MS = 550;
let nextSlot = 0;
async function slot() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + GAP_MS;
  if (at > now) await new Promise((r) => setTimeout(r, at - now));
}

const cap = (s) => String(s || "").toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** Current directors / LLP members: [{ name: "Sarah Jones", role: "Director" | "Partner" }]. [] if unknown. */
async function directors(companyNumber) {
  const auth = process.env.COMPANIES_HOUSE_AUTH;
  const number = String(companyNumber || "").toUpperCase();
  if (!auth || !/^[A-Z0-9]{8}$/.test(number)) return [];
  const base = process.env.COMPANIES_HOUSE_URL || "https://api.company-information.service.gov.uk";
  await slot();
  try {
    const res = await lib.fetch(`${base}/company/${number}/officers?items_per_page=35`, {
      headers: { Authorization: /^Basic /.test(auth) ? auth : `Basic ${auth}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.items || [])
      .filter((o) => /director|member/i.test(o.officer_role || "") && !o.resigned_on && !/corporate/i.test(o.officer_role || ""))
      .map((o) => {
        const [last, rest = ""] = String(o.name || "").split(",");
        const first = rest.trim().split(/\s+/)[0] || "";
        return { name: `${cap(first)} ${cap(last.trim())}`.trim(), first, role: /llp|member/i.test(o.officer_role || "") ? "Partner" : "Director" };
      })
      .filter((p) => p.first && p.name.includes(" "))
      .map(({ name, role }) => ({ name, role }))
      .slice(0, 5);
  } catch {
    return [];
  }
}

module.exports = { directors, lib };
