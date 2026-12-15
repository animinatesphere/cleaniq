// Admin → Messages → App updates: tell people using the worker app and/or the customer app to
// update from the App Store, and set the newest version so the apps ask by themselves.
import { useCallback, useEffect, useState } from "react";
import { Megaphone, RefreshCw, Send, Smartphone } from "lucide-react";
import PageHeader from "./PageHeader";
import CleanerAppStatus from "./CleanerAppStatus";

const API = import.meta.env.VITE_API_URL;
const APP_LABEL = { worker: "Worker app (Cleaniq Service Pro)", customer: "Customer app (Cleaniq Services)", both: "Both apps" };
const PLATFORM_LABEL = { ios: "iPhones only (App Store)", android: "Android only", all: "All phones" };
const box = "rounded-2xl bg-[#0B2D22] border border-white/10 p-5";
const input = "w-full px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-white/25 focus:outline-none focus:border-emerald-500/50";
const label = "block text-[11px] font-bold text-white/40 uppercase tracking-wide mb-1.5";
const when = (d) => new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const defaultMessage = (app) =>
  app === "customer" ? "A new version of the Cleaniq Services app is ready. Please update it from the App Store to keep booking smoothly."
  : app === "both" ? "A new version of the Cleaniq app is ready. Please update it from the App Store."
  : "A new version of Cleaniq Service Pro is ready. Please update it from the App Store to keep getting jobs and pay.";

