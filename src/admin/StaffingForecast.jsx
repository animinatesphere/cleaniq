// Staffing forecast: will we have enough cleaners? For each upcoming day and borough, the work
// booked (including regular cleans that will repeat) against the cleaners who cover that area and
// work that day; plus home vs commercial hours per week and suggestions. Server: utils/staffing.js.
import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Users, CalendarClock, Building2, Home, Lightbulb } from "lucide-react";

const API = import.meta.env.VITE_API_URL;
const RISK = {
  short: { label: "Short", cls: "bg-rose-500/15 text-rose-300 border-rose-500/25" },
  tight: { label: "Tight", cls: "bg-amber-500/15 text-amber-300 border-amber-500/25" },
  ok: { label: "OK", cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/25" },
};
const fmtDay = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

export default function StaffingForecast() {
  const [days, setDays] = useState(28);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [show, setShow] = useState("risk"); // risk | all

  const [tick, setTick] = useState(0); // Refresh
  useEffect(() => {
    let cancelled = false;
    fetch(`${API}/staffing/forecast?days=${days}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.message || "Couldn't load the forecast");
        if (!cancelled) { setData(d); setError(""); }
      })
      .catch((e) => { if (!cancelled) setError(e.message === "Failed to fetch" ? "Couldn't reach the server. Check your connection." : e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [days, tick]);
  const reload = (n = days) => { setLoading(true); if (n !== days) setDays(n); else setTick((t) => t + 1); };

  const rows = (data?.rows || []).filter((r) => show === "all" || r.risk !== "ok");
  const s = data?.summary;
  const maxWeek = Math.max(1, ...(data?.balance || []).map((w) => w.home + w.commercial));

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-white">Staffing forecast</h1>
          <p className="text-white/40 text-sm mt-1">Will we have enough cleaners? Booked jobs and upcoming regular cleans, by day and area, against the cleaners who cover them.</p>
        </div>
        <div className="flex items-center gap-2">
          {[14, 28, 56].map((n) => (
            <button key={n} onClick={() => reload(n)} className={`px-3 py-2 rounded-xl text-xs font-bold border ${days === n ? "bg-emerald-500 text-white border-emerald-500" : "bg-white/5 text-white/60 border-white/10 hover:bg-white/10"}`}>
              Next {n / 7} weeks
            </button>
          ))}
          <button onClick={() => reload()} className="p-2 rounded-xl bg-white/5 border border-white/10 text-white/60 hover:bg-white/10" title="Refresh">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {error && <div className="bg-rose-500/15 border border-rose-500/25 text-rose-300 text-sm px-4 py-3 rounded-xl">{error}</div>}

      {s && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Stat icon={CalendarClock} label="Jobs coming up" value={s.jobs} sub={`${s.projectedRegularVisits} are regular cleans not booked yet`} />
          <Stat icon={AlertTriangle} label="Days at risk" value={s.shortDays} sub={`${s.tightDays} more are tight`} tone={s.shortDays ? "rose" : "emerald"} />
          <Stat icon={Users} label="Jobs with no cleaner" value={s.unassigned} tone={s.unassigned ? "amber" : "emerald"} />
          <Stat icon={Users} label="Active cleaners" value={s.activeCleaners} sub={`${s.weeklyHomeCapacity}h home · ${s.weeklyCommercialCapacity}h commercial a week`} />
        </div>
      )}

      {data?.suggestions?.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-5">
          <p className="flex items-center gap-2 text-amber-200 font-bold text-sm mb-2"><Lightbulb size={16} /> What to do</p>
          <ul className="space-y-1.5">
            {data.suggestions.map((x) => <li key={x} className="text-sm text-amber-100/80">• {x}</li>)}
          </ul>
        </div>
      )}
      {data && !data.suggestions?.length && !loading && (
        <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-5 flex items-center gap-2 text-emerald-200 text-sm">
          <CheckCircle2 size={16} /> No staffing problems expected in the next {days} days.
        </div>
      )}

      {/* Days and areas */}
      <div className="bg-[#0B2D22] border border-white/7 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/7 flex items-center justify-between gap-3 flex-wrap">
          <p className="text-white font-bold">By day and area</p>
          <div className="flex gap-2">
            {[["risk", "Only at risk"], ["all", "All days"]].map(([k, l]) => (
              <button key={k} onClick={() => setShow(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${show === k ? "bg-white/15 text-white" : "text-white/50 hover:text-white"}`}>{l}</button>
            ))}
          </div>
        </div>
        {loading && !data ? (
          <p className="p-10 text-center text-white/40 text-sm">Working out the forecast…</p>
        ) : !rows.length ? (
          <p className="p-10 text-center text-white/40 text-sm">{show === "risk" ? "No days at risk. Switch to \"All days\" to see everything." : "No jobs in this period."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-white/40 text-xs uppercase tracking-wide bg-white/[0.03]">
                  <th className="px-5 py-3">Day</th><th className="px-3 py-3">Area</th><th className="px-3 py-3">Jobs</th>
                  <th className="px-3 py-3">Work</th><th className="px-3 py-3">Cleaners working</th><th className="px-3 py-3">Load</th><th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {rows.map((r) => (
                  <tr key={`${r.day}|${r.area}`} className="text-white/80">
                    <td className="px-5 py-3 font-semibold whitespace-nowrap">{fmtDay(r.day)}</td>
                    <td className="px-3 py-3">{r.area}</td>
                    <td className="px-3 py-3">
                      {r.jobs}
                      {r.unassigned > 0 && <span className="text-amber-300 text-xs"> · {r.unassigned} no cleaner</span>}
                      {r.projected > 0 && <span className="text-white/40 text-xs"> · {r.projected} regular (not booked yet)</span>}
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">{r.hours}h<span className="text-white/40 text-xs"> ({Math.round(r.home)}h home · {Math.round(r.commercial)}h comm.)</span></td>
                    <td className="px-3 py-3">
                      {r.cleanersWorking} <span className="text-white/40 text-xs">of {r.cleanersCovering} covering · {r.capacityHours}h free</span>
                      {r.cleanerNames?.length > 0 && <p className="text-white/35 text-xs truncate max-w-[220px]">{r.cleanerNames.join(", ")}</p>}
                    </td>
                    <td className="px-3 py-3">{r.load == null ? "—" : `${r.load}%`}</td>
                    <td className="px-5 py-3"><span className={`text-[11px] font-black px-2 py-0.5 rounded-full border ${RISK[r.risk].cls}`}>{RISK[r.risk].label}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Home vs commercial */}
      {data?.balance?.length > 0 && (
        <div className="bg-[#0B2D22] border border-white/7 rounded-2xl p-5">
          <p className="text-white font-bold">Home vs commercial work per week</p>
          <p className="text-white/40 text-xs mb-4">Hours of cleaning booked, and how much of your cleaners' working time each takes.</p>
          <div className="space-y-3">
            {data.balance.map((w) => (
              <div key={w.week}>
                <div className="flex items-center justify-between text-xs text-white/60 mb-1">
                  <span className="font-semibold text-white/80">Week of {fmtDay(w.week)}</span>
                  <span>
                    <Home size={11} className="inline -mt-0.5" /> {w.home}h{w.homeLoad != null && ` (${w.homeLoad}%)`} · <Building2 size={11} className="inline -mt-0.5" /> {w.commercial}h{w.commercialLoad != null && ` (${w.commercialLoad}%)`}
                    {w.shortDays > 0 && <span className="text-rose-300"> · {w.shortDays} day{w.shortDays === 1 ? "" : "s"} at risk</span>}
                  </span>
                </div>
                <div className="h-3 rounded-full bg-white/5 overflow-hidden flex">
                  <div className="bg-emerald-500" style={{ width: `${(w.home / maxWeek) * 100}%` }} title={`Home ${w.home}h`} />
                  <div className="bg-sky-400" style={{ width: `${(w.commercial / maxWeek) * 100}%` }} title={`Commercial ${w.commercial}h`} />
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-4 mt-4 text-xs text-white/50">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-500" /> Home (residential)</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-sky-400" /> Commercial</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, sub, tone = "white" }) {
  const color = { rose: "text-rose-300", amber: "text-amber-300", emerald: "text-emerald-300", white: "text-white" }[tone];
  return (
    <div className="bg-[#0B2D22] border border-white/7 rounded-2xl p-5">
      <div className="flex items-center justify-between">
        <p className="text-white/40 text-xs font-bold">{label}</p>
        <Icon size={16} className="text-white/30" />
      </div>
      <p className={`text-2xl font-black mt-1 ${color}`}>{value}</p>
      {sub && <p className="text-white/35 text-xs mt-0.5">{sub}</p>}
    </div>
  );
}
