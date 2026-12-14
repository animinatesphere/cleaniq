// Team → Applicants → Assessment: the multiple-choice CBT test applicants take, and the pass mark.
import { useEffect, useState } from "react";
import { AlertCircle, ArrowDown, ArrowUp, CheckCircle2, Plus, Save, Trash2 } from "lucide-react";
import PageHeader from "./PageHeader";

const API = import.meta.env.VITE_API_URL;
// Starting ideas only: general cleaning and work questions for the team to change or replace.
const SUGGESTED = [
  { q: "Which two cleaning products must never be mixed?", options: ["Bleach and ammonia-based cleaner", "Washing-up liquid and warm water", "Glass cleaner and a microfibre cloth", "Furniture polish and a duster"], answer: 0 },
  { q: "When cleaning a room, where should you start dusting?", options: ["The floor", "The highest surfaces, working down", "The middle of the room", "It doesn't matter"], answer: 1 },
  { q: "In the usual colour-coded cloth system, which colour is for toilets?", options: ["Blue", "Green", "Red", "Yellow"], answer: 2 },
  { q: "You accidentally break an ornament in a customer's home. What should you do?", options: ["Hide the pieces and say nothing", "Tell the customer and the office straight away", "Glue it back together", "Leave early"], answer: 1 },
  { q: "The customer isn't home and you can't get in. What do you do?", options: ["Go home", "Wait an hour without telling anyone", "Contact the office right away", "Try a window"], answer: 2 },
  { q: "What should you do before using a new cleaning product on a surface?", options: ["Use plenty of it straight away", "Test it on a small hidden area first", "Mix it with bleach", "Nothing"], answer: 1 },
  { q: "Why do you wear gloves when cleaning?", options: ["To protect your skin from chemicals and germs", "Because it looks professional", "To clean faster", "There's no reason"], answer: 0 },
  { q: "You'll be 15 minutes late for a job. What do you do?", options: ["Nothing, it's only 15 minutes", "Let the office or customer know as soon as possible", "Skip the job", "Leave 15 minutes early instead"], answer: 1 },
];
const blank = () => ({ q: "", options: ["", "", "", ""], answer: 0 });

