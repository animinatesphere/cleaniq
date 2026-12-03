// Team → Applicants → Interview questions: what the AI interviewer asks every applicant.
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, Plus, Save, Trash2 } from "lucide-react";
import PageHeader from "./PageHeader";

const API = import.meta.env.VITE_API_URL;
const SUGGESTED = [
  "Tell me about your cleaning experience.",
  "Which areas of Manchester can you get to, and how do you travel?",
  "Which days and times can you work each week?",
  "How would you deep clean a kitchen? Walk me through it.",
  "What would you do if you broke something in a customer's home?",
  "Why do you want to work with Cleaniq Services?",
];

export default function InterviewQuestions() {
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    fetch(`${API}/interviews/settings`).then((r) => r.json()).then((d) => setS({ ...d, questions: d.questions?.length ? d.questions : [] })).catch(() => setNote("Couldn't load the questions."));
  }, []);
  if (!s) return <p className="text-sm text-white/60">{note || "Loading…"}</p>;

  const setQ = (i, v) => setS({ ...s, questions: s.questions.map((q, j) => (j === i ? v : q)) });
  const move = (i, d) => { const q = [...s.questions]; [q[i], q[i + d]] = [q[i + d], q[i]]; setS({ ...s, questions: q }); };
  const save = async () => {
    setSaving(true); setNote("");
    try {
      const r = await fetch(`${API}/interviews/settings`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ questions: s.questions, lookFor: s.lookFor, maxMinutes: s.maxMinutes }) });
      if (!r.ok) throw new Error();
      setS(await r.json()); setNote("Saved. New interview links use these questions.");
    } catch { setNote("Couldn't save. Please try again."); } finally { setSaving(false); }
  };
  const field = "w-full px-3 py-2.5 rounded-lg bg-white/5 border border-white/10 text-sm text-white";

  return (
    <div className="space-y-5 pb-16 max-w-3xl">
      <PageHeader title="Interview questions" sub="The AI interviewer asks these one by one. It may reword them and ask short follow-ups. Your team makes the decision.">
        <button onClick={save} disabled={saving} className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50"><Save size={15} /> {saving ? "Saving…" : "Save"}</button>
      </PageHeader>
      {note && <p role="status" className="text-sm text-emerald-400 flex items-center gap-1.5"><CheckCircle2 size={15} /> {note}</p>}
      {s.setup && (s.setup.ok
        ? <p className="flex items-center gap-1.5 text-sm text-emerald-400"><CheckCircle2 size={15} /> Twilio set-up checked: ready for interviews.</p>
        : <div className="p-4 rounded-2xl bg-rose-500/15 border border-rose-500/25 text-sm text-rose-400 space-y-1"><p className="font-bold">Twilio set-up problem, applicants can't start interviews:</p>{s.setup.problems.map((x) => <p key={x}>{x}</p>)}</div>)}
      {!s.ready && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/25 text-sm text-amber-400">
          Interviews need a one-time Twilio set-up before applicants can start them (an API key and a "TwiML App"). Links can already be sent; applicants will see "not switched on yet" until it's done.
        </div>
      )}
      <section className="rounded-2xl bg-[#0B2D22] border border-white/10 p-5 space-y-3">
        <h2 className="text-sm font-bold text-white">Questions ({s.questions.length})</h2>
        {s.questions.length === 0 && (
          <div className="text-sm text-white/60">
            No questions yet.{" "}
            <button onClick={() => setS({ ...s, questions: SUGGESTED })} className="font-bold text-emerald-400 underline">Start with 6 suggested questions</button> and change them as you like.
          </div>
        )}
        {s.questions.map((q, i) => (
          <div key={i} className="flex items-start gap-2">
            <span className="w-6 pt-2.5 text-sm font-bold text-white/40 text-right shrink-0">{i + 1}.</span>
            <textarea aria-label={`Question ${i + 1}`} rows={2} value={q} onChange={(e) => setQ(i, e.target.value)} className={`${field} resize-y`} />
            <div className="flex flex-col gap-1 shrink-0">
              <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="p-1.5 rounded-lg text-white/40 hover:bg-white/10 disabled:opacity-30"><ArrowUp size={14} /></button>
              <button onClick={() => move(i, 1)} disabled={i === s.questions.length - 1} aria-label="Move down" className="p-1.5 rounded-lg text-white/40 hover:bg-white/10 disabled:opacity-30"><ArrowDown size={14} /></button>
            </div>
            <button onClick={() => setS({ ...s, questions: s.questions.filter((_, j) => j !== i) })} aria-label={`Delete question ${i + 1}`} className="p-2 rounded-lg text-white/40 hover:text-rose-400 hover:bg-rose-500/10 shrink-0"><Trash2 size={15} /></button>
          </div>
        ))}
        <button onClick={() => setS({ ...s, questions: [...s.questions, ""] })} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/80 hover:bg-white/10"><Plus size={14} /> Add a question</button>
      </section>
      <section className="rounded-2xl bg-[#0B2D22] border border-white/10 p-5 space-y-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-white">What should the interviewer find out? (optional)</span>
          <span className="block text-xs text-white/40">Helps it choose follow-up questions, e.g. "Are they reliable? Can they work weekends? Do they have their own transport?"</span>
          <textarea rows={3} value={s.lookFor || ""} onChange={(e) => setS({ ...s, lookFor: e.target.value })} className={field} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-white">Longest interview</span>
          <select value={s.maxMinutes} onChange={(e) => setS({ ...s, maxMinutes: Number(e.target.value) })} className={`${field} sm:w-48`}>
            {[10, 15].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </select>
        </label>
      </section>
    </div>
  );
}
