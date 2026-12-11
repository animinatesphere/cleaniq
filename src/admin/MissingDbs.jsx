// Admin → Workers: cleaners we have no DBS certificate for. Send each one (or everyone) a private
// link by email, text and app notification; they upload it on the website (/dbs/<link>).
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp, RefreshCw, Send, ShieldAlert, ShieldCheck } from "lucide-react";

const API = import.meta.env.VITE_API_URL;
const day = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function MissingDbs({ onOpen }) {
  const [list, setList] = useState(null);
  const [openList, setOpenList] = useState(false);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(() => fetch(`${API}/workers/dbs/missing`)
    .then((r) => (r.ok ? r.json() : []))
    .then((d) => setList(Array.isArray(d) ? d : []))
    .catch(() => setList([])), []);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const sendOne = async (w) => {
    setBusy(w._id); setMsg("");
    try {
      const r = await fetch(`${API}/workers/${w._id}/documents/dbs/request`, { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't send the link.");
      setMsg(`✅ ${d.message}`);
      load();
    } catch (e) { setMsg(`❌ ${e.message}`); }
    setBusy("");
  };
  const sendAll = async () => {
    if (!window.confirm(`Send a DBS upload link to all ${list.length} cleaner${list.length === 1 ? "" : "s"} without one (email, text and app)?`)) return;
    setBusy("all"); setMsg("");
    try {
      const r = await fetch(`${API}/workers/dbs/request-missing`, { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't send the links.");
      setMsg(`✅ ${d.message}`);
      load();
    } catch (e) { setMsg(`❌ ${e.message}`); }
    setBusy("");
  };

  if (!list) return null;
  if (!list.length) {
    return (
      <div className="bg-[#0B2D22] border border-white/7 rounded-2xl px-5 py-4 flex items-center gap-3 text-sm text-white/70">
        <ShieldCheck size={18} className="text-emerald-400" /> Every cleaner has a DBS certificate on file.
      </div>
    );
  }
  return (
    <div className="bg-[#0B2D22] border border-amber-500/25 rounded-2xl overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 px-5 py-4">
        <button type="button" onClick={() => setOpenList((o) => !o)} className="flex items-center gap-3 flex-1 text-left">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-amber-500/15 text-amber-400"><ShieldAlert size={18} /></div>
          <div className="flex-1">
            <p className="text-white font-bold">{list.length} cleaner{list.length === 1 ? "" : "s"} without a DBS certificate</p>
            <p className="text-xs text-white/40">Send them a private link to upload it. You'll get an email when someone uploads.</p>
          </div>
          {openList ? <ChevronUp size={18} className="text-white/40" /> : <ChevronDown size={18} className="text-white/40" />}
        </button>
        <button type="button" onClick={sendAll} disabled={!!busy} className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#071D16] text-sm font-black disabled:opacity-50">
          {busy === "all" ? <RefreshCw size={15} className="animate-spin" /> : <Send size={15} />} Send link to all {list.length}
        </button>
      </div>
      {msg && <p className="px-5 pb-3 text-sm font-semibold text-white/80">{msg}</p>}
      {openList && (
        <ul className="border-t border-white/10 divide-y divide-white/5">
          {list.map((w) => (
            <li key={w._id} className="flex items-center gap-3 px-5 py-3 text-sm">
              <button type="button" onClick={() => onOpen?.(w._id)} className="flex-1 min-w-0 text-left">
                <span className="block text-white font-semibold truncate hover:underline">{w.name || "Cleaner"}</span>
                <span className="block text-xs text-white/40 truncate">{[w.email, w.phone].filter(Boolean).join(" · ") || "No email or phone"}{w.requestedAt ? ` · link sent ${day(w.requestedAt)}` : ""}</span>
              </button>
              <button type="button" onClick={() => sendOne(w)} disabled={!!busy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white/80 hover:bg-white/10 text-xs font-bold disabled:opacity-50 shrink-0">
                {busy === w._id ? <RefreshCw size={13} className="animate-spin" /> : <Send size={13} />} {w.requestedAt ? "Send again" : "Send link"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
