// Home: who's coming and when (with live arrival time when the cleaner is on the way), a photo
// banner to book, and every service with its photo and price. Fits phones and tablets.
import { useState, useContext, useCallback } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Image, ImageBackground } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { Bell, ChevronRight, Clock, FileText, Radio } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { prefetchBookingData, fetchWithTimeout } from "../utils/bookingData";
import { AuthContext, API_URL } from "../context/AuthContext";
import { tc, themed } from "../theme/dark";
import { U, PHOTOS, photoFor, useLayout } from "../theme/ui";
import { nextSlotToday } from "../utils/slots";

const ACTIVE = ["Assigned", "Arrived", "In Progress", "Cleaning"];
const isFlat = (name = "") => /carpet|rug|oven|cooker/i.test(name);
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const startOf = (b) => {
  const d = b?.schedule?.date ? new Date(b.schedule.date) : null;
  if (!d) return null;
  const day = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const t = String(b.schedule?.preferredTime || b.schedule?.timeSlot || "").match(/^(\d{1,2}):(\d{2})/);
  if (t) day.setHours(Number(t[1]), Number(t[2]));
  return day;
};
const whenText = (b) => {
  const s = startOf(b); if (!s) return "";
  const today = new Date(), tm = new Date(); tm.setDate(today.getDate() + 1);
  const day = s.toDateString() === today.toDateString() ? "today" : s.toDateString() === tm.toDateString() ? "tomorrow" : s.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const t = String(b.schedule?.preferredTime || "").match(/^\d{1,2}:\d{2}/);
  return `${day}${t ? ` ${t[0]}` : ""}`;
};

