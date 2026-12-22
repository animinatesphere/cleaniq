// Payments: the customer's transaction history, from their bookings. Money taken, card holds
// (one-off cleans are held and taken after the clean), refunds, failed payments and the next
// regular-clean charges. Tap one to open the booking.
import { useState, useCallback, useMemo } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import { ChevronLeft, Receipt } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_URL } from "../context/AuthContext";
import { tc, themed } from "../theme/dark";
import { ff } from "../theme/fonts";
import { P, H1, Note } from "../components/flow/ui";
import ServiceArt, { artFor } from "../components/flow/ServiceArt";

const PAID = ["Completed", "Paid", "Captured", "Refunded", "Partially refunded"];
const money = (n) => `£${Number(n || 0).toFixed(2)}`;
const day = (d) => new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
const monthOf = (d) => new Date(d).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const at = (...ds) => ds.find((d) => d && !Number.isNaN(new Date(d).getTime()));

const KIND = {
  paid:     { label: "Paid",              color: "#0A7A4F" },
  held:     { label: "Card held",         color: "#0B6FA4" },
  refund:   { label: "Refunded",          color: "#0A7A4F" },
  failed:   { label: "Payment needed",    color: "#B42318" },
  waiting:  { label: "Waiting for payment", color: "#9A6700" },
  upcoming: { label: "Charged 24h before", color: "#5B6A63" },
  processing: { label: "Processing",      color: "#0B6FA4" },
};

/** One booking → its lines in the history (a refund is a line of its own). */
export function linesFor(b) {
  if (!b || b.noPaymentRequired || b.isShift) return [];
  const p = b.payment || {};
  const amount = Number(p.amount || 0);
  if (!(amount > 0)) return [];
  const base = { booking: b, service: b.service || "Cleaning", ref: b.bookingId };
  const out = [];
  if (PAID.includes(p.status)) {
    out.push({ ...base, key: `${b._id}-p`, kind: "paid", amount, when: at(p.capturedAt, p.authorizedAt, b.updatedAt, b.createdAt), fee: Number(b.meta?.setupFee || 0) });
  } else if (p.status === "Authorized") {
    out.push({ ...base, key: `${b._id}-h`, kind: "held", amount, when: at(p.authorizedAt, b.createdAt) });
  } else if (p.status === "Processing") {
    out.push({ ...base, key: `${b._id}-x`, kind: "processing", amount, when: at(b.createdAt) });
  } else if (b.status === "Cancelled") {
    return [];
  } else if (p.status === "Failed") {
    out.push({ ...base, key: `${b._id}-f`, kind: "failed", amount, when: at(p.failedAt, b.createdAt) });
  } else if (p.chargeOnArrival || b.meta?.subscriptionId) {
    out.push({ ...base, key: `${b._id}-u`, kind: "upcoming", amount, when: at(b.schedule?.date, b.createdAt), future: true });
  } else {
    out.push({ ...base, key: `${b._id}-w`, kind: "waiting", amount, when: at(b.createdAt) });
  }
  const r = b.meta?.refund;
  if (r && r.status === "Refunded" && Number(r.amount) > 0) {
    out.push({ ...base, key: `${b._id}-r`, kind: "refund", amount: -Number(r.amount), when: at(r.at, b.updatedAt) });
  }
  return out;
}

function Line({ item, onPress, last }) {
  const k = KIND[item.kind];
  const { art, bg } = artFor(item.service);
  const sub = [day(item.when), item.ref].filter(Boolean).join(" · ");
  return (
    <TouchableOpacity style={[s.line, !last && s.lineBorder]} onPress={onPress} activeOpacity={0.75} accessibilityRole="button"
      accessibilityLabel={`${item.service}, ${k.label}, ${money(Math.abs(item.amount))}, ${sub}`}>
      <ServiceArt art={art} bg={bg} size={46} style={s.art} />
      <View style={{ flex: 1 }}>
        <Text style={s.lineTitle} numberOfLines={1}>{item.kind === "refund" ? `Refund · ${item.service}` : item.service}</Text>
        <Text style={s.lineSub} numberOfLines={1}>{sub}</Text>
        {item.fee > 0 ? <Text style={s.lineSub}>Includes {money(item.fee)} set-up fee</Text> : null}
      </View>
      <View style={{ alignItems: "flex-end" }}>
        <Text style={[s.amount, item.kind === "refund" && { color: "#0A7A4F" }]}>{item.amount < 0 ? `+${money(-item.amount)}` : money(item.amount)}</Text>
        <Text style={[s.kind, { color: tc(k.color) }]}>{k.label}</Text>
      </View>
    </TouchableOpacity>
  );
}

