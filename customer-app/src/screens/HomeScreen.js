// Home: who's coming and when (with live arrival time when the cleaner is on the way), the weekly
// cleaning banner (subscribe weekly or fortnightly, live prices from admin → Services), a one-off
// clean / quote row, and every service with its photo and price. Fits phones and tablets.
// Choosing a service here opens Book with it already chosen, so it isn't asked again.
import { useState, useContext, useCallback } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Image, ImageBackground } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { Bell, ChevronRight, Clock, FileText, Radio, Repeat, UserCheck, CirclePause, ArrowRight, ShieldCheck } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { prefetchBookingData, fetchWithTimeout } from "../utils/bookingData";
import { AuthContext, API_URL } from "../context/AuthContext";
import { tc, themed } from "../theme/dark";
import { U, PHOTOS, photoFor, useLayout } from "../theme/ui";
import { byLowestPrice } from "../utils/serviceOrder";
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
  const [often, setOften] = useState("Weekly"); // the weekly cleaning banner: Weekly or Fortnightly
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
        fetchWithTimeout(`${API_URL}/services?region=UK&booking=1&shown=1`, { headers }).then((r) => r.json()).catch(() => []),
        fetchWithTimeout(`${API_URL}/bookings/availability/${todayISO()}/all`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        token ? fetchWithTimeout(`${API_URL}/customer-bookings`, { headers }).then((r) => (r.ok ? r.json() : [])).catch(() => []) : Promise.resolve([]),
      ]);
      setServices((Array.isArray(svc) ? svc : []).filter((s) => s.category === "Base").sort(byLowestPrice));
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
  // The service sold as a subscription: one with a weekly/fortnightly price, else "Regular …".
  const regular = services.find((s) => /regular|standard/i.test(s.name) && (s.weeklyRate || s.fortnightlyRate))
    || services.find((s) => s.weeklyRate || s.fortnightlyRate)
    || services.find((s) => /regular|standard/i.test(s.name)) || null;
  const priceFor = (f) => (regular ? Number((f === "Weekly" ? regular.weeklyRate : regular.fortnightlyRate) || regular.rate || 0) : 0);
  const fromPrice = Math.min(...["Weekly", "Fortnightly"].map(priceFor).filter((n) => n > 0), Infinity);
  const saving = regular && regular.rate && Number.isFinite(fromPrice) ? Math.round((Number(regular.rate) - fromPrice) * 100) / 100 : 0;
  const subscribe = () => navigation.navigate("Booking", regular ? { service: regular.name, frequency: often } : undefined);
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

        <ImageBackground source={PHOTOS.regular} style={[S.hero, { marginHorizontal: L.gutter }]} imageStyle={S.heroImg} resizeMode="cover">
          <LinearGradient colors={["rgba(6,40,29,0.96)", "rgba(6,40,29,0.86)", "rgba(6,40,29,0.55)"]} start={{ x: 0, y: 1 }} end={{ x: 0.6, y: 0 }} style={S.heroShade}>
            <View style={S.pill}><Repeat size={12} color="#fff" strokeWidth={2.6} /><Text style={S.pillTxt}>STANDARD HOUSE CLEAN</Text></View>
            <Text style={[S.heroTitle, L.small && { fontSize: 23, lineHeight: 27 }]}>{often === "Fortnightly" ? <>Book a clean{"\n"}every 2 weeks</> : <>Book a weekly{"\n"}home clean</>}</Text>
            <Text style={S.heroSub}>Fully insured, vetted cleaners, on the same day and time. Book 10 hours or more to keep the same cleaner.</Text>
            {Number.isFinite(fromPrice) && (
              <View style={S.priceRow}>
                <Text style={S.priceFrom}>From <Text style={S.priceBig}>£{fromPrice.toFixed(2)}</Text>/hr</Text>
                {saving > 0 && <View style={S.save}><Text style={S.saveTxt}>Save £{saving.toFixed(2)}/hr</Text></View>}
              </View>
            )}
            <View style={S.choices}>
              {["Weekly", "Fortnightly"].map((f) => {
                const on = often === f;
                const p = priceFor(f);
                return (
                  <TouchableOpacity key={f} style={[S.choice, on && S.choiceOn]} onPress={() => setOften(f)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${f === "Fortnightly" ? "Every 2 weeks" : f}${p ? `, £${p.toFixed(2)} per hour` : ""}`}>
                    {f === "Weekly" && <View style={S.popular}><Text style={S.popularTxt}>POPULAR</Text></View>}
                    <Text style={[S.choiceName, on && { color: U.green }]}>{f === "Fortnightly" ? "Every 2 weeks" : f}</Text>
                    {!!p && <Text style={[S.choicePrice, on && { color: U.sub }]}>£{p.toFixed(2)}/hr</Text>}
                  </TouchableOpacity>
                );
              })}
            </View>
            <TouchableOpacity style={S.cta} onPress={subscribe} accessibilityRole="button">
              <Text style={S.ctaTxt}>Start {often === "Fortnightly" ? "cleaning every 2 weeks" : "weekly cleaning"}</Text>
              <ArrowRight size={18} color={tc(U.green)} strokeWidth={2.6} />
            </TouchableOpacity>
          </LinearGradient>
        </ImageBackground>

        <View style={[S.perks, { marginHorizontal: L.gutter }]}>
          {[
            [ShieldCheck, "Insured & vetted", "every cleaner"],
            [UserCheck, "Same cleaner", "10+ hour cleans"],
            [CirclePause, "Free to pause", "24h notice"],
          ].map(([Icon, a, b]) => (
            <View key={a} style={S.perk}>
              <View style={S.perkIcon}><Icon size={17} color={tc(U.green)} /></View>
              <Text style={S.perkA} numberOfLines={1}>{a}</Text>
              <Text style={S.perkB} numberOfLines={1}>{b}</Text>
            </View>
          ))}
        </View>

        <View style={[S.card, S.oneOff, { marginHorizontal: L.gutter }]}>
          <View style={{ flex: 1 }}>
            <Text style={S.oneOffTitle}>One-off clean?</Text>
            <Text style={S.small} numberOfLines={1}>See the price first</Text>
          </View>
          <TouchableOpacity style={S.oneOffBtn} onPress={() => navigation.navigate("Booking")} accessibilityRole="button"><Text style={S.oneOffBtnTxt}>Book</Text></TouchableOpacity>
          <TouchableOpacity style={S.oneOffBtn2} onPress={() => navigation.navigate("Quote")} accessibilityRole="button" accessibilityLabel="Get a quote"><FileText size={15} color={tc(U.green)} /><Text style={S.oneOffBtn2Txt}>Quote</Text></TouchableOpacity>
        </View>

        {slot && (
          <View style={[S.slot, { marginHorizontal: L.gutter }]}><Clock size={14} color={tc(U.green)} /><Text style={S.slotTxt}><Text style={{ fontWeight: "800" }}>Cleaning slots available</Text> · book yours in 60 seconds</Text></View>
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
  hero: { marginTop: 16, borderRadius: 26, overflow: "hidden" },
  heroImg: { borderRadius: 26 },
  heroShade: { padding: 20, paddingTop: 18 },
  pill: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 99, backgroundColor: "rgba(255,255,255,0.16)", borderWidth: 1, borderColor: "rgba(255,255,255,0.25)" },
  pillTxt: { color: "#fff", fontSize: 10.5, fontWeight: "800", letterSpacing: 0.8 },
  heroTitle: { color: "#fff", fontSize: 27, fontWeight: "800", letterSpacing: -0.6, lineHeight: 31, marginTop: 12 },
  heroSub: { color: "rgba(255,255,255,0.85)", fontSize: 14, fontWeight: "500", marginTop: 6, lineHeight: 19 },
  priceRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, flexWrap: "wrap" },
  priceFrom: { color: "rgba(255,255,255,0.85)", fontSize: 14, fontWeight: "600" },
  priceBig: { color: "#fff", fontSize: 22, fontWeight: "800" },
  save: { paddingVertical: 4, paddingHorizontal: 9, borderRadius: 99, backgroundColor: "#FFD966" },
  saveTxt: { color: "#3D2E00", fontSize: 11.5, fontWeight: "800" },
  choices: { flexDirection: "row", gap: 8, marginTop: 14 },
  choice: { flex: 1, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.3)", backgroundColor: "rgba(255,255,255,0.08)" },
  choiceOn: { backgroundColor: "#fff", borderColor: "#fff" },
  choiceName: { color: "#fff", fontSize: 15, fontWeight: "800" },
  choicePrice: { color: "rgba(255,255,255,0.8)", fontSize: 12.5, fontWeight: "600", marginTop: 2 },
  popular: { position: "absolute", top: -9, right: 8, paddingVertical: 2, paddingHorizontal: 7, borderRadius: 99, backgroundColor: "#FFD966" },
  popularTxt: { color: "#3D2E00", fontSize: 9, fontWeight: "900", letterSpacing: 0.5 },
  cta: { marginTop: 12, height: 50, borderRadius: 15, backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  ctaTxt: { color: U.green, fontSize: 16, fontWeight: "800" },
  perks: { flexDirection: "row", gap: 8, marginTop: 10 },
  perk: { flex: 1, backgroundColor: U.card, borderRadius: 16, borderWidth: 1, borderColor: U.line, paddingVertical: 12, paddingHorizontal: 10 },
  perkIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: U.mint, alignItems: "center", justifyContent: "center", marginBottom: 8 },
  perkA: { fontSize: 13, fontWeight: "800", color: U.ink },
  perkB: { fontSize: 11.5, fontWeight: "500", color: U.sub, marginTop: 1 },
  oneOff: { flexDirection: "row", alignItems: "center", gap: 8, padding: 14, marginTop: 10 },
  oneOffTitle: { fontSize: 15, fontWeight: "800", color: U.ink },
  oneOffBtn: { height: 40, paddingHorizontal: 18, borderRadius: 12, backgroundColor: U.green, justifyContent: "center" },
  oneOffBtnTxt: { color: "#fff", fontSize: 14, fontWeight: "800" },
  oneOffBtn2: { height: 40, paddingHorizontal: 12, borderRadius: 12, backgroundColor: U.mint, flexDirection: "row", alignItems: "center", gap: 5 },
  oneOffBtn2Txt: { color: U.green, fontSize: 14, fontWeight: "800" },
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
