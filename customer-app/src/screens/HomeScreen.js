// Home (cinematic): the website's hero photos (they fade into each other) with "Book in 60 seconds",
// the services as bright cards that move by themselves (live prices from admin → Services), the next
// clean (with live arrival time when the cleaner is on the way), the weekly / every-2-weeks plan,
// then the website homepage's sections.
// Dark all the way down. Choosing a service opens Book with it already chosen.
import { useState, useContext, useCallback, useEffect } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Animated, AccessibilityInfo, Easing } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import { LinearGradient } from "expo-linear-gradient";
import { Bell, ChevronRight, Clock, FileText, Radio, ArrowRight, ShieldCheck, Zap, CirclePause, MessageCircle } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { prefetchBookingData, fetchWithTimeout } from "../utils/bookingData";
import { AuthContext, API_URL } from "../context/AuthContext";
import { photoFor, useLayout } from "../theme/ui";
import { byLowestPrice, lowestPrice } from "../utils/serviceOrder";
import { nextSlotToday } from "../utils/slots";
import { HERO_PHOTOS, CARD_PHOTOS, cardFor } from "../utils/homeContent";
import AutoScroller from "../components/AutoScroller";
import ServiceBubbleCard from "../components/ServiceBubbleCard";
import HomeWebsiteSections from "../components/HomeWebsiteSections";

// The home screen keeps its own dark look in both light and dark mode.
const D = {
  bg: "#04130E",
  card: "#0B2219",
  line: "rgba(255,255,255,0.09)",
  ink: "#FFFFFF",
  sub: "#CBD5E1",
  faint: "#94A3B8",
  mint: "#6EE7B7",
  mintSoft: "#A7F3D0",
  green: "#10B981",
};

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
  const day = s.toDateString() === today.toDateString() ? "Today" : s.toDateString() === tm.toDateString() ? "Tomorrow" : s.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  const t = String(b.schedule?.preferredTime || "").match(/^\d{1,2}:\d{2}/);
  return `${day}${t ? ` · ${t[0]}` : ""}`;
};
const FALLBACK = [{ name: "Standard House Cleaning" }, { name: "One-off Cleaning" }, { name: "Deep Cleaning" }];
// "From" the lowest price the service is sold at (e.g. weekly); One-off shows its own single price.
const price = (s) => {
  const p = s.oneOff ? Number(s.rate) : lowestPrice(s);
  return p > 0 && Number.isFinite(p) ? `${s.oneOff ? "" : "From "}£${p.toFixed(2)}${isFlat(s.name) ? "" : "/hr"}` : "";
};
const cardPhoto = (s) => (s.oneOff || /one.?off/i.test(s.name) ? CARD_PHOTOS.oneOff : /standard|regular/i.test(s.name) ? CARD_PHOTOS.standard : photoFor(s.name));

