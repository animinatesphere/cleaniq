import React, { useState, useCallback, useContext } from "react";
import { statusView } from "../utils/bookingStatus";
import {
  View, Text, StyleSheet, SafeAreaView, FlatList,
  TouchableOpacity, ActivityIndicator, Platform, Image,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import {
  CalendarDays, Clock, MapPin, ChevronRight,
  ClipboardList, Plus, Repeat,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AuthContext, API_URL } from "../context/AuthContext";
import { C, cardShadow } from "../theme/flat";
import { tc, themed, ts } from "../theme/dark";
import { U, photoFor, useLayout } from "../theme/ui";

// Customer-facing wording for booking statuses (stored values stay the same).
const STATUS_LABEL = {
  Assigned: "Cleaner Assigned",
  Arrived: "Cleaner Arrived",
  Cleaning: "In Progress",
  Authorized: "Payment Authorised",
  "Completed - Unpaid": "Completed – Payment Due",
};

const STATUS_MAP = {
  Completed:     { color: C.success,  bg: C.successBg },
  Cancelled:     { color: C.error,    bg: C.errorBg },
  Cleaning:      { color: C.warning,  bg: C.warningBg },
  "In Progress": { color: C.warning,  bg: C.warningBg },
  Arrived:       { color: C.warning,  bg: C.warningBg },
  Assigned:      { color: C.info,     bg: C.infoBg },
  Pending:       { color: "#F59E0B",  bg: C.warningBg },
  Confirmed:     { color: C.purple,   bg: C.purpleBg },
  Authorized:    { color: "#06B6D4",  bg: "#ECFEFF" },
};

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "TBC";

const fmtShort = (d) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";

// One booking: its photo, status, when and where, price, and "Track" when the cleaner is on the way.
const BookingCard = ({ booking, onPress }) => {
  const meta = statusView(booking);
  const cleaner = (booking.assignedWorkerName || "").split(" ")[0];
  const live = (booking.status === "Assigned" && booking.jobOnTheWayTime) || ["Arrived", "In Progress", "Cleaning"].includes(booking.status);
  const time = booking.schedule?.preferredTime || booking.schedule?.time || "";
  return (
    <TouchableOpacity style={styles.nCard} onPress={onPress} activeOpacity={0.9} accessibilityRole="button" accessibilityLabel={`${booking.service}, ${meta.label}`}>
      {live && <Image source={photoFor(booking.service)} style={styles.nPhoto} resizeMode="cover" />}
      <View style={styles.nBody}>
        <View style={styles.nTop}>
          {!live && <Image source={photoFor(booking.service)} style={styles.nThumb} resizeMode="cover" />}
          <View style={{ flex: 1 }}>
            <View style={[styles.nPill, ts({ backgroundColor: meta.bg })]}><Text style={[styles.nPillTxt, ts({ color: meta.color })]}>{booking.status === "Assigned" && booking.jobOnTheWayTime ? "On the way" : meta.label}</Text></View>
            <Text style={styles.nTitle} numberOfLines={1}>{booking.service}</Text>
          </View>
          {booking.payment?.amount > 0 && <Text style={styles.nPrice}>£{Number(booking.payment.amount).toFixed(2)}</Text>}
        </View>
        <Text style={styles.nSub} numberOfLines={1}>{fmtDate(booking.schedule?.date)}{time ? ` · ${time}` : ""}{cleaner ? ` · ${cleaner}` : ""}</Text>
        <View style={styles.nAddr}><MapPin size={13} color={tc(U.faint)} /><Text style={styles.nAddrTxt} numberOfLines={1}>{booking.details?.address || "Address to follow"}</Text></View>
        {live && (
          <View style={styles.nTrack}><MapPin size={17} color="#fff" /><Text style={styles.nTrackTxt}>{booking.status === "Assigned" ? `Track ${cleaner || "your cleaner"}` : "See progress"}</Text></View>
        )}
      </View>
    </TouchableOpacity>
  );
};

const EmptyState = ({ label, onBook }) => (
  <View style={styles.empty}>
    <View style={styles.emptyIcon}>
      <ClipboardList size={30} color={tc(C.textMuted)} strokeWidth={1.5} />
    </View>
    <Text style={styles.emptyTitle}>{label}</Text>
    <Text style={styles.emptySub}>Your bookings will appear here once you've booked a clean.</Text>
    <TouchableOpacity style={styles.emptyBtn} onPress={onBook} activeOpacity={0.85}>
      <Plus size={16} color={tc("#fff")} />
      <Text style={styles.emptyBtnTxt}>Book a Clean</Text>
    </TouchableOpacity>
  </View>
);

const AuthGate = ({ navigation }) => (
  <SafeAreaView style={ts({ flex: 1, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", padding: 32 })}>
    <ClipboardList size={48} color={tc(C.textMuted)} strokeWidth={1.2} />
    <Text style={ts({ fontSize: 20, fontWeight: "800", color: "#111827", marginTop: 16, textAlign: "center" })}>Your bookings</Text>
    <Text style={ts({ fontSize: 13, color: C.textMuted, marginTop: 8, textAlign: "center", lineHeight: 20 })}>
      Book a clean now — no account needed.{"\n"}Sign in to view and manage past bookings.
    </Text>

    {/* Primary: start booking without login */}
    <TouchableOpacity
      onPress={() => navigation.navigate("Booking")}
      style={ts({ marginTop: 28, backgroundColor: C.primary, borderRadius: 999, paddingVertical: 14, paddingHorizontal: 40, flexDirection: "row", alignItems: "center", gap: 8 })}
      activeOpacity={0.85}
    >
      <Plus size={18} color={tc("#fff")} strokeWidth={2.5} />
      <Text style={ts({ color: "#fff", fontWeight: "800", fontSize: 15 })}>Book a Clean</Text>
    </TouchableOpacity>

    {/* Secondary: login to see past bookings */}
    <TouchableOpacity
      onPress={() => navigation.navigate("Login")}
      style={ts({ marginTop: 14, borderWidth: 1.5, borderColor: C.primary, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 40 })}
      activeOpacity={0.85}
    >
      <Text style={ts({ color: C.primary, fontWeight: "800", fontSize: 14 })}>Log In to View My Bookings</Text>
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
    } catch {} finally { setLoading(false); setRefreshing(false); }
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
          <Text style={styles.nHeadTitle}>Bookings</Text>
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
  root: { flex: 1, backgroundColor: U.bg },
  nHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8 },
  nHeadTitle: { fontSize: 30, fontWeight: "800", color: U.ink, letterSpacing: -0.5 },
  nNew: { flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 16, borderRadius: 12, backgroundColor: U.green },
  nNewTxt: { color: "#fff", fontSize: 14, fontWeight: "800" },
  nTabs: { flexDirection: "row", marginTop: 14, marginBottom: 12, padding: 4, borderRadius: 14, backgroundColor: U.card, borderWidth: 1, borderColor: U.line },
  nTab: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 11 },
  nTabOn: { backgroundColor: U.green },
  nTabTxt: { fontSize: 14, fontWeight: "700", color: U.sub },
  nTabTxtOn: { color: "#fff" },
  nCard: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line, overflow: "hidden", marginBottom: 12 },
  nPhoto: { width: "100%", height: 110 },
  nBody: { padding: 16 },
  nTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  nThumb: { width: 52, height: 52, borderRadius: 14 },
  nPill: { alignSelf: "flex-start", paddingVertical: 3, paddingHorizontal: 9, borderRadius: 999, marginBottom: 5 },
  nPillTxt: { fontSize: 11, fontWeight: "800" },
  nTitle: { fontSize: 17, fontWeight: "800", color: U.ink },
  nPrice: { fontSize: 17, fontWeight: "800", color: U.ink },
  nSub: { fontSize: 14, fontWeight: "500", color: U.sub, marginTop: 10 },
  nAddr: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 4 },
  nAddrTxt: { flex: 1, fontSize: 13, color: U.faint },
  nTrack: { marginTop: 14, height: 48, borderRadius: 14, backgroundColor: U.green, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  nTrackTxt: { color: "#fff", fontSize: 15, fontWeight: "800" },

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
  emptyTitle:  { fontSize: 17, fontWeight: "800", color: C.textDark, marginBottom: 8 },
  emptySub:    { fontSize: 13, color: C.textMuted, textAlign: "center", lineHeight: 20, marginBottom: 24 },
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