export default function PaymentsScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const [state, setState] = useState({ loading: true, bookings: [], error: "" });
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const res = await fetch(`${API_URL}/customer-bookings`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error("load");
      const list = await res.json();
      setState({ loading: false, bookings: Array.isArray(list) ? list : [], error: "" });
    } catch {
      setState((x) => ({ ...x, loading: false, error: "Couldn't load your payments. Pull down to try again." }));
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const { upcoming, months, yearTotal, year } = useMemo(() => {
    const all = state.bookings.flatMap(linesFor);
    const up = all.filter((x) => x.future).sort((a, b) => new Date(a.when) - new Date(b.when)).slice(0, 4);
    const done = all.filter((x) => !x.future).sort((a, b) => new Date(b.when) - new Date(a.when));
    const groups = [];
    for (const x of done) {
      const m = monthOf(x.when);
      if (!groups.length || groups[groups.length - 1].month !== m) groups.push({ month: m, items: [] });
      groups[groups.length - 1].items.push(x);
    }
    const y = new Date().getFullYear();
    const total = done.filter((x) => new Date(x.when).getFullYear() === y && (x.kind === "paid" || x.kind === "refund")).reduce((n, x) => n + x.amount, 0);
    return { upcoming: up, months: groups, yearTotal: total, year: y };
  }, [state.bookings]);

  const open = (b) => navigation.navigate("BookingDetail", { booking: b, bookingId: b._id });
  const empty = !state.loading && !state.error && !upcoming.length && !months.length;

  return (
    <View style={s.root}>
      <View style={{ paddingTop: insets.top }}>
        <TouchableOpacity style={s.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back">
          <ChevronLeft size={23} color={tc(P.ink)} strokeWidth={2.6} /><Text style={s.backTxt}>Back</Text>
        </TouchableOpacity>
      </View>
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} tintColor={tc(P.green)} />}>
        <H1>Payments</H1>
        <Text style={s.lead}>Everything you've paid Cleaniq Services, and any refunds.</Text>

        {state.loading ? <ActivityIndicator style={{ marginTop: 40 }} color={tc(P.green)} /> : null}
        {state.error ? <Note>{state.error}</Note> : null}

        {!state.loading && !empty && (
          <View style={s.total}>
            <Text style={s.totalLabel}>Paid in {year}</Text>
            <Text style={s.totalValue}>{money(Math.max(0, yearTotal))}</Text>
            <Text style={s.totalNote}>After refunds. Card holds are taken after your clean.</Text>
          </View>
        )}

        {upcoming.length > 0 && (
          <>
            <Text style={s.month}>Coming up</Text>
            <View style={s.card}>{upcoming.map((x, i) => <Line key={x.key} item={x} last={i === upcoming.length - 1} onPress={() => open(x.booking)} />)}</View>
          </>
        )}

        {months.map((g) => (
          <View key={g.month}>
            <Text style={s.month}>{g.month}</Text>
            <View style={s.card}>{g.items.map((x, i) => <Line key={x.key} item={x} last={i === g.items.length - 1} onPress={() => open(x.booking)} />)}</View>
          </View>
        ))}

        {empty && (
          <View style={s.empty}>
            <View style={s.emptyIcon}><Receipt size={30} color={tc(P.green)} /></View>
            <Text style={s.emptyTitle}>No payments yet</Text>
            <Text style={s.emptySub}>When you book a clean, your payments will show here.</Text>
          </View>
        )}

        {!state.loading && !empty && (
          <Note>Card held means the money is reserved on your card and taken after your clean. Refunds can take 5 to 10 days to show on your bank statement.</Note>
        )}
      </ScrollView>
    </View>
  );
}

const s = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  back: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, paddingHorizontal: 12, alignSelf: "flex-start" },
  backTxt: { ...ff(700), fontSize: 16, color: P.ink },
  content: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 48, width: "100%", maxWidth: 680, alignSelf: "center" },
  lead: { ...ff(500), fontSize: 16, lineHeight: 23, color: P.sub, marginTop: 8 },
  total: { backgroundColor: P.mint, borderRadius: 20, padding: 18, marginTop: 20 },
  totalLabel: { ...ff(700), fontSize: 14.5, color: "#0A4A35" },
  totalValue: { ...ff(900), fontSize: 34, color: P.ink, marginTop: 2, letterSpacing: -0.5 },
  totalNote: { ...ff(500), fontSize: 13.5, color: "#0A4A35", marginTop: 4 },
  month: { ...ff(800), fontSize: 15, color: P.sub, marginTop: 24, marginBottom: 8, marginLeft: 4 },
  card: { backgroundColor: P.card, borderRadius: 20, overflow: "hidden" },
  line: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, paddingHorizontal: 14 },
  lineBorder: { borderBottomWidth: 1, borderBottomColor: P.line },
  art: { borderRadius: 12, overflow: "hidden" },
  lineTitle: { ...ff(700), fontSize: 15.5, color: P.ink },
  lineSub: { ...ff(500), fontSize: 13, color: P.sub, marginTop: 2 },
  amount: { ...ff(800), fontSize: 16, color: P.ink },
  kind: { ...ff(700), fontSize: 12.5, marginTop: 3 },
  empty: { alignItems: "center", marginTop: 50, paddingHorizontal: 20 },
  emptyIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: P.mint, alignItems: "center", justifyContent: "center" },
  emptyTitle: { ...ff(900), fontSize: 21, color: P.ink, marginTop: 14 },
  emptySub: { ...ff(500), fontSize: 15, lineHeight: 21, color: P.sub, marginTop: 6, textAlign: "center" },
}));
