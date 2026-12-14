// Map of new job offers: one pin per job showing its pay, at roughly where it is (about 1 km,
// never the exact house before it's accepted), and a dot where the cleaner starts from.
// Apple Maps on iPhone (no key needed). Google Maps on Android, only once a key is set up
// (GOOGLE_MAPS_ANDROID_KEY when building, see app.config.js) — without one the map is hidden.
import { useMemo } from "react";
import { View, Text, StyleSheet, Platform } from "react-native";
import Constants from "expo-constants";
import { U, money, payOf } from "../theme/ui";
import { themed } from "../theme/dark";
import { spread, startOf, regionFor } from "./jobsMapShared";

// The map needs a new app build (the map is built into the app). Older builds keep the list only.
const MAP_FROM = [1, 5, 0];
function atLeast(version, min) {
  const v = String(version || "0").split(".").map((n) => Number(n) || 0);
  for (let i = 0; i < 3; i++) if ((v[i] || 0) !== min[i]) return (v[i] || 0) > min[i];
  return true;
}

let lib;
function maps() {
  if (lib === undefined) {
    try { lib = require("react-native-maps"); } catch { lib = null; } // eslint-disable-line no-undef
  }
  return lib;
}

/** Can this phone show the map? */
export function mapsAvailable() {
  const cfg = Constants.expoConfig || {};
  if (!atLeast(cfg.version, MAP_FROM)) return false;
  if (Platform.OS === "android" && !cfg.android?.config?.googleMaps?.apiKey) return false;
  return !!maps();
}

export default function JobsMap({ offers, selectedId, onSelect, height = 380 }) {
  const pins = useMemo(() => spread(offers), [offers]);
  const from = useMemo(() => startOf(offers), [offers]);
  const region = useMemo(() => regionFor([...pins, from]), [pins, from]);
  const M = maps();
  if (!M) return null;
  const MapView = M.default, Marker = M.Marker;
  return (
    <View style={[s.wrap, { height }]}>
      <MapView
        style={StyleSheet.absoluteFill}
        initialRegion={region}
        toolbarEnabled={false}
        showsPointsOfInterest={false}
        rotateEnabled={false}
        pitchEnabled={false}
        onPress={() => onSelect?.(null)}
      >
        {from && (
          <Marker coordinate={{ latitude: from.lat, longitude: from.lng }} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false} accessibilityLabel="You start from here">
            <View style={s.home}><View style={s.homeDot} /></View>
          </Marker>
        )}
        {pins.map(({ o, lat, lng }) => {
          const on = o._id === selectedId;
          const pay = payOf(o);
          return (
            <Marker
              key={`${o._id}-${on ? 1 : 0}`}
              coordinate={{ latitude: lat, longitude: lng }}
              anchor={{ x: 0.5, y: 1 }}
              tracksViewChanges={false}
              onPress={(e) => { e?.stopPropagation?.(); onSelect?.(o); }}
              accessibilityLabel={`${o.service}${pay != null ? `, ${money(pay)}` : ""}`}
              zIndex={on ? 2 : 1}
            >
              <View style={s.pinWrap}>
                <View style={[s.pin, on && s.pinOn]}>
                  <Text style={[s.pinTxt, on && s.pinTxtOn]}>{pay != null ? money(pay) : "Job"}</Text>
                </View>
                <View style={[s.tail, on && s.tailOn]} />
              </View>
            </Marker>
          );
        })}
      </MapView>
      <View style={s.note} pointerEvents="none">
        <Text style={s.noteTxt}>Pins show the area, not the exact address</Text>
      </View>
      {!pins.length && (
        <View style={s.empty} pointerEvents="none"><Text style={s.emptyTxt}>No jobs to show on the map</Text></View>
      )}
    </View>
  );
}

const s = themed(StyleSheet.create({
  wrap: { marginHorizontal: 16, marginBottom: 12, borderRadius: 20, overflow: "hidden", borderWidth: 1, borderColor: U.line, backgroundColor: U.mint },
  home: { width: 22, height: 22, borderRadius: 11, backgroundColor: "rgba(102,204,255,0.35)", alignItems: "center", justifyContent: "center" },
  homeDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: U.green, borderWidth: 2, borderColor: "#FFFFFF" },
  pinWrap: { alignItems: "center" },
  pin: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, backgroundColor: "#FFFFFF", borderWidth: 1.5, borderColor: U.green },
  pinOn: { backgroundColor: U.green },
  pinTxt: { fontSize: 13, fontWeight: "800", color: U.green },
  pinTxtOn: { color: "#FFFFFF" },
  tail: { width: 0, height: 0, borderLeftWidth: 6, borderRightWidth: 6, borderTopWidth: 7, borderLeftColor: "transparent", borderRightColor: "transparent", borderTopColor: U.green },
  tailOn: { borderTopColor: U.green },
  note: { position: "absolute", left: 10, top: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.92)" },
  noteTxt: { fontSize: 11, fontWeight: "700", color: U.sub },
  empty: { position: "absolute", left: 0, right: 0, bottom: 16, alignItems: "center" },
  emptyTxt: { fontSize: 13, fontWeight: "700", color: U.sub, backgroundColor: "#FFFFFF", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, overflow: "hidden" },
}));