export default function HomeScreen({ navigation }) {
  const { customerInfo, userToken } = useContext(AuthContext);
  const L = useLayout();
  const insets = useSafeAreaInsets();
  const [services, setServices] = useState([]);
  const [often, setOften] = useState("Weekly");
  const [next, setNext] = useState(null); // { booking, loc }
  const [slot, setSlot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Cinematic touches: the photo slowly settles, the words rise in. Off when Reduce Motion is on.
  const [zoom] = useState(() => new Animated.Value(1.12));
  const [rise] = useState(() => new Animated.Value(0));
  // The 2nd and 3rd hero photos sit on top of the 1st and fade in and out in turn.
  const [fades] = useState(() => HERO_PHOTOS.slice(1).map(() => new Animated.Value(0)));
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return undefined;
    let timer, alive = true, at = 0;
    const fade = (v, toValue) => Animated.timing(v, { toValue, duration: 1400, useNativeDriver: true });
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!alive || reduce) return;
      timer = setInterval(() => {
        at = (at + 1) % HERO_PHOTOS.length;
        if (at > 0) fade(fades[at - 1], 1).start();
        else Animated.parallel(fades.map((v) => fade(v, 0))).start();
      }, 6000);
    }).catch(() => {});
    return () => { alive = false; clearInterval(timer); fades.forEach((v) => v.setValue(0)); };
  }, [focused, fades]);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (!alive) return;
      if (reduce) { zoom.setValue(1); rise.setValue(1); return; }
      Animated.parallel([
        Animated.timing(zoom, { toValue: 1, duration: 9000, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(rise, { toValue: 1, duration: 800, delay: 150, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start();
    }).catch(() => { zoom.setValue(1); rise.setValue(1); });
    return () => { alive = false; };
  }, [zoom, rise]);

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
      // The booking to show: one under way, else the next one coming up.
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
    : whenText(b);
  // The service sold as a plan: one with a weekly/fortnightly price, else "Regular / Standard …".
  const regular = services.find((s) => /regular|standard/i.test(s.name) && (s.weeklyRate || s.fortnightlyRate))
    || services.find((s) => s.weeklyRate || s.fortnightlyRate)
    || services.find((s) => /regular|standard/i.test(s.name)) || null;
  const priceFor = (f) => (regular ? Number((f === "Weekly" ? regular.weeklyRate : regular.fortnightlyRate) || regular.rate || 0) : 0);
  const fromPrice = Math.min(...["Weekly", "Fortnightly"].map(priceFor).filter((n) => n > 0), Infinity);
  const book = (service, frequency) => navigation.navigate("Booking", service ? { service, ...(frequency ? { frequency } : {}) } : undefined);

  const g = L.gutter;
  const inner = Math.min(L.width, 720) - g * 2;
  const cardW = Math.min(280, Math.round(inner * 0.74));
  // No internet or the server is slow: still show the three main services (no prices).
  // One-off Cleaning (like the website): Standard House Cleaning booked once, at its one-off price.
  // Shown as its own card straight after Standard, unless admin has a real One-off service.
  const std = services.find((s) => /standard|regular/i.test(s.name) && !/one.?off/i.test(s.name));
  const withOneOff = std && !services.some((s) => /one.?off/i.test(s.name))
    ? services.flatMap((s) => (s === std ? [s, { ...s, _id: "one-off", label: "One-off Cleaning", oneOff: true }] : [s]))
    : services;
  const shown = services.length ? withOneOff : loading ? [] : FALLBACK;
  const heroH = Math.max(400, Math.min(500, Math.round(L.width * 1.05))) + insets.top;
  const riseStyle = { opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] };

  return (
    <View style={S.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: 130 }} showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={D.mint} progressViewOffset={insets.top} />}>

        {/* Cinematic top */}
        <View style={[S.hero, { height: heroH }]}>
          {HERO_PHOTOS.map((src, i) => (
            <Animated.Image key={i} source={src} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%", transform: [{ scale: zoom }] }, i > 0 && { opacity: fades[i - 1] }]} resizeMode="cover" accessibilityIgnoresInvertColors />
          ))}
          <LinearGradient colors={["rgba(4,19,14,0.55)", "rgba(4,19,14,0.15)", "rgba(4,19,14,0.5)", "rgba(4,19,14,0.78)", D.bg]} locations={[0, 0.22, 0.45, 0.72, 1]} style={StyleSheet.absoluteFill} />
          <View style={[L.frame, S.heroInner, { paddingTop: insets.top + 8, paddingHorizontal: g }]}>
            <View style={S.head}>
              <View style={{ flex: 1 }}>
                <Text style={S.hello}>{greeting()}{name ? "," : ""}</Text>
                <Text style={S.name} numberOfLines={1}>{name || "Welcome to Cleaniq Services"}</Text>
              </View>
              <TouchableOpacity style={S.glassBtn} onPress={() => navigation.navigate("Bookings")} accessibilityLabel="Your bookings"><Bell size={20} color="#fff" /></TouchableOpacity>
            </View>
            <Animated.View style={[S.heroText, riseStyle]}>
              <Text style={S.eyebrow}>House cleaning in Manchester</Text>
              <Text style={[S.title, L.small && { fontSize: 34, lineHeight: 37 }]}>More living.{"\n"}Less cleaning.</Text>
              <Text style={S.lead}>You've got better things to do than scrub the hob.</Text>
              <TouchableOpacity style={S.bookPill} onPress={() => book()} accessibilityRole="button" accessibilityLabel="Book in 60 seconds">
                <Text style={S.bookPillTxt}>Book in 60 seconds</Text>
                <View style={S.bookPillGo}><ArrowRight size={20} color="#fff" strokeWidth={2.4} /></View>
              </TouchableOpacity>
            </Animated.View>
          </View>
        </View>

        {/* Services first: big photo cards that scroll sideways */}
        <View style={[L.frame, { paddingHorizontal: g }]}>
          <Text style={[S.sec, { marginTop: 6 }]}>What do you need today?</Text>
        </View>
        {loading && !shown.length ? <ActivityIndicator color={D.mint} style={{ marginVertical: 30 }} /> : (
          <AutoScroller key={shown.length} items={shown} itemWidth={cardW} gutter={g} keyOf={(x) => x._id || x.name} label="Our services"
            renderItem={(x, i, id) => (
              <ServiceBubbleCard id={id} title={x.label || x.name} price={price(x)} image={cardPhoto(x)} {...cardFor(x)}
                onPress={() => (x.oneOff ? navigation.navigate("Booking", { service: x.name, frequency: "Once", oneOff: true }) : book(x.name))} />
            )} />
        )}

        <View style={[L.frame, { paddingHorizontal: g, marginTop: 22 }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[[ShieldCheck, "Insured & vetted"], [Zap, "Same day clean"], [CirclePause, "Free to pause"]].map(([Icon, t]) => (
              <View key={t} style={S.chip}><Icon size={13} color={D.mintSoft} /><Text style={S.chipTxt}>{t}</Text></View>
            ))}
          </ScrollView>

          {/* Next clean */}
          {b && (
            <>
              <Text style={S.sec}>{onWay || ["Arrived", "In Progress", "Cleaning"].includes(b.status) ? "Happening now" : "Your next clean"}</Text>
              <LinearGradient colors={["rgba(16,185,129,0.24)", "rgba(255,255,255,0.05)"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={S.nextCard}>
                <TouchableOpacity style={S.nextRow} onPress={() => navigation.navigate("BookingDetail", { booking: b })} accessibilityRole="button">
                  <View style={S.avatar}><Text style={S.avatarTxt}>{(cleaner || "C")[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={S.nextTitle} numberOfLines={1}>{headline}</Text>
                    <Text style={S.nextSub} numberOfLines={1}>{b.service}</Text>
                    <Text style={S.nextWho} numberOfLines={1}>{cleaner ? `Your cleaner: ${cleaner}` : "We're finding your cleaner"}</Text>
                  </View>
                  {onWay && next.loc?.minutesAway != null ? (
                    <Text style={S.eta}>{next.loc.minutesAway <= 1 ? "Now" : `${next.loc.minutesAway} min`}</Text>
                  ) : onWay ? <Radio size={20} color={D.mint} /> : <ChevronRight size={18} color={D.faint} />}
                </TouchableOpacity>
                <View style={S.nextBtns}>
                  <TouchableOpacity style={S.btnSolid} onPress={() => navigation.navigate("BookingDetail", { booking: b })} accessibilityRole="button">
                    <Text style={S.btnSolidTxt}>{onWay ? "Track live" : "View booking"}</Text>
                  </TouchableOpacity>
                  {!!b.assignedWorker && (
                    <TouchableOpacity style={S.btnGhost} onPress={() => navigation.navigate("Chat", { bookingId: b.bookingId, bookingRef: b.bookingId, workerName: b.assignedWorkerName || "Your Cleaner", service: b.service, date: b.schedule?.date })} accessibilityRole="button">
                      <MessageCircle size={16} color="#fff" /><Text style={S.btnGhostTxt}>Message</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </LinearGradient>
            </>
          )}

          {slot && (
            <View style={S.slot}><Clock size={14} color={D.mint} /><Text style={S.slotTxt}><Text style={{ fontWeight: "800" }}>Cleaning slots available</Text> · book yours in 60 seconds</Text></View>
          )}

          {/* Regular plan */}
          {regular && (
            <>
              <Text style={S.sec}>Keep it clean, every week</Text>
              <View style={S.plan}>
                <Text style={S.planTitle}>{regular.name}</Text>
                <Text style={S.planSub}>The same day and time. Book 10 hours or more to keep the same cleaner.</Text>
                <View style={S.choices}>
                  {["Weekly", "Fortnightly"].map((f) => {
                    const on = often === f;
                    const p = priceFor(f);
                    return (
                      <TouchableOpacity key={f} style={[S.choice, on && S.choiceOn]} onPress={() => setOften(f)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${f === "Fortnightly" ? "Every 2 weeks" : f}${p ? `, £${p.toFixed(2)} per hour` : ""}`}>
                        <Text style={[S.choiceName, on && { color: "#04130E" }]}>{f === "Fortnightly" ? "Every 2 weeks" : f}</Text>
                        {!!p && <Text style={[S.choicePrice, on && { color: "#0A5C43" }]}>£{p.toFixed(2)}/hr</Text>}
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <TouchableOpacity style={S.planCta} onPress={() => book(regular.name, often)} accessibilityRole="button">
                  <Text style={S.planCtaTxt}>{Number.isFinite(fromPrice) ? `Start ${often === "Fortnightly" ? "every 2 weeks" : "weekly"}` : "Start a regular clean"}</Text>
                  <ArrowRight size={18} color="#fff" strokeWidth={2.6} />
                </TouchableOpacity>
              </View>
            </>
          )}

          {/* Quote */}
          <View style={S.quote}>
            <View style={{ flex: 1 }}>
              <Text style={S.quoteTitle}>Not sure what you need?</Text>
              <Text style={S.quoteSub}>Get a free quote first.</Text>
            </View>
            <TouchableOpacity style={S.quoteBtn} onPress={() => navigation.navigate("Quote")} accessibilityRole="button" accessibilityLabel="Get a quote">
              <FileText size={15} color="#0A5C43" /><Text style={S.quoteBtnTxt}>Get a quote</Text>
            </TouchableOpacity>
          </View>
        </View>
        <HomeWebsiteSections L={L} gutter={g} onBook={() => book()} />
      </ScrollView>
    </View>
  );
}

const S = StyleSheet.create({
  root: { flex: 1, backgroundColor: D.bg },
  hero: { overflow: "hidden", backgroundColor: D.bg },
  heroInner: { flex: 1 },
  head: { flexDirection: "row", alignItems: "center" },
  hello: { fontSize: 14, fontWeight: "500", color: "#D1FAE5" },
  name: { fontSize: 21, fontWeight: "800", color: "#fff", marginTop: 1 },
  glassBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.14)", borderWidth: 1, borderColor: "rgba(255,255,255,0.25)", alignItems: "center", justifyContent: "center" },
  heroText: { position: "absolute", left: 0, right: 0, bottom: 30, paddingHorizontal: 20 },
  eyebrow: { color: "#fff", fontSize: 16, fontWeight: "800", textShadowColor: "rgba(0,0,0,0.65)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 10 },
  title: { color: "#fff", fontSize: 40, lineHeight: 43, fontWeight: "800", letterSpacing: -1.2, marginTop: 8, textShadowColor: "rgba(0,0,0,0.65)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 10 },
  lead: { color: "#E2E8F0", fontSize: 15, lineHeight: 22, marginTop: 10, marginBottom: 18, textShadowColor: "rgba(0,0,0,0.65)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 10 },
  bookPill: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fff", borderRadius: 99, paddingLeft: 22, padding: 7, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 20, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
  bookPillTxt: { color: "#0F172A", fontSize: 17, fontWeight: "800" },
  bookPillGo: { width: 48, height: 48, borderRadius: 24, backgroundColor: D.green, alignItems: "center", justifyContent: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 9, paddingHorizontal: 13, borderRadius: 99, backgroundColor: "rgba(110,231,183,0.12)", borderWidth: 1, borderColor: "rgba(110,231,183,0.3)" },
  chipTxt: { color: D.mintSoft, fontSize: 12, fontWeight: "700" },
  sec: { color: D.ink, fontSize: 22, fontWeight: "800", letterSpacing: -0.4, marginTop: 30, marginBottom: 14 },
  nextCard: { borderRadius: 22, padding: 16, borderWidth: 1, borderColor: "rgba(110,231,183,0.28)" },
  nextRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: D.green, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: D.mint },
  avatarTxt: { color: "#fff", fontSize: 20, fontWeight: "800" },
  nextTitle: { color: "#fff", fontSize: 16, fontWeight: "800" },
  nextSub: { color: D.sub, fontSize: 13, marginTop: 2 },
  nextWho: { color: D.mintSoft, fontSize: 13, fontWeight: "600", marginTop: 2 },
  eta: { color: D.mint, fontSize: 20, fontWeight: "800" },
  nextBtns: { flexDirection: "row", gap: 10, marginTop: 14 },
  btnSolid: { flex: 1, height: 46, borderRadius: 14, backgroundColor: D.green, alignItems: "center", justifyContent: "center" },
  btnSolidTxt: { color: "#fff", fontSize: 14, fontWeight: "800" },
  btnGhost: { flex: 1, height: 46, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.25)", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnGhostTxt: { color: "#fff", fontSize: 14, fontWeight: "800" },
  slot: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 14, paddingVertical: 11, paddingHorizontal: 14, borderRadius: 14, backgroundColor: "rgba(110,231,183,0.1)" },
  slotTxt: { color: D.mintSoft, fontSize: 13, fontWeight: "600", flex: 1 },
  plan: { borderRadius: 22, padding: 18, backgroundColor: D.card, borderWidth: 1, borderColor: D.line },
  planTitle: { color: "#fff", fontSize: 18, fontWeight: "800" },
  planSub: { color: D.sub, fontSize: 13, lineHeight: 19, marginTop: 4 },
  choices: { flexDirection: "row", gap: 10, marginTop: 14 },
  choice: { flex: 1, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: "rgba(255,255,255,0.22)" },
  choiceOn: { backgroundColor: "#fff", borderColor: "#fff" },
  choiceName: { color: "#fff", fontSize: 15, fontWeight: "800" },
  choicePrice: { color: D.sub, fontSize: 12.5, fontWeight: "600", marginTop: 2 },
  planCta: { marginTop: 14, height: 50, borderRadius: 15, backgroundColor: D.green, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  planCtaTxt: { color: "#fff", fontSize: 16, fontWeight: "800" },
  quote: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14, padding: 18, borderRadius: 22, backgroundColor: "#ECFDF5" },
  quoteTitle: { color: "#0F172A", fontSize: 16, fontWeight: "800" },
  quoteSub: { color: "#334155", fontSize: 13, marginTop: 2 },
  quoteBtn: { flexDirection: "row", alignItems: "center", gap: 6, height: 44, paddingHorizontal: 16, borderRadius: 99, backgroundColor: "#fff" },
  quoteBtnTxt: { color: "#0A5C43", fontSize: 14, fontWeight: "800" },
});
