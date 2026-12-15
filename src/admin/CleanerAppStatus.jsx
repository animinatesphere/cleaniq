// Admin → App updates → "Cleaners: app version and location". Who has the newest worker app, who
// still has an old one, who has location off, and a box to message the cleaners you tick
// (phone notification + the app's notifications list + email).
import { useCallback, useEffect, useMemo, useState } from "react";
import { MapPin, RefreshCw, Send, Users } from "lucide-react";

const API = import.meta.env.VITE_API_URL;
const box = "rounded-2xl bg-[#0B2D22] border border-white/10 p-5";
const input = "w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-white/25 focus:outline-none focus:border-emerald-500/50";
const label = "block text-[11px] font-bold text-white/40 uppercase tracking-wide mb-1.5";
const ago = (d) => {
  if (!d) return "—";
  const days = Math.floor((Date.now() - new Date(d)) / 86400000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`;
};
const PHONE = { ios: "iPhone", android: "Android" };

const locState = (w) =>
  w.location === "on" ? (w.precise === false ? "rough" : "on")
  : w.location === "off" ? "off"
  : w.location === "not asked" ? "notAsked"
  : "unknown";
const LOC_BADGE = {
  on: ["Location on", "bg-emerald-500/15 text-emerald-300"],
  rough: ["Precise location off", "bg-amber-500/15 text-amber-300"],
  off: ["Location off", "bg-rose-500/15 text-rose-300"],
  notAsked: ["Not allowed yet", "bg-amber-500/15 text-amber-300"],
  unknown: ["Unknown (old app)", "bg-white/5 text-white/40"],
};
const APP_BADGE = {
  updated: ["Updated", "bg-emerald-500/15 text-emerald-300"],
  old: ["Old version", "bg-rose-500/15 text-rose-300"],
  never: ["Never opened the app", "bg-white/5 text-white/40"],
};

const FILTERS = [
  ["all", "All", () => true],
  ["old", "Not updated", (w) => w.app === "old"],
  ["updated", "Updated", (w) => w.app === "updated"],
  ["locOff", "Location off / not allowed", (w) => ["off", "notAsked", "rough"].includes(locState(w))],
  ["never", "Never opened the app", (w) => w.app === "never"],
];

const PRESETS = {
  update: {
    title: "Please update Cleaniq Services Pro",
    message: "Hi, a new version of Cleaniq Services Pro is ready. Please update it from the App Store (iPhone) or Google Play (Android), then open the app and log in. You need the new version to keep getting jobs and to share your location on the way to a clean.\n\nThank you!",
  },
  location: {
    title: "Please turn on location for Cleaniq Services Pro",
    message: "Hi, please allow location for Cleaniq Services Pro so the customer and the office can see when you're on your way and when you arrive.\n\niPhone: Settings → Cleaniq Services Pro → Location → \"While Using the App\", and turn on Precise Location.\nAndroid: Settings → Apps → Cleaniq Services Pro → Permissions → Location → \"Allow only while using the app\", and turn on \"Use precise location\".\n\nThank you!",
  },
  both: {
    title: "Please update the app and turn on location",
    message: "Hi, please do these two things for Cleaniq Services Pro:\n\n1. Update the app from the App Store (iPhone) or Google Play (Android), then open it and log in.\n2. Allow location. iPhone: Settings → Cleaniq Services Pro → Location → \"While Using the App\" and turn on Precise Location. Android: Settings → Apps → Cleaniq Services Pro → Permissions → Location → \"Allow only while using the app\" and turn on \"Use precise location\".\n\nThis lets the customer and the office see when you're on your way and when you arrive. Thank you!",
  },
};

export default function CleanerAppStatus() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [view, setView] = useState("old");
  const [picked, setPicked] = useState(() => new Set());
  const [form, setForm] = useState({ ...PRESETS.both, email: true });
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}/app-updates/admin/workers`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't load the cleaners");
      setData(d);
      setError("");
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const workers = useMemo(() => data?.workers || [], [data]);
  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k, , fn]) => [k, workers.filter(fn).length])), [workers]);
  const shown = useMemo(() => workers.filter(FILTERS.find(([k]) => k === view)[2]), [workers, view]);
  const allPicked = shown.length > 0 && shown.every((w) => picked.has(w._id));

  const toggle = (id) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAll = () => setPicked((s) => {
    const n = new Set(s);
    if (allPicked) shown.forEach((w) => n.delete(w._id)); else shown.forEach((w) => n.add(w._id));
    return n;
  });

  const send = async () => {
    const ids = [...picked];
    if (!ids.length || !form.message.trim()) return;
    if (!window.confirm(`Send "${form.title}" to ${ids.length} cleaner${ids.length === 1 ? "" : "s"}${form.email ? " (notification and email)" : " (notification only)"}?`)) return;
    setSending(true); setResult("");
    try {
      const r = await fetch(`${API}/app-updates/admin/message-workers`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workerIds: ids, title: form.title, message: form.message, email: form.email }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't send");
      setResult(`✅ ${d.message}`);
      setPicked(new Set());
    } catch (e) { setResult(`❌ ${e.message}`); }
    setSending(false);
  };

  return (
    <div className={box}>
      <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
        <h2 className="flex items-center gap-2 text-white font-bold text-lg"><Users size={18} /> Cleaners: app version and location</h2>
        <button onClick={load} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs font-bold text-white/70 hover:bg-white/10"><RefreshCw size={13} /> Refresh</button>
      </div>
      <p className="text-sm text-white/50 mb-4">
        The new app tells us its version and whether location is allowed each time the cleaner opens it.
        Older apps can't, so anyone who has used the app but hasn't reported in shows as <strong className="text-white/70">Old version</strong>.
        {data?.latest ? <> Newest version: <strong className="text-white/80">{data.latest}</strong>.</> : " No cleaner has opened the new version yet."}
      </p>
      {error && <p className="px-4 py-3 mb-4 rounded-xl bg-rose-500/15 border border-rose-500/25 text-rose-300 text-sm font-semibold">{error}</p>}

      <div className="flex flex-wrap gap-2 mb-4">
        {FILTERS.map(([k, text]) => (
          <button key={k} onClick={() => setView(k)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${view === k ? "bg-emerald-500 text-white border-emerald-500" : "bg-white/5 text-white/60 border-white/10 hover:border-emerald-500/40"}`}>
            {text} <span className="opacity-70">({counts[k] ?? 0})</span>
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-sm">
          <thead className="bg-white/5 text-[11px] uppercase tracking-wide text-white/40">
            <tr>
              <th className="p-3 w-10"><input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={allPicked} onChange={toggleAll} aria-label="Tick everyone shown" /></th>
              <th className="p-3 text-left">Cleaner</th>
              <th className="p-3 text-left">App</th>
              <th className="p-3 text-left">Location</th>
              <th className="p-3 text-left">Phone</th>
              <th className="p-3 text-left">Last used</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {!data && !error && <tr><td colSpan={6} className="p-6 text-center text-white/40">Loading…</td></tr>}
            {data && shown.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-white/40">No cleaners here.</td></tr>}
            {shown.map((w) => {
              const [appText, appCls] = APP_BADGE[w.app];
              const [locText, locCls] = LOC_BADGE[locState(w)];
              return (
                <tr key={w._id} className={picked.has(w._id) ? "bg-emerald-500/5" : ""}>
                  <td className="p-3"><input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={picked.has(w._id)} onChange={() => toggle(w._id)} aria-label={`Tick ${w.name}`} /></td>
                  <td className="p-3"><p className="text-white font-semibold">{w.name}</p><p className="text-xs text-white/40">{w.email}</p></td>
                  <td className="p-3"><span className={`px-2 py-1 rounded-full text-[11px] font-bold ${appCls}`}>{appText}</span>{w.version && <span className="ml-2 text-xs text-white/40">v{w.version}</span>}</td>
                  <td className="p-3"><span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-bold ${locCls}`}><MapPin size={11} /> {locText}</span></td>
                  <td className="p-3 text-white/60">{PHONE[w.phone] || "—"}{!w.canPush && <p className="text-[11px] text-white/30">No notifications</p>}</td>
                  <td className="p-3 text-white/60">{ago(w.lastActiveAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="mt-5 pt-5 border-t border-white/10">
        <h3 className="flex items-center gap-2 text-white font-bold mb-1"><Send size={16} /> Message the ticked cleaners ({picked.size})</h3>
        <p className="text-xs text-white/40 mb-3">They get a phone notification (if notifications are on), it appears in the app's notifications list, and an email. Android phones only get the email for now.</p>
        <div className="flex flex-wrap gap-2 mb-3">
          <button onClick={() => setForm((f) => ({ ...f, ...PRESETS.update }))} className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-bold text-white/70 hover:bg-white/10">Use "Please update"</button>
          <button onClick={() => setForm((f) => ({ ...f, ...PRESETS.location }))} className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-bold text-white/70 hover:bg-white/10">Use "Turn on location"</button>
          <button onClick={() => setForm((f) => ({ ...f, ...PRESETS.both }))} className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-bold text-white/70 hover:bg-white/10">Use "Update and turn on location"</button>
        </div>
        <div className="space-y-3">
          <div>
            <span className={label}>Title</span>
            <input className={input} maxLength={80} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </div>
          <div>
            <span className={label}>Message</span>
            <textarea className={`${input} resize-y`} rows={6} maxLength={1000} value={form.message} onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))} />
          </div>
          <label className="flex items-center gap-2 text-sm text-white/80 cursor-pointer">
            <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.checked }))} />
            Also send it by email
          </label>
        </div>
        <div className="flex items-center gap-4 flex-wrap mt-4">
          <button onClick={send} disabled={sending || !picked.size || !form.message.trim()} className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-sm font-bold disabled:opacity-50">
            {sending ? <RefreshCw size={15} className="animate-spin" /> : <Send size={15} />} {sending ? "Sending…" : `Send to ${picked.size} cleaner${picked.size === 1 ? "" : "s"}`}
          </button>
          {result && <span className="text-sm font-semibold text-white/80">{result}</span>}
        </div>
      </div>
    </div>
  );
}