export default function AppUpdates() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ app: "worker", platform: "ios", title: "Please update the app", message: defaultMessage("worker") });
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState("");
  const [versions, setVersions] = useState({});
  const [saving, setSaving] = useState("");

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}/app-updates/admin`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't load");
      setData(d);
      setVersions(Object.fromEntries(Object.entries(d.apps).map(([k, a]) => [k, { latestVersion: a.latestVersion || "", mustUpdate: !!a.mustUpdate, message: a.message || "" }])));
      setError("");
    } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);

  const phones = (() => {
    if (!data) return 0;
    const apps = form.app === "both" ? ["worker", "customer"] : [form.app];
    return apps.reduce((n, a) => {
      const d = data.apps[a]?.devices || {};
      return n + (form.platform === "all" ? (d.ios || 0) + (d.android || 0) + (d.unknown || 0) : d[form.platform] || 0);
    }, 0);
  })();

  const send = async () => {
    if (!form.message.trim()) return;
    if (!window.confirm(`Send "${form.title}" to ${phones} phone${phones === 1 ? "" : "s"} (${APP_LABEL[form.app]}, ${PLATFORM_LABEL[form.platform].toLowerCase()})?`)) return;
    setSending(true); setResult("");
    try {
      const r = await fetch(`${API}/app-updates/admin/notify`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't send");
      setResult(`✅ ${d.message}`);
      load();
    } catch (e) { setResult(`❌ ${e.message}`); }
    setSending(false);
  };

  const saveVersion = async (app) => {
    setSaving(app);
    try {
      const r = await fetch(`${API}/app-updates/admin/${app}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(versions[app]) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Couldn't save");
      load();
    } catch (e) { alert(e.message); }
    setSaving("");
  };

  return (
    <div className="space-y-5 pb-20">
      <PageHeader title="App updates" sub="Tell people to update the worker app or the customer app from the App Store.">
        <button onClick={load} className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/70 hover:bg-white/10"><RefreshCw size={15} /> Refresh</button>
      </PageHeader>
      {error && <p className="px-4 py-3 rounded-xl bg-rose-500/15 border border-rose-500/25 text-rose-300 text-sm font-semibold">{error}</p>}

      <div className={box}>
        <h2 className="flex items-center gap-2 text-white font-bold text-lg mb-1"><Megaphone size={18} /> Send an update message</h2>
        <p className="text-sm text-white/50 mb-5">A notification goes to every phone with the app and notifications switched on, even on old versions. Tapping it opens the App Store (Android phones get the download link).</p>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <span className={label}>App</span>
            <select className={input} value={form.app} onChange={(e) => setForm((f) => ({ ...f, app: e.target.value, message: defaultMessage(e.target.value) }))}>
              {Object.entries(APP_LABEL).map(([k, v]) => <option key={k} value={k} className="bg-[#0B2D22]">{v}</option>)}
            </select>
          </div>
          <div>
            <span className={label}>Phones</span>
            <select className={input} value={form.platform} onChange={(e) => setForm((f) => ({ ...f, platform: e.target.value }))}>
              {Object.entries(PLATFORM_LABEL).map(([k, v]) => <option key={k} value={k} className="bg-[#0B2D22]">{v}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <span className={label}>Title</span>
            <input className={input} maxLength={80} value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
          </div>
          <div className="sm:col-span-2">
            <span className={label}>Message</span>
            <textarea className={`${input} resize-none`} rows={3} maxLength={300} value={form.message} onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))} />
          </div>
        </div>
        <div className="flex items-center gap-4 flex-wrap mt-4">
          <button onClick={send} disabled={sending || !data || !phones || !form.message.trim()} className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-white text-sm font-bold disabled:opacity-50">
            {sending ? <RefreshCw size={15} className="animate-spin" /> : <Send size={15} />} {sending ? "Sending…" : `Send to ${phones} phone${phones === 1 ? "" : "s"}`}
          </button>
          {result && <span className="text-sm font-semibold text-white/80">{result}</span>}
        </div>
      </div>

      <CleanerAppStatus />

      <div className="grid lg:grid-cols-2 gap-5">
        {data && Object.entries(data.apps).map(([app, a]) => (
          <div key={app} className={box}>
            <h2 className="flex items-center gap-2 text-white font-bold mb-1"><Smartphone size={17} /> {a.name}</h2>
            <p className="text-xs text-white/40 mb-4">{a.devices.ios} iPhone{a.devices.ios === 1 ? "" : "s"} · {a.devices.android} Android · {a.devices.unknown} unknown type, with notifications on</p>
            <p className="text-sm text-white/60 mb-4">When a new version is live on the App Store, type its number here. Anyone on an older version sees an "Update available" box when they open the app. This works from the next version that includes the box.</p>
            <div className="space-y-3">
              <div>
                <span className={label}>Newest version on the App Store</span>
                <input className={input} placeholder="e.g. 1.5.0" value={versions[app]?.latestVersion || ""} onChange={(e) => setVersions((v) => ({ ...v, [app]: { ...v[app], latestVersion: e.target.value } }))} />
              </div>
              <div>
                <span className={label}>Message in the box</span>
                <input className={input} maxLength={300} placeholder="A new version is ready. Please update to keep everything working." value={versions[app]?.message || ""} onChange={(e) => setVersions((v) => ({ ...v, [app]: { ...v[app], message: e.target.value } }))} />
              </div>
              <label className="flex items-center gap-2 text-sm text-white/80 cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-emerald-600" checked={!!versions[app]?.mustUpdate} onChange={(e) => setVersions((v) => ({ ...v, [app]: { ...v[app], mustUpdate: e.target.checked } }))} />
                Must update (they can't close the box until they update)
              </label>
              <button onClick={() => saveVersion(app)} disabled={saving === app} className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-bold disabled:opacity-50">{saving === app ? "Saving…" : "Save"}</button>
            </div>
          </div>
        ))}
      </div>

      {data?.history?.length > 0 && (
        <div className={box}>
          <h2 className="text-white font-bold mb-3">Sent before</h2>
          <ul className="divide-y divide-white/10">
            {data.history.map((h, i) => (
              <li key={i} className="py-3 text-sm">
                <p className="text-white font-semibold">{h.title} <span className="text-white/40 font-normal">· {when(h.at)} · {APP_LABEL[h.app] || h.app} · {PLATFORM_LABEL[h.platform] || h.platform}</span></p>
                <p className="text-white/60 mt-0.5">{h.message}</p>
                <p className="text-xs text-white/40 mt-0.5">Reached {h.sent} phone{h.sent === 1 ? "" : "s"}{h.failed ? `, ${h.failed} couldn't be reached` : ""}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
