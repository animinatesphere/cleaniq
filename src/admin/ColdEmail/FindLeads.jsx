import { useEffect, useRef, useState } from "react";
import { Sparkles, X, Loader2, CheckCircle2, Zap, Globe } from "lucide-react";
import { api } from "./coldApi";

// "Find new contacts" (Contacts page): first adds emails already found overnight (the lead bank) in
// seconds, then, if more are wanted, starts the n8n lead finder (map / Companies House → website →
// email) for the chosen areas and business types and shows progress. New contacts appear by themselves.
const TYPES = [
  ["68310", "Estate & letting agents"],
  ["68320", "Property management"],
  ["55209", "Holiday lets & short stays"],
  ["86230", "Dentists"],
  ["88910", "Nurseries"],
  ["93130", "Gyms"],
  ["69201", "Accountants"],
  ["69102", "Solicitors"],
  ["86210", "GP surgeries"],
  ["55100", "Hotels"],
  ["map:offices", "All offices (map only)"],
  ["map:food", "Restaurants, cafes & pubs (map only)"],
  ["map:salons", "Hair & beauty salons (map only)"],
];
const SOURCES = [
  ["map", "Map (OpenStreetMap)", "Local businesses that list their website or email. Finds the most emails."],
  ["ch", "Companies House", "Registered UK companies with directors' names. Fewer have a website."],
];
const KEY = "cq_find_leads";
const RUN_MINUTES = 90;

const saved = () => {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
};