export default function HomeScreen({ navigation }) {
  const { customerInfo, userToken } = useContext(AuthContext);
  const L = useLayout();
  const [services, setServices] = useState([]);
  const [next, setNext] = useState(null); // { booking, loc }
  const [slot, setSlot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    prefetchBookingData(); // the Book screen's services and prices, ready before it opens
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const [svc, avail, mine] = await Promise.all([
        fetchWithTimeout(`${API_URL}/services?region=UK`, { headers }).then((r) => r.json()).catch(() => []),
        fetchWithTimeout(`${API_URL}/bookings/availability/${todayISO()}/all`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        token ? fetchWithTimeout(`${API_URL}/customer-bookings`, { headers }).then((r) => (r.ok ? r.json() : [])).catch(() => []) : Promise.resolve([]),
      ]);
      setServices((Array.isArray(svc) ? svc : []).filter((s) => s.category === "Base").sort((a, b) => (a.rate || 0) - (b.rate || 0)));
      setSlot(avail ? nextSlotToday(avail.bookedSlots || []) : null);
      // The booking to show at the top: one under way, else the next one with a cleaner.
      const list = (Array.isArray(mine) ? mine : []).filter((b) => !["Completed", "Completed - Unpaid", "Cancelled"].includes(b.status));
      const live = list.find((b) => ["Arrived", "In Progress", "Cleaning"].includes(b.status) || (b.status === "Assigned" && b.jobOnTheWayTime));
      const soon = list.filter((b) => startOf(b) && startOf(b) > new Date(Date.now() - 6 * 3600e3)).sort((a, b) => startOf(a) - startOf(b))[0];
      const pick = live || soon || null;
      let loc = null;
      if (pick && ACTIVE.includes(pick.status) && pick.assignedWorker) {
        loc = await fetchWithTimeout(`${API_URL}/workers/jobs/${pick._id}/worker-location`, { headers }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      }
      setNext(pick ? { booking: pick, loc } : null);
    } finally { setLoading(false); setRefreshing(false); }
  };
  useFocusEffect(useCallback(() => { load(); }, [userToken])); // eslint-disable-line react-hooks/exhaustive-deps

  const name = customerInfo?.firstName;
  const b = next?.booking;
  const cleaner = (b?.assignedWorkerName || "").split(" ")[0];
  const onWay = b && b.status === "Assigned" && b.jobOnTheWayTime;
  const headline = !b ? "" : b.status === "Arrived" ? `${cleaner || "Your cleaner"} has arrived`
    : ["In Progress", "Cleaning"].includes(b.status) ? `${cleaner || "Your cleaner"} is cleaning now`
    : onWay ? `${cleaner || "Your cleaner"} is on the way`
    : cleaner ? `${cleaner} is your cleaner` : "We're finding your cleaner";
  const gap = 10;
  // Exact tile width so the columns always fit, on any screen.
  const tileW = Math.floor((Math.min(L.width, 720) - L.gutter * 2 - gap * (L.cols - 1)) / L.cols);

  return (
    <SafeAreaView style={S.root} edges={["top"]}>
      <ScrollView contentContainerStyle={[L.frame, { paddingBottom: 120 }]} showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={tc(U.green)} />}>
        <View style={[S.head, { paddingHorizontal: L.gutter }]}>
          <View style={{ flex: 1 }}>
            <Text style={S.hello}>{greeting()}</Text>
            <Text style={S.name} numberOfLines={1}>{name ? `Hi, ${name}` : "Welcome to Cleaniq"}</Text>
          </View>
          <TouchableOpacity style={S.iconBtn} onPress={() => navigation.navigate("Bookings")} accessibilityLabel="Your bookings"><Bell size={21} color={tc(U.ink)} /></TouchableOpacity>
        </View>

        {b && (
          <TouchableOpacity style={[S.card, S.live, { marginHorizontal: L.gutter }]} onPress={() => navigation.navigate("BookingDetail", { booking: b })} accessibilityRole="button">
            <View style={S.avatar}><Text style={S.avatarTxt}>{(cleaner || "C")[0]}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={S.liveTitle} numberOfLines={1}>{headline}</Text>
              <Text style={S.small} numberOfLines={1}>{b.service} · {whenText(b)}</Text>
            </View>
            {onWay && next.loc?.minutesAway != null ? (
              <View style={{ alignItems: "flex-end" }}>
                <Text style={S.eta}>{next.loc.minutesAway <= 1 ? "Now" : `${next.loc.minutesAway} min`}</Text>
                <Text style={S.track}>Track</Text>
              </View>
            ) : onWay ? <Radio size={20} color={tc(U.green)} /> : <ChevronRight size={18} color={tc(U.faint)} />}
          </TouchableOpacity>
        )}

        <ImageBackground source={PHOTOS.hero} style={[S.hero, { marginHorizontal: L.gutter }]} imageStyle={S.heroImg} resizeMode="cover">
          <LinearGradient colors={["rgba(6,40,29,0.93)", "rgba(6,40,29,0.65)", "rgba(6,40,29,0.05)"]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={S.heroShade}>
            <Text style={[S.heroTitle, L.small && { fontSize: 21 }]}>A spotless home,{"\n"}without the effort</Text>
            <Text style={S.heroSub}>See the price before you pay</Text>
            <View style={S.heroBtns}>
              <TouchableOpacity style={[S.heroBtn, { backgroundColor: "#FFFFFF" }]} onPress={() => navigation.navigate("Booking")} accessibilityRole="button"><Text style={[S.heroBtnTxt, { color: U.green }]}>Book a clean</Text></TouchableOpacity>
              <TouchableOpacity style={S.heroBtn2} onPress={() => navigation.navigate("Quote")} accessibilityRole="button"><FileText size={15} color="#fff" /><Text style={S.heroBtn2Txt}>Get a quote</Text></TouchableOpacity>
            </View>
          </LinearGradient>
        </ImageBackground>

        {slot && (
          <View style={[S.slot, { marginHorizontal: L.gutter }]}><Clock size={14} color={tc(U.green)} /><Text style={S.slotTxt}>Next free slot today: <Text style={{ fontWeight: "800" }}>{slot}</Text></Text></View>
        )}

        <View style={[S.secHead, { paddingHorizontal: L.gutter }]}><Text style={S.sec}>Services</Text></View>
        {loading ? <ActivityIndicator color={tc(U.green)} style={{ marginTop: 20 }} /> : (
          <View style={[S.grid, { paddingHorizontal: L.gutter, columnGap: gap, rowGap: gap }]}>
            {services.map((s) => (
              <TouchableOpacity key={s._id || s.name} style={[S.tile, { width: tileW }]} onPress={() => navigation.navigate("Booking", { service: s.name })} accessibilityRole="button" accessibilityLabel={`${s.name}, ${s.rate ? `from £${Number(s.rate).toFixed(2)}` : ""}`}>
                <Image source={photoFor(s.name)} style={S.tileImg} resizeMode="cover" />
                <View style={S.tileBody}>
                  <Text style={S.tileName} numberOfLines={2}>{s.name}</Text>
                  {!!s.rate && <Text style={S.small}>From £{Number(s.rate).toFixed(2)}{isFlat(s.name) ? "" : "/hr"}</Text>}
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const S = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: U.bg },
  head: { flexDirection: "row", alignItems: "center", paddingTop: 8 },
  hello: { fontSize: 15, fontWeight: "500", color: U.sub },
  name: { fontSize: 27, fontWeight: "800", color: U.ink, letterSpacing: -0.5, marginTop: 2 },
  iconBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line },
  live: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, marginTop: 16 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: U.green, alignItems: "center", justifyContent: "center" },
  avatarTxt: { color: "#fff", fontSize: 18, fontWeight: "800" },
  liveTitle: { fontSize: 16, fontWeight: "800", color: U.ink },
  small: { fontSize: 13, fontWeight: "500", color: U.sub, marginTop: 2 },
  eta: { fontSize: 20, fontWeight: "800", color: U.green },
  track: { fontSize: 12, fontWeight: "700", color: U.green },
  hero: { marginTop: 16, borderRadius: 24, overflow: "hidden", minHeight: 180 },
  heroImg: { borderRadius: 24 },
  heroShade: { flex: 1, padding: 20, justifyContent: "center" },
  heroTitle: { color: "#fff", fontSize: 24, fontWeight: "800", letterSpacing: -0.4, lineHeight: 28 },
  heroSub: { color: "rgba(255,255,255,0.85)", fontSize: 14, fontWeight: "500", marginTop: 6 },
  heroBtns: { flexDirection: "row", gap: 8, marginTop: 14, flexWrap: "wrap" },
  heroBtn: { height: 44, paddingHorizontal: 20, borderRadius: 13, backgroundColor: "#fff", justifyContent: "center" },
  heroBtnTxt: { color: U.green, fontSize: 15, fontWeight: "800" },
  heroBtn2: { height: 44, paddingHorizontal: 14, borderRadius: 13, borderWidth: 1, borderColor: "rgba(255,255,255,0.45)", flexDirection: "row", alignItems: "center", gap: 6 },
  heroBtn2Txt: { color: "#fff", fontSize: 14, fontWeight: "700" },
  slot: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 12, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, backgroundColor: U.mint },
  slotTxt: { fontSize: 13, fontWeight: "600", color: U.green },
  secHead: { marginTop: 22, marginBottom: 10 },
  sec: { fontSize: 19, fontWeight: "800", color: U.ink },
  grid: { flexDirection: "row", flexWrap: "wrap" },
  tile: { backgroundColor: U.card, borderRadius: 18, borderWidth: 1, borderColor: U.line, overflow: "hidden", marginBottom: 2 },
  tileImg: { width: "100%", height: 96 },
  tileBody: { padding: 12 },
  tileName: { fontSize: 15, fontWeight: "800", color: U.ink },
}));
