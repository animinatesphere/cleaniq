// Step two of a job application: the private link in the applicant's email
// (/recruitment/documents/<token>) where they upload their photo, ID, proof of address and
// right to work document, and DBS certificate (if they have one). Step one (the form on /recruitment) only asks for the CV.
// When admin asks for missing details, the same page also shows the questions they haven't answered.
import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Upload, CheckCircle2, AlertCircle, ShieldCheck, Loader2 } from "lucide-react";

import ApplicantQuestions, { answersFrom } from "../component/ApplicantQuestions";

const API = import.meta.env.VITE_API_URL;
const DOCS = [
  { key: "cv", label: "Your CV", hint: "PDF or Word", accept: ".pdf,.doc,.docx", cv: true },
  { key: "photo", label: "A photo of you", hint: "A clear photo of your face, like a passport photo", accept: "image/*" },
  { key: "idDocument", label: "Proof of identity", hint: "Passport, driving licence or ID card", accept: ".pdf,image/*" },
  { key: "proofOfAddress", label: "Proof of address", hint: "Utility bill or bank statement from the last 3 months", accept: ".pdf,image/*" },
  { key: "rightToWork", label: "Right to work document", hint: "Visa, BRP or a screenshot of your share code. British or Irish citizens: your passport or birth certificate", britishHint: "As a British or Irish citizen, a photo of your passport (or birth certificate) is enough", accept: ".pdf,image/*", ukOnly: true },
  { key: "dbsCheck", label: "DBS certificate", hint: "If you have one (basic, standard or enhanced)", accept: ".pdf,image/*" },
];
const MAX = 10 * 1024 * 1024;

