// The CBT assessment box on an applicant's side page: send the link, then see the score and answers.
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, Copy, Link2, Mail, MessageCircle, XCircle } from "lucide-react";
import { Card } from "./sideParts";

const API = import.meta.env.VITE_API_URL;
const when = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const STATUS = { sent: "Link sent, not started", in_progress: "Doing the test now", finished: "Finished", cancelled: "Cancelled" };

// Whether the result email went, and a button to send it (again), e.g. if it went to spam.
function ResultEmail({ t }) {
  const [sentAt, setSentAt] = useState(t.resultEmailedAt || null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const send = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`${API}/assessments/${t._id}/resend-result`, { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || "Couldn't send");
      setSentAt(d.resultEmailedAt); setMsg(d.message);
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  const label = t.passed ? '"You passed" email' : '"Not this time" email';
  return (
    <div className="text-xs text-white/50 space-y-1.5">
      <p>{sentAt ? `${label} sent ${when(sentAt)}.` : `${label} not sent yet.`}{t.passed ? " Arrange their face-to-face interview." : ""}</p>
      <button onClick={send} disabled={busy} className="flex items-center gap-1.5 font-bold text-emerald-400 hover:underline disabled:opacity-50"><Mail size={12} /> {busy ? "Sending…" : sentAt ? "Send it again" : "Send it now"}</button>
      {msg && <p className="text-white/70">{msg}</p>}
    </div>
  );
}

function Result({ t }) {
  const [open, setOpen] = useState(false);
  const away = (t.events || []).filter((e) => e.type === "left_tab").length;
  const mins = t.startedAt && t.finishedAt ? Math.max(1, Math.round((new Date(t.finishedAt) - new Date(t.startedAt)) / 60000)) : null;
  return (
    <div className="space-y-3">
      <div className={`p-4 rounded-xl border flex items-center gap-3 ${t.passed ? "bg-emerald-500/15 border-emerald-500/25" : "bg-rose-500/15 border-rose-500/25"}`}>
        {t.passed ? <CheckCircle2 size={22} className="text-emerald-400 shrink-0" /> : <XCircle size={22} className="text-rose-400 shrink-0" />}
        <div>
          <p className={`text-lg font-bold ${t.passed ? "text-emerald-400" : "text-rose-400"}`}>{t.passed ? "Passed" : "Didn't pass"} · {t.percent}%</p>
          <p className="text-xs text-white/60">{t.score} of {t.questions.length} right · pass mark {t.passMark}%{mins ? ` · took ${mins} min` : ""}{t.timedOut ? " · ran out of time" : ""}</p>
        </div>
      </div>
      <ResultEmail t={t} />
      {away > 0 && <p className="flex items-center gap-1.5 text-sm text-amber-400"><AlertTriangle size={14} /> Left the test page {away} time{away === 1 ? "" : "s"} during the test</p>}
      <button onClick={() => setOpen(!open)} className="text-sm font-bold text-emerald-400 underline">{open ? "Hide" : "See"} their answers</button>
      {open && (
        <ol className="space-y-2.5 max-h-96 overflow-y-auto">
          {t.questions.map((q, i) => {
            const c = t.answers?.[i];
            const right = c === q.answer;
            return (
              <li key={i} className="text-sm">
                <p className="font-bold text-white/80">{i + 1}. {q.q}</p>
                <p className={right ? "text-emerald-400" : "text-rose-400"}>{right ? "✓" : "✗"} {c >= 0 ? q.options[c] : "Not answered"}</p>
                {!right && <p className="text-white/40">Right answer: {q.options[q.answer]}</p>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export default function ApplicantAssessment({ applicant: a, onMessage }) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const load = useCallback(() => {
    fetch(`${API}/assessments/applicant/${a._id}`).then((r) => (r.ok ? r.json() : [])).then(setList).catch(() => setList([]));
  }, [a._id]);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const send = async (email) => {
    const prev = (list || [])[0];
    const warn = prev ? `\n\n⚠️ A test link was already sent on ${new Date(prev.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}${list.length > 1 ? ` (${list.length} sent so far)` : ""}.` : "";
    if (email && !window.confirm(`Email ${a.fullName} a link to do the assessment? It works for 7 days.${warn}`)) return;
    setBusy(true);
    try {
      const r = await fetch(`${API}/assessments/applicant/${a._id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || "Couldn't make the assessment link.");
      setLink(d.link);
      if (email) onMessage(d.sent ? { type: "success", text: `Assessment link emailed to ${a.email}` } : { type: "error", text: "The email didn't send. Copy the link below and send it yourself." });
      load();
    } catch (e) { onMessage({ type: "error", text: e.message }); } finally { setBusy(false); }
  };
  const cancel = async (id) => {
    if (!window.confirm("Cancel this assessment link? It will stop working.")) return;
    const r = await fetch(`${API}/assessments/${id}/cancel`, { method: "POST" }).catch(() => null);
    if (!r?.ok) onMessage({ type: "error", text: "Couldn't cancel it." });
    load();
  };
  const wa = String(a.phone || "").replace(/\D/g, "").replace(/^0/, "44");
  const plain = "flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/80 hover:bg-white/10";
  const finished = (list || []).filter((t) => t.status === "finished");

  return (
    <Card title="Assessment (CBT)" icon={ClipboardCheck}>
      <div className="space-y-4">
        {list === null ? <p className="text-sm text-white/40">Loading…</p> : list.length === 0 ? <p className="text-sm text-white/60">No assessment yet. Send a link and the applicant does the multiple-choice test online. It's marked straight away, and if they pass they're emailed about a face-to-face interview.</p> : (
          <ul className="space-y-1">
            {list.map((t) => (
              <li key={t._id} className="text-sm flex flex-wrap items-center gap-x-2">
                <span className={`font-bold ${t.status === "finished" ? (t.passed ? "text-emerald-400" : "text-rose-400") : "text-white"}`}>{t.status === "finished" ? `${t.passed ? "Passed" : "Didn't pass"} (${t.percent}%)` : STATUS[t.status]}</span>
                <span className="text-white/40">· sent {when(t.createdAt)}{t.status === "sent" ? ` · works until ${when(t.expires)}` : ""}{t.finishedAt ? ` · done ${when(t.finishedAt)}` : ""}</span>
                {["sent", "in_progress"].includes(t.status) && <button onClick={() => cancel(t._id)} className="text-xs font-bold text-white/40 hover:text-rose-400 underline">Cancel</button>}
              </li>
            ))}
          </ul>
        )}
        {finished.map((t) => (
          <div key={t._id} className="pt-4 border-t border-white/10">
            {finished.length > 1 && <p className="text-xs text-white/40 mb-2">Test finished {when(t.finishedAt)}</p>}
            <Result t={t} />
          </div>
        ))}
        <div className="flex flex-wrap gap-2 pt-1">
          <button onClick={() => send(true)} disabled={busy} className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50"><Mail size={14} /> {busy ? "Please wait…" : list?.length ? "Send a new assessment link" : "Email assessment link"}</button>
          {!link && <button onClick={() => send(false)} disabled={busy} className={plain}><Link2 size={14} /> Get a link to send myself</button>}
        </div>
        {link && (
          <div className="space-y-2">
            <input readOnly value={link} aria-label="Assessment link" onFocus={(e) => e.target.select()} className="w-full px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-white" />
            <div className="flex flex-wrap gap-2">
              <button onClick={() => navigator.clipboard?.writeText(link).then(() => onMessage({ type: "success", text: "Link copied" }))} className={plain}><Copy size={14} /> Copy</button>
              {wa.length >= 10 && <a href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hi ${String(a.fullName || "").split(" ")[0]}, thank you for applying to Cleaniq Services. Your online assessment is ready, you can do it whenever suits you in the next 7 days: ${link}`)}`} target="_blank" rel="noopener noreferrer" className={plain}><MessageCircle size={14} /> WhatsApp</a>}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
