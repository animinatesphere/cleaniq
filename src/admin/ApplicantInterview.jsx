// The AI interview box on an applicant's side page: send the link, then listen and read the notes.
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Link2, Mail, MessageCircle, Mic, Play } from "lucide-react";
import { Card } from "./sideParts";

const API = import.meta.env.VITE_API_URL;
const when = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const STATUS = { sent: "Link sent, not started", in_progress: "In progress", interrupted: "Cut off — they've been emailed a link to carry on", finished: "Finished", cancelled: "Cancelled" };
const REASONS = { finished: "The interviewer finished all the questions", "time limit": "It reached the time limit", "applicant left the call": "The call was cut off (connection lost or page closed)", "applicant ended": "The applicant pressed End interview", "ai error": "The AI interviewer had a technical problem" };
// Twilio, per minute (USD list prices): ConversationRelay $0.07 + browser call $0.004 + recording $0.0025.
const TWILIO_PER_MIN = 0.0765;

function Result({ iv }) {
  const [audio, setAudio] = useState("");
  const [loading, setLoading] = useState(false);
  const [frames, setFrames] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const flagged = (iv.checks || []).filter((c) => c.concern);
  const away = (iv.events || []).filter((e) => e.type === "left_tab").length;
  const parts = iv.recordings?.length > 1 ? iv.recordings : null;
  const [part, setPart] = useState(0);
  const mins = Math.ceil((iv.secondsUsed || iv.recordingSeconds || 0) / 60);
  const loadAudio = async (n = 0) => {
    setLoading(true); setPart(n);
    try { const r = await fetch(`${API}/interviews/${iv._id}/recording${parts ? `?part=${n}` : ""}`); if (!r.ok) throw new Error(); setAudio(URL.createObjectURL(await r.blob())); }
    catch { setAudio("error"); } finally { setLoading(false); }
  };
  const loadFrames = async () => { const r = await fetch(`${API}/interviews/${iv._id}/flagged`).catch(() => null); setFrames(r?.ok ? await r.json() : []); };
  return (
    <div className="space-y-4">
      {(iv.endReason || mins > 0) && (
        <p className="text-xs text-white/50">
          {iv.endReason ? `${REASONS[iv.endReason] || iv.endReason}. ` : ""}
          {mins > 0 ? `About ${mins} min${iv.resumes ? ` in ${iv.resumes + 1} parts` : ""} · Twilio cost about $${(mins * TWILIO_PER_MIN).toFixed(2)}` : ""}
        </p>
      )}
      <div>
        {parts && (
          <div className="flex flex-wrap gap-2 mb-2">{parts.map((x, i) => <button key={x.sid} onClick={() => { setAudio(""); loadAudio(i); }} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${part === i && audio ? "bg-emerald-500 text-white border-emerald-500" : "bg-white/5 text-white/80 border-white/10"}`}>Part {i + 1} ({Math.max(1, Math.round((x.seconds || 0) / 60))} min)</button>)}</div>
        )}
        {iv.recordingSid ? (
          audio && audio !== "error" ? <audio controls src={audio} className="w-full" /> :
          <button onClick={() => loadAudio(0)} disabled={loading} className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50"><Play size={15} /> {loading ? "Loading…" : `Play recording${iv.recordingSeconds ? ` (${Math.round(iv.recordingSeconds / 60)} min)` : ""}`}</button>
        ) : <p className="text-sm text-white/40">The recording isn't ready yet (it can take a minute or two).</p>}
        {audio === "error" && <p className="text-sm text-rose-400 mt-1">Couldn't load the recording.</p>}
      </div>
      {iv.summary?.overall ? (
        <>
          <div><p className="text-xs text-white/40 mb-1">AI notes (not a decision)</p><p className="text-sm text-white/90">{iv.summary.overall}</p></div>
          <dl className="divide-y divide-white/10 -my-1">
            {iv.summary.answers.map((a, i) => (
              <div key={i} className="py-2.5"><dt className="text-xs font-bold text-white/60">{a.question}</dt><dd className="text-sm text-white/90 mt-0.5">{a.notes}</dd></div>
            ))}
          </dl>
        </>
      ) : <p className="text-sm text-white/40">Notes are being written…</p>}
      {(iv.summary?.concerns?.length > 0 || flagged.length > 0 || away > 0) && (
        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/25 space-y-1">
          <p className="flex items-center gap-1.5 text-sm font-bold text-amber-400"><AlertTriangle size={14} /> To check</p>
          {(iv.summary?.concerns || []).map((c) => <p key={c} className="text-sm text-white/80">{c}</p>)}
          {flagged.length > 0 && <p className="text-sm text-white/80">Camera: {[...new Set(flagged.map((c) => c.concern))].join("; ")} ({flagged.length} of {iv.checks.length} checks)</p>}
          {flagged.length > 0 && (frames ? (
            <div className="flex flex-wrap gap-2 pt-1">{frames.map((f, i) => <figure key={i} className="w-32"><img src={`data:image/jpeg;base64,${f.jpeg}`} alt={f.concern} className="rounded-lg w-full" /><figcaption className="text-[11px] text-white/60">{when(f.at)}</figcaption></figure>)}</div>
          ) : <button onClick={loadFrames} className="text-sm font-bold text-amber-400 underline">See the camera pictures</button>)}
        </div>
      )}
      {(iv.checks || []).length > 0 && flagged.length === 0 && <p className="flex items-center gap-1.5 text-sm text-emerald-400"><CheckCircle2 size={14} /> Camera checks: nothing unusual ({iv.checks.length} checks)</p>}
      <div>
        <button onClick={() => setShowAll(!showAll)} className="text-sm font-bold text-emerald-400 underline">{showAll ? "Hide" : "Read"} the full conversation</button>
        {showAll && (
          <ol className="mt-2 space-y-2 max-h-96 overflow-y-auto">
            {(iv.transcript || []).map((t, i) => <li key={i} className="text-sm"><span className={`font-bold ${t.role === "ai" ? "text-emerald-400" : "text-white"}`}>{t.role === "ai" ? "Interviewer" : "Applicant"}:</span> <span className="text-white/80">{t.text}</span></li>)}
          </ol>
        )}
      </div>
    </div>
  );
}

export default function ApplicantInterview({ applicant: a, onMessage }) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const load = useCallback(() => {
    fetch(`${API}/interviews/applicant/${a._id}`).then((r) => (r.ok ? r.json() : [])).then(setList).catch(() => setList([]));
  }, [a._id]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const send = async (email) => {
    if (email && !window.confirm(`Email ${a.fullName} a link to do their AI interview? It works for 7 days.`)) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/interviews/applicant/${a._id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || "Couldn't make the interview link.");
      setLink(d.link);
      if (email) onMessage(d.sent ? { type: "success", text: `Interview link emailed to ${a.email}` } : { type: "error", text: "The email didn't send. Copy the link below and send it yourself." });
      load();
    } catch (e) { onMessage({ type: "error", text: e.message }); } finally { setBusy(false); }
  };
  const wa = String(a.phone || "").replace(/\D/g, "").replace(/^0/, "44");
  const plain = "flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/80 hover:bg-white/10";
  const latest = list?.[0];
  // Every finished interview shows its recording and notes, newest first (an unused newer link
  // must not hide an earlier finished interview).
  const finished = (list || []).filter((iv) => iv.status === "finished" || iv.status === "interrupted");

  // AI interviews are replaced by the CBT assessment: only show past ones.
  if (!list?.length) return null;

  return (
    <Card title="AI interview (old)" icon={Mic}>
      <div className="space-y-4">
        {list === null ? <p className="text-sm text-white/40">Loading…</p> : list.length === 0 ? <p className="text-sm text-white/60">No interview yet. Send a link and the applicant does a spoken interview with our AI interviewer, with their camera on. It's recorded for you to listen to.</p> : (
          <ul className="space-y-1">
            {list.map((iv) => (
              <li key={iv._id} className="text-sm"><span className={`font-bold ${iv.status === "finished" ? "text-emerald-400" : "text-white"}`}>{STATUS[iv.status]}</span> <span className="text-white/40">· sent {when(iv.createdAt)}{iv.status === "sent" ? ` · link works until ${when(iv.expires)}` : ""}{iv.endedAt ? ` · finished ${when(iv.endedAt)}` : ""}</span></li>
            ))}
          </ul>
        )}
        {finished.map((iv) => (
          <div key={iv._id} className="pt-4 border-t border-white/10">
            {finished.length > 1 && <p className="text-xs text-white/40 mb-2">Interview finished {when(iv.endedAt)}</p>}
            <Result iv={iv} />
          </div>
        ))}
        <div className="flex flex-wrap gap-2 pt-1">
          <button onClick={() => send(true)} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50"><Mail size={14} /> {busy ? "Please wait…" : latest ? "Send a new interview link" : "Email interview link"}</button>
          {!link && <button onClick={() => send(false)} disabled={busy} className={plain}><Link2 size={14} /> Get a link to send myself</button>}
        </div>
        {link && (
          <div className="space-y-2">
            <input readOnly value={link} aria-label="Interview link" onFocus={(e) => e.target.select()} className="w-full px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-white" />
            <div className="flex flex-wrap gap-2">
              <button onClick={() => navigator.clipboard?.writeText(link).then(() => onMessage({ type: "success", text: "Link copied" }))} className={plain}><Copy size={14} /> Copy</button>
              {wa.length >= 10 && <a href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hi ${String(a.fullName || "").split(" ")[0]}, thank you for applying to Cleaniq Services. Your interview is ready, you can do it whenever suits you in the next 7 days: ${link}`)}`} target="_blank" rel="noopener noreferrer" className={plain}><MessageCircle size={14} /> WhatsApp</a>}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
