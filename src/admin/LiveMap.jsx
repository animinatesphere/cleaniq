// Team → Live map: every cleaner who is sharing their location (from "On my way" until the job is
// done), on one map, with the job they're going to. Map tiles from OpenStreetMap (no key needed).
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, Navigation, Phone, RefreshCw } from "lucide-react";
import PageHeader from "./PageHeader";

const API = import.meta.env.VITE_API_URL;
const MANCHESTER = [53.4808, -2.2426];
const STALE_MIN = 5;
const ago = (d) => {
  if (!d) return "";
  const s = Math.max(0, Math.round((Date.now() - new Date(d)) / 1000));
  return s < 60 ? `${s} sec ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : `${Math.round(s / 3600)} h ago`;
};
const stale = (d) => !d || Date.now() - new Date(d) > STALE_MIN * 60000;
const stepOf = (job) => (!job ? "Sharing location" : job.status === "Assigned" ? (job.onTheWay ? "On the way" : "Assigned") : job.status);
const initials = (name) => String(name || "?").split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase();
// How sure the phone is of the position, and how far it is from the house.
const metres = (a, b) => {
  const R = 6371000, r = (d) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const dist = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1609).toFixed(1)} miles`);
const rough = (w) => w.precise === false || (w.accuracy != null && w.accuracy > 100);
const accuracyNote = (w) => w.precise === false
  ? "Precise Location is off on their phone, so this is only a rough position"
  : w.accuracy != null && w.accuracy > 100 ? `Phone says it's only accurate to about ${dist(w.accuracy)}` : "";
const fromHouse = (w) => (w.job?.point?.lat ? metres(w, w.job.point) : null);
const pin = (html, cls) => L.divIcon({ className: "", html: `<div class="${cls}">${html}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] });

export default function LiveMap() {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const fitted = useRef(false);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");
  const [, setTick] = useState(0);

  useEffect(() => {
    map.current = L.map(box.current, { zoomControl: true }).setView(MANCHESTER, 11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const r = await fetch(`${API}/workers/active-locations`);
        if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "You need to be logged in as an admin." : "Couldn't load locations.");
        const data = await r.json();
        if (live) { setRows((Array.isArray(data) ? data : []).filter((w) => typeof w.lat === "number" && typeof w.lng === "number")); setError(""); }
      } catch (e) { if (live) setError(e.message); }
    };
    load();
    const a = setInterval(load, 10000);
    const b = setInterval(() => setTick((t) => t + 1), 15000);
    return () => { live = false; clearInterval(a); clearInterval(b); };
  }, []);

  useEffect(() => {
    if (!layer.current) return;
    layer.current.clearLayers();
    const bounds = [];
    for (const w of rows) {
      if (w.accuracy > 25) {
        layer.current.addLayer(L.circle([w.lat, w.lng], { radius: Math.min(w.accuracy, 5000), color: rough(w) ? "#f59e0b" : "#0F6B4C", weight: 1, fillOpacity: 0.08 }));
      }
      const note = accuracyNote(w);
      const m = L.marker([w.lat, w.lng], { icon: pin(initials(w.name), `lm-cleaner${stale(w.lastUpdated) ? " lm-stale" : ""}`), title: w.name, zIndexOffset: 1000 })
        .bindPopup(`<b>${w.name}</b><br>${stepOf(w.job)}${w.job ? ` · ${w.job.customer}` : ""}<br><small>Updated ${ago(w.lastUpdated)}${w.accuracy != null ? ` · accurate to about ${dist(w.accuracy)}` : ""}</small>${note ? `<br><small style="color:#b45309">${note}</small>` : ""}`);
      layer.current.addLayer(m);
      bounds.push([w.lat, w.lng]);
      if (w.job?.point?.lat) {
        layer.current.addLayer(L.marker([w.job.point.lat, w.job.point.lng], { icon: pin("⌂", "lm-home"), title: w.job.address }).bindPopup(`<b>${w.job.customer}</b><br>${w.job.address}`));
        layer.current.addLayer(L.polyline([[w.lat, w.lng], [w.job.point.lat, w.job.point.lng]], { color: "#0F6B4C", weight: 3, dashArray: "6 8", opacity: 0.7 }));
        bounds.push([w.job.point.lat, w.job.point.lng]);
      }
    }
    if (bounds.length && !fitted.current) { map.current.fitBounds(bounds, { padding: [50, 50], maxZoom: 14 }); fitted.current = true; }
  }, [rows]);

  const focus = (w) => { map.current?.setView([w.lat, w.lng], 15); };

  return (
    <div className="space-y-5">
      <PageHeader title="Live map" sub="Cleaners appear here from when they tap “On my way” until the job is done. Their app must be open." />
      {error && <p className="text-sm text-rose-400">{error}</p>}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-start">
        <div className="rounded-2xl overflow-hidden border border-white/10 relative z-0">
          <div ref={box} className="h-[calc(100vh-15rem)] min-h-[420px]" role="region" aria-label="Map of cleaners" />
        </div>
        <section aria-label="Cleaners on the map" className="rounded-2xl bg-[#0B2D22] border border-white/10 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
            <h3 className="text-sm font-bold text-white">{rows.length} cleaner{rows.length === 1 ? "" : "s"} sharing</h3>
            <span className="flex items-center gap-1.5 text-xs text-white/40"><RefreshCw size={12} /> every 10 sec</span>
          </div>
          {rows.length === 0 ? (
            <p className="p-5 text-sm text-white/60">Nobody is sharing right now. When a cleaner taps “On my way” in the app, they appear here.</p>
          ) : (
            <ul className="divide-y divide-white/10 max-h-[calc(100vh-19rem)] overflow-y-auto">
              {rows.map((w) => (
                <li key={w.id} className="px-5 py-4">
                  <button onClick={() => focus(w)} className="w-full text-left flex items-start gap-3">
                    <span className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${stale(w.lastUpdated) ? "bg-white/10 text-white/60" : "bg-emerald-500 text-white"}`}>{initials(w.name)}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-bold text-white truncate">{w.name}</span>
                      <span className={`block text-xs font-bold ${w.job?.onTheWay ? "text-emerald-400" : "text-white/60"}`}>{stepOf(w.job)}</span>
                      <span className={`block text-xs ${stale(w.lastUpdated) ? "text-amber-400" : "text-white/40"}`}>Updated {ago(w.lastUpdated)}{stale(w.lastUpdated) ? " (app may be closed)" : ""}</span>
                      {fromHouse(w) != null && <span className="block text-xs text-white/40">Phone shows them {dist(fromHouse(w))} from the house{w.accuracy != null ? ` (accurate to about ${dist(w.accuracy)})` : ""}</span>}
                      {accuracyNote(w) && <span className="block text-xs text-amber-400">{accuracyNote(w)}. Ask them to turn on Precise Location for the app.</span>}
                    </span>
                  </button>
                  {w.job && (
                    <div className="mt-2 ml-12 text-xs text-white/60 space-y-1">
                      <p className="flex items-start gap-1.5"><MapPin size={12} className="mt-0.5 shrink-0" /> {w.job.customer}{w.job.address ? `, ${w.job.address}` : ""}</p>
                      <div className="flex flex-wrap gap-3 pt-1">
                        <Link to={`/admin/bookings?id=${w.job._id}`} className="flex items-center gap-1 font-bold text-emerald-400 hover:underline"><Navigation size={12} /> {w.job.bookingId}</Link>
                        {w.phone && <a href={`tel:${w.phone.replace(/[^\d+]/g, "")}`} className="flex items-center gap-1 font-bold text-emerald-400 hover:underline"><Phone size={12} /> Call</a>}
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
