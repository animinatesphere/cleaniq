// Jobs: new job offers (with how far the cleaner will travel), their accepted jobs, and finished
// ones. Pay is the biggest thing on each offer.
import React, { useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Alert, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MapPin, Navigation, Clock, CheckCircle2, Briefcase, ChevronRight, Map as MapIcon, List } from "lucide-react-native";
import useWork from "../hooks/useWork";
import OfferLocationBar from "../components/OfferLocationBar";
import JobsMap, { mapsAvailable } from "../components/JobsMap";
import { U, jobStart, timeOf, hoursOf, payOf, money, dayLabel, firstName, addressOf, DONE } from "../theme/ui";
import { tc, themed } from "../theme/dark";

const confirm = (title, msg, ok) => {
  if (Platform.OS === "web") { if (window.confirm(`${title}\n${msg}`)) ok(); return; }
  Alert.alert(title, msg, [{ text: "Cancel", style: "cancel" }, { text: "Accept", onPress: ok }]);
};
const say = (title, msg) => (Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg));
const STATUS = { Assigned: ["Booked", "#2457C5", "#E8F0FF"], Arrived: ["Arrived", "#B7791F", "#FFF4E5"], "In Progress": ["Cleaning", "#6B46C1", "#F1ECFF"], Cleaning: ["Cleaning", "#6B46C1", "#F1ECFF"] };

