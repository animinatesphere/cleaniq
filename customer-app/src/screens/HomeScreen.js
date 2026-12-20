// Home: "What would you like to book?" with a card for every service in admin → Services (plus
// One-off Cleaning and Get a quote), the next clean when there is one, what's new and how it works.
// Choosing a service opens Book with it already chosen. The old cinematic home's parts are still in
// components/HomeWebsiteSections, AutoScroller and ServiceBubbleCard.
/* global require */
import { useState, useContext, useCallback } from "react";
import { View, Text, Image, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect, useIsFocused } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import { Bell, ChevronRight, Radio, MessageCircle } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { prefetchBookingData, fetchWithTimeout } from "../utils/bookingData";
import { AuthContext, API_URL } from "../context/AuthContext";
import { useLayout } from "../theme/ui";
import { tc, themed, isDark } from "../theme/dark";
import { ff } from "../theme/fonts";
import { byLowestPrice } from "../utils/serviceOrder";
import { Logo, SignIn, H1, H2, P } from "../components/flow/ui";
import ServiceArt, { artFor } from "../components/flow/ServiceArt";

const ACTIVE = ["Assigned", "Arrived", "In Progress", "Cleaning"];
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
// No internet or a slow server: the three main services still show.
const FALLBACK = [{ name: "Standard House Cleaning" }, { name: "One-off Cleaning", oneOff: true }, { name: "Deep Cleaning" }];
// "Standard House Cleaning" → "Standard clean"
const shortName = (s) => (s.label || s.name).replace(/\s*(house\s*)?clean(ing)?\s*$/i, "") + " clean";
const HOW = [
  ["Book online", "Choose your clean, day and time. You see the price before you pay."],
  ["Your cleaner arrives", "You get updates when they are on the way."],
  ["Enjoy your clean home", "Not happy? Tell us within 48 hours and we will re-clean it for free."],
];