export default function AssessmentQuestions() {
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState(null);
  useEffect(() => {
    fetch(`${API}/assessments/settings`).then((r) => r.json()).then(setS).catch(() => setNote({ bad: true, text: "Couldn't load the assessment." }));
  }, []);
  if (!s) return <p className="text-sm text-white/60">{note?.text || "Loading…"}</p>;

  const setQ = (i, patch) => setS({ ...s, questions: s.questions.map((q, j) => (j === i ? { ...q, ...patch } : q)) });
  const setOpt = (i, k, v) => setQ(i, { options: s.questions[i].options.map((o, j) => (j === k ? v : o)) });
  const move = (i, d) => { const q = [...s.questions]; [q[i], q[i + d]] = [q[i + d], q[i]]; setS({ ...s, questions: q }); };
  const save = async () => {
    setSaving(true); setNote(null);
    try {
      const r = await fetch(`${API}/assessments/settings`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.message || "Couldn't save. Please try again.");
      setS(d); setNote({ text: "Saved. New assessment links use these questions." });
    } catch (e) { setNote({ bad: true, text: e.message }); } finally { setSaving(false); }
  };
  const field = "w-full px-3 py-2.5 rounded-lg bg-white/5 border border-white/10 text-sm text-white";
  const need = s.questions.length ? Math.ceil((s.passMark / 100) * s.questions.length) : 0;

  return (
    <div className="space-y-5 pb-16 max-w-3xl">
      <PageHeader title="Assessment" sub="Applicants take this multiple-choice test online. It's marked straight away; those who reach the pass mark get an email inviting them to a face-to-face interview.">
        <button onClick={save} disabled={saving} className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50"><Save size={15} /> {saving ? "Saving…" : "Save"}</button>
      </PageHeader>
      {note && <p role="status" className={`text-sm flex items-center gap-1.5 ${note.bad ? "text-rose-400" : "text-emerald-400"}`}>{note.bad ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />} {note.text}</p>}

      <section className="rounded-2xl bg-[#0B2D22] border border-white/10 p-5 grid sm:grid-cols-3 gap-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-white">Pass mark</span>
          <div className="flex items-center gap-2"><input type="number" min={1} max={100} value={s.passMark} onChange={(e) => setS({ ...s, passMark: Number(e.target.value) })} className={`${field} w-24`} /><span className="text-sm text-white/60">%</span></div>
          {s.questions.length > 0 && <span className="block text-xs text-white/40">{need} of {s.questions.length} right to pass</span>}
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-white">Time allowed</span>
          <select value={s.minutes} onChange={(e) => setS({ ...s, minutes: Number(e.target.value) })} className={field}>
            {[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </select>
        </label>
        <label className="flex items-start gap-2 pt-7 text-sm text-white/80">
          <input type="checkbox" checked={s.shuffle} onChange={(e) => setS({ ...s, shuffle: e.target.checked })} className="mt-0.5" />
          Mix up the question order for each applicant
        </label>
      </section>

      <section className="rounded-2xl bg-[#0B2D22] border border-white/10 p-5 space-y-4">
        <h2 className="text-sm font-bold text-white">Questions ({s.questions.length})</h2>
        {s.questions.length === 0 && (
          <div className="text-sm text-white/60">
            No questions yet.{" "}
            <button onClick={() => setS({ ...s, questions: SUGGESTED })} className="font-bold text-emerald-400 underline">Start with {SUGGESTED.length} example questions</button> and change them as you like.
          </div>
        )}
        {s.questions.map((q, i) => (
          <div key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2.5">
            <div className="flex items-start gap-2">
              <span className="w-6 pt-2.5 text-sm font-bold text-white/40 text-right shrink-0">{i + 1}.</span>
              <textarea aria-label={`Question ${i + 1}`} rows={2} value={q.q} placeholder="The question" onChange={(e) => setQ(i, { q: e.target.value })} className={`${field} resize-y`} />
              <div className="flex flex-col gap-1 shrink-0">
                <button onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" className="p-1.5 rounded-lg text-white/40 hover:bg-white/10 disabled:opacity-30"><ArrowUp size={14} /></button>
                <button onClick={() => move(i, 1)} disabled={i === s.questions.length - 1} aria-label="Move down" className="p-1.5 rounded-lg text-white/40 hover:bg-white/10 disabled:opacity-30"><ArrowDown size={14} /></button>
              </div>
              <button onClick={() => setS({ ...s, questions: s.questions.filter((_, j) => j !== i) })} aria-label={`Delete question ${i + 1}`} className="p-2 rounded-lg text-white/40 hover:text-rose-400 hover:bg-rose-500/10 shrink-0"><Trash2 size={15} /></button>
            </div>
            <fieldset className="pl-8 space-y-2">
              <legend className="text-xs text-white/40 mb-1">Answers: tick the right one</legend>
              {q.options.map((o, k) => (
                <div key={k} className="flex items-center gap-2">
                  <input type="radio" name={`right-${i}`} checked={q.answer === k} onChange={() => setQ(i, { answer: k })} aria-label={`Answer ${k + 1} is right`} className="shrink-0 accent-emerald-500" />
                  <input value={o} placeholder={`Answer ${k + 1}`} onChange={(e) => setOpt(i, k, e.target.value)} className={`${field} py-2 ${q.answer === k ? "border-emerald-500/50" : ""}`} />
                  {q.options.length > 2 && <button onClick={() => setQ(i, { options: q.options.filter((_, j) => j !== k), answer: q.answer === k ? 0 : q.answer > k ? q.answer - 1 : q.answer })} aria-label={`Remove answer ${k + 1}`} className="p-1.5 rounded-lg text-white/30 hover:text-rose-400"><Trash2 size={13} /></button>}
                </div>
              ))}
              {q.options.length < 6 && <button onClick={() => setQ(i, { options: [...q.options, ""] })} className="text-xs font-bold text-emerald-400">+ Add an answer</button>}
            </fieldset>
          </div>
        ))}
        <button onClick={() => setS({ ...s, questions: [...s.questions, blank()] })} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/80 hover:bg-white/10"><Plus size={14} /> Add a question</button>
      </section>

      <section className="rounded-2xl bg-[#0B2D22] border border-white/10 p-5 space-y-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-white">Anything to add to the "you passed" email? (optional)</span>
          <span className="block text-xs text-white/40">The email already says they passed and that we'll be in touch to arrange a face-to-face interview. Add things like what to bring.</span>
          <textarea rows={3} value={s.nextSteps || ""} onChange={(e) => setS({ ...s, nextSteps: e.target.value })} className={field} />
        </label>
        <label className="flex items-start gap-2 text-sm text-white/80">
          <input type="checkbox" checked={s.emailFailed} onChange={(e) => setS({ ...s, emailFailed: e.target.checked })} className="mt-0.5" />
          Also send a polite "not this time" email to applicants who don't reach the pass mark
        </label>
      </section>
    </div>
  );
}
