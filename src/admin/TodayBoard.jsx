// Bookings → Today: every job today and the step it's at (from the cleaner app buttons), the ones
// that need attention now, and paid jobs in the next 48 hours that still have no cleaner.
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Clock, MapPin, Phone, RefreshCw, UserPlus } from "lucide-react";
import PageHeader from "./PageHeader";

const API = import.meta.env.VITE_API_URL;
const STEPS = ["Assigned", "On the way", "Arrived", "Cleaning", "Done"];
const STEP_STYLE = {
  "No cleaner": "bg-rose-500/15 text-rose-400 border-rose-500/25",
  Assigned: "bg-blue-500/15 text-blue-400 border-blue-500/25",
  "On the way": "bg-emerald-500/15 text-emerald-400 border-emerald-500/25",
  Arrived: "bg-amber-500/15 text-amber-400 border-amber-500/25",
  Cleaning: "bg-purple-500/15 text-purple-400 border-purple-500/25",
  Done: "bg-white/10 text-white/60 border-white/10",
};
const tel = (p) => `tel:${String(p || "").replace(/[^\d+]/g, "")}`;
const dayLabel = (iso, today) => {
  const d = new Date(`${iso}T12:00:00Z`);
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return iso === today ? "Today" : iso === tomorrow ? "Tomorrow" : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
};

function Progress({ step }) {
  const at = STEPS.indexOf(step);
  return (
    <div className="flex items-center gap-1" aria-label={`Step: ${step}`}>
      {STEPS.map((s, i) => <span key={s} title={s} className={`h-1.5 w-6 rounded-full ${i <= at ? "bg-emerald-500" : "bg-white/10"}`} />)}
    </div>
  );
}

function AssignBox({ job, workers, onDone }) {
  const [workerId, setWorkerId] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const assign = async () => {
    if (!workerId) return;
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`${API}/workers/jobs/${job._id}/assign`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workerId }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't assign.");
      onDone(d.message || "Assigned. The cleaner and customer have been told.");
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select aria-label={`Cleaner for ${job.bookingId}`} value={workerId} onChange={(e) => setWorkerId(e.target.value)} className="min-w-0 flex-1 sm:flex-none sm:w-56 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-white">
        <option value="">Choose a cleaner…</option>
        {workers.map((w) => <option key={w._id} value={w._id}>{w.firstName} {w.lastName}</option>)}
      </select>
      <button onClick={assign} disabled={!workerId || busy} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50"><UserPlus size={14} /> {busy ? "Assigning…" : "Assign"}</button>
      {msg && <span className="text-sm text-rose-400">{msg}</span>}
    </div>
  );
}

