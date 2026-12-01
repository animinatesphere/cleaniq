import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet, ActivityIndicator } from "react-native";
import { Car, Bike, Bus, X, MapPin } from "lucide-react-native";
import { Screen, ScreenHeader, BigTitle, Loading, usePreferences, G, styles as s } from "./common";
import KeyboardSafeView from "../../components/KeyboardSafeView";
import { tc, themed, ts } from "../../theme/dark";

// "What is your travel area?" — the cleaner chooses jobs in their own borough ("My area") or within a
// number of miles of home, plus any boroughs or postcode districts they add; blocked districts never
// send offers.
const MODES = [
  { id: "car", label: "Car", Icon: Car },
  { id: "bike", label: "Bike", Icon: Bike },
  { id: "transit", label: "Public transport", Icon: Bus },
];
const DISTANCES = [1, 2, 3, 5, 7, 10, 15, 20, 30];
const TABS = [
  { id: "area", label: "Area" },
  { id: "add", label: "Add postcode" },
  { id: "remove", label: "Remove postcode" },
];

export default function TravelAreaScreen({ navigation }) {
  const { data, prefs, error, saving, save } = usePreferences();
  const [tab, setTab] = useState("area");
  const [home, setHome] = useState("");
  const [entry, setEntry] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => { if (prefs) setHome(prefs.travel.homePostcode || ""); }, [prefs]);
  if (!prefs) return <Screen><ScreenHeader title="" navigation={navigation} />{error ? <Text style={[s.error, { padding: 20 }]}>{error}</Text> : <Loading />}</Screen>;

  const t = prefs.travel;
  const homeAreas = data?.homeAreas || [];
  const byMiles = t.matchBy === "miles" || !homeAreas.length;
  const extraAreas = t.addAreas || [];
  const others = (data?.nearbyAreas || []).filter((a) => byMiles || !homeAreas.includes(a));
  const toggleArea = (a) => {
    const on = extraAreas.includes(a);
    update({ addAreas: on ? extraAreas.filter((x) => x !== a) : [...extraAreas, a] }, on ? `No more jobs from ${a}` : `You'll also get jobs in ${a}`);
  };
  const update = async (patch, msg) => {
    setNote("");
    if (await save({ travel: patch })) setNote(msg || "Saved");
  };
  const listKey = tab === "add" ? "addPostcodes" : "removePostcodes";
  const addToList = () => {
    const pc = entry.trim().toUpperCase();
    if (!pc) return;
    setEntry("");
    update({ [listKey]: [...(t[listKey] || []), pc] }, tab === "add" ? `${pc} added to your area` : `You won't get offers from ${pc}`);
  };

  return (
    <Screen>
      <ScreenHeader title="" navigation={navigation} />
      <View style={{ paddingHorizontal: 20 }}>
        <BigTitle>What is your travel area?</BigTitle>
      </View>
      <View style={st.tabs}>
        {TABS.map((x) => (
          <TouchableOpacity key={x.id} style={[st.tab, tab === x.id && st.tabOn]} onPress={() => { setTab(x.id); setNote(""); }}>
            <Text style={[st.tabTxt, tab === x.id && st.tabTxtOn]}>{x.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <KeyboardSafeView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          {!!error && <Text style={s.error}>{error}</Text>}
          {!!note && <Text style={s.saved}>{note}</Text>}
  
          {tab === "area" ? (
            <>
              <Text style={st.h2}>Your means of transport</Text>
              <View style={st.chips}>
                {MODES.map(({ id, label, Icon }) => (
                  <TouchableOpacity key={id} style={[st.chip, t.mode === id && st.chipOn]} onPress={() => update({ mode: id })}>
                    <Icon size={18} color={tc(t.mode === id ? "#fff" : G.text)} />
                    <Text style={[st.chipTxt, t.mode === id && ts({ color: "#fff" })]}>{label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
  
              <Text style={st.h2}>Your home postcode</Text>
              <View style={st.inputRow}>
                <TextInput style={st.input} value={home} onChangeText={setHome} autoCapitalize="characters" placeholder="e.g. BL0 0HL" placeholderTextColor={tc(G.mute)} />
                <TouchableOpacity style={st.smallBtn} disabled={saving} onPress={() => update({ homePostcode: home }, "Home postcode saved")}>
                  {saving ? <ActivityIndicator color={tc("#fff")} size="small" /> : <Text style={st.smallBtnTxt}>Save</Text>}
                </TouchableOpacity>
              </View>
  
              <Text style={st.h2}>Which jobs do you want to see?</Text>
              <View style={st.chips}>
                {homeAreas.length > 0 && (
                  <TouchableOpacity style={[st.chip, !byMiles && st.chipOn]} disabled={saving} onPress={() => update({ matchBy: "area" }, `Showing jobs in ${homeAreas.join(" and ")}`)}>
                    <MapPin size={16} color={tc(!byMiles ? "#fff" : G.text)} />
                    <Text style={[st.chipTxt, !byMiles && ts({ color: "#fff" })]}>My area ({homeAreas.join(" / ")})</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity style={[st.chip, byMiles && st.chipOn]} disabled={saving} onPress={() => update({ matchBy: "miles" }, `Showing jobs within ${t.radiusMiles} miles of home`)}>
                  <Text style={[st.chipTxt, byMiles && ts({ color: "#fff" })]}>By miles</Text>
                </TouchableOpacity>
              </View>

              {byMiles && (
                <>
                  <Text style={st.h2}>How many miles from home?</Text>
                  <View style={st.chips}>
                    {DISTANCES.map((mi) => {
                      const on = Number(t.radiusMiles) === mi;
                      return (
                        <TouchableOpacity key={mi} style={[st.chip, on && st.chipOn]} disabled={saving} onPress={() => update({ matchBy: "miles", radiusMiles: mi }, `Showing jobs within ${mi} mile${mi === 1 ? "" : "s"} of home`)}>
                          <Text style={[st.chipTxt, on && ts({ color: "#fff" })]}>{mi} mi</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              {others.length > 0 && (
                <>
                  <Text style={st.h2}>Also get jobs in</Text>
                  <Text style={st.help}>Tap any other areas you're happy to travel to.</Text>
                  <View style={st.chips}>
                    {others.map((a) => {
                      const on = extraAreas.includes(a);
                      return (
                        <TouchableOpacity key={a} style={[st.chip, on && st.chipOn]} disabled={saving} onPress={() => toggleArea(a)}>
                          <Text style={[st.chipTxt, on && ts({ color: "#fff" })]}>{a}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              <View style={st.area}>
                <Text style={st.areaTxt}>
                  {!t.homePostcode ? "Add your home postcode above to get jobs near you." : `You get jobs ${byMiles ? `within ${t.radiusMiles} miles of ${t.homePostcode}` : `in ${homeAreas.join(" and ")}, where you live`}${extraAreas.length ? `, plus ${extraAreas.join(", ")}` : ""}${(t.addPostcodes || []).length ? `, plus ${t.addPostcodes.join(", ")}` : ""}${(t.removePostcodes || []).length ? `. Never ${t.removePostcodes.join(", ")}` : ""}.`}
                </Text>
              </View>
            </>
          ) : (
            <>
              <Text style={st.help}>
                {tab === "add"
                  ? "Add postcode areas you're happy to travel to even if they're outside your area, e.g. M14."
                  : "Add postcode areas you never want offers from, e.g. WN1."}
              </Text>
              <View style={st.inputRow}>
                <TextInput style={st.input} value={entry} onChangeText={setEntry} autoCapitalize="characters" placeholder="Postcode or area, e.g. M14" placeholderTextColor={tc(G.mute)} onSubmitEditing={addToList} />
                <TouchableOpacity style={st.smallBtn} disabled={saving} onPress={addToList}>
                  <Text style={st.smallBtnTxt}>{tab === "add" ? "Add" : "Block"}</Text>
                </TouchableOpacity>
              </View>
              {(t[listKey] || []).length === 0 ? (
                <Text style={st.empty}>{tab === "add" ? "No extra areas yet." : "No blocked areas."}</Text>
              ) : (
                (t[listKey] || []).map((pc) => (
                  <View key={pc} style={st.pcRow}>
                    <MapPin size={16} color={tc(tab === "add" ? G.green : "#B91C1C")} />
                    <Text style={st.pcTxt}>{pc}</Text>
                    <TouchableOpacity onPress={() => update({ [listKey]: t[listKey].filter((x) => x !== pc) }, `${pc} removed`)}>
                      <X size={18} color={tc(G.sub)} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </>
          )}
        </ScrollView>
      </KeyboardSafeView>
    </Screen>
  );
}

const st = themed(StyleSheet.create({
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: G.line },
  tab: { flex: 1, alignItems: "center", paddingVertical: 12, borderBottomWidth: 3, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: G.green },
  tabTxt: { fontSize: 14, fontWeight: "700", color: G.text, textAlign: "center" },
  tabTxtOn: { color: G.green },
  h2: { fontSize: 19, fontWeight: "900", color: G.text, marginTop: 16, marginBottom: 10 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: G.soft, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  chipOn: { backgroundColor: G.green },
  chipTxt: { fontSize: 15, fontWeight: "700", color: G.text },
  inputRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: { flex: 1, borderWidth: 1.5, borderColor: G.text, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: G.text },
  smallBtn: { backgroundColor: G.green, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 14 },
  smallBtnTxt: { color: "#fff", fontWeight: "900" },
  area: { alignItems: "center", marginTop: 20, marginBottom: 4, backgroundColor: G.soft, borderRadius: 18, paddingVertical: 24, paddingHorizontal: 16 },
  areaTxt: { fontSize: 14, color: G.text, textAlign: "center", marginTop: 10, lineHeight: 20 },
  help: { fontSize: 14, color: G.sub, lineHeight: 20, marginBottom: 12 },
  empty: { fontSize: 14, color: G.mute, marginTop: 16 },
  pcRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: G.line },
  pcTxt: { flex: 1, fontSize: 16, fontWeight: "800", color: G.text },
}));
