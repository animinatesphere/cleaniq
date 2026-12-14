// Web version of the jobs map (the app in a browser): OpenStreetMap tiles with the same pins.
// Same rules as the phone map: pins show roughly where (about 1 km), never the exact house.
import { useMemo, useState } from "react";
import { View, Text, Image, StyleSheet, Pressable } from "react-native";
import { U, money, payOf } from "../theme/ui";
import { themed } from "../theme/dark";
import { spread, startOf } from "./jobsMapShared";

export const mapsAvailable = () => true;

const TILE = 256;
const worldX = (lng, z) => ((lng + 180) / 360) * TILE * 2 ** z;
const worldY = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z;
};

export default function JobsMap({ offers, selectedId, onSelect, height = 380 }) {
  const [width, setWidth] = useState(0);
  const pins = useMemo(() => spread(offers), [offers]);
  const from = useMemo(() => startOf(offers), [offers]);
  const view = useMemo(() => {
    if (!width) return null;
    const pts = [...pins, from].filter(Boolean);
    const all = pts.length ? pts : [{ lat: 53.4808, lng: -2.2426 }];
    let z = 15;
    for (; z > 5; z--) {
      const xs = all.map((p) => worldX(p.lng, z)), ys = all.map((p) => worldY(p.lat, z));
      if (Math.max(...xs) - Math.min(...xs) < width - 90 && Math.max(...ys) - Math.min(...ys) < height - 110) break;
    }
    const xs = all.map((p) => worldX(p.lng, z)), ys = all.map((p) => worldY(p.lat, z));
    const left = (Math.max(...xs) + Math.min(...xs)) / 2 - width / 2;
    const top = (Math.max(...ys) + Math.min(...ys)) / 2 - height / 2 + 14;
    const tiles = [];
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
      for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
        tiles.push({ key: `${z}/${tx}/${ty}`, x: tx * TILE - left, y: ty * TILE - top });
      }
    }
    const at = (p) => ({ x: worldX(p.lng, z) - left, y: worldY(p.lat, z) - top });
    return { tiles, at };
  }, [width, height, pins, from]);

  return (
    <View style={[s.wrap, { height }]} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {view && (
        <Pressable style={StyleSheet.absoluteFill} onPress={() => onSelect?.(null)} accessibilityLabel="Map">
          {view.tiles.map((t) => (
            <Image key={t.key} source={{ uri: `https://tile.openstreetmap.org/${t.key}.png` }} style={{ position: "absolute", left: t.x, top: t.y, width: TILE, height: TILE }} />
          ))}
          {from && (() => { const p = view.at(from); return (
            <View style={[s.home, { left: p.x - 11, top: p.y - 11 }]}><View style={s.homeDot} /></View>
          ); })()}
          {pins.map(({ o, lat, lng }) => {
            const p = view.at({ lat, lng });
            const on = o._id === selectedId;
            const pay = payOf(o);
            return (
              <Pressable key={o._id} onPress={() => onSelect?.(o)} style={[s.pinWrap, { left: p.x - 40, top: p.y - 37, zIndex: on ? 2 : 1 }]} accessibilityRole="button" accessibilityLabel={`${o.service}${pay != null ? `, ${money(pay)}` : ""}`}>
                <View style={[s.pin, on && s.pinOn]}><Text style={[s.pinTxt, on && s.pinTxtOn]}>{pay != null ? money(pay) : "Job"}</Text></View>
                <View style={s.tail} />
              </Pressable>
            );
          })}
        </Pressable>
      )}
      <View style={s.note} pointerEvents="none"><Text style={s.noteTxt}>Pins show the area, not the exact address</Text></View>
      <Text style={s.credit}>© OpenStreetMap contributors</Text>
    </View>
  );
}

const s = themed(StyleSheet.create({
  wrap: { marginHorizontal: 16, marginBottom: 12, borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: U.line, backgroundColor: U.mint },
  home: { position: "absolute", width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(102,204,255,0.35)", alignItems: "center", justifyContent: "center" },
  homeDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: U.green, borderWidth: 2, borderColor: "#FFFFFF" },
  pinWrap: { position: "absolute", width: 80, alignItems: "center" },
  pin: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: "#FFFFFF", borderWidth: 1.5, borderColor: U.green, shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  pinOn: { backgroundColor: U.green },
  pinTxt: { fontSize: 13, fontWeight: "800", color: U.green },
  pinTxtOn: { color: "#FFFFFF" },
  tail: { width: 0, height: 0, borderLeftWidth: 6, borderRightWidth: 6, borderTopWidth: 7, borderLeftColor: "transparent", borderRightColor: "transparent", borderTopColor: U.green },
  note: { position: "absolute", left: 10, top: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.92)" },
  noteTxt: { fontSize: 11, fontWeight: "700", color: U.sub },
  credit: { position: "absolute", right: 6, bottom: 4, fontSize: 9, color: "#475569", backgroundColor: "rgba(255,255,255,0.8)", paddingHorizontal: 4 },
}));