export default function JobsScreen({ navigation }) {
  const w = useWork();
  const [tab, setTab] = useState("new");
  const [busy, setBusy] = useState(null);
  const [view, setView] = useState("list"); // list | map (new jobs)
  const [picked, setPicked] = useState(null);
  const canMap = mapsAvailable();

  const byStart = (a, b) => (jobStart(a) || 0) - (jobStart(b) || 0);
  const mine = w.myJobs.filter((j) => !DONE.includes(j.status)).sort(byStart);
  const done = w.myJobs.filter((j) => DONE.includes(j.status) && j.status !== "Cancelled").sort((a, b) => byStart(b, a));

  const accept = (o) => confirm("Accept this job?", `${o.service} · ${dayLabel(jobStart(o))} ${timeOf(o)}${payOf(o) != null ? ` · ${money(payOf(o))}` : ""}`, async () => {
    setBusy(o._id);
    try { await w.accept(o); say("Job accepted", "It's in My jobs and on your Today screen."); setTab("mine"); }
    catch (e) { say("Couldn't accept", e.response?.data?.error || "Please try again."); }
    finally { setBusy(null); }
  });

  const offerCard = (o) => (
    <View key={o._id} style={s.card}>
              <TouchableOpacity activeOpacity={0.85} onPress={() => navigation.navigate("OfferDetail", { offerId: o._id, offer: o })}>
                <View style={s.top}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.svc}>{o.service}</Text>
                    <Text style={s.when}>{dayLabel(jobStart(o))} · {timeOf(o)}{o.details?.frequency && o.details.frequency !== "Once" ? ` · ${String(o.details.frequency).toLowerCase()}` : ""}</Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    {payOf(o) != null && <Text style={s.pay}>{money(payOf(o))}</Text>}
                    {hoursOf(o) ? <Text style={s.small}>{hoursOf(o)} hrs</Text> : null}
                  </View>
                </View>
                <View style={s.chips}>
                  <Chip icon={MapPin} text={o.offer?.area || (o.details?.postcode || "").split(" ")[0] || "Area"} />
                  {o.offer?.distanceMiles != null && <Chip icon={Navigation} text={`${o.offer.distanceMiles} mi${o.offer.travelMinutes ? ` · ${o.offer.travelMinutes} min` : ""}`} />}
                  {o.offer?.pay?.monthlyEstimate ? <Chip text={`About ${money(o.offer.pay.monthlyEstimate)} a month`} green /> : null}
                </View>
              </TouchableOpacity>
              <View style={s.btnRow}>
                <TouchableOpacity style={s.accept} onPress={() => accept(o)} disabled={busy === o._id} accessibilityRole="button">
                  {busy === o._id ? <ActivityIndicator color="#fff" /> : <Text style={s.acceptTxt}>Accept job</Text>}
                </TouchableOpacity>
                <TouchableOpacity style={s.details} onPress={() => navigation.navigate("OfferDetail", { offerId: o._id, offer: o })}><Text style={s.detailsTxt}>Details</Text></TouchableOpacity>
              </View>
            </View>
  );

  const ViewSwitch = canMap && w.offers.length > 0 && (
    <View style={s.switch}>
      {[["list", "List", List], ["map", "Map", MapIcon]].map(([k, l, Icon]) => (
        <TouchableOpacity key={k} onPress={() => { setView(k); setPicked(null); }} style={[s.switchBtn, view === k && s.switchOn]} accessibilityRole="tab" accessibilityState={{ selected: view === k }}>
          <Icon size={15} color={tc(view === k ? U.green : U.sub)} />
          <Text style={[s.switchTxt, view === k && { color: tc(U.green) }]}>{l}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
  const onMap = canMap && view === "map";
  const pickedOffer = picked && w.offers.find((o) => o._id === picked);

  const Tabs = (
    <View style={s.tabs}>
      {[["new", `New (${w.offers.length})`], ["mine", `My jobs (${mine.length})`], ["done", "Done"]].map(([k, l]) => (
        <TouchableOpacity key={k} onPress={() => setTab(k)} style={[s.tab, tab === k && s.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
          <Text style={[s.tabTxt, tab === k && s.tabTxtOn]}>{l}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 30 }} refreshControl={<RefreshControl refreshing={w.refreshing} onRefresh={w.refresh} tintColor={tc(U.green)} />}>
        <View style={s.head}><Text style={s.title}>Jobs</Text></View>
        {Tabs}
        {tab === "new" && <OfferLocationBar navigation={navigation} near={w.near} onNear={w.setNear} onChanged={w.reload} />}
        {tab === "new" && !w.loading && ViewSwitch}
        {w.loading ? <ActivityIndicator style={{ marginTop: 40 }} color={tc(U.green)} /> : null}

        {!w.loading && tab === "new" && (w.offers.length === 0
          ? <Empty icon={Briefcase} title="No new jobs right now" sub="Try a bigger distance above, or we'll notify you when one comes in." />
          : onMap ? (
            <>
              <JobsMap offers={w.offers} selectedId={picked} onSelect={(o) => setPicked(o?._id || null)} />
              {pickedOffer ? offerCard(pickedOffer) : <Text style={s.mapHint}>Tap a pin to see the job</Text>}
            </>
          ) : w.offers.map((o) => offerCard(o)))}

        {!w.loading && tab === "mine" && (mine.length === 0
          ? <Empty icon={Clock} title="No jobs booked" sub="Accept a job from New and it shows here." />
          : mine.map((j) => <JobRow key={j._id} j={j} onPress={() => navigation.navigate("AcceptedBookingDetail", { bookingId: j._id })} />))}

        {!w.loading && tab === "done" && (done.length === 0
          ? <Empty icon={CheckCircle2} title="No finished jobs yet" sub="Your finished jobs appear here." />
          : done.slice(0, 50).map((j) => <JobRow key={j._id} j={j} done onPress={() => navigation.navigate("AcceptedBookingDetail", { bookingId: j._id })} />))}
      </ScrollView>
    </SafeAreaView>
  );
}

function Chip({ icon: Icon, text, green }) {
  return (
    <View style={[s.chip, green && s.chipGreen]}>
      {Icon && <Icon size={13} color={tc(green ? U.green : U.sub)} />}
      <Text style={[s.chipTxt, green && { color: tc(U.green) }]}>{text}</Text>
    </View>
  );
}

function JobRow({ j, done, onPress }) {
  const st = j.jobOnTheWayTime && j.status === "Assigned" ? ["On the way", U.green, U.mint] : STATUS[j.status] || [j.status, U.sub, "#EFF2F9"];
  return (
    <TouchableOpacity style={[s.card, s.row]} onPress={onPress}>
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{j.service}</Text>
        <Text style={s.small} numberOfLines={1}>{dayLabel(jobStart(j))} · {timeOf(j)} · {firstName(j)}</Text>
        {!done && <Text style={s.small} numberOfLines={1}>{addressOf(j)}</Text>}
      </View>
      <View style={{ alignItems: "flex-end", gap: 6 }}>
        {payOf(j) != null && <Text style={s.rowPay}>{money(payOf(j))}</Text>}
        {done ? <Text style={[s.badge, { color: tc(U.green), backgroundColor: tc(U.mint, "bg") }]}>Done</Text>
          : <Text style={[s.badge, { color: tc(st[1]), backgroundColor: tc(st[2], "bg") }]}>{st[0]}</Text>}
      </View>
      <ChevronRight size={16} color={tc(U.faint)} />
    </TouchableOpacity>
  );
}

function Empty({ icon: Icon, title, sub }) {
  return (
    <View style={[s.card, s.empty]}>
      <Icon size={26} color={tc(U.faint)} />
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptySub}>{sub}</Text>
    </View>
  );
}

const s = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: U.bg },
  head: { paddingHorizontal: 20, paddingTop: 8 },
  title: { fontSize: 30, fontWeight: "800", color: U.ink, letterSpacing: -0.5 },
  tabs: { flexDirection: "row", marginHorizontal: 20, marginTop: 14, marginBottom: 14, padding: 4, borderRadius: 14, backgroundColor: U.card, borderWidth: 1, borderColor: U.line },
  tab: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 11 },
  tabOn: { backgroundColor: U.green },
  tabTxt: { fontSize: 14, fontWeight: "700", color: U.sub },
  tabTxtOn: { color: "#fff" },
  card: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line, marginHorizontal: 16, marginBottom: 12, padding: 16 },
  top: { flexDirection: "row", gap: 12 },
  svc: { fontSize: 17, fontWeight: "800", color: U.ink },
  when: { fontSize: 14, fontWeight: "500", color: U.sub, marginTop: 3 },
  pay: { fontSize: 23, fontWeight: "800", color: U.green },
  small: { fontSize: 13, fontWeight: "500", color: U.sub, marginTop: 2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  chip: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 999, backgroundColor: "#EFF2F9" },
  chipGreen: { backgroundColor: U.mint },
  chipTxt: { fontSize: 12, fontWeight: "700", color: U.ink },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  accept: { flex: 1, height: 48, borderRadius: 14, backgroundColor: U.green, alignItems: "center", justifyContent: "center" },
  acceptTxt: { color: "#fff", fontSize: 15, fontWeight: "800" },
  details: { height: 48, paddingHorizontal: 18, borderRadius: 14, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  detailsTxt: { fontSize: 15, fontWeight: "700", color: U.ink },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  rowTitle: { fontSize: 16, fontWeight: "700", color: U.ink },
  rowPay: { fontSize: 16, fontWeight: "800", color: U.ink },
  badge: { fontSize: 12, fontWeight: "700", paddingVertical: 3, paddingHorizontal: 8, borderRadius: 999, overflow: "hidden" },
  empty: { alignItems: "center", gap: 6, paddingVertical: 26 },
  switch: { flexDirection: "row", alignSelf: "flex-end", marginHorizontal: 16, marginBottom: 10, padding: 3, borderRadius: 12, backgroundColor: U.card, borderWidth: 1, borderColor: U.line },
  switchBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 7, paddingHorizontal: 14, borderRadius: 9 },
  switchOn: { backgroundColor: U.mint },
  switchTxt: { fontSize: 13, fontWeight: "700", color: U.sub },
  mapHint: { textAlign: "center", fontSize: 14, fontWeight: "600", color: U.sub, marginTop: 4, marginBottom: 12 },
  emptyTitle: { fontSize: 16, fontWeight: "800", color: U.ink },
  emptySub: { fontSize: 14, color: U.sub, textAlign: "center", lineHeight: 20 },
}));
