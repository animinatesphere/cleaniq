// "Update available" — admin → Settings → App updates sets the newest App Store / Play version.
// If this phone has an older version, we ask them to update (and can't be closed when admin ticks
// "Must update"). The version is the store version this app was built as (app.json "version").
import { useCallback, useEffect, useState } from "react";
import { Modal, View, Text, TouchableOpacity, StyleSheet, Linking, Platform, AppState } from "react-native";
import Constants from "expo-constants";
import { API_URL } from "../context/AuthContext";

const APP = "customer";
const older = (mine, latest) => {
  const a = String(mine || "0").split(".").map(Number);
  const b = String(latest || "0").split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) < (b[i] || 0)) return true;
    if ((a[i] || 0) > (b[i] || 0)) return false;
  }
  return false;
};

export default function UpdatePrompt() {
  const [info, setInfo] = useState(null);
  const [hidden, setHidden] = useState(false);

  const check = useCallback(async () => {
    try {
      const r = await fetch(`${API_URL}/app-updates/latest/${APP}`);
      const d = await r.json();
      const mine = Constants.expoConfig?.version;
      setInfo(d?.latestVersion && mine && older(mine, d.latestVersion) ? d : null);
    } catch { /* no signal: try next time */ }
  }, []);

  useEffect(() => {
    const first = setTimeout(check, 0);
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") check(); });
    return () => { clearTimeout(first); sub.remove(); };
  }, [check]);

  if (!info || (hidden && !info.mustUpdate)) return null;
  const url = Platform.OS === "ios" ? info.iosUrl : info.androidUrl;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => { if (!info.mustUpdate) setHidden(true); }}>
      <View style={s.back}>
        <View style={s.card}>
          <Text style={s.title}>Update available</Text>
          <Text style={s.text}>{info.message}</Text>
          <TouchableOpacity style={s.btn} activeOpacity={0.85} onPress={() => url && Linking.openURL(url)} accessibilityRole="button">
            <Text style={s.btnTxt}>{Platform.OS === "ios" ? "Update on the App Store" : "Update now"}</Text>
          </TouchableOpacity>
          {!info.mustUpdate && (
            <TouchableOpacity style={s.later} onPress={() => setHidden(true)} accessibilityRole="button">
              <Text style={s.laterTxt}>Later</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  back: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: 28 },
  card: { width: "100%", maxWidth: 380, backgroundColor: "#fff", borderRadius: 24, padding: 24 },
  title: { fontSize: 22, fontWeight: "800", color: "#06281D", marginBottom: 8 },
  text: { fontSize: 15, lineHeight: 22, color: "#3E5A50", marginBottom: 20 },
  btn: { backgroundColor: "#0A5C43", borderRadius: 16, paddingVertical: 16, alignItems: "center" },
  btnTxt: { color: "#fff", fontSize: 16, fontWeight: "800" },
  later: { paddingVertical: 14, alignItems: "center", marginTop: 4 },
  laterTxt: { color: "#5B776C", fontSize: 15, fontWeight: "700" },
});
