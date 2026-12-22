import { useState, useCallback, useContext } from "react";
import { statusView } from "../utils/bookingStatus";
import {
  View, Text, StyleSheet, SafeAreaView, FlatList,
  TouchableOpacity, ActivityIndicator, Platform,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import {
  CalendarDays, MapPin, Plus,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AuthContext, API_URL } from "../context/AuthContext";
import { C } from "../theme/flat";
import { tc, themed, ts } from "../theme/dark";
import { U, useLayout } from "../theme/ui";
import { ff } from "../theme/fonts";
import { P, H1, Go } from "../components/flow/ui";
import ServiceArt, { artFor } from "../components/flow/ServiceArt";

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "TBC";

// One booking: its photo, status, when and where, price, and "Track" when the cleaner is on the way.
const BookingCard = ({ booking, onPress }) => {
  const meta = statusView(booking);
  const cleaner = (booking.assignedWorkerName || "").split(" ")[0];
  const live = (booking.status === "Assigned" && booking.jobOnTheWayTime) || ["Arrived", "In Progress", "Cleaning"].includes(booking.status);
  const time = booking.schedule?.preferredTime || booking.schedule?.time || "";
  const { art, bg } = artFor(booking.service);
  return (
    <TouchableOpacity style={styles.nCard} onPress={onPress} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={`${booking.service}, ${meta.label}`}>
      <View style={styles.nTop}>
        <ServiceArt art={art} bg={bg} size={60} style={styles.nThumb} />
        <View style={{ flex: 1 }}>
          <View style={[styles.nPill, ts({ backgroundColor: meta.bg })]}><Text style={[styles.nPillTxt, ts({ color: meta.color })]}>{booking.status === "Assigned" && booking.jobOnTheWayTime ? "On the way" : meta.label}</Text></View>
          <Text style={styles.nTitle} numberOfLines={2}>{booking.service}</Text>
        </View>
        {booking.payment?.amount > 0 && <Text style={styles.nPrice}>£{Number(booking.payment.amount).toFixed(2)}</Text>}
      </View>
      <View style={styles.nMeta}>
        <View style={styles.nAddr}><CalendarDays size={15} color={tc(P.sub)} /><Text style={styles.nSub} numberOfLines={1}>{fmtDate(booking.schedule?.date)}{time ? ` · ${time}` : ""}{cleaner ? ` · ${cleaner}` : ""}</Text></View>
        <View style={styles.nAddr}><MapPin size={15} color={tc(P.sub)} /><Text style={styles.nAddrTxt} numberOfLines={1}>{booking.details?.address || "Address to follow"}</Text></View>
      </View>
      {live && (
        <View style={styles.nTrack}><MapPin size={17} color="#fff" /><Text style={styles.nTrackTxt}>{booking.status === "Assigned" ? `Track ${cleaner || "your cleaner"}` : "See progress"}</Text></View>
      )}
    </TouchableOpacity>
  );
};

const EmptyState = ({ label, onBook }) => (
  <View style={styles.empty}>
    <ServiceArt art="bucket" bg={P.mint} size={84} style={{ borderRadius: 42, overflow: "hidden" }} />
    <Text style={styles.emptyTitle}>{label}</Text>
    <Text style={styles.emptySub}>Your bookings will show here once you've booked a clean.</Text>
    <View style={{ flexDirection: "row" }}><Go title="Book a clean" onPress={onBook} /></View>
  </View>
);

const AuthGate = ({ navigation }) => (
  <SafeAreaView style={ts({ flex: 1, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", padding: 32 })}>
    <ServiceArt art="bucket" bg={P.mint} size={96} style={{ borderRadius: 48, overflow: "hidden" }} />
    <Text style={styles.gateTitle}>Your bookings</Text>
    <Text style={styles.gateSub}>Book a clean now, no account needed.{"\n"}Log in to see and manage your bookings.</Text>
    <View style={{ flexDirection: "row", marginTop: 26 }}><Go title="Book a clean" onPress={() => navigation.navigate("Booking")} /></View>
    <TouchableOpacity onPress={() => navigation.navigate("Login")} style={styles.gateLogin} activeOpacity={0.85} accessibilityRole="button">
      <Text style={styles.gateLoginTxt}>Log in to see my bookings</Text>
    </TouchableOpacity>
  </SafeAreaView>
);

const BookingsScreen = ({ navigation }) => {
  const { userToken } = useContext(AuthContext);
  const [bookings,   setBookings]   = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab,        setTab]        = useState("upcoming");
  const L = useLayout();

  const fetchBookings = async () => {
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const res = await fetch(`${API_URL}/customer-bookings`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      setBookings((await res.json()) || []);
    } catch { /* offline: keep the last list */ } finally { setLoading(false); setRefreshing(false); }
  };

  useFocusEffect(useCallback(() => { if (userToken) fetchBookings(); }, [userToken]));

  if (!userToken) return <AuthGate navigation={navigation} />;

  const upcoming = bookings.filter((b) => !["Completed", "Cancelled"].includes(b.status));
  const past     = bookings.filter((b) =>  ["Completed", "Cancelled"].includes(b.status));
  const displayed = tab === "upcoming" ? upcoming : past;

  return (
    <SafeAreaView style={styles.root}>
      <View style={[L.frame, { flex: 1 }]}>
        <View style={[styles.nHead, { paddingHorizontal: L.gutter }]}>
          <H1>Bookings</H1>
          <TouchableOpacity style={styles.nNew} onPress={() => navigation.navigate("Booking")} accessibilityRole="button">
            <Plus size={16} color="#fff" /><Text style={styles.nNewTxt}>New</Text>
          </TouchableOpacity>
        </View>
        <View style={[styles.nTabs, { marginHorizontal: L.gutter }]}>
          {[["upcoming", `Upcoming${upcoming.length ? ` (${upcoming.length})` : ""}`], ["regular", "Regular"], ["past", "Past"]].map(([k, label]) => (
            <TouchableOpacity key={k} style={[styles.nTab, tab === k && styles.nTabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}
              onPress={() => (k === "regular" ? navigation.navigate("RegularCleans") : setTab(k))}>
              <Text style={[styles.nTabTxt, tab === k && styles.nTabTxtOn]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
        {loading ? (
          <View style={styles.loadingWrap}><ActivityIndicator size="large" color={tc(U.green)} /></View>
        ) : (
          <FlatList
            data={displayed}
            keyExtractor={(b) => b._id}
            contentContainerStyle={{ paddingHorizontal: L.gutter, paddingBottom: 120, paddingTop: 4 }}
            showsVerticalScrollIndicator={false}
            onRefresh={fetchBookings}
            refreshing={refreshing}
            ListEmptyComponent={<EmptyState label={tab === "upcoming" ? "No upcoming bookings" : "No past bookings"} onBook={() => navigation.navigate("Booking")} />}
            renderItem={({ item }) => <BookingCard booking={item} onPress={() => navigation.navigate("BookingDetail", { booking: item })} />}
          />
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  nHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 12 },
  nNew: { flexDirection: "row", alignItems: "center", gap: 6, height: 42, paddingHorizontal: 16, borderRadius: 99, backgroundColor: P.green },
  nNewTxt: { ...ff(800), color: "#fff", fontSize: 15 },
  nTabs: { flexDirection: "row", marginTop: 16, marginBottom: 14, padding: 4, borderRadius: 99, backgroundColor: P.card },
  nTab: { flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: 99 },
  nTabOn: { backgroundColor: "#FFFFFF", shadowColor: P.ink, shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  nTabTxt: { ...ff(700), fontSize: 14.5, color: P.sub },
  nTabTxtOn: { color: P.ink },
  nCard: { backgroundColor: P.card, borderRadius: 20, padding: 16, marginBottom: 12 },
  nTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  nThumb: { borderRadius: 16, overflow: "hidden" },
  nPill: { alignSelf: "flex-start", paddingVertical: 3, paddingHorizontal: 9, borderRadius: 999, marginBottom: 6 },
  nPillTxt: { ...ff(800), fontSize: 12 },
  nTitle: { ...ff(800), fontSize: 17, lineHeight: 21, color: P.ink },
  nPrice: { ...ff(900), fontSize: 17, color: P.ink },
  nMeta: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: P.line, gap: 6 },
  nSub: { ...ff(600), flex: 1, fontSize: 14.5, color: P.ink },
  nAddr: { flexDirection: "row", alignItems: "center", gap: 8 },
  nAddrTxt: { ...ff(500), flex: 1, fontSize: 14, color: P.sub },
  nTrack: { marginTop: 14, height: 50, borderRadius: 99, backgroundColor: P.green, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  nTrackTxt: { ...ff(800), color: "#fff", fontSize: 16 },
  gateTitle: { ...ff(900), fontSize: 26, color: P.ink, marginTop: 18, textAlign: "center" },
  gateSub: { ...ff(500), fontSize: 15.5, lineHeight: 22, color: P.sub, marginTop: 8, textAlign: "center" },
  gateLogin: { marginTop: 12, borderWidth: 1.5, borderColor: P.ink, borderRadius: 99, height: 52, paddingHorizontal: 26, justifyContent: "center" },
  gateLoginTxt: { ...ff(800), fontSize: 16, color: P.ink },

  // Header
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 20, paddingTop: Platform.OS === "android" ? 20 : 8,
    paddingBottom: 16, backgroundColor: C.surface,
    borderBottomWidth: 1, borderBottomColor: C.border,
  },
  headerTitle:    { fontSize: 22, fontWeight: "900", color: C.textDark },
  newBookingBtn: {
    flexDirection: "row", alignItems: "center", gap: 5,
    backgroundColor: C.primary, borderRadius: 9999,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  newBookingTxt: { fontSize: 13, fontWeight: "700", color: "#fff" },

  // Tabs
  tabs: {
    flexDirection: "row",
    backgroundColor: C.surface,
    paddingHorizontal: 16,
    paddingBottom: 0,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  tabBtn: {
    flex: 1, paddingVertical: 14, alignItems: "center",
    borderBottomWidth: 2, borderBottomColor: "transparent",
  },
  tabBtnActive: { borderBottomColor: C.primary },
  tabTxt:       { fontSize: 14, fontWeight: "600", color: C.textMuted },
  tabTxtActive: { color: C.primary, fontWeight: "800" },

  // List
  list:       { padding: 16, gap: 12, paddingBottom: 40 },
  loadingWrap:{ flex: 1, alignItems: "center", justifyContent: "center" },

  // Card
  card: {
    backgroundColor: C.surface, borderRadius: 20,
    padding: 18, borderWidth: 1, borderColor: C.border,
  },
  cardHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 12 },
  cardLeft:   { flex: 1, marginRight: 12 },
  cardService:{ fontSize: 16, fontWeight: "800", color: C.textDark, marginBottom: 4 },
  cardRef:    { fontSize: 12, color: C.textMuted, fontWeight: "500" },
  statusBadge:{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9999, alignSelf: "flex-start" },
  statusTxt:  { fontSize: 11, fontWeight: "700" },
  cardDivider:{ height: 1, backgroundColor: C.border, marginBottom: 12 },
  cardMeta:   { gap: 7, marginBottom: 14 },
  metaItem:   { flexDirection: "row", alignItems: "center", gap: 7 },
  metaTxt:    { fontSize: 13, color: C.textMed, flex: 1 },
  cardFooter: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardPrice:  { fontSize: 18, fontWeight: "900", color: C.primary },
  seeDetails: { flexDirection: "row", alignItems: "center", gap: 2 },
  seeDetailsTxt: { fontSize: 13, fontWeight: "600", color: C.primary },

  // Empty
  empty:       { alignItems: "center", paddingVertical: 60, paddingHorizontal: 32 },
  emptyIcon: {
    width: 72, height: 72, borderRadius: 36,
    backgroundColor: C.surfaceAlt, alignItems: "center", justifyContent: "center", marginBottom: 16,
  },
  emptyTitle:  { ...ff(900), fontSize: 21, color: P.ink, marginTop: 16, marginBottom: 6 },
  emptySub:    { ...ff(500), fontSize: 15, color: P.sub, textAlign: "center", lineHeight: 21, marginBottom: 22 },
  emptyBtn: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: C.primary, borderRadius: 9999,
    paddingHorizontal: 24, paddingVertical: 13,
  },
  emptyBtnTxt: { fontSize: 14, fontWeight: "800", color: "#fff" },
  regularBtn:    { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, backgroundColor: C.primaryLight, marginLeft: "auto", marginRight: 8 },
  regularBtnTxt: { fontSize: 13, fontWeight: "800", color: C.primary },
}));

export default BookingsScreen;
