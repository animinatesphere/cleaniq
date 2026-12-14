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
// The owner's cleaning interview questions (Dec 2026). The right answer is the owner's; the wrong
// ones are written to be about the same length so the right one doesn't stand out.
const CLEANING_PACK = [
  { q: "What is the purpose of standard cleaning codes?", options: [
    "To show which products, equipment and methods to use in each area, to prevent cross-contamination",
    "To show how long each room should take, so the cleaner can finish the job faster",
    "To tell the customer which cleaning products they need to buy before the clean",
    "To decide which cleaner gets which job, based on how experienced they are",
  ], answer: 0 },
  { q: "What colour microfibre cloth would you use to clean the kitchen?", options: ["Red", "Yellow", "Green", "Any colour, as long as it's clean"], answer: 2 },
  { q: "What colour microfibre cloth would you use to clean the toilet?", options: ["Green", "Red", "Blue", "Yellow"], answer: 1 },
  { q: "What colour cloth would you use to clean the bathroom (sinks, baths, showers)?", options: ["Yellow", "Green", "Red", "Whichever cloth you used in the kitchen"], answer: 0 },
  { q: "When you enter a property, where would you normally start cleaning?", options: [
    "The bathroom first, because it is the dirtiest room and takes the longest",
    "Check the checklist and the property, then start with the bedrooms and finish with the bathroom, top to bottom, cleanest to dirtiest",
    "Mop all the floors first, then dust the surfaces and finish in the kitchen",
    "Wherever the customer happens to be, so you are not in their way",
  ], answer: 1 },
  { q: "About how long should a standard maintenance clean of a two-bedroom property take?", options: ["About 30 minutes", "About 2 to 3 hours, depending on its condition and the tasks", "About 8 hours", "About 1 hour, whatever its condition"], answer: 1 },
  { q: "What does cleaning from top to bottom mean?", options: [
    "Cleaning the top floor of the house before the ground floor",
    "Cleaning the floors first, then the furniture, then the shelves",
    "Cleaning higher surfaces like shelves first, then lower surfaces, and the floor last",
    "Cleaning the most expensive items first, then everything else",
  ], answer: 2 },
  { q: "What does cross-contamination mean?", options: [
    "Using two different cleaning products in the same room",
    "Cleaning a room more than once on the same visit",
    "A customer and a cleaner disagreeing about the clean",
    "Germs and bacteria spreading from one surface or area to another through dirty cloths, equipment or hands",
  ], answer: 3 },
  { q: "Why is it important to wear gloves when cleaning?", options: [
    "To protect your hands from chemicals, dirt and bacteria and keep good hygiene",
    "Because it makes the cleaning products work better",
    "So the customer can see you are a professional cleaner",
    "To avoid leaving fingerprints on the furniture",
  ], answer: 0 },
  { q: "What would you do if you found a damaged item in a customer's property?", options: [
    "Leave it, because it was probably already damaged",
    "Try to repair it yourself before the customer notices",
    "Report it to your supervisor or the customer straight away and follow company procedures",
    "Move it somewhere less visible so it doesn't get worse",
  ], answer: 2 },
  { q: "Why should you never mix cleaning chemicals?", options: [
    "Because it wastes product and costs the company more money",
    "Because mixing can cause dangerous reactions and release toxic gases (e.g. bleach with acids or ammonia)",
    "Because the mixed product leaves streaks on surfaces",
    "Because each product only works on its own day of the week",
  ], answer: 1 },
];

