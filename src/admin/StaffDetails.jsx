// A cleaner's details on the Staff side page: pay, availability, jobs, app use and login.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Banknote, Briefcase, CalendarDays, CheckCircle2, Copy, Eye, EyeOff, FileText, KeyRound, MapPin, RefreshCw, Send, Smartphone, Star, Upload, User } from "lucide-react";
import { Card, Facts, Rows } from "./sideParts";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const day = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "No date");
const cap = (s) => s[0].toUpperCase() + s.slice(1);

function Jobs({ workerId }) {
  const [state, setState] = useState({ id: null, jobs: [], error: "" });
  useEffect(() => {
    let live = true;
    fetch(`${import.meta.env.VITE_API_URL}/bookings`)
      .then(async (r) => { if (!r.ok) throw new Error("Couldn't load their jobs."); return r.json(); })
      .then((all) => {
        const jobs = (Array.isArray(all) ? all : []).filter((b) => String(b.assignedWorker?._id || b.assignedWorker || "") === String(workerId));
        if (live) setState({ id: workerId, jobs, error: "" });
      })
      .catch((e) => { if (live) setState({ id: workerId, jobs: [], error: e.message }); });
    return () => { live = false; };
  }, [workerId]);

  if (state.id !== workerId) return <p className="text-sm text-white/40">Loading their jobs…</p>;
  if (state.error) return <p className="text-sm text-rose-400">{state.error}</p>;
  const ended = (b) => /^(Completed|Cancelled)/.test(b.status);
  const next = state.jobs.filter((b) => !ended(b)).sort((a, b) => new Date(a.schedule?.date || 0) - new Date(b.schedule?.date || 0));
  const past = state.jobs.filter(ended).sort((a, b) => new Date(b.schedule?.date || 0) - new Date(a.schedule?.date || 0)).slice(0, 10);
  if (!state.jobs.length) return <p className="text-sm text-white/40">No jobs yet.</p>;
  const list = (title, jobs) => jobs.length > 0 && (
    <div>
      <p className="text-xs text-white/40 mb-1">{title}</p>
      <ul className="-mx-2">
        {jobs.map((b) => (
          <li key={b._id}>
            <Link to={`/admin/bookings?id=${b._id}`} className="flex items-center gap-3 px-2 py-2 rounded-lg hover:bg-white/5">
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-white/90 truncate">{b.service} · {b.customer?.firstName} {b.customer?.lastName?.[0] || ""}</span>
                <span className="block text-xs text-white/40">{day(b.schedule?.date)}{b.schedule?.preferredTime ? ` at ${b.schedule.preferredTime}` : ""} · {b.bookingId}</span>
              </span>
              <span className="text-xs font-bold text-white/60 shrink-0">{b.status}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
  return <div className="space-y-4">{list(`Coming up (${next.length})`, next)}{list("Last jobs", past)}</div>;
}

const API = import.meta.env.VITE_API_URL;
const FILE_HOST = String(API || "").replace(/\/api\/?$/, "");

// The cleaner's documents (ID, right to work, DBS, CV). Admin can upload or replace the DBS
// certificate here; the cleaner then sees it in "My documents" in the app.
function Documents({ workerId }) {
  const [state, setState] = useState({ id: null, docs: [], error: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () => fetch(`${API}/workers/${workerId}/documents`)
    .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error || "Couldn't load their documents."); return d; })
    .then((d) => setState({ id: workerId, docs: d.documents || [], error: "" }))
    .catch((e) => setState({ id: workerId, docs: [], error: e.message }));
  useEffect(() => { load(); }, [workerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (file) => {
    if (!file) return;
    setBusy(true); setMsg("");
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await fetch(`${API}/workers/${workerId}/documents/dbs`, { method: "POST", body: form });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't upload the DBS certificate.");
      setMsg("DBS certificate saved. The cleaner can see it in My documents.");
      await load();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  const sendLink = async () => {
    if (!window.confirm("Send this cleaner a private link (email, text and app) to upload their DBS certificate?")) return;
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`${API}/workers/${workerId}/documents/dbs/request`, { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't send the link.");
      setMsg(d.message);
      await load();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm("Remove the DBS certificate you uploaded? The one from their application (if any) shows again.")) return;
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`${API}/workers/${workerId}/documents/dbs`, { method: "DELETE" });
      if (!r.ok) throw new Error("Couldn't remove it.");
      setMsg("Removed.");
      await load();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };

  if (state.id !== workerId) return <p className="text-sm text-white/40">Loading their documents…</p>;
  if (state.error) return <p className="text-sm text-rose-400">{state.error}</p>;
  return (
    <div className="space-y-3">
      <ul className="space-y-2">
        {state.docs.map((d) => (
          <li key={d.key} className="flex items-center gap-3 text-sm">
            <FileText size={15} className={d.path ? "text-emerald-400" : "text-white/25"} />
            <span className="flex-1 min-w-0">
              <span className="block text-white/90">{d.label}</span>
              <span className="block text-xs text-white/40">
                {d.path ? (d.uploadedAt ? `Uploaded by ${d.uploadedBy === "cleaner" ? "the cleaner" : "admin"} ${day(d.uploadedAt)}` : "From their application") : d.requestedAt ? `Not sent yet · link sent ${day(d.requestedAt)}` : "Not sent yet"}
              </span>
            </span>
            {d.path && <a href={`${FILE_HOST}/${d.path}`} target="_blank" rel="noreferrer" className="text-xs font-bold text-emerald-400 hover:underline shrink-0">Open</a>}
          </li>
        ))}
      </ul>
      <div className="pt-3 border-t border-white/10 flex flex-wrap items-center gap-2">
        <label className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold cursor-pointer ${busy ? "opacity-50 pointer-events-none" : ""}`}>
          {busy ? <RefreshCw size={13} className="animate-spin" /> : <Upload size={14} />}
          {state.docs.find((d) => d.key === "dbsCheckPath")?.path ? "Replace DBS certificate" : "Upload DBS certificate"}
          <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/*" className="hidden"
            onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        <button type="button" onClick={sendLink} disabled={busy} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white/80 hover:bg-white/10 text-sm font-bold disabled:opacity-50">
          <Send size={14} /> {state.docs.find((d) => d.key === "dbsCheckPath")?.path ? "Send link for a new DBS" : "Send upload link to cleaner"}
        </button>
        {state.docs.find((d) => d.key === "dbsCheckPath")?.uploadedAt && (
          <button type="button" onClick={remove} disabled={busy} className="px-3 py-2 rounded-lg text-sm font-bold text-white/60 hover:text-rose-400 hover:bg-rose-500/10">Remove</button>
        )}
      </div>
      <p className="text-xs text-white/40">PDF or photo, up to 10 MB.</p>
      {msg && <p className="text-sm text-emerald-400">{msg}</p>}
    </div>
  );
}

// Admin sets this cleaner's own hourly pay (e.g. a younger cleaner on £10/hr). Empty = normal rates.
// "Log in as this cleaner": a one-time code (10 minutes) to type in the app's password box with
// their email. Their password isn't shown or changed; every use is recorded below.
function AdminLogin({ worker: w, whenText }) {
  const [code, setCode] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const make = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch(`${API}/workers/${w._id}/admin-login-code`, { method: "POST" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || d.message || "Couldn't make a code");
      setCode(d);
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const used = (w.adminLogins || []).slice(-3).reverse();
  return (
    <div className="space-y-3 text-sm">
      <p className="text-white/60">See the app exactly as {w.firstName || "this cleaner"} sees it. You get a one-time code; their password isn't shown or changed.</p>
      {code ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-2">
          <p className="text-white/70">In the <strong>Cleaniq Services Pro</strong> app, log in with:</p>
          <p className="text-white"><span className="text-white/50">Email:</span> <strong>{code.email}</strong></p>
          <p className="text-white"><span className="text-white/50">Password:</span> <strong className="font-mono text-lg tracking-widest">{code.code}</strong>
            <button onClick={() => navigator.clipboard?.writeText(code.code)} className="ml-2 align-middle text-emerald-400" title="Copy code"><Copy size={14} /></button></p>
          <p className="text-xs text-white/50">Works once, for {code.minutes} minutes. You stay logged in as them for up to 12 hours; their phone keeps getting their notifications, yours doesn't. Anything you do in the app (accepting or giving back jobs) really happens. Log out of the app when you're done.</p>
        </div>
      ) : (
        <button onClick={make} disabled={busy} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white font-bold text-sm disabled:opacity-50">
          <KeyRound size={16} /> {busy ? "Making code…" : "Log in as this cleaner"}
        </button>
      )}
      {err && <p className="text-rose-400 text-xs">{err}</p>}
      {used.length > 0 && <p className="text-xs text-white/40">Admin logins: {used.map((u) => `${u.adminName} ${whenText(u.at)}`).join(" · ")}</p>}
    </div>
  );
}

function PersonalPay({ worker: w, money }) {
  const [saved, setSaved] = useState(Number(w.payRate) > 0 ? Number(w.payRate) : null);
  const [value, setValue] = useState(saved ? String(saved) : "");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const save = async (rate) => {
    if (rate !== null && !(Number(rate) > 0)) { setMsg({ bad: true, text: "Enter an hourly amount, e.g. 10." }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`${import.meta.env.VITE_API_URL}/workers/${w._id}/pay-rate`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ payRate: rate === null ? null : Number(rate) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Couldn't save. Please try again.");
      setSaved(d.payRate || null); setValue(d.payRate ? String(d.payRate) : ""); setEditing(false);
      const jobs = d.jobsUpdated ? ` Their ${d.jobsUpdated} upcoming job${d.jobsUpdated === 1 ? " was" : "s were"} updated.` : "";
      setMsg({ text: (d.payRate ? `${w.firstName} is now paid ${money(d.payRate)} an hour on every job.` : `${w.firstName} is back on the normal service rates.`) + jobs });
    } catch (e) { setMsg({ bad: true, text: e.message }); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <p className="text-sm text-white/60">{saved ? <>Paid <b className="text-white">{money(saved)} an hour</b> on every job, instead of the service rates on Staff Pay (no top-rated bonus).</> : "On the normal service rates from Staff Pay. Set a personal rate to pay them a different amount on every job."}</p>
      {editing ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-white/50 font-bold">£</span>
          <input type="number" min="0" step="0.25" autoFocus value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") save(value); if (e.key === "Escape") setEditing(false); }} aria-label="Personal hourly pay" className="w-24 px-3 py-2 rounded-lg bg-white/5 border border-emerald-500/40 text-white font-bold text-center" />
          <span className="text-white/50 text-sm">an hour</span>
          <button onClick={() => save(value)} disabled={busy} className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
          <button onClick={() => { setEditing(false); setValue(saved ? String(saved) : ""); }} className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white/70 text-sm font-bold">Cancel</button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setEditing(true)} className="px-4 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/25 text-emerald-400 text-sm font-bold hover:bg-emerald-500 hover:text-white">{saved ? "Change personal rate" : "Set a personal rate"}</button>
          {saved && <button onClick={() => { if (window.confirm(`Put ${w.firstName} back on the normal service rates? Their upcoming jobs change too.`)) save(null); }} disabled={busy} className="px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-white/70 text-sm font-bold disabled:opacity-50">Use normal rates</button>}
        </div>
      )}
      {msg && <p role="status" className={`text-sm ${msg.bad ? "text-rose-400" : "text-emerald-400"}`}>{msg.text}</p>}
      <p className="text-xs text-white/40">Changes their jobs that aren't finished yet. Finished jobs keep the pay they had.</p>
    </div>
  );
}

export default function StaffDetails({ worker: w, whenText, money, appPage, copy, copied, password }) {
  const p = w.preferences || {};
  const t = p.travel || {};
  const phones = w.pushTokens?.length || (w.expoPushToken ? 1 : 0);
  const where = t.matchBy === "miles" ? `Within ${t.radiusMiles} miles of ${t.homePostcode || w.postcode || "home"}` : `Their own area${t.homePostcode || w.postcode ? ` (${t.homePostcode || w.postcode})` : ""}`;
  const hours = p.workingHours;
  const bank = w.bankDetails || {};
  const copyBtn = (text, label) => (
    <button onClick={() => copy(text)} aria-label={label} title={label} className="p-1.5 rounded-lg text-white/40 hover:text-emerald-400 hover:bg-emerald-500/15 shrink-0">
      {copied ? <CheckCircle2 size={15} className="text-emerald-400" /> : <Copy size={15} />}
    </button>
  );
  return (
    <>
      <Facts facts={[
        { icon: Briefcase, label: "Jobs completed", value: String(w.jobsCompleted ?? 0) },
        { icon: Star, label: "Rating", value: w.rating ? `${w.rating} out of 5` : "None yet" },
        { icon: Banknote, label: "Waiting to be paid", value: money((w.wallet?.balance || 0) + (w.wallet?.onHold || 0)) },
        { icon: Smartphone, label: "Last in the app", value: whenText(w.lastActiveAt) || "Never", warn: !w.lastActiveAt },
      ]} />

      <div className="grid @2xl:grid-cols-2 gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <Card title="Jobs" icon={Briefcase}><Jobs workerId={w._id} /></Card>
          <Card title="Profile" icon={User}>
            <Rows showEmpty="Not set" rows={[
              ["Worker ID", w.workerId], ["Position", w.role || "Cleaner"], ["Region", w.region],
              ["Profile completed", w.profileCompleted ? "Yes" : "No"], ["Joined", w.createdAt ? day(w.createdAt) : ""],
            ]} />
          </Card>
          <Card title="Documents" icon={FileText}><Documents workerId={w._id} /></Card>
          <Card title="Jobs they want" icon={MapPin}>
            <Rows rows={[
              ["Where", where],
              ["Also in", (t.addAreas || []).join(", ")],
              ["Extra postcodes", (t.addPostcodes || []).join(", ")],
              ["Never in", (t.removePostcodes || []).join(", ")],
              ["Services", p.services?.length ? p.services.join(", ") : "All services"],
              ["Pets", p.refusePets ? "Doesn't take homes with pets" : "Happy with pets"],
            ]} />
          </Card>
        </div>

        <div className="space-y-5 min-w-0">
          <Card title="Pay rate" icon={Banknote}><PersonalPay key={w._id} worker={w} money={money} /></Card>
          <Card title="Log in as this cleaner" icon={KeyRound}><AdminLogin key={w._id} worker={w} whenText={whenText} /></Card>
          <Card title="Bank and earnings" icon={Banknote}>
            <Rows showEmpty="Not set" rows={[
              ["Paid", w.payoutSchedule === "monthly" ? "Monthly (last day of the month)" : `Weekly (every ${new Date(w.createdAt || Date.now()).toLocaleDateString("en-GB", { weekday: "long", timeZone: "Europe/London" })})`],
              ["Total earned", money(w.wallet?.totalEarned)], ["Waiting to be paid", money((w.wallet?.balance || 0) + (w.wallet?.onHold || 0))], ["Paid out", money(w.wallet?.withdrawn)],
              ["Bank", bank.bankName], ["Account name", bank.accountName], ["Sort code", bank.sortCode], ["Account number", bank.accountNumber],
            ]} />
            {(w.wallet?.onHold || 0) > 0 && (
              <p className="mt-3 text-xs text-white/50 leading-relaxed">
                Already paid some of this by bank? Mark those payouts as paid in{" "}
                <Link to="/admin/withdrawals" className="font-bold text-emerald-400 hover:underline">Finance → Disbursement</Link>{" "}
                (press Approve). Approve only records the payment; it doesn't send money.
              </p>
            )}
          </Card>
          <Card title="Working hours" icon={CalendarDays}>
            <Rows rows={DAYS.map((d) => {
              const a = w.availability?.[d];
              const h = hours?.[d];
              return [cap(d), h ? (h.on ? `${h.start} – ${h.end}` : "Off") : a ? (a.available ? (a.slots?.length ? a.slots.join(", ") : "Available") : "Off") : "08:00 – 20:00 (not changed)"];
            })} />
          </Card>
          <Card title="App use" icon={Smartphone}>
            <Rows rows={[
              ["App access", w.appAccessGranted ? "Granted" : "Not granted"],
              ["Last login", whenText(w.lastLoginAt) || "None recorded"],
              ["Times logged in", String(w.loginCount || 0)],
              ["Notifications", phones ? `On (${phones} phone${phones > 1 ? "s" : ""})` : "Off"],
              ["Last shared location", w.location?.lastUpdated ? whenText(w.location.lastUpdated) : ""],
            ]} />
          </Card>
          <Card title="App login" icon={KeyRound}>
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2"><span className="flex-1 min-w-0 break-all text-white/90">{w.email}</span>{copyBtn(w.email, "Copy email")}</div>
              <p className="text-white/60">Passwords are stored scrambled, so nobody can see them, not even admin. To give the cleaner a new one, type it below and tell them.</p>
              <div className="flex items-center gap-2"><a href={appPage} target="_blank" rel="noreferrer" className="flex-1 min-w-0 truncate text-emerald-400 hover:underline">{appPage.replace("https://", "")}</a>{copyBtn(appPage, "Copy app link")}</div>
            </div>
            <form className="mt-5 pt-4 border-t border-white/10" onSubmit={(e) => { e.preventDefault(); password.save(); }}>
              <label className="block text-xs text-white/40 mb-1.5" htmlFor="staff-new-password">New password</label>
              <div className="flex gap-2">
                <div className="flex-1 min-w-0 flex items-center gap-2 px-3 rounded-lg bg-white/5 border border-white/10">
                  <input id="staff-new-password" type={password.showNew ? "text" : "password"} autoComplete="new-password" value={password.value} onChange={(e) => password.setValue(e.target.value)} className="flex-1 min-w-0 bg-transparent outline-none text-sm py-2" />
                  <button type="button" onClick={() => password.setShowNew(!password.showNew)} aria-label={password.showNew ? "Hide" : "Show"} className="text-white/40">{password.showNew ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                </div>
                <button disabled={!password.value.trim() || password.saving} className="px-4 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50 flex items-center gap-2">{password.saving && <RefreshCw size={13} className="animate-spin" />} Save</button>
              </div>
              {password.done && <p className="mt-2 text-sm text-emerald-400 flex items-center gap-1.5"><CheckCircle2 size={14} /> Password changed. Tell the cleaner their new password.</p>}
            </form>
          </Card>
        </div>
      </div>
    </>
  );
}
