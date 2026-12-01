// Ask several applicants at once to fill in what's missing from their application.
import { useState } from "react";
import { ChevronLeft, ExternalLink, Mail, RefreshCw } from "lucide-react";
import PageHeader from "./PageHeader";

const WEEK = 7 * 864e5;
const day = (d) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const lackingOf = (a) => [...(a.missing?.questions || []), ...(a.missing?.docs || [])];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export default function AskMissing({ applicants, send, onBack, onOpen, pillClass }) {
  const [now] = useState(() => Date.now());
  const rows = applicants.filter((a) => a.status !== "Rejected" && lackingOf(a).length > 0);
  // Ticked to start with: not hired yet, and not already asked in the last week.
  const [ticked, setTicked] = useState(() => new Set(rows.filter((a) => a.status !== "Hired" && !(a.detailsRequestedAt && now - new Date(a.detailsRequestedAt) < WEEK)).map((a) => a._id)));
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState({}); // id -> "sent" | error text
  const chosen = rows.filter((a) => ticked.has(a._id) && results[a._id] !== "sent");
  const sentCount = Object.values(results).filter((r) => r === "sent").length;

  const toggle = (id) => setTicked((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const all = rows.length > 0 && rows.every((a) => ticked.has(a._id));

  const sendAll = async () => {
    if (!window.confirm(`Email ${chosen.length} ${chosen.length === 1 ? "person" : "people"} a link to fill in what's missing?`)) return;
    setBusy(true);
    for (const a of chosen) {
      try {
        const r = await send(a._id);
        setResults((o) => ({ ...o, [a._id]: r.sent ? "sent" : "The email didn't send" }));
      } catch (e) { setResults((o) => ({ ...o, [a._id]: e.message })); }
      await wait(700); // the email service limits how fast we can send
    }
    setBusy(false);
  };

  return (
    <div className="space-y-5 pb-20">
      <PageHeader title="Ask for missing details" sub="Each person gets their own link, showing only the questions and documents they haven't sent. They don't apply again.">
        <button onClick={onBack} disabled={busy} className="flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/70 hover:bg-white/10 disabled:opacity-50"><ChevronLeft size={16} /> All applicants</button>
        <button onClick={sendAll} disabled={busy || !chosen.length} className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50">
          {busy ? <RefreshCw size={15} className="animate-spin" /> : <Mail size={15} />} {busy ? `Sending… ${sentCount} sent` : `Email ${chosen.length} ${chosen.length === 1 ? "person" : "people"}`}
        </button>
      </PageHeader>
      <div className="rounded-2xl bg-[#0B2D22] border border-white/10 overflow-hidden">
        {rows.length === 0 ? <p className="p-8 text-sm text-white/60">Nobody has anything missing.</p> : (
          <>
            <label className="flex items-center gap-3 px-5 py-3 border-b border-white/10 text-sm font-bold text-white cursor-pointer">
              <input type="checkbox" checked={all} disabled={busy} onChange={() => setTicked(all ? new Set() : new Set(rows.map((a) => a._id)))} className="w-4 h-4 accent-emerald-600" /> Select everyone ({rows.length})
            </label>
            <ul className="divide-y divide-white/10">
              {rows.map((a) => {
                const result = results[a._id];
                return (
                  <li key={a._id} className="flex items-start gap-3 px-5 py-4">
                    <input type="checkbox" aria-label={`Ask ${a.fullName}`} checked={ticked.has(a._id)} disabled={busy || result === "sent"} onChange={() => toggle(a._id)} className="w-4 h-4 mt-1 accent-emerald-600 shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="flex items-center gap-2 flex-wrap text-sm font-bold text-white">{a.fullName} <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${pillClass(a.status || "Applied")}`}>{a.status || "Applied"}</span></p>
                      <p className="text-xs text-white/40 mt-0.5 break-words">{a.email} · applied {day(a.createdAt)}{a.detailsRequestedAt ? ` · last asked ${day(a.detailsRequestedAt)}` : ""}</p>
                      <p className="text-sm text-white/60 mt-1.5"><span className="font-bold text-white/90">{lackingOf(a).length} missing:</span> {lackingOf(a).join(", ")}</p>
                      {result && <p className={`text-sm font-bold mt-1 ${result === "sent" ? "text-emerald-400" : "text-rose-400"}`}>{result === "sent" ? "Link emailed" : result}</p>}
                    </div>
                    <button onClick={() => onOpen(a)} disabled={busy} aria-label={`Open ${a.fullName}`} title="Open" className="p-2 rounded-lg text-white/40 hover:text-emerald-400 hover:bg-white/5 shrink-0 disabled:opacity-40"><ExternalLink size={16} /></button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
