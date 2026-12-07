// A map of the customer's house inside the app (map pictures from OpenStreetMap with a pin), so
// the cleaner can see where it is without leaving the app. Tap it for turn-by-turn directions in
// their maps app. The moving, zoomable map comes with the next store build.
import React, { useState } from "react";
import { View, Text, Image, StyleSheet, TouchableOpacity, Linking, Platform } from "react-native";
import { MapPin, Navigation } from "lucide-react-native";
import { tc, themed, isDark } from "../theme/dark";
import { U } from "../theme/ui";

const TILE = 256;
const ZOOM = 16;
// OpenStreetMap asks apps to say who they are.
const HEADERS = { "User-Agent": "CleaniqServicesPro/1.4 (+https://www.cleaniqservices.com; info@cleaniqservices.com)" };

const toTile = (lat, lng, z) => {
  const n = 2 ** z;
  const x = ((lng + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { x, y };
};

export function directionsUrl(point, address) {
  if (point?.lat) {
    return Platform.OS === "ios" ? `http://maps.apple.com/?daddr=${point.lat},${point.lng}` : `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || "")}`;
}

export default function HouseMap({ point, address, height = 190, label = true }) {
  const [width, setWidth] = useState(0);
  if (!point?.lat || !point?.lng) return null;
  const c = toTile(point.lat, point.lng, ZOOM);
  const left = c.x * TILE - width / 2, top = c.y * TILE - height / 2;
  const tiles = [];
  if (width) {
    for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
      for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + height) / TILE); ty++) {
        tiles.push({ key: `${tx}-${ty}`, uri: `https://tile.openstreetmap.org/${ZOOM}/${tx}/${ty}.png`, x: tx * TILE - left, y: ty * TILE - top });
      }
    }
  }
  return (
    <TouchableOpacity activeOpacity={0.9} onPress={() => Linking.openURL(directionsUrl(point, address))} accessibilityRole="button" accessibilityLabel={`Map of ${address || "the house"}. Opens directions.`}
      style={[s.wrap, { height }]} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
      {tiles.map((t) => (
        <Image key={t.key} source={{ uri: t.uri, headers: HEADERS }} style={[{ position: "absolute", left: t.x, top: t.y, width: TILE, height: TILE }, isDark() && { opacity: 0.72 }]} />
      ))}
      {/* The house: a pin at the middle */}
      <View pointerEvents="none" style={[s.pinWrap, { left: width / 2 - 20, top: height / 2 - 44 }]}>
        <View style={s.pin}><MapPin size={20} color="#fff" /></View>
        <View style={s.pinTail} />
      </View>
      {label && <View style={s.go}><Navigation size={14} color={tc(U.green)} /><Text style={s.goTxt}>Directions</Text></View>}
      <Text style={s.credit}>© OpenStreetMap</Text>
    </TouchableOpacity>
  );
}

const s = themed(StyleSheet.create({
  wrap: { borderRadius: 18, overflow: "hidden", backgroundColor: "#E5EBE8", borderWidth: 1, borderColor: U.line },
  pinWrap: { position: "absolute", width: 40, alignItems: "center" },
  pin: { width: 40, height: 40, borderRadius: 20, backgroundColor: U.green, borderWidth: 3, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  pinTail: { width: 4, height: 8, backgroundColor: U.green, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  go: { position: "absolute", right: 10, bottom: 10, flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 7, paddingHorizontal: 11, borderRadius: 999, backgroundColor: U.card },
  goTxt: { fontSize: 13, fontWeight: "800", color: U.green },
  credit: { position: "absolute", left: 8, bottom: 6, fontSize: 9, color: "#555", backgroundColor: "rgba(255,255,255,0.7)", paddingHorizontal: 4, borderRadius: 3, overflow: "hidden" },
}));