export default function TodayBoard() {
  const [board, setBoard] = useState(null);
  const [workers, setWorkers] = useState([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [at, setAt] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}/today-board`);
      if (!r.ok) throw new Error(r.status === 401 ? "Please log in again." : "Couldn't load today's jobs.");
      setBoard(await r.json()); setError(""); setAt(new Date());
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => {
    const first = setTimeout(load, 0);
    fetch(`${API}/workers`).then((r) => (r.ok ? r.json() : [])).then((ws) => setWorkers((Array.isArray(ws) ? ws : []).filter((w) => w.status === "Active").sort((a, b) => `${a.firstName}`.localeCompare(b.firstName)))).catch(() => {});
    const iv = setInterval(load, 30000);
    return () => { clearTimeout(first); clearInterval(iv); };
  }, [load]);

  const assigned = (m) => { setNote(m); load(); setTimeout(() => setNote(""), 5000); };
  const today = board?.today;
  const title = today ? new Date(`${today}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }) : "";

  return (
    <div className="space-y-5 pb-16">
      <PageHeader title="Today" sub={title ? `${title} · updates every 30 seconds${at ? `, last at ${at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}` : "Loading…"}>
        <button onClick={load} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/70 hover:bg-white/10"><RefreshCw size={14} /> Refresh</button>
      </PageHeader>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {note && <p role="status" className="text-sm text-emerald-400 flex items-center gap-1.5"><CheckCircle2 size={15} /> {note}</p>}

      {board && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              ["Jobs today", board.counts.jobs, "text-white"],
              ["Under way", board.counts.active, "text-emerald-400"],
              ["Done", board.counts.done, "text-white"],
              ["Need attention", board.problems.length + board.needsCleaner.length, board.problems.length + board.needsCleaner.length ? "text-rose-400" : "text-white"],
            ].map(([k, v, c]) => (
              <div key={k} className="rounded-2xl bg-[#0B2D22] border border-white/10 px-5 py-4">
                <p className="text-xs text-white/40">{k}</p>
                <p className={`text-2xl font-bold tabular-nums ${c}`}>{v}</p>
              </div>
            ))}
          </div>

          {board.problems.length > 0 && (
            <section aria-label="Needs attention now" className="rounded-2xl border border-rose-500/30 bg-rose-500/10 overflow-hidden">
              <h2 className="flex items-center gap-2 px-5 py-3 text-sm font-bold text-rose-400 border-b border-rose-500/20"><AlertTriangle size={16} /> Needs attention now</h2>
              <ul className="divide-y divide-rose-500/15">
                {board.problems.map((j) => (
                  <li key={j._id} className="px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="text-sm font-bold text-white tabular-nums w-12">{j.time}</span>
                    <span className="flex-1 min-w-[200px]">
                      <span className="block text-sm font-bold text-rose-400">{j.problem}</span>
                      <span className="block text-xs text-white/60">{j.cleaner?.name || "No cleaner"} → {j.customer.name} · <Link to={`/admin/bookings?id=${j._id}`} className="underline">{j.bookingId}</Link></span>
                    </span>
                    {j.customer.phone && <a href={tel(j.customer.phone)} className="flex items-center gap-1.5 text-sm font-bold text-white/80 hover:text-emerald-400"><Phone size={14} /> Customer</a>}
                    <Link to="/admin/live-map" className="flex items-center gap-1.5 text-sm font-bold text-white/80 hover:text-emerald-400"><MapPin size={14} /> Live map</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-label="Need a cleaner" className="rounded-2xl bg-[#0B2D22] border border-white/10 overflow-hidden">
            <h2 className="flex items-center justify-between gap-2 px-5 py-3 text-sm font-bold text-white border-b border-white/10">
              <span>Need a cleaner (next 48 hours)</span>
              <span className={`text-xs ${board.needsCleaner.length ? "text-rose-400" : "text-white/40"}`}>{board.needsCleaner.length ? `${board.needsCleaner.length} job${board.needsCleaner.length === 1 ? "" : "s"}` : "None"}</span>
            </h2>
            {board.needsCleaner.length === 0 ? <p className="px-5 py-4 text-sm text-white/60">Every paid job in the next 48 hours has a cleaner.</p> : (
              <ul className="divide-y divide-white/10">
                {board.needsCleaner.map((j) => (
                  <li key={j._id} className="px-5 py-4 flex flex-wrap items-center gap-x-5 gap-y-3">
                    <span className="w-24 shrink-0">
                      <span className="block text-sm font-bold text-white">{dayLabel(j.day, today)}</span>
                      <span className="block text-xs text-white/60 tabular-nums">{j.time}{j.hours ? ` · ${j.hours} h` : ""}</span>
                    </span>
                    <span className="flex-1 min-w-[200px]">
                      <span className="block text-sm font-bold text-white">{j.service}{j.regular ? " (regular)" : ""}</span>
                      <span className="block text-xs text-white/60">{j.customer.name} · {j.address || "No address"} · <Link to={`/admin/bookings?id=${j._id}`} className="underline">{j.bookingId}</Link></span>
                    </span>
                    <AssignBox job={j} workers={workers} onDone={assigned} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Today's jobs" className="rounded-2xl bg-[#0B2D22] border border-white/10 overflow-hidden">
            <h2 className="px-5 py-3 text-sm font-bold text-white border-b border-white/10">Today's jobs</h2>
            {board.jobs.length === 0 ? <p className="px-5 py-4 text-sm text-white/60">No jobs today.</p> : (
              <ul className="divide-y divide-white/10">
                {board.jobs.map((j) => (
                  <li key={j._id}>
                    <Link to={`/admin/bookings?id=${j._id}`} className="px-5 py-4 flex flex-wrap items-center gap-x-5 gap-y-2 hover:bg-white/5">
                      <span className="w-14 shrink-0 text-sm font-bold text-white tabular-nums">{j.time}</span>
                      <span className="flex-1 min-w-[200px]">
                        <span className="block text-sm font-bold text-white">{j.customer.name || "Customer"} <span className="font-normal text-white/60">· {j.service}</span></span>
                        <span className="flex items-center gap-1.5 text-xs text-white/60"><Clock size={11} /> {j.hours ? `${j.hours} h · ` : ""}{j.cleaner?.name || "No cleaner"}{j.problem ? <span className="text-rose-400 font-bold"> · {j.problem}</span> : null}</span>
                      </span>
                      <Progress step={j.step} />
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border w-24 text-center ${STEP_STYLE[j.step] || STEP_STYLE.Done}`}>{j.step}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <p className="text-xs text-white/40">"Not on the way yet" shows 30 minutes before the start if the cleaner hasn't tapped On my way. Cleaners whose app hasn't updated yet won't have that button.</p>
        </>
      )}
    </div>
  );
}
