// /assessment/<private link>: the applicant's timed multiple-choice test (CBT). Answers save as
// they go; it's marked on our server when they finish or the time runs out. The right answers and
// the score never come to the browser: they only see "passed" (with the next step) or "thank you".
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck, Clock, ListChecks, Loader2, PartyPopper, ShieldCheck, UserCheck, Wifi } from "lucide-react";

const API = import.meta.env.VITE_API_URL;
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const card = "bg-white rounded-[28px] border border-slate-200/70 shadow-[0_24px_70px_-35px_rgba(6,40,29,0.35)]";

export default function Assessment() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [at, setAt] = useState(0); // which question is on screen
  const [answers, setAnswers] = useState([]);
  const [left, setLeft] = useState(null); // seconds remaining
  const endsAt = useRef(0);
  const submitted = useRef(false);
  const answersRef = useRef([]);
  const base = `${API}/assessments/link/${encodeURIComponent(token)}`;

  const show = useCallback((b) => {
    setInfo(b);
    if (b.status === "in_progress") {
      setAnswers(b.answers); answersRef.current = b.answers;
      // Count down from the server's clock, not the phone's (which may be wrong).
      endsAt.current = Date.now() + (new Date(b.deadline) - new Date(b.now));
      setLeft(Math.max(0, Math.round((endsAt.current - Date.now()) / 1000)));
      const first = b.answers.findIndex((x) => x < 0);
      setAt(first >= 0 ? first : 0);
    }
  }, []);

  useEffect(() => {
    fetch(base).then(async (r) => {
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "This link isn't valid.");
      show(b);
    }).catch((e) => setError(e.message || "Couldn't open this page. Check your connection and try again."));
  }, [base, show]);

  const post = (path, body) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });

  const submit = useCallback(async () => {
    if (submitted.current) return;
    submitted.current = true; setBusy(true); setMsg("");
    try {
      const r = await post("/submit", { answers: answersRef.current });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "");
      show(b); window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      submitted.current = false;
      setMsg(e.message || "We couldn't send your answers. Check your connection and press Finish again. Your answers are saved.");
    } finally { setBusy(false); }
  }, [base, show]); // eslint-disable-line react-hooks/exhaustive-deps

  // The clock; when it reaches zero the test is handed in automatically.
  const live = info?.status === "in_progress";
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((endsAt.current - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) submit();
    }, 1000);
    return () => clearInterval(t);
  }, [live, submit]);

  // Leaving the page during the test is noted for the team.
  useEffect(() => {
    if (!live) return;
    const away = () => { if (document.visibilityState === "hidden") post("/event", { type: "left_tab" }).catch(() => {}); };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    setBusy(true); setMsg("");
    try {
      const r = await post("/start");
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "");
      show(b);
    } catch (e) { setMsg(e.message || "Couldn't start the test. Check your connection and try again."); } finally { setBusy(false); }
  };

  const pick = (choice) => {
    const next = answers.map((x, i) => (i === at ? choice : x));
    setAnswers(next); answersRef.current = next;
    post("/answer", { i: at, choice }).catch(() => {}); // also sent again with Finish
  };

  const finish = () => {
    const blank = answers.filter((x) => x < 0).length;
    if (blank && !window.confirm(`You haven't answered ${blank} question${blank === 1 ? "" : "s"}. Finish anyway?`)) return;
    if (!blank && !window.confirm("Hand in your answers now? You can't change them afterwards.")) return;
    submit();
  };

  const done = answers.filter((x) => x >= 0).length;
  const q = info?.questions?.[at];

  return (
    <div className="min-h-[85vh] pt-36 md:pt-44 pb-20 px-4 md:px-6 bg-gradient-to-b from-[#EEF6F1] via-[#F7FAF8] to-white">
      <Helmet>
        <title>Your assessment | Cleaniq Services</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="max-w-4xl mx-auto">
        {!info && !error && <div className="flex justify-center py-24 text-primary"><Loader2 size={32} className="animate-spin" /></div>}

        {error && (
          <div className={`${card} max-w-xl mx-auto p-8 md:p-10 text-center`}>
            <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mx-auto mb-5"><AlertCircle size={30} /></div>
            <h1 className="text-2xl md:text-3xl font-black text-primary-dark tracking-tight mb-2">Link not working</h1>
            <p className="text-slate-500 font-medium">{error}</p>
            <Link to="/recruitment" className="btn-primary inline-flex mt-8 px-8 py-4">Back to jobs</Link>
          </div>
        )}

        {info && (
          <>
            <p className="inline-flex items-center gap-2 rounded-full bg-white border border-primary/15 px-3.5 py-1.5 text-[11px] font-black text-primary uppercase tracking-widest shadow-sm mb-6">
              <ShieldCheck size={13} /> Cleaniq Services · Cleaner assessment
            </p>

            {info.status === "sent" && (
              <div className="grid lg:grid-cols-[1fr_320px] gap-5 md:gap-6 items-start">
                <div className={`${card} p-6 md:p-10`}>
                  <h1 className="text-3xl md:text-[40px] leading-[1.1] font-black text-primary-dark tracking-tight mb-3">Hi {info.firstName}, welcome to your assessment</h1>
                  <p className="text-slate-500 font-medium leading-relaxed mb-7">This is a short multiple-choice test about cleaning and working in customers' homes. Read each question and pick the best answer.</p>
                  <div className="grid sm:grid-cols-3 gap-3 mb-7">
                    {[[ListChecks, `${info.count} questions`, "Multiple choice"], [Clock, `${info.minutes} minutes`, "Starts when you press Start"], [CheckCircle2, "Saved as you go", "Nothing lost if the page closes"]].map(([Icon, t, d]) => (
                      <div key={t} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
                        <Icon size={20} className="text-primary mb-2" />
                        <p className="text-sm font-black text-primary-dark">{t}</p>
                        <p className="text-xs text-slate-500 font-medium">{d}</p>
                      </div>
                    ))}
                  </div>
                  <label className="flex items-start gap-3 p-4 rounded-2xl border border-slate-200 bg-white hover:border-primary/40 transition-colors cursor-pointer mb-5">
                    <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1 w-4 h-4 shrink-0" />
                    <span className="text-sm text-slate-600 font-medium leading-relaxed">I'll do this test on my own, without help from anyone or looking up the answers. I understand Cleaniq Services uses my answers to consider my application, as explained in the <Link to="/privacy" className="text-primary font-bold underline">privacy policy</Link>.</span>
                  </label>
                  <button onClick={start} disabled={!agree || busy} className="btn-primary w-full py-5 text-base shadow-xl shadow-primary/20 disabled:opacity-50 flex items-center justify-center gap-2">
                    {busy ? <Loader2 size={18} className="animate-spin" /> : <ClipboardCheck size={18} />} Start the {info.minutes}-minute test
                  </button>
                  {msg && <p className="mt-4 text-sm font-bold text-rose-500 bg-rose-50 border border-rose-100 rounded-2xl px-4 py-3">{msg}</p>}
                </div>
                <aside className={`${card} p-6 md:p-7`}>
                  <p className="text-[11px] font-black text-primary uppercase tracking-widest mb-4">Before you start</p>
                  <ul className="space-y-4">
                    {[
                      [Clock, "Set aside the time", `Once you start, the clock keeps running for ${info.minutes} minutes.`],
                      [UserCheck, "Do it on your own", "No help from anyone else, please."],
                      [Wifi, "Stay on this page", "Use a good connection and keep this page open."],
                    ].map(([Icon, t, d]) => (
                      <li key={t} className="flex gap-3">
                        <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><Icon size={17} /></div>
                        <div><p className="text-sm font-black text-primary-dark">{t}</p><p className="text-xs text-slate-500 font-medium leading-relaxed">{d}</p></div>
                      </li>
                    ))}
                  </ul>
                  {info.expires && <p className="mt-6 pt-5 border-t border-slate-100 text-xs text-slate-500 font-medium">This link works until {new Date(info.expires).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}.</p>}
                </aside>
              </div>
            )}

            {info.status === "in_progress" && q && (
              <div className={`${card} p-5 md:p-9`}>
                <div className="flex items-center justify-between gap-3 mb-5">
                  <p className="text-sm font-black text-slate-500">Question {at + 1} of {info.questions.length}</p>
                  <p className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-black tabular-nums ${left <= 60 ? "bg-rose-50 text-rose-600" : "bg-primary/10 text-primary"}`} aria-live="polite"><Clock size={15} /> {mmss(left ?? 0)} left</p>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 mb-7 overflow-hidden"><div className="h-full bg-primary transition-all" style={{ width: `${(done / info.questions.length) * 100}%` }} /></div>
                <h1 className="text-xl md:text-2xl font-black text-primary-dark leading-snug mb-6">{q.q}</h1>
                <div className="space-y-3" role="radiogroup" aria-label={`Question ${at + 1}`}>
                  {q.options.map((o, k) => {
                    const on = answers[at] === k;
                    return (
                      <button key={k} role="radio" aria-checked={on} onClick={() => pick(k)} className={`w-full text-left flex items-center gap-3 p-4 rounded-2xl border-2 transition-colors ${on ? "border-primary bg-primary/5" : "border-slate-200 bg-white hover:border-primary/40"}`}>
                        <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-black shrink-0 ${on ? "bg-primary text-white" : "bg-slate-100 text-slate-500"}`}>{String.fromCharCode(65 + k)}</span>
                        <span className="font-bold text-slate-700">{o}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between gap-3 mt-8">
                  <button onClick={() => setAt(at - 1)} disabled={at === 0} className="px-5 py-3 rounded-2xl border border-slate-200 font-black text-sm text-slate-600 disabled:opacity-40 flex items-center gap-2"><ArrowLeft size={16} /> Back</button>
                  {at < info.questions.length - 1
                    ? <button onClick={() => setAt(at + 1)} className="btn-primary px-6 py-3 text-sm flex items-center gap-2">Next <ArrowRight size={16} /></button>
                    : <button onClick={finish} disabled={busy} className="btn-primary px-6 py-3 text-sm flex items-center gap-2 disabled:opacity-60">{busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />} Finish</button>}
                </div>
                <div className="flex flex-wrap gap-2 mt-7 pt-5 border-t border-slate-100" aria-label="Jump to a question">
                  {info.questions.map((_, i) => (
                    <button key={i} onClick={() => setAt(i)} aria-label={`Question ${i + 1}${answers[i] >= 0 ? ", answered" : ""}`} className={`w-9 h-9 rounded-xl text-xs font-black ${i === at ? "ring-2 ring-primary ring-offset-1" : ""} ${answers[i] >= 0 ? "bg-primary text-white" : "bg-slate-100 text-slate-500"}`}>{i + 1}</button>
                  ))}
                </div>
                {at < info.questions.length - 1 && done === info.questions.length && <button onClick={finish} disabled={busy} className="btn-primary w-full py-4 mt-5 text-sm">All answered: finish the test</button>}
                {msg && <p className="mt-4 text-sm font-bold text-rose-500 bg-rose-50 border border-rose-100 rounded-2xl px-4 py-3">{msg}</p>}
              </div>
            )}

            {info.status === "finished" && (
              <div className={`${card} max-w-2xl mx-auto p-8 md:p-12 text-center`}>
                <div className="w-20 h-20 rounded-3xl bg-primary text-white flex items-center justify-center mx-auto mb-6 shadow-lg shadow-primary/25">{info.passed ? <PartyPopper size={36} /> : <CheckCircle2 size={38} />}</div>
                {info.passed ? (
                  <>
                    <h1 className="text-3xl md:text-4xl font-black text-primary-dark tracking-tight mb-3">Well done, {info.firstName}, you passed!</h1>
                    <p className="text-slate-500 font-medium leading-relaxed max-w-md mx-auto">The next step is a face-to-face interview with our team. We've sent you an email, and we'll be in touch shortly to arrange a day and time.</p>
                  </>
                ) : (
                  <>
                    <h1 className="text-3xl md:text-4xl font-black text-primary-dark tracking-tight mb-3">Thank you, {info.firstName}</h1>
                    <p className="text-slate-500 font-medium leading-relaxed max-w-md mx-auto">Your answers have been handed in. Thank you for taking the time to do the assessment. You can close this page.</p>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
