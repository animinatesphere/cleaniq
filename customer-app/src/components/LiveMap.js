// The "follow your cleaner" map: the cleaner's pin and the customer's home on a map of the area
// (OpenStreetMap pictures), zoomed so both fit, redrawn whenever the cleaner's location updates.
import { useState } from "react";
import { View, Text, Image, StyleSheet } from "react-native";
import { Home } from "lucide-react-native";
import { isDark } from "../theme/dark";
import { U } from "../theme/ui";

const TILE = 256;
const HEADERS = { "User-Agent": "CleaniqServices/1.8 (+https://www.cleaniqservices.com; info@cleaniqservices.com)" };
const px = (lat, lng, z) => {
  const n = 2 ** z * TILE;
  const r = (lat * Math.PI) / 180;
  return { x: ((lng + 180) / 360) * n, y: ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n };
};

export default function LiveMap({ cleaner, home, initial = "C", height = 260 }) {
  const [width, setWidth] = useState(0);
  const pts = [cleaner, home].filter((p) => p && typeof p.lat === "number" && typeof p.lng === "number");
  if (!pts.length) return null;
  // Closest zoom where both pins fit with room around them.
  let z = 17;
  if (width && pts.length === 2) {
    for (; z > 9; z--) {
      const a = px(pts[0].lat, pts[0].lng, z), b = px(pts[1].lat, pts[1].lng, z);
      if (Math.abs(a.x - b.x) < width - 90 && Math.abs(a.y - b.y) < height - 110) break;
    }
  } else z = 15;
  const ps = pts.map((p) => px(p.lat, p.lng, z));
  const cx = ps.reduce((n, p) => n + p.x, 0) / ps.length, cy = ps.reduce((n, p) => n + p.y, 0) / ps.length;
  const left = cx - width / 2, top = cy - height / 2 + 14;
  const tiles = [];
  if (width) {
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
      for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
        tiles.push({ key: `${z}-${tx}-${ty}`, uri: `https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`, x: tx * TILE - left, y: ty * TILE - top });
      }
    }
  }
  const at = (p) => { const q = px(p.lat, p.lng, z); return { x: q.x - left, y: q.y - top }; };
  const c = cleaner?.lat != null ? at(cleaner) : null;
  const h = home?.lat != null ? at(home) : null;
  return (
    <View style={[s.wrap, { height }]} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))} accessibilityLabel="Map showing your cleaner and your home">
      {tiles.map((t) => <Image key={t.key} source={{ uri: t.uri, headers: HEADERS }} style={[{ position: "absolute", left: t.x, top: t.y, width: TILE, height: TILE }, isDark() && { opacity: 0.72 }]} />)}
      {h && <View style={[s.home, { left: h.x - 19, top: h.y - 19 }]}><Home size={18} color={U.green} strokeWidth={2.4} /></View>}
      {c && (
        <View style={[s.cleanerWrap, { left: c.x - 26, top: c.y - 26 }]}>
          <View style={s.halo} />
          <View style={s.cleaner}><Text style={s.cleanerTxt}>{initial}</Text></View>
        </View>
      )}
      <Text style={s.credit}>© OpenStreetMap</Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { width: "100%", overflow: "hidden", backgroundColor: "#E5EBE8" },
  home: { position: "absolute", width: 38, height: 38, borderRadius: 12, backgroundColor: "#fff", borderWidth: 3, borderColor: U.green, alignItems: "center", justifyContent: "center" },
  cleanerWrap: { position: "absolute", width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  halo: { position: "absolute", width: 52, height: 52, borderRadius: 26, backgroundColor: "rgba(15,107,76,0.22)" },
  cleaner: { width: 40, height: 40, borderRadius: 20, backgroundColor: U.green, borderWidth: 3, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  cleanerTxt: { color: "#fff", fontSize: 16, fontWeight: "800" },
  credit: { position: "absolute", right: 8, bottom: 6, fontSize: 9, color: "#555", backgroundColor: "rgba(255,255,255,0.7)", paddingHorizontal: 4, borderRadius: 3, overflow: "hidden" },
});
