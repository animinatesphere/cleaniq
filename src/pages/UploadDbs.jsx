// /dbs/<private link>: a cleaner uploads their DBS certificate. Admin sends the link from
// admin → Workers (cleaners without a DBS). The link works for 14 days.
import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { AlertCircle, CheckCircle2, FileText, Loader2, Lock, ShieldCheck, Upload } from "lucide-react";

const API = import.meta.env.VITE_API_URL;
const MAX = 10 * 1024 * 1024;

export default function UploadDbs() {
  const { token } = useParams();
  const base = `${API}/workers/dbs-upload/${encodeURIComponent(token)}`;
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch(base).then(async (r) => {
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "This link isn't valid.");
      setInfo(b);
    }).catch((e) => setError(e.message || "Couldn't open this page. Check your connection and try again."));
  }, [base]);

  async function send(e) {
    e.preventDefault();
    setMsg("");
    if (!file) return setMsg("Please choose your DBS certificate.");
    if (file.size > MAX) return setMsg("That file is too big. It must be under 10MB.");
    setBusy(true);
    const fd = new FormData();
    fd.append("file", file);
    try {
      const r = await fetch(base, { method: "POST", body: fd });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "Upload failed. Please try again.");
      setDone(true);
    } catch (err) {
      setMsg(err.message === "Failed to fetch" ? "Network problem. Check your connection and try again." : err.message);
    } finally {
      setBusy(false);
    }
  }

  const card = "bg-white rounded-[28px] md:rounded-[36px] border border-slate-100 shadow-[0_20px_60px_-30px_rgba(6,40,29,0.25)] p-6 md:p-10";
  return (
    <div className="min-h-[80vh] pt-36 md:pt-44 pb-20 px-5 bg-gradient-to-b from-emerald-50/70 via-white to-white">
      <Helmet>
        <title>Upload your DBS certificate | Cleaniq Services</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="max-w-xl mx-auto">
        {!info && !error && <div className="flex justify-center py-24 text-primary"><Loader2 size={32} className="animate-spin" /></div>}

        {error && (
          <div className={`${card} text-center`}>
            <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mx-auto mb-5"><AlertCircle size={30} /></div>
            <h1 className="text-2xl md:text-3xl font-black text-primary-dark tracking-tight mb-2">Link not working</h1>
            <p className="text-slate-500 font-medium">{error}</p>
          </div>
        )}

        {info && done && (
          <div className={`${card} text-center`}>
            <div className="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-5"><CheckCircle2 size={30} /></div>
            <h1 className="text-2xl md:text-3xl font-black text-primary-dark tracking-tight mb-2">Thank you, {info.firstName || "all done"}!</h1>
            <p className="text-slate-500 font-medium leading-relaxed">We've received your DBS certificate and added it to your file. You can see it in the Cleaniq Service Pro app under My documents. You can close this page.</p>
          </div>
        )}

        {info && !done && (
          <div className={card}>
            <div className="flex items-center gap-3 mb-6">
              <div className="w-12 h-12 rounded-2xl bg-primary text-white flex items-center justify-center shrink-0"><ShieldCheck size={24} /></div>
              <div>
                <p className="text-[11px] font-black text-primary uppercase tracking-widest">Cleaniq Services</p>
                <p className="text-sm font-bold text-slate-500">Your cleaner file</p>
              </div>
            </div>
            <h1 className="text-3xl md:text-[34px] font-black text-primary-dark tracking-tight leading-tight mb-3">Hi {info.firstName || "there"}, please upload your DBS certificate</h1>
            <p className="text-slate-500 font-medium leading-relaxed mb-7">
              {info.uploaded ? "We already have a DBS certificate for you. Upload a newer one here if you have it." : "Every Cleaniq cleaner needs a DBS certificate on file. Upload a PDF or a clear photo of yours. It takes a minute."}
            </p>

            <form onSubmit={send} className="space-y-4">
              <label className="relative block group cursor-pointer">
                <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/*" aria-label="DBS certificate" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" onChange={(e) => { setFile(e.target.files?.[0] || null); setMsg(""); }} />
                <div className={`rounded-3xl border-2 border-dashed px-6 py-9 text-center transition-all ${file ? "border-primary bg-primary/5" : "border-slate-200 bg-slate-50/50 group-hover:border-primary group-hover:bg-primary/5"}`}>
                  <div className={`w-14 h-14 rounded-2xl mx-auto mb-3 flex items-center justify-center ${file ? "bg-primary text-white" : "bg-white text-primary shadow-sm"}`}>
                    {file ? <FileText size={26} /> : <Upload size={26} />}
                  </div>
                  <p className="font-black text-primary-dark">{file ? file.name : "Tap to choose your DBS certificate"}</p>
                  <p className="text-xs font-bold text-slate-400 mt-1">{file ? `${(file.size / 1024 / 1024).toFixed(1)} MB · tap to change` : "PDF or photo (JPG, PNG), up to 10MB"}</p>
                </div>
              </label>

              {msg && <p className="text-sm font-bold text-rose-500 bg-rose-50 border border-rose-100 rounded-2xl px-4 py-3">{msg}</p>}

              <button type="submit" disabled={busy || !file} className="btn-primary w-full py-5 text-base shadow-xl shadow-primary/20 disabled:opacity-60 flex items-center justify-center gap-2">
                {busy ? <><Loader2 size={18} className="animate-spin" /> Uploading…</> : "Upload DBS certificate"}
              </button>

              <p className="flex items-start gap-2 text-xs text-slate-400 font-medium leading-relaxed pt-1">
                <Lock size={14} className="shrink-0 mt-0.5" /> This link is private to you. Your certificate is only seen by the Cleaniq team and used to keep our customers safe.
              </p>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
