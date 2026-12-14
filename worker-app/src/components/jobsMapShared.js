// Shared by the jobs map (phone) and its web version: where each pin goes and what area to show.
// Points are rough (about 1 km) — the server never sends the exact house before a job is accepted.

/** One pin per offer that has a point. Jobs in the same spot are fanned out a little so each can be tapped. */
export function spread(offers) {
  const seen = new Map();
  const out = [];
  for (const o of offers || []) {
    const p = o?.offer?.point;
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    const key = `${p.lat},${p.lng}`;
    const n = seen.get(key) || 0;
    seen.set(key, n + 1);
    const angle = n * 2.4, r = n ? 0.0035 * Math.sqrt(n) : 0;
    out.push({ o, lat: p.lat + r * Math.sin(angle), lng: p.lng + r * Math.cos(angle) * 1.6 });
  }
  return out;
}

/** Where the cleaner starts from (home, or where they are with "Near me"). */
export const startOf = (offers) => (offers || []).find((o) => o?.offer?.from)?.offer.from || null;

/** A map area showing every point, with a little room around them. */
export function regionFor(points) {
  const pts = points.filter(Boolean);
  if (!pts.length) return { latitude: 53.4808, longitude: -2.2426, latitudeDelta: 0.3, longitudeDelta: 0.3 }; // Manchester
  const lats = pts.map((p) => p.lat), lngs = pts.map((p) => p.lng);
  const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.04, (maxLat - minLat) * 1.7),
    longitudeDelta: Math.max(0.04, (maxLng - minLng) * 1.7),
  };
}
