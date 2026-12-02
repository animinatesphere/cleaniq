// Shows, in one line above the job offers, where the jobs come from ("Salford", "Within 5 miles of
// M6 5AA" or "Near you in Trafford"), with a switch to look near where the cleaner is now.
// The cleaner picks how far they'll go right here (My area, or 3 to 25 miles); it's saved to their
// Travel area and the job list reloads.
import React, { useCallback, useContext, useState } from "react";
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Platform } from "react-native";
import { MapPin, Home as HomeIcon, LocateFixed, ChevronRight } from "lucide-react-native";
import { useFocusEffect } from "@react-navigation/native";
import * as Location from "expo-location";
import * as Updates from "expo-updates";
import axios from "axios";
import { AuthContext, API_URL } from "../context/AuthContext";
import { G } from "../screens/settings/common";
import { tc, themed, ts } from "../theme/dark";

// On iPhone the permission message must mention finding jobs, which it does from version 1.4.3.
const OLD_IOS = ["1.4.0", "1.4.1", "1.4.2"];
const CAN_USE_NEAR = Platform.OS !== "ios" || !OLD_IOS.includes(String(Updates.runtimeVersion || ""));

const Choice = ({ on, icon: Icon, text, onPress, disabled }) => (
  <TouchableOpacity style={[st.choice, on && st.choiceOn]} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: on }}>
    <Icon size={14} color={tc(on ? G.green : G.sub)} strokeWidth={2.2} />
    <Text style={[st.choiceTxt, on && ts({ color: G.green })]}>{text}</Text>
  </TouchableOpacity>
);

const MILES = [3, 5, 10, 15, 25];

export default function OfferLocationBar({ navigation, near, onNear, onChanged }) {
  const { workerInfo } = useContext(AuthContext);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(null);

  // Save the distance (or "My area") and reload the jobs.
  const choose = async (travel) => {
    if (!workerInfo?.id || saving) return;
    setSaving(travel.radiusMiles || "area"); setNote("");
    try {
      const r = await axios.put(`${API_URL}/workers/${workerInfo.id}/preferences`, { travel });
      setData((d) => ({ ...d, ...(r.data?.preferences ? { preferences: r.data.preferences } : { preferences: { ...d?.preferences, travel: { ...d?.preferences?.travel, ...travel } } }) }));
      onChanged?.();
    } catch (e) {
      setNote(e.response?.data?.error || "Couldn't save that. Please try again.");
    } finally { setSaving(null); }
  };

  useFocusEffect(useCallback(() => {
    let live = true;
    if (workerInfo?.id) {
      axios.get(`${API_URL}/workers/${workerInfo.id}/preferences`).then((r) => { if (live) setData(r.data); }).catch(() => {});
    }
    return () => { live = false; };
  }, [workerInfo?.id]));

  const t = data?.preferences?.travel;
  const miles = `Within ${t?.radiusMiles} mile${Number(t?.radiusMiles) === 1 ? "" : "s"}`;
  const byMiles = t?.matchBy === "miles" || !data?.homeAreas?.length;
  const extra = t?.addAreas?.length ? ` + ${t.addAreas.join(", ")}` : "";
  const label = near
    ? `${byMiles && t ? miles : near.area || "Near you"}${byMiles && near.area ? ` of you in ${near.area}` : byMiles ? " of you" : ""}`
    : !t ? "Your area"
    : byMiles ? `${miles} of ${t.homePostcode || "home"}${extra}`
    : `${data.homeAreas.join(" / ")}${extra}`;

  const goNear = async () => {
    setNote(""); setBusy(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") { setNote("Location is off. Turn it on in your phone's settings to see jobs near you."); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const point = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      const where = await axios.get(`${API_URL}/workers/where`, { params: point }).then((r) => r.data).catch(() => null);
      if (!where) { setNote("We couldn't find jobs from where you are. Showing jobs near home."); onNear(null); return; }
      onNear({ ...point, area: where.area || "" });
    } catch {
      setNote("We couldn't get your location. Showing jobs near home.");
      onNear(null);
    } finally { setBusy(false); }
  };

  return (
    <View style={st.wrap}>
      <TouchableOpacity style={st.row} onPress={() => navigation.navigate("TravelArea")} accessibilityLabel={`Jobs from ${label}. Change`}>
        <MapPin size={16} color={tc(G.green)} strokeWidth={2.2} />
        <Text style={st.label} numberOfLines={1}>{label}</Text>
        <Text style={st.change}>Change</Text>
        <ChevronRight size={14} color={tc(G.sub)} />
      </TouchableOpacity>
      {!!data && (
        <View style={st.miles} accessibilityLabel="How far you'll travel">
          {!!data.homeAreas?.length && (
            <TouchableOpacity style={[st.mile, !byMiles && st.mileOn]} onPress={() => choose({ matchBy: "area" })} disabled={!!saving} accessibilityRole="button" accessibilityState={{ selected: !byMiles }}>
              {saving === "area" ? <ActivityIndicator size="small" color={tc(G.green)} /> : <Text style={[st.mileTxt, !byMiles && st.mileTxtOn]}>My area</Text>}
            </TouchableOpacity>
          )}
          {MILES.map((m) => {
            const on = byMiles && Number(t?.radiusMiles) === m;
            return (
              <TouchableOpacity key={m} style={[st.mile, on && st.mileOn]} onPress={() => choose({ matchBy: "miles", radiusMiles: m })} disabled={!!saving} accessibilityRole="button" accessibilityLabel={`Within ${m} miles`} accessibilityState={{ selected: on }}>
                {saving === m ? <ActivityIndicator size="small" color={tc(G.green)} /> : <Text style={[st.mileTxt, on && st.mileTxtOn]}>{m} mi</Text>}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
      {CAN_USE_NEAR && (
        <View style={st.choices}>
          <Choice on={!near} icon={HomeIcon} text="Near home" disabled={busy} onPress={() => { setNote(""); if (near) onNear(null); }} />
          <Choice on={!!near} icon={LocateFixed} text="Near me now" disabled={busy} onPress={goNear} />
          {busy && <ActivityIndicator size="small" color={tc(G.green)} />}
        </View>
      )}
      {!!note && <Text style={st.note}>{note}</Text>}
    </View>
  );
}

const st = themed(StyleSheet.create({
  wrap: { marginHorizontal: 16, marginBottom: 12, backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: G.line, padding: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  label: { flex: 1, fontSize: 15, fontWeight: "800", color: G.text },
  change: { fontSize: 13, fontWeight: "700", color: G.green },
  choices: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
  choice: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 10, borderWidth: 1, borderColor: G.line, paddingHorizontal: 12, paddingVertical: 8 },
  choiceOn: { borderColor: G.green, backgroundColor: "#0F6B4C14" },
  choiceTxt: { fontSize: 13, fontWeight: "700", color: G.sub },
  miles: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  mile: { minWidth: 52, alignItems: "center", borderRadius: 999, borderWidth: 1, borderColor: G.line, paddingHorizontal: 12, paddingVertical: 7 },
  mileOn: { borderColor: G.green, backgroundColor: G.green },
  mileTxt: { fontSize: 13, fontWeight: "700", color: G.sub },
  mileTxtOn: { color: "#fff" },
  note: { fontSize: 13, color: G.sub, marginTop: 8, lineHeight: 18 },
}));
