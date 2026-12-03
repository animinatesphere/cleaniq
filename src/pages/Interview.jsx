// /interview/<private link>: the applicant's AI interview. They agree to the recording, turn on
// camera and microphone, then talk to the AI interviewer in the browser (Twilio Voice SDK). The
// camera isn't recorded: a small still goes to the AI every so often to check nobody is helping.
import { useEffect, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { AlertCircle, CheckCircle2, Loader2, Mic, PhoneOff, Video } from "lucide-react";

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
      c.on("disconnect", () => {
        if (!accepted) { failed({ message: "ended before it started" }); return; }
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

  const box = "bg-white rounded-[32px] p-6 md:p-10 border border-slate-100 shadow-sm";
  return (
    <div className="min-h-[70vh] pt-32 pb-20 px-5 bg-slate-50/60">
      <Helmet>
        <title>Your interview | Cleaniq Services</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="max-w-2xl mx-auto">
        {!info && !error && <div className="flex justify-center py-20 text-primary"><Loader2 size={32} className="animate-spin" /></div>}
        {error && (
          <div className={`${box} text-center`}>
            <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-500 flex items-center justify-center mx-auto mb-6"><AlertCircle size={32} /></div>
            <h1 className="text-2xl md:text-3xl font-black text-primary-dark tracking-tight mb-3">Link not working</h1>
            <p className="text-slate-500 font-medium">{error}</p>
            <Link to="/recruitment" className="btn-primary inline-flex mt-8 px-8 py-4">Back to jobs</Link>
          </div>
        )}

        {info && stage === "done" && (
          <div className={`${box} text-center`}>
            <div className="w-16 h-16 rounded-3xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-6"><CheckCircle2 size={32} /></div>
            <h1 className="text-3xl font-black text-primary-dark tracking-tight mb-3">Thank you, {info.firstName}!</h1>
            <p className="text-slate-500 font-medium leading-relaxed">Your interview is finished. Our team will review it and get in touch with you, usually within a few days. You can close this page.</p>
          </div>
        )}

        {info && ["intro", "camera", "connecting"].includes(stage) && (
          <div className={box}>
            <p className="text-[11px] font-black text-primary uppercase tracking-widest mb-2">Your interview</p>
            <h1 className="text-3xl md:text-4xl font-black text-primary-dark tracking-tighter mb-3">Hi {info.firstName}, ready when you are</h1>
            {!info.ready && <p className="mb-5 p-4 rounded-2xl bg-amber-50 border border-amber-100 text-sm font-bold text-amber-700">Interviews aren't switched on yet. Please come back to this link later.</p>}
            <ul className="space-y-3 text-slate-600 font-medium mb-6">
              <li className="flex gap-3"><Mic className="text-primary shrink-0 mt-0.5" size={18} /> Our AI interviewer will ask you {info.questions} questions and may ask a few follow-ups. It takes about {info.minutes} minutes. Find a quiet place.</li>
              <li className="flex gap-3"><Video className="text-primary shrink-0 mt-0.5" size={18} /> Keep your camera on and face the screen. Please do it on your own, without notes or help.</li>
              <li className="flex gap-3"><CheckCircle2 className="text-primary shrink-0 mt-0.5" size={18} /> The interview is recorded. Our team listens to it and makes the decision, not the AI.</li>
            </ul>

            {stage === "intro" && (
              <>
                <label className="flex items-start gap-3 p-4 rounded-2xl border border-slate-200 cursor-pointer mb-5">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 w-4 h-4 accent-emerald-700 shrink-0" />
                  <span className="text-sm text-slate-600 font-medium">I agree that this interview is recorded, that still pictures from my camera are checked during it, and that Cleaniq Services uses them to consider my application, as explained in the <Link to="/privacy" className="text-primary font-bold underline">privacy policy</Link>.</span>
                </label>
                <button onClick={camera} disabled={!consent || !info.ready} className="btn-primary w-full py-5 text-base disabled:opacity-50">Turn on camera and microphone</button>
              </>
            )}

            {stage !== "intro" && (
              <>
                <div className="rounded-3xl overflow-hidden bg-slate-900 aspect-video mb-5"><video ref={attach} autoPlay playsInline muted className="w-full h-full object-cover -scale-x-100" /></div>
                <p className="text-sm text-slate-500 font-medium mb-5">Can you see yourself clearly? When you start, the interviewer will say hello. Answer out loud, as in a phone call.</p>
                <button onClick={start} disabled={stage === "connecting"} className="btn-primary w-full py-5 text-base flex items-center justify-center gap-2 disabled:opacity-60">
                  {stage === "connecting" ? <><Loader2 size={18} className="animate-spin" /> Connecting…</> : "Start interview"}
                </button>
              </>
            )}
            {msg && <p className="mt-4 text-sm font-bold text-rose-500 bg-rose-50 border border-rose-100 rounded-2xl px-4 py-3">{msg}</p>}
          </div>
        )}

        {info && stage === "live" && (
          <div className={box}>
            <div className="flex items-center justify-between mb-4">
              <p className="flex items-center gap-2 text-sm font-black text-rose-500"><span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" /> Recording · {mmss(seconds)}</p>
              <p className={`text-sm font-bold ${aiTalking ? "text-primary" : "text-slate-400"}`}>{aiTalking ? "Interviewer is speaking…" : "Listening…"}</p>
            </div>
            <div className="rounded-3xl overflow-hidden bg-slate-900 aspect-video mb-5"><video ref={attach} autoPlay playsInline muted className="w-full h-full object-cover -scale-x-100" /></div>
            <p className="text-sm text-slate-500 font-medium mb-5">Speak naturally and take your time. Stay on this page until the interviewer says goodbye.</p>
            {msg && <p className="mb-4 text-sm font-bold text-rose-500">{msg}</p>}
            <button onClick={() => { if (window.confirm("End the interview now? You can't restart it.")) call.current?.disconnect(); }} className="w-full py-4 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 font-black flex items-center justify-center gap-2"><PhoneOff size={18} /> End interview</button>
          </div>
        )}
      </div>
    </div>
  );
}