export default function HomeScreen({ navigation }) {
  const { customerInfo, userToken } = useContext(AuthContext);
  const L = useLayout();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [all, setAll] = useState([]); // services and extras from admin
  const [next, setNext] = useState(null); // { booking, loc }
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    prefetchBookingData(); // the Book screen's services and prices, ready before it opens
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const [svc, mine] = await Promise.all([
        fetchWithTimeout(`${API_URL}/services?region=UK&booking=1&shown=1`, { headers }).then((r) => r.json()).catch(() => []),
        token ? fetchWithTimeout(`${API_URL}/customer-bookings`, { headers }).then((r) => (r.ok ? r.json() : [])).catch(() => []) : Promise.resolve([]),
      ]);
      setAll(Array.isArray(svc) ? svc : []);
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

  // One-off Cleaning: Standard House Cleaning booked once, straight after Standard (unless admin has its own).
  const services = all.filter((s) => s.category === "Base").sort(byLowestPrice);
  const isStd = (s) => /standard|regular/i.test(s.name) && !/one.?off/i.test(s.name);
  const hasOneOff = services.some((s) => /one.?off/i.test(s.name));
  const std = services.find(isStd);
  const cards = !services.length ? (loading ? [] : FALLBACK)
    : services.flatMap((s) => (s === std && !hasOneOff ? [s, { ...s, label: "One-off Cleaning", oneOff: true }] : [s]));
  const open = (s) => navigation.navigate("Booking", s ? { service: s.name, ...(s.oneOff ? { frequency: "Once", oneOff: true } : {}) } : undefined);
  const deep = services.find((s) => /deep/i.test(s.name));
  const hasOven = all.some((s) => s.category === "Extras" && /oven/i.test(s.name));
  const news = [
    hasOven && [require("../../assets/photos/site/work-oven.jpg"), "Add an oven clean", "Tell us how dirty it is and add it to your clean", std],
    [require("../../assets/photos/site/cleaner.jpg"), "Your free time back", "Book a vetted local cleaner in a few taps", std],
    deep && [require("../../assets/photos/site/hero-2.jpg"), "Ready for a deep clean?", "Top to bottom, in the places a normal clean misses", deep],
  ].filter(Boolean);

  const g = L.gutter;
  const inner = Math.min(L.width, 720) - g * 2;
  const cardW = (inner - 12 * (L.cols - 1)) / L.cols;
  const newsW = Math.min(360, Math.round(inner * 0.86));

  return (
    <View style={S.root}>
      {focused && <StatusBar style={isDark() ? "light" : "dark"} />}
      <ScrollView contentContainerStyle={[L.frame, { paddingTop: insets.top + 14, paddingBottom: 34 }]} showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={tc(P.green)} progressViewOffset={insets.top} />}>
        <View style={{ paddingHorizontal: g }}>
          <View style={S.top}>
            <Logo height={50} />
            {userToken
              ? <TouchableOpacity style={S.bell} onPress={() => navigation.navigate("Bookings")} accessibilityRole="button" accessibilityLabel="Your bookings"><Bell size={21} color={tc(P.ink)} /></TouchableOpacity>
              : <SignIn onPress={() => navigation.navigate("Login")} />}
          </View>

          <Text style={S.hello}>Hello{name ? ` ${name}` : ""},</Text>
          <H1>What would you like to book?</H1>
          {loading && !cards.length ? <ActivityIndicator color={tc(P.green)} style={{ marginVertical: 60 }} /> : (
            <View style={S.grid}>
              {cards.map((s) => (
                <TouchableOpacity key={s.label || s.name} style={[S.card, { width: cardW }]} onPress={() => open(s)} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={`Book: ${s.label || s.name}`}>
                  <ServiceArt art={artFor(s).art} size={88} style={S.art} />
                  <Text style={S.cardTxt}>{shortName(s)}</Text>
                </TouchableOpacity>
              ))}
              <TouchableOpacity style={[S.card, { width: cardW }]} onPress={() => navigation.navigate("Quote")} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Get a quote">
                <ServiceArt art="quote" size={88} style={S.art} />
                <Text style={S.cardTxt}>Get a quote</Text>
              </TouchableOpacity>
            </View>
          )}

          {b && (
            <>
              <H2 style={S.sec}>{onWay || ["Arrived", "In Progress", "Cleaning"].includes(b.status) ? "Happening now" : "Your next clean"}</H2>
              <View style={S.nextCard}>
                <TouchableOpacity style={S.nextRow} onPress={() => navigation.navigate("BookingDetail", { booking: b })} accessibilityRole="button">
                  <View style={S.avatar}><Text style={S.avatarTxt}>{(cleaner || "C")[0]}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={S.nextTitle} numberOfLines={1}>{headline}</Text>
                    <Text style={S.nextSub} numberOfLines={1}>{b.service}</Text>
                    <Text style={S.nextWho} numberOfLines={1}>{cleaner ? `Your cleaner: ${cleaner}` : "We're finding your cleaner"}</Text>
                  </View>
                  {onWay && next.loc?.minutesAway != null ? (
                    <Text style={S.eta}>{next.loc.minutesAway <= 1 ? "Now" : `${next.loc.minutesAway} min`}</Text>
                  ) : onWay ? <Radio size={20} color={tc(P.green)} /> : <ChevronRight size={18} color={tc(P.sub)} />}
                </TouchableOpacity>
                <View style={S.nextBtns}>
                  <TouchableOpacity style={S.btnSolid} onPress={() => navigation.navigate("BookingDetail", { booking: b })} accessibilityRole="button">
                    <Text style={S.btnSolidTxt}>{onWay ? "Track live" : "View booking"}</Text>
                  </TouchableOpacity>
                  {!!b.assignedWorker && (
                    <TouchableOpacity style={S.btnGhost} onPress={() => navigation.navigate("Chat", { bookingId: b.bookingId, bookingRef: b.bookingId, workerName: b.assignedWorkerName || "Your Cleaner", service: b.service, date: b.schedule?.date })} accessibilityRole="button">
                      <MessageCircle size={16} color={tc(P.ink)} /><Text style={S.btnGhostTxt}>Message</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </>
          )}

          <H2 style={S.sec}>What's new?</H2>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={newsW + 14} decelerationRate="fast" contentContainerStyle={{ gap: 14, paddingHorizontal: g }}>
          {news.map(([img, title, text, s]) => (
            <TouchableOpacity key={title} style={[S.news, { width: newsW }]} onPress={() => open(s)} activeOpacity={0.88} accessibilityRole="button" accessibilityLabel={`${title}. ${text}`}>
              <Image source={img} style={S.newsImg} resizeMode="cover" accessibilityIgnoresInvertColors />
              <Text style={S.newsTitle}>{title}</Text>
              <Text style={S.newsTxt}>{text}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={{ paddingHorizontal: g }}>
          <H2 style={S.sec}>How it works</H2>
          <View style={{ gap: 12 }}>
            {HOW.map(([t, d]) => <View key={t} style={S.how}><Text style={S.howTitle}>{t}</Text><Text style={S.howTxt}>{d}</Text></View>)}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const S = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 22 },
  bell: { width: 46, height: 46, borderRadius: 23, backgroundColor: P.card, alignItems: "center", justifyContent: "center" },
  hello: { ...ff(600), fontSize: 21, color: P.green, marginBottom: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 22 },
  card: { height: 118, borderRadius: 16, backgroundColor: P.card, overflow: "hidden", padding: 14 },
  cardTxt: { ...ff(800), fontSize: 16, lineHeight: 19, color: P.ink, maxWidth: 92 },
  art: { position: "absolute", right: -4, bottom: -8 },
  sec: { marginTop: 32, marginBottom: 14 },
  news: { borderRadius: 18, backgroundColor: P.card, overflow: "hidden" },
  newsImg: { width: "100%", height: 210 },
  newsTitle: { ...ff(800), fontSize: 17, color: P.ink, textAlign: "center", marginTop: 16, paddingHorizontal: 16 },
  newsTxt: { ...ff(500), fontSize: 15, lineHeight: 21, color: P.sub, textAlign: "center", marginTop: 4, marginBottom: 20, paddingHorizontal: 18 },
  how: { backgroundColor: P.card, borderRadius: 16, padding: 16 },
  howTitle: { ...ff(800), fontSize: 16, color: P.ink },
  howTxt: { ...ff(500), fontSize: 15, lineHeight: 21, color: P.sub, marginTop: 2 },
  nextCard: { borderRadius: 18, padding: 16, backgroundColor: P.mint },
  nextRow: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: { width: 54, height: 54, borderRadius: 27, backgroundColor: P.green, alignItems: "center", justifyContent: "center" },
  avatarTxt: { ...ff(800), color: "#FFFFFF", fontSize: 20 },
  nextTitle: { ...ff(800), color: P.ink, fontSize: 16.5 },
  nextSub: { ...ff(500), color: P.sub, fontSize: 14, marginTop: 2 },
  nextWho: { ...ff(600), color: P.green, fontSize: 14, marginTop: 2 },
  eta: { ...ff(900), color: P.green, fontSize: 20 },
  nextBtns: { flexDirection: "row", gap: 10, marginTop: 14 },
  btnSolid: { flex: 1, height: 48, borderRadius: 99, backgroundColor: P.green, alignItems: "center", justifyContent: "center" },
  btnSolidTxt: { ...ff(800), color: "#FFFFFF", fontSize: 15 },
  btnGhost: { flex: 1, height: 48, borderRadius: 99, borderWidth: 1.5, borderColor: P.ink, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnGhostTxt: { ...ff(800), color: P.ink, fontSize: 15 },
}));
