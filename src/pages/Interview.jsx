// /interview/<private link>: the applicant's AI interview. They agree to the recording, turn on
// camera and microphone, then talk to the AI interviewer in the browser (Twilio Voice SDK). The
// camera isn't recorded: a small still goes to the AI every so often to check nobody is helping.
import { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { AlertCircle, Bot, CheckCircle2, Clock, Loader2, MessageSquare, Mic, PhoneOff, ShieldCheck, UserCheck, Video, Volume2, Wifi } from "lucide-react";

const API = import.meta.env.VITE_API_URL;
const FRAME_MS = 20000;
// Twilio error codes → what to tell the applicant (the code is shown too, for us).
const twilioProblem = (e) => {
  const code = e?.code || e?.twilioError?.code || "";
  const why = {
    31208: "Your microphone is blocked. Allow it for this website in your browser settings, then try again.",
    31401: "Your microphone is blocked. Allow it for this website in your browser settings, then try again.",
    31402: "We couldn't use your microphone. Close other apps using it and try again.",
    20101: "Our interview system isn't set up correctly yet. Please try again later.",
    31204: "Our interview system isn't set up correctly yet. Please try again later.",
    31205: "The interview took too long to connect. Please reload the page and try again.",
  }[code] || "We couldn't connect your interview. Check your internet connection and try again.";
  return `${why}${code ? ` (code ${code})` : ""}`;
};
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function Interview() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [consent, setConsent] = useState(false);
  const [stage, setStage] = useState("intro"); // intro | camera | connecting | live | done
  const [msg, setMsg] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [aiTalking, setAiTalking] = useState(false);
  const video = useRef(null);
  const stream = useRef(null);
  const call = useRef(null);
  const device = useRef(null);
  const timers = useRef([]);
  const base = `${API}/interviews/link/${encodeURIComponent(token)}`;

  useEffect(() => {
    fetch(base).then(async (r) => {
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "This link isn't valid.");
      setInfo(b);
      if (b.status === "finished") setStage("done");
    }).catch((e) => setError(e.message || "Couldn't open this page. Check your connection and try again."));
    return () => stopAll(); // eslint-disable-line react-hooks/exhaustive-deps
  }, [base]);

  // Shows the camera in whichever preview is on screen (it changes between steps).
  const attach = (el) => {
    video.current = el;
    if (el && stream.current && el.srcObject !== stream.current) { el.srcObject = stream.current; el.play?.().catch(() => {}); }
  };
  const post = (path, body) => fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});

  // Ends the call but keeps the camera, so they can try again.
  function stopCall() {
    timers.current.forEach(clearInterval); timers.current = [];
    try { call.current?.disconnect(); } catch { /* already gone */ }
    try { device.current?.destroy(); } catch { /* already gone */ }
    call.current = null; device.current = null;
  }

  function stopAll() {
    timers.current.forEach(clearInterval); timers.current = [];
    stream.current?.getTracks().forEach((t) => t.stop());
    try { call.current?.disconnect(); } catch { /* already gone */ }
    try { device.current?.destroy(); } catch { /* already gone */ }
  }

  async function camera() {
    setMsg("");
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640 }, audio: true });
      s.getAudioTracks().forEach((t) => t.stop()); // the call uses the microphone itself
      stream.current = s;
      setStage("camera");
    } catch {
      setMsg("We couldn't turn on your camera and microphone. Allow them for this website in your browser settings, then try again.");
    }
  }

  function snapshot() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = 320; c.height = Math.round((v.videoHeight / v.videoWidth) * 320);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    post("/frame", { jpeg: c.toDataURL("image/jpeg", 0.6) });
  }

  async function start() {
    setMsg(""); setStage("connecting");
    try {
      const r = await fetch(`${base}/start`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ consent: true }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || "Couldn't start the interview.");
      const { Device } = await import("@twilio/voice-sdk");
      device.current = new Device(b.token, { codecPreferences: ["opus", "pcmu"], closeProtection: "Your interview is still going. Are you sure you want to leave?" });
      let accepted = false;
      const failed = (e) => { console.error("[interview]", e); stopCall(); setStage("camera"); setMsg(twilioProblem(e)); };
      device.current.on("error", (e) => { if (!accepted) failed(e); });
      const c = await device.current.connect({ params: { start: b.start } });
      call.current = c;
      c.on("accept", () => {
        accepted = true;
        setStage("live");
        const t0 = Date.now();
        timers.current.push(setInterval(() => setSeconds(Math.round((Date.now() - t0) / 1000)), 1000));
        timers.current.push(setInterval(snapshot, FRAME_MS));
        setTimeout(snapshot, 5000);
      });
      c.on("volume", (inV, outV) => setAiTalking(outV > 0.02));
      c.on("disconnect", async () => {
        if (!accepted) { failed({ message: "ended before it started" }); return; }
        stopCall(); setStage("connecting");
        // Cut off (not finished)? Then they can carry on straight away with the same page.
        let now = null;
        for (let i = 0; i < 4 && (!now || now.status === "in_progress"); i++) {
          await new Promise((r) => setTimeout(r, 1500));
          now = await fetch(base).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        }
        if (now?.status === "interrupted") { setInfo(now); setStage("camera"); return; }
        stopAll(); setStage("done");
      });
      c.on("error", (e) => { if (!accepted) failed(e); else setMsg(twilioProblem(e)); });
      stream.current?.getVideoTracks()[0]?.addEventListener("ended", () => post("/event", { type: "camera_off" }));
    } catch (e) {
      stopCall();
      setStage("camera");
      setMsg(e.message === "Failed to fetch" ? "Network problem. Check your connection and try again." : e.message);
    }
  }

  useEffect(() => {
    if (stage !== "live") return;
    const onHide = () => { if (document.visibilityState === "hidden") post("/event", { type: "left_tab" }); };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = stage === "done" ? 4 : stage === "live" ? 3 : stage === "intro" ? 1 : 2;
  const STEPS = ["Before you start", "Camera & microphone", "Interview", "Finished"];
  const expires = info?.expires ? new Date(info.expires).toLocaleDateString("en-GB", { day: "numeric", month: "long" }) : "";
  const card = "bg-white rounded-[28px] border border-slate-200/70 shadow-[0_24px_70px_-35px_rgba(6,40,29,0.35)]";
  const preview = (live) => (
    <div className="relative rounded-3xl overflow-hidden bg-[#06281D] aspect-video ring-1 ring-black/5">
      <video ref={attach} autoPlay playsInline muted className="w-full h-full object-cover -scale-x-100" />
      <div className="absolute inset-x-0 top-0 p-3 md:p-4 flex items-center justify-between bg-gradient-to-b from-black/50 to-transparent">
        {live ? (
          <span className="inline-flex items-center gap-2 rounded-full bg-black/45 backdrop-blur px-3 py-1.5 text-xs font-black text-white"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" /> REC · {mmss(seconds)}</span>
        ) : (
          <span className="inline-flex items-center gap-2 rounded-full bg-black/45 backdrop-blur px-3 py-1.5 text-xs font-bold text-white"><Video size={13} /> Camera preview</span>
        )}
        <span className="rounded-full bg-black/45 backdrop-blur px-3 py-1.5 text-xs font-bold text-white">{info?.firstName || "You"}</span>
      </div>
    </div>
  );

  return (
    <div className="min-h-[85vh] pt-36 md:pt-44 pb-20 px-4 md:px-6 bg-gradient-to-b from-[#EEF6F1] via-[#F7FAF8] to-white">
      <Helmet>
        <title>Your interview | Cleaniq Services</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="max-w-5xl mx-auto">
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
            {/* Header: who it's for, and where they are */}
            <div className="mb-6 md:mb-8">
              <p className="inline-flex items-center gap-2 rounded-full bg-white border border-primary/15 px-3.5 py-1.5 text-[11px] font-black text-primary uppercase tracking-widest shadow-sm">
                <ShieldCheck size={13} /> Cleaniq Services · Cleaner interview
              </p>
              <ol className="mt-5 grid grid-cols-4 gap-2 md:gap-3" aria-label="Interview steps">
                {STEPS.map((label, i) => {
                  const n = i + 1;
                  const state = n < step ? "done" : n === step ? "now" : "next";
                  return (
                    <li key={label} className="min-w-0">
                      <div className={`h-1.5 rounded-full ${state === "next" ? "bg-slate-200" : "bg-primary"}`} />
                      <p className={`mt-2 text-[11px] md:text-xs font-bold truncate ${state === "now" ? "text-primary-dark" : "text-slate-400"}`}>
                        <span className="hidden sm:inline">{n}. </span>{label}
                      </p>
                    </li>
                  );
                })}
              </ol>
            </div>

            {stage === "done" && (
              <div className={`${card} max-w-2xl mx-auto p-8 md:p-12 text-center`}>
                <div className="w-20 h-20 rounded-3xl bg-primary text-white flex items-center justify-center mx-auto mb-6 shadow-lg shadow-primary/25"><CheckCircle2 size={38} /></div>
                <h1 className="text-3xl md:text-4xl font-black text-primary-dark tracking-tight mb-3">Thank you, {info.firstName}!</h1>
                <p className="text-slate-500 font-medium leading-relaxed max-w-md mx-auto">Your interview is complete. Our team will review it and get in touch, usually within a few days. You can close this page.</p>
                <div className="mt-8 grid sm:grid-cols-3 gap-3 text-left">
                  {[["Reviewed by people", "Our team listens and decides, not the AI."], ["We'll be in touch", "By email or phone within a few days."], ["Nothing else to do", "You don't need to apply again."]].map(([t, d]) => (
                    <div key={t} className="rounded-2xl bg-slate-50 border border-slate-100 p-4"><p className="text-sm font-black text-primary-dark">{t}</p><p className="text-xs text-slate-500 font-medium mt-1">{d}</p></div>
                  ))}
                </div>
              </div>
            )}

            {["intro", "camera", "connecting"].includes(stage) && (
              <div className="grid lg:grid-cols-[1fr_360px] gap-5 md:gap-6 items-start">
                <div className={`${card} p-6 md:p-10`}>
                  <h1 className="text-3xl md:text-[40px] leading-[1.1] font-black text-primary-dark tracking-tight mb-3">
                    {info.resumable ? <>We got cut off, {info.firstName}. Let's carry on</> : stage === "intro" ? <>Hi {info.firstName}, welcome to your interview</> : <>Check your camera, then start</>}
                  </h1>
                  <p className="text-slate-500 font-medium leading-relaxed mb-7">
                    {info.resumable
                      ? "Your interview stopped before the end, probably because the connection dropped. We've kept your answers so far. Press the button below and the interviewer will carry on where you left off. Use a good connection and keep this page open."
                      : stage === "intro"
                      ? "This is a short spoken interview with our AI interviewer. Answer out loud, just like a phone call. There are no trick questions: we want to hear about you and your experience."
                      : "Make sure your face is clear and well lit. When you press Start, the interviewer says hello and asks the first question."}
                  </p>
                  {!info.ready && <p className="mb-6 p-4 rounded-2xl bg-amber-50 border border-amber-100 text-sm font-bold text-amber-700">Interviews aren't switched on yet. Please come back to this link later.</p>}

                  {stage === "intro" && (
                    <>
                      <div className="grid sm:grid-cols-3 gap-3 mb-7">
                        {[[Clock, `About ${info.minutes} min`, "Set aside the time"], [MessageSquare, `${info.questions} questions`, "Plus a few follow-ups"], [Mic, "Spoken answers", "No typing needed"]].map(([Icon, t, d]) => (
                          <div key={t} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
                            <Icon size={20} className="text-primary mb-2" />
                            <p className="text-sm font-black text-primary-dark">{t}</p>
                            <p className="text-xs text-slate-500 font-medium">{d}</p>
                          </div>
                        ))}
                      </div>
                      <label className="flex items-start gap-3 p-4 rounded-2xl border border-slate-200 bg-white hover:border-primary/40 transition-colors cursor-pointer mb-5">
                        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 w-4 h-4 accent-emerald-700 shrink-0" />
                        <span className="text-sm text-slate-600 font-medium leading-relaxed">I agree that this interview is recorded, that still pictures from my camera are checked during it, and that Cleaniq Services uses them to consider my application, as explained in the <Link to="/privacy" className="text-primary font-bold underline">privacy policy</Link>.</span>
                      </label>
                      <button onClick={camera} disabled={!consent || !info.ready} className="btn-primary w-full py-5 text-base shadow-xl shadow-primary/20 disabled:opacity-50 flex items-center justify-center gap-2"><Video size={18} /> Turn on camera and microphone</button>
                    </>
                  )}

                  {stage !== "intro" && (
                    <>
                      {preview(false)}
                      <button onClick={start} disabled={stage === "connecting"} className="btn-primary w-full py-5 mt-5 text-base shadow-xl shadow-primary/20 flex items-center justify-center gap-2 disabled:opacity-60">
                        {stage === "connecting" ? <><Loader2 size={18} className="animate-spin" /> Connecting to the interviewer…</> : <><Mic size={18} /> {info.resumable ? "Carry on with my interview" : "Start interview"}</>}
                      </button>
                    </>
                  )}
                  {msg && <p className="mt-4 text-sm font-bold text-rose-500 bg-rose-50 border border-rose-100 rounded-2xl px-4 py-3">{msg}</p>}
                </div>

                {/* Side panel: how it works */}
                <aside className={`${card} p-6 md:p-7`}>
                  <p className="text-[11px] font-black text-primary uppercase tracking-widest mb-4">Tips for a great interview</p>
                  <ul className="space-y-4">
                    {[
                      [Volume2, "Find a quiet place", "Somewhere you won't be interrupted. Headphones help."],
                      [Video, "Face the camera", "Keep it on the whole time, with your face clearly visible."],
                      [UserCheck, "Do it on your own", "No notes or help from anyone else, please."],
                      [Wifi, "Stay on this page", "Keep a good connection until the interviewer says goodbye."],
                    ].map(([Icon, t, d]) => (
                      <li key={t} className="flex gap-3">
                        <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0"><Icon size={17} /></div>
                        <div><p className="text-sm font-black text-primary-dark">{t}</p><p className="text-xs text-slate-500 font-medium leading-relaxed">{d}</p></div>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-6 pt-5 border-t border-slate-100 flex gap-3">
                    <ShieldCheck size={18} className="text-primary shrink-0 mt-0.5" />
                    <p className="text-xs text-slate-500 font-medium leading-relaxed">The interview is recorded. A person on our team reviews it and makes the decision, not the AI.{expires ? ` This link works until ${expires}.` : ""}</p>
                  </div>
                </aside>
              </div>
            )}

            {stage === "live" && (
              <div className="grid lg:grid-cols-[1fr_320px] gap-5 md:gap-6 items-start">
                <div className={`${card} p-4 md:p-6`}>
                  {preview(true)}
                  <div className="mt-4 flex items-center justify-between gap-3 flex-wrap">
                    <p className="text-sm text-slate-500 font-medium">Speak naturally and take your time.</p>
                    <button onClick={async () => { if (window.confirm("End the interview now? You can't restart it.")) { await post("/event", { type: "ended" }); call.current?.disconnect(); } }} className="px-5 py-3 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 hover:bg-rose-100 font-black text-sm flex items-center gap-2"><PhoneOff size={17} /> End interview</button>
                  </div>
                  {msg && <p className="mt-3 text-sm font-bold text-rose-500">{msg}</p>}
                </div>
                <aside className="rounded-[28px] bg-[#06281D] text-white p-6 md:p-7 shadow-[0_24px_70px_-35px_rgba(6,40,29,0.6)]">
                  <div className="flex items-center gap-3 mb-6">
                    <div className={`relative w-14 h-14 rounded-2xl flex items-center justify-center ${aiTalking ? "bg-emerald-400 text-[#06281D]" : "bg-white/10 text-white"} transition-colors`}>
                      <Bot size={26} />
                      {aiTalking && <span className="absolute inset-0 rounded-2xl ring-4 ring-emerald-400/40 animate-ping" />}
                    </div>
                    <div>
                      <p className="font-black">Cleaniq interviewer</p>
                      <p className={`text-sm font-bold ${aiTalking ? "text-emerald-300" : "text-white/50"}`}>{aiTalking ? "Speaking…" : "Listening to you…"}</p>
                    </div>
                  </div>
                  <div className="flex items-end gap-1.5 h-12 mb-6" aria-hidden="true">
                    {[0.5, 0.8, 0.4, 1, 0.6, 0.9, 0.45, 0.75, 0.55, 0.85, 0.5, 0.7].map((h, i) => (
                      <span key={i} className={`flex-1 rounded-full ${aiTalking ? "bg-emerald-400 animate-pulse" : "bg-white/15"}`} style={{ height: `${(aiTalking ? h : 0.2) * 100}%`, animationDelay: `${i * 90}ms` }} />
                    ))}
                  </div>
                  <ul className="space-y-3 text-sm text-white/70 font-medium">
                    <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" /> Wait for each question to finish, then answer.</li>
                    <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" /> If you didn't hear, just ask it to repeat.</li>
                    <li className="flex gap-2"><CheckCircle2 size={16} className="text-emerald-400 shrink-0 mt-0.5" /> Stay on this page until it says goodbye.</li>
                  </ul>
                </aside>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
