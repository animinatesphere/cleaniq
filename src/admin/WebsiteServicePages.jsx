// Admin → Services: the website's service pages (/services/…) as listed in the menu, footer and
// Google's list. Rename, change the short description, reorder, remove from the website or put back.
// Saving commits src/content/servicePages.json to GitHub, and the website updates in 2–3 minutes.
// The page text itself is edited in /content-admin.
import { useEffect, useState } from "react";
import { Globe, ArrowUp, ArrowDown, Eye, EyeOff, Loader2, ExternalLink, Save } from "lucide-react";

const API = import.meta.env.VITE_API_URL;

async function call(path, opts = {}) {
  const r = await fetch(`${API}/site-content${path}`, { ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.message || `Error ${r.status}`);
  return d;
}

export default function WebsiteServicePages() {
  const [pages, setPages] = useState(null);
  const [saved, setSaved] = useState("");
  const [sha, setSha] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  const load = async () => {
    try {
      const d = await call("/service-pages");
      setPages(d.pages);
      setSaved(JSON.stringify(d.pages));
      setSha(d.sha);
    } catch (e) {
      setNote({ error: true, text: e.message });
    }
  };
  useEffect(() => { load(); }, []);

  const change = (i, patch) => setPages(pages.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const move = (i, by) => {
    const j = i + by;
    if (j < 0 || j >= pages.length) return;
    const next = [...pages];
    [next[i], next[j]] = [next[j], next[i]];
    setPages(next);
  };
  const dirty = pages && JSON.stringify(pages) !== saved;

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const d = await call("/service-pages/publish", { method: "POST", body: JSON.stringify({ pages, sha }) });
      setPages(d.pages);
      setSaved(JSON.stringify(d.pages));
      setSha(d.sha);
      setNote({ text: d.message });
    } catch (e) {
      setNote({ error: true, text: e.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-[#0B2D22] border border-white/7 rounded-2xl p-6">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-5">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2"><Globe size={16} className="text-emerald-400" /> Website service pages</h3>
          <p className="text-xs text-white/40 mt-1 max-w-2xl">
            The service pages in the website's menu and footer. They're separate from the prices above: removing a price doesn't remove its page. Remove a page you no longer offer and visitors to it go to the Services page instead. Edit the text inside a page in <a href="/content-admin" className="text-emerald-400 hover:underline">Website content</a>.
          </p>
        </div>
        <button onClick={save} disabled={!dirty || busy} className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-sm font-bold disabled:opacity-40 disabled:cursor-not-allowed">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save to website
        </button>
      </div>

      {note && <p className={`mb-4 text-sm font-semibold ${note.error ? "text-rose-400" : "text-emerald-400"}`}>{note.text}</p>}
      {!pages && !note && <p className="text-sm text-white/40 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</p>}

      {pages && (
        <div className="space-y-2">
          {pages.map((p, i) => (
            <div key={p.slug} className={`rounded-xl border p-3 flex flex-col md:flex-row gap-3 md:items-center ${p.hidden ? "border-white/5 bg-white/[0.02] opacity-60" : "border-white/10 bg-white/[0.04]"}`}>
              <div className="flex md:flex-col gap-1">
                <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="p-1 rounded-md text-white/40 hover:text-white hover:bg-white/10 disabled:opacity-20"><ArrowUp size={14} /></button>
                <button onClick={() => move(i, 1)} disabled={i === pages.length - 1} aria-label="Move down" className="p-1 rounded-md text-white/40 hover:text-white hover:bg-white/10 disabled:opacity-20"><ArrowDown size={14} /></button>
              </div>
              <div className="flex-1 grid md:grid-cols-[minmax(160px,1fr)_2fr] gap-2">
                <input value={p.name} maxLength={60} onChange={(e) => change(i, { name: e.target.value })} aria-label="Page name"
                  className="p-2.5 rounded-lg bg-white/5 border border-white/10 text-white text-sm font-bold focus:outline-none focus:border-emerald-500/50" />
                <input value={p.blurb} maxLength={200} onChange={(e) => change(i, { blurb: e.target.value })} aria-label="Short description"
                  className="p-2.5 rounded-lg bg-white/5 border border-white/10 text-white/80 text-sm focus:outline-none focus:border-emerald-500/50" />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!p.hidden && (
                  <a href={`/services/${p.slug}`} target="_blank" rel="noreferrer" className="p-2 rounded-lg text-white/40 hover:text-white hover:bg-white/10" aria-label="Open page"><ExternalLink size={15} /></a>
                )}
                <button onClick={() => change(i, { hidden: !p.hidden })}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border ${p.hidden ? "border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10" : "border-rose-500/30 text-rose-300 hover:bg-rose-500/10"}`}>
                  {p.hidden ? <><Eye size={14} /> Put back</> : <><EyeOff size={14} /> Remove from website</>}
                </button>
              </div>
            </div>
          ))}
          {dirty && <p className="text-xs text-amber-300 pt-1">Not saved yet: press "Save to website".</p>}
        </div>
      )}
    </div>
  );
}