export default function RecruitmentDocuments() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [files, setFiles] = useState({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [msg, setMsg] = useState("");
  const [answers, setAnswers] = useState({});
  const [consent, setConsent] = useState(false);
  const [mode, setMode] = useState("");

  useEffect(() => {
    fetch(`${API}/recruitment/documents/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.message || "This link is not valid.");
        setInfo(body);
        if (body.questions?.length) setMode("details");
      })
      .catch((e) => setError(e.message || "Couldn't open this page. Check your connection and try again."));
  }, [token]);

  const asked = info?.questions || [];
  const full = asked.length > 0 || mode === "details";
  const british = answers.britishOrIrish ? answers.britishOrIrish === "Yes" : !!info?.british;
  const docs = DOCS.filter((d) => (d.cv ? info?.needsCv : !d.ukOnly || (info?.needsRightToWork ?? info?.region !== "NG")))
    .map((d) => (d.britishHint && british ? { ...d, hint: d.britishHint } : d));
  const chosen = docs.map((d) => files[d.key]).filter(Boolean);
  const answerData = answersFrom(answers, asked);
  const answered = Object.keys(answerData).length;

  async function send(e) {
    e.preventDefault();
    setMsg("");
    if (!chosen.length && !answered) return setMsg(full ? "Please answer a question or choose a document." : "Please choose at least one document.");
    if (answered && info.needsConsent && !consent) return setMsg("Please accept the privacy policy to send your details.");
    const big = chosen.find((f) => f.size > MAX);
    if (big) return setMsg(`${big.name} is too big. Each file must be under 10MB.`);
    setBusy(true);
    const fd = new FormData();
    if (answered) fd.append("data", JSON.stringify({ ...answerData, consent }));
    for (const d of docs) if (files[d.key]) fd.append(d.key, files[d.key]);
    try {
      const r = await fetch(`${API}/recruitment/documents/${encodeURIComponent(token)}`, { method: "POST", body: fd });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.message || "Upload failed. Please try again.");
      setInfo((o) => ({ ...o, ...body }));
      setFiles({});
      setAnswers({});
      setDone(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setMsg(err.message === "Failed to fetch" ? "Network error. Please check your connection and try again." : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-[70vh] pt-36 pb-20 px-6 bg-slate-50/60">
      <Helmet>
        <title>{full ? "Complete your details" : "Upload your documents"} | Cleaniq Services</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="max-w-2xl mx-auto">
        {!info && !error && (
          <div className="flex justify-center py-20 text-primary"><Loader2 size={32} className="animate-spin" /></div>
        )}

        {error && (
          <div className="bg-white rounded-[32px] p-8 md:p-12 border border-slate-100 shadow-sm text-center">
            <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-500 flex items-center justify-center mx-auto mb-6"><AlertCircle size={32} /></div>
            <h1 className="text-2xl md:text-3xl font-black text-primary-dark tracking-tight mb-3">Link not working</h1>
            <p className="text-slate-500 font-medium">{error}</p>
            <Link to="/recruitment" className="btn-primary inline-flex mt-8 px-8 py-4">Back to jobs</Link>
          </div>
        )}

        {info && (
          <div className="bg-white rounded-[32px] md:rounded-[48px] p-6 md:p-12 border border-slate-100 shadow-sm">
            <p className="text-[11px] font-black text-primary uppercase tracking-widest mb-2">{full ? "Your application" : "Step 2 of 2"}</p>
            <h1 className="text-3xl md:text-4xl font-black text-primary-dark tracking-tighter mb-3">
              {done ? "Thank you!" : `Hi ${info.firstName || "there"}, ${full ? "please complete your details" : "send us your documents"}`}
            </h1>
            <p className="text-slate-500 font-medium leading-relaxed mb-8">
              {done
                ? (full ? "We've added what you sent to your application. If anything is left, you can finish it below with this same link." : "We've got your documents and added them to your application. If you have more to send, you can upload them below with this same link.")
                : full ? "We now ask for some extra information. Please fill in what's missing below. You don't need to apply again, and you can come back to this link later."
                : "We've received your application and CV. Upload any of these you have. You can come back to this link later for the rest."}
            </p>
            {done && (
              <div className="mb-8 p-5 rounded-3xl bg-primary/5 border border-primary/15 flex gap-3 items-start">
                <CheckCircle2 className="text-primary shrink-0 mt-0.5" size={20} />
                <p className="text-sm text-slate-600 font-semibold">{full ? "Details received." : "Documents received."} Our team will review your application within 24–72 hours.</p>
              </div>
            )}

            <form onSubmit={send} className="space-y-3">
              {asked.length > 0 && <ApplicantQuestions asked={asked} value={answers} onChange={setAnswers} />}
              {full && <h2 className="text-lg font-black text-primary-dark tracking-tight pb-1">Documents</h2>}
              {docs.map((d) => {
                const sent = info.sent?.[d.key];
                const f = files[d.key];
                return (
                  <div key={d.key} className="relative group">
                    <input type="file" accept={d.accept} aria-label={d.label} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" onChange={(e) => setFiles((o) => ({ ...o, [d.key]: e.target.files[0] || null }))} />
                    <div className={`p-4 border-2 border-dashed rounded-3xl flex items-center gap-4 transition-all ${f ? "border-primary bg-primary/5" : "border-slate-200 bg-white group-hover:border-primary group-hover:bg-primary/5"}`}>
                      <div className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${f || sent ? "bg-primary/10 text-primary" : "bg-slate-50 text-slate-300 group-hover:text-primary"}`}>
                        {f || sent ? <CheckCircle2 size={22} /> : <Upload size={22} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-black text-primary-dark text-sm">{d.label}</p>
                        <p className="text-xs text-slate-400 font-bold truncate">
                          {f ? f.name : sent ? "Already sent ✓ (tap to replace)" : d.hint}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="pt-3 p-5 rounded-3xl bg-slate-50 border border-slate-100 flex gap-3">
                <ShieldCheck className="text-primary shrink-0 mt-0.5" size={18} />
                <p className="text-xs text-slate-500 font-medium leading-relaxed">PDF or photo, up to 10MB each. Your documents are only used to check your application, as explained in our <Link to="/privacy" className="text-primary font-bold underline">privacy policy</Link>.</p>
              </div>
              {answered > 0 && info.needsConsent && (
                <label className="flex items-start gap-3 p-4 rounded-2xl border border-slate-200 cursor-pointer">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 w-4 h-4 accent-emerald-700 shrink-0" />
                  <span className="text-sm text-slate-600 font-medium">I agree to Cleaniq Services using my details to process my application, as explained in the <Link to="/privacy" className="text-primary font-bold underline">privacy policy</Link>.</span>
                </label>
              )}
              {msg && <p className="text-sm font-bold text-rose-500 bg-rose-50 border border-rose-100 rounded-2xl px-4 py-3">{msg}</p>}
              <button type="submit" disabled={busy || (!chosen.length && !answered)} className="btn-primary w-full py-5 text-base shadow-xl shadow-primary/20 disabled:opacity-60 flex items-center justify-center gap-2">
                {busy ? <><Loader2 size={18} className="animate-spin" /> {full ? "Sending…" : "Uploading…"}</> : full ? (chosen.length || answered ? "Send my details" : "Fill in the form above") : chosen.length ? `Upload ${chosen.length} document${chosen.length === 1 ? "" : "s"}` : "Choose documents above"}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