export default function FindLeads({ onNewContacts }) {
  const [open, setOpen] = useState(false);
  const [areas, setAreas] = useState(saved().areas || "Manchester, Salford, Stockport, Trafford");
  const [types, setTypes] = useState(saved().types || TYPES.slice(0, 8).map(([c]) => c));
  const [max, setMax] = useState(saved().max || 100);
  const [sources, setSources] = useState(saved().sources || ["map", "ch"]);
  const [err, setErr] = useState("");
  const [starting, setStarting] = useState(false);
  const [run, setRun] = useState(() => {
    const r = saved().run;
    return r && Date.now() - new Date(r.startedAt) < RUN_MINUTES * 60000 ? r : null;
  });
  const [progress, setProgress] = useState(null);
  const [done, setDone] = useState(false);
  const [bank, setBank] = useState(null); // what's waiting in the lead bank for these choices
  const lastAdded = useRef(0);
  const [again, setAgain] = useState(null); // "Look again": websites with no email, opened in a real browser
  const [againNote, setAgainNote] = useState("");
  const againRef = useRef(null);

  // "Look again" status while the window is open (every 4 seconds while it runs).
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    let t;
    const tick = async () => {
      try {
        const a = await api("/look-again");
        if (!live) return;
        const prev = againRef.current;
        if (prev?.running && !a.running) { onNewContacts?.(); setAgainNote(`Done: ${prev.found} new emails from ${prev.total} websites.`); }
        againRef.current = a;
        setAgain(a);
        if (a.running) t = setTimeout(tick, 4000);
      } catch { /* not shown */ }
    };
    tick();
    return () => { live = false; clearTimeout(t); };
  }, [open, again?.running, onNewContacts]);

  async function lookAgain() {
    setAgainNote("");
    try {
      const r = await api("/look-again", { method: "POST" });
      if (!r.started && !r.running) setAgainNote("No websites are waiting to be looked at again.");
      const next = { ...(againRef.current || {}), ...r, running: r.running ?? r.started };
      againRef.current = next;
      setAgain(next);
    } catch (e) { setAgainNote(e.message); }
  }

  // While the window is open: how many found emails are ready for the chosen areas and types.
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const q = new URLSearchParams({ types: types.join(","), areas });
        const b = await api(`/lead-bank?${q}`);
        if (live) setBank(b);
      } catch { /* not shown */ }
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [open, types, areas]);

  // Poll progress while a search runs; refresh the list when new contacts arrive.
  useEffect(() => {
    if (!run || done) return undefined;
    let live = true;
    const tick = async () => {
      try {
        const p = await api(`/find-leads/status?since=${encodeURIComponent(run.startedAt)}`);
        if (!live) return;
        setProgress(p);
        if (p.added > lastAdded.current) { lastAdded.current = p.added; onNewContacts?.(); }
        // Finished when nothing new has been checked for 3 minutes (or after 90 minutes).
        const now = Date.now();
        const quiet = now - new Date(p.lastAt || run.startedAt);
        setDone((p.checked > 0 && quiet > 3 * 60000) || now - new Date(run.startedAt) > RUN_MINUTES * 60000);
      } catch { /* try again next time */ }
    };
    tick();
    const iv = setInterval(tick, 5000);
    return () => { live = false; clearInterval(iv); };
  }, [run, done, onNewContacts]);


  function remember(extra) {
    try { localStorage.setItem(KEY, JSON.stringify({ areas, types, max, sources, ...extra })); } catch { /* fine */ }
  }

  async function start() {
    setErr("");
    if (!types.length) return setErr("Pick at least one type of business.");
    if (!areas.trim()) return setErr("Type at least one area.");
    if (!sources.length) return setErr("Pick where to look.");
    setStarting(true);
    try {
      const r = await api("/find-leads", { method: "POST", body: JSON.stringify({ areas: areas.split(","), types, max: Number(max), sources }) });
      const newRun = { startedAt: r.startedAt, max: r.max, fromBank: r.fromBank?.added || 0, note: r.note || "" };
      lastAdded.current = 0;
      setProgress(null);
      setDone(!r.started);
      if (r.fromBank?.added) onNewContacts?.();
      setRun(newRun);
      remember({ run: newRun });
      setOpen(false);
    } catch (e) {
      setErr(e.message);
    } finally {
      setStarting(false);
    }
  }

  function closeRun() {
    setRun(null);
    setProgress(null);
    remember({ run: null });
  }

  const running = run && !done;
  return (
    <>
      <button
        onClick={() => { setErr(""); setOpen(true); }}
        disabled={running}
        title="Add emails found overnight, and search for more local businesses"
        className="flex items-center gap-2 px-4 py-2 bg-white/6 border border-emerald-500/30 text-emerald-300 text-sm font-bold rounded-xl hover:bg-emerald-500/10 transition-all cursor-pointer disabled:opacity-60"
      >
        {running ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
        {running ? "Finding contacts…" : "Find new contacts"}
      </button>

      {run && (
        <div className="fixed bottom-5 right-5 z-40 w-[calc(100vw-2.5rem)] max-w-sm bg-[#0B2D22] border border-emerald-500/25 rounded-2xl p-4 shadow-2xl">
          <div className="flex items-start gap-3">
            {done ? <CheckCircle2 size={18} className="text-emerald-400 mt-0.5 shrink-0" /> : <Loader2 size={18} className="text-emerald-400 animate-spin mt-0.5 shrink-0" />}
            <div className="flex-1 min-w-0">
              <p className="text-white font-bold text-sm">{done ? (progress?.checked ? "Search finished" : "Done") : "Finding new contacts…"}</p>
              {run.fromBank > 0 && (
                <p className="text-emerald-300 text-xs mt-1 flex items-center gap-1.5"><Zap size={12} /> <b>{run.fromBank}</b> added straight away from the lead bank</p>
              )}
              {!!run.note && <p className="text-amber-300/80 text-[11px] mt-1">{run.note}</p>}
              {(!done || progress?.checked > 0) && <p className="text-white/55 text-xs mt-1">
                {progress?.checked
                  ? <>Checked <b className="text-white">{progress.checked}</b> companies · emails found <b className="text-white">{progress.found}</b> · new contacts <b className="text-emerald-300">{progress.added}</b></>
                  : "Searching for more… the first map search of an area can take a few minutes, then new contacts appear one by one."}
              </p>}
              {progress?.map && progress.checked > 0 && (
                <p className="text-white/40 text-[11px] mt-1">
                  Map: {progress.map.checked} checked, {progress.map.found} emails · Companies House: {progress.ch.checked} checked, {progress.ch.found} emails
                </p>
              )}
              {!done && <p className="text-white/30 text-[11px] mt-1">You can leave this page; it keeps going on the server.</p>}
            </div>
            <button onClick={closeRun} className="text-white/30 hover:text-white/70 cursor-pointer" title="Hide"><X size={15} /></button>
          </div>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div className="w-full max-w-lg bg-[#0B2D22] border border-white/10 rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-white font-black text-lg flex items-center gap-2"><Sparkles size={17} className="text-emerald-400" /> Find new contacts</h3>
                <p className="text-white/45 text-xs mt-1">Adds emails found overnight straight away, then looks up more local businesses on the map (OpenStreetMap) and Companies House if needed. Businesses checked in the last 90 days are skipped.</p>
              </div>
              <button onClick={() => setOpen(false)} className="text-white/40 hover:text-white cursor-pointer"><X size={18} /></button>
            </div>

            {bank && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3">
                <p className="text-emerald-200 text-sm font-bold flex items-center gap-2">
                  <Zap size={15} /> {bank.matching.toLocaleString()} emails ready for these choices
                </p>
                <p className="text-white/50 text-[11px] mt-1 leading-snug">
                  {bank.matching
                    ? `They're added in seconds. ${bank.waiting.toLocaleString()} in the lead bank altogether; it fills up every night (10pm–6am) across Greater Manchester.`
                    : `The lead bank fills up every night (10pm–6am) across Greater Manchester${bank.waiting ? ` (${bank.waiting.toLocaleString()} waiting for other areas or types)` : ""}. Until then, this searches live.`}
                </p>
              </div>
            )}

            {again && (again.running || again.waiting > 0 || againNote) && (
              <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3">
                <p className="text-white/80 text-sm font-bold flex items-center gap-2"><Globe size={15} className="text-sky-300" /> Look again in a real browser</p>
                <p className="text-white/50 text-[11px] mt-1 leading-snug">
                  {again.running
                    ? `Opening websites… ${again.done} of ${again.total} looked at, ${again.found} new emails. You can close this window.`
                    : `${(again.waiting || 0).toLocaleString()} businesses have a website but no email found yet. Many only show it after the page loads properly, so we open them like a visitor would (free, about 10 seconds each). This also happens every night, 1am–6am.`}
                </p>
                {againNote && <p className="text-emerald-300 text-xs mt-1.5">{againNote}</p>}
                {!again.running && again.waiting > 0 && (
                  <button onClick={lookAgain} className="mt-2 px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-400/30 text-sky-200 text-xs font-bold hover:bg-sky-500/25 cursor-pointer">
                    Look again at {Math.min(300, again.waiting).toLocaleString()} websites now
                  </button>
                )}
              </div>
            )}

            <div>
              <label className="text-white/60 text-xs font-bold">Where to look</label>
              <div className="mt-2 grid sm:grid-cols-2 gap-2">
                {SOURCES.map(([id, label, desc]) => {
                  const on = sources.includes(id);
                  return (
                    <button key={id} type="button" onClick={() => setSources(on ? sources.filter((x) => x !== id) : [...sources, id])}
                      className={`text-left rounded-xl border px-3 py-2.5 cursor-pointer transition-all ${on ? "bg-emerald-500/15 border-emerald-500/40" : "bg-white/[0.03] border-white/10"}`}>
                      <p className={`text-sm font-bold ${on ? "text-emerald-200" : "text-white/55"}`}>{on ? "✓ " : ""}{label}</p>
                      <p className="text-white/40 text-[11px] mt-0.5 leading-snug">{desc}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="text-white/60 text-xs font-bold">Areas <span className="text-white/30 font-normal">(towns, separated by commas)</span></label>
              <input value={areas} onChange={(e) => setAreas(e.target.value)} className="mt-1 w-full bg-white/[0.06] border border-white/10 rounded-xl px-3 py-2.5 text-white text-sm outline-none focus:border-emerald-500/50" />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-white/60 text-xs font-bold">Type of business</label>
                <button type="button" onClick={() => setTypes(types.length === TYPES.length ? [] : TYPES.map(([c]) => c))} className="text-emerald-300 text-[11px] font-bold cursor-pointer">{types.length === TYPES.length ? "Clear" : "Select all"}</button>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {TYPES.map(([code, label]) => {
                  const on = types.includes(code);
                  return (
                    <button key={code} type="button" onClick={() => setTypes(on ? types.filter((t) => t !== code) : [...types, code])}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-all ${on ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-200" : "bg-white/[0.03] border-white/10 text-white/45 hover:text-white/75"}`}>
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="text-white/60 text-xs font-bold">How many new contacts</label>
              <div className="mt-2 flex flex-wrap gap-2">
                {[50, 100, 200, 400, 1000].map((n) => (
                  <button key={n} type="button" onClick={() => setMax(n)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${Number(max) === n ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-200" : "bg-white/[0.03] border-white/10 text-white/45"}`}>
                    {n}
                  </button>
                ))}
              </div>
              <p className="text-white/35 text-[11px] mt-1.5">Ready emails from the lead bank come first. If there aren't enough, it searches live for the rest (the map gives far more emails than Companies House).</p>
            </div>

            {err && <p className="text-rose-300 text-sm">{err}</p>}

            <div className="flex gap-3 pt-1">
              <button onClick={() => setOpen(false)} className="flex-1 py-2.5 rounded-xl border border-white/10 text-white/50 text-sm font-bold hover:bg-white/5 cursor-pointer">Cancel</button>
              <button onClick={start} disabled={starting} className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-bold hover:bg-emerald-400 cursor-pointer disabled:opacity-60">
                {starting ? "Adding…" : bank?.matching >= Number(max) ? `Add ${Number(max)} now` : "Start"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