// "Paste several questions": one block per question, separated by an empty line. The first line is
// the question, the right answer starts with *, wrong answers start with -.
const PASTE_EXAMPLE = `What colour cloth is used for toilets?
* Red
- Green
- Blue
- Yellow

Why do you clean from top to bottom?
* So dust falls onto areas you haven't cleaned yet
- Because it is faster to clean the floor first
- Because the customer asks for it`;
function parsePasted(text) {
  const out = [], problems = [];
  String(text || "").replace(/\r/g, "").split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).forEach((block, n) => {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    const q = lines[0].replace(/^(q(uestion)?\s*\d*[.:)]?|\d+[.)])\s*/i, "").trim();
    const opts = lines.slice(1).filter((l) => /^[*-]/.test(l)).map((l) => ({ right: l.startsWith("*"), text: l.replace(/^[*-]\s*/, "").trim() })).filter((o) => o.text);
    const right = opts.filter((o) => o.right).length;
    if (!q || opts.length < 2 || right !== 1) { problems.push(`Question ${n + 1}${q ? ` ("${q.slice(0, 40)}")` : ""}: needs the question, at least 2 answers, and exactly one answer starting with *`); return; }
    out.push({ q, options: opts.slice(0, 6).map((o) => o.text), answer: Math.max(0, opts.slice(0, 6).findIndex((o) => o.right)) });
  });
  return { questions: out, problems };
}

const blank = () => ({ q: "", options: ["", "", "", ""], answer: 0 });

export default function AssessmentQuestions() {
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState(null);
  const [paste, setPaste] = useState("");
  const [pasteNote, setPasteNote] = useState(null);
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
  // Add questions, skipping any already in the list (same wording).
  const addMany = (list) => {
    const have = new Set(s.questions.map((q) => q.q.trim().toLowerCase()));
    const fresh = list.filter((q) => !have.has(q.q.trim().toLowerCase()));
    setS({ ...s, questions: [...s.questions, ...fresh] });
    return { added: fresh.length, skipped: list.length - fresh.length };
  };
  const packMissing = CLEANING_PACK.filter((p) => !s.questions.some((q) => q.q.trim().toLowerCase() === p.q.toLowerCase())).length;
  const addPasted = () => {
    const { questions, problems } = parsePasted(paste);
    if (!questions.length) { setPasteNote({ bad: true, text: problems[0] || "Nothing to add. Follow the example layout." }); return; }
    const r = addMany(questions);
    setPaste(problems.length ? paste : "");
    setPasteNote({ bad: problems.length > 0, text: `Added ${r.added} question${r.added === 1 ? "" : "s"}${r.skipped ? ` (${r.skipped} already there)` : ""}. Press Save to keep them.${problems.length ? ` Not added: ${problems.join("; ")}` : ""}` });
  };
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-white">Questions ({s.questions.length})</h2>
          <div className="flex flex-wrap gap-2">
            {packMissing > 0 && (
              <button onClick={() => { const r = addMany(CLEANING_PACK); setNote({ text: `Added ${r.added} cleaning interview questions at the bottom. Check them, then press Save.` }); }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-sm font-bold text-emerald-300 hover:bg-emerald-500/25"><Plus size={14} /> Add the {packMissing} cleaning interview questions</button>
            )}
            <button onClick={() => setS({ ...s, questions: [...s.questions, blank()] })} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/80 hover:bg-white/10"><Plus size={14} /> Add a question</button>
          </div>
        </div>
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

      <section className="rounded-2xl bg-[#0B2D22] border border-white/10 p-5 space-y-3">
        <h2 className="text-sm font-bold text-white">Paste several questions at once</h2>
        <p className="text-xs text-white/50 leading-relaxed">Type or paste as many as you like. Leave an empty line between questions. First line: the question. Then the answers, one per line: start the <strong className="text-white/80">right answer with *</strong> and each <strong className="text-white/80">wrong answer with -</strong>.</p>
        <textarea rows={12} value={paste} onChange={(e) => { setPaste(e.target.value); setPasteNote(null); }} placeholder={PASTE_EXAMPLE} className={`${field} font-mono text-[13px] leading-relaxed resize-y`} aria-label="Paste questions" />
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={addPasted} disabled={!paste.trim()} className="flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-40"><Plus size={14} /> Add these questions</button>
          {pasteNote && <p role="status" className={`text-sm ${pasteNote.bad ? "text-amber-400" : "text-emerald-400"}`}>{pasteNote.text}</p>}
        </div>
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
