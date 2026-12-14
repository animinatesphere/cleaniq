// Earnings: what's waiting to be paid, the next payout, a weekly chart from finished jobs, and
// recent jobs and payouts. Opened from the pay line on Today, or from Me.
import React, { useCallback, useContext, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Linking, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import axios from "axios";
import { ChevronLeft, CalendarDays, CheckCircle2, Clock, CreditCard, ChevronRight } from "lucide-react-native";
import { AuthContext, API_URL } from "../context/AuthContext";
import { U, payOf, money, DONE } from "../theme/ui";
import { tc, themed } from "../theme/dark";

const WEEKS = 7;
const short = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "");

export default function EarningsScreen({ navigation }) {
  const { workerInfo, logout } = useContext(AuthContext);
  const [data, setData] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  // Stripe Connect: finished jobs are sent to the cleaner's own Stripe account on their payday.
  const [stripe, setStripe] = useState(null);
  // Pay schedule: weekly (on the day they joined) or monthly (last day of the month). Older servers: null.
  const [plan, setPlan] = useState(null);
  const [saving, setSaving] = useState("");
  const [opening, setOpening] = useState(false);

  const load = useCallback(async () => {
    if (!workerInfo?.id) return;
    const id = workerInfo.id;
    const [wallet, upcoming, received, jobs] = await Promise.all([
      axios.get(`${API_URL}/payments/wallet/${id}`).then((r) => r.data).catch(() => ({})),
      axios.get(`${API_URL}/payments/upcoming-payments/${id}`).then((r) => r.data).catch(() => ({})),
      axios.get(`${API_URL}/payments/received/${id}`).then((r) => r.data).catch(() => ({})),
      axios.get(`${API_URL}/workers/jobs/my-jobs/${id}`).then((r) => r.data).catch(() => []),
    ]);
    axios.get(`${API_URL}/workers/me/pay-schedule`).then((r) => setPlan(r.data)).catch(() => setPlan(null));
    axios.get(`${API_URL}/workers/me/stripe`).then((r) => setStripe(r.data)).catch((e) => setStripe({ error: true, loggedOut: e?.response?.status === 401 }));
    setData({ wallet: wallet || {}, upcoming: upcoming || {}, received: received || {}, jobs: Array.isArray(jobs) ? jobs : [] });
    setRefreshing(false);
  }, [workerInfo?.id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Opens Stripe in the browser: to link (or finish linking) their account, or to see their Stripe payouts.
  const openStripe = async (kind) => {
    setOpening(true);
    try {
      const { data: r } = await axios.post(`${API_URL}/workers/me/stripe/${kind}`);
      if (r?.url) await Linking.openURL(r.url);
    } catch (e) {
      Alert.alert("Stripe", e?.response?.status === 401 ? "Your login has expired. Log out and log in again, then try once more." : e?.response?.data?.error || "Couldn't open Stripe. Please try again.");
    } finally {
      setOpening(false);
    }
  };
  const choose = async (schedule) => {
    if (!plan || plan.schedule === schedule || saving) return;
    setSaving(schedule);
    try {
      const { data: r } = await axios.put(`${API_URL}/workers/me/pay-schedule`, { schedule });
      setPlan(r);
      load();
    } catch (e) {
      Alert.alert("Pay schedule", e?.response?.status === 401 ? "Your login has expired. Log out and log in again, then try once more." : e?.response?.data?.error || "Couldn't change it. Please try again.");
    } finally { setSaving(""); }
  };
  const payText = plan ? (plan.schedule === "monthly" ? "on the last day of each month" : `every ${plan.weeklyText.replace(/^Every /, "")}`) : "on your payday";
  const planCard = !plan ? null : (
    <View style={[s.card, { padding: 18 }]}>
      <Text style={s.cardTitle}>How often you're paid</Text>
      <View style={s.planRow} accessibilityRole="radiogroup">
        {[["weekly", "Weekly", plan.weeklyText], ["monthly", "Monthly", "Last day of the month"]].map(([key, label, sub]) => {
          const on = plan.schedule === key;
          return (
            <TouchableOpacity key={key} style={[s.planBtn, on && s.planOn]} onPress={() => choose(key)} disabled={!!saving} accessibilityRole="radio" accessibilityState={{ checked: on }}>
              {saving === key ? <ActivityIndicator color={tc(U.green)} /> : <>
                <Text style={[s.planLabel, on && s.planLabelOn]}>{label}</Text>
                <Text style={[s.small, on && { color: tc(U.green) }]}>{sub}</Text>
              </>}
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={[s.small, { marginTop: 10 }]}>Jobs finished at least {plan.cutoffHours || 48} hours before payday are paid that day; later ones go into the next payday.{plan.nextPayday ? ` Next payday: ${short(plan.nextPayday)}.` : ""}</Text>
    </View>
  );
  const stripeReady = !!stripe?.payoutsEnabled;
  const stripeCard = !stripe ? null : (
    <TouchableOpacity style={[s.card, s.stripe]} activeOpacity={0.85} disabled={opening || (stripe.error && !stripe.loggedOut)} onPress={() => (stripe.loggedOut
      ? Alert.alert("Log in again", "You'll go to the login screen. Log in with your usual email and password, then come back to Earnings.", [{ text: "Not now", style: "cancel" }, { text: "Log in again", onPress: () => logout() }])
      : openStripe(stripeReady ? "dashboard" : "link"))} accessibilityRole="button">
      <View style={[s.stripeIcon, { backgroundColor: stripeReady ? "#635BFF" : "#635BFF1A" }]}><CreditCard size={20} color={stripeReady ? "#fff" : "#635BFF"} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.itemTitle}>{stripe.error ? "Stripe" : stripeReady ? "Paid by Stripe" : stripe.linked ? "Finish linking Stripe" : "Get paid by Stripe"}</Text>
        <Text style={s.small}>
          {stripe.loggedOut ? "Your login has expired. Tap here to log in again, so you can choose your payday and get paid by Stripe."
            : stripe.error ? "Couldn't check Stripe right now. Pull down to try again."
            : stripeReady ? `Your pay is sent to your Stripe account ${payText}. Tap to see your Stripe payouts.`
            : stripe.linked ? "Stripe needs a few more details before it can pay you. Tap to finish."
            : `Link your Stripe account and you're paid automatically ${payText}.`}
        </Text>
      </View>
      {opening ? <ActivityIndicator color={tc(U.green)} /> : !stripe.error && <ChevronRight size={20} color={tc(U.sub)} />}
    </TouchableOpacity>
  );

  if (!data) return <View style={[s.root, s.center]}><ActivityIndicator size="large" color={tc(U.green)} /></View>;
  const w = data.wallet;
  const toBePaid = w.toBePaid ?? ((w.onHold || 0) + (w.balance || 0));
  const next = w.nextPayout || (data.upcoming.nextPayoutDate ? { date: data.upcoming.nextPayoutDate, amount: data.upcoming.totalEarnings } : null);

  // Pay per job from the payout records (waiting and paid), for jobs saved without an hourly rate.
  const payoutFor = {};
  [...(data.upcoming.jobsList || []), ...(data.received.payments || []).flatMap((p) => p.completedJobs || [])]
    .forEach((j) => { if (j?.bookingId) payoutFor[j.bookingId] = Number(j.amount) || 0; });
  // Weekly totals from finished jobs (Monday to Sunday), oldest first.
  const finished = data.jobs.filter((j) => DONE.includes(j.status) && j.status !== "Cancelled");
  const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const from = new Date(monday); from.setDate(monday.getDate() - (WEEKS - 1 - i) * 7);
    const to = new Date(from); to.setDate(from.getDate() + 7);
    const total = finished.filter((j) => { const d = new Date(j.jobEndTime || j.schedule?.date || 0); return d >= from && d < to; }).reduce((n, j) => n + (payOf(j) || payoutFor[j.bookingId] || 0), 0);
    return { from, total };
  });
  const top = Math.max(1, ...weeks.map((x) => x.total));

  const recent = [
    ...(data.upcoming.jobsList || []).map((j) => ({ title: j.service || "Cleaning", sub: short(j.completedDate), amount: j.amount, state: "Waiting", at: j.completedDate })),
    ...(data.received.payments || []).map((p) => ({ title: p.paidVia === "stripe" ? "Paid to your Stripe" : "Payout to your bank", sub: short(p.completedAt), amount: p.amount, state: "Paid", at: p.completedAt })),
  ].sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0)).slice(0, 15);

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={tc(U.green)} />}>
        <View style={s.head}>
          <TouchableOpacity style={s.back} onPress={() => navigation.goBack()} accessibilityLabel="Back"><ChevronLeft size={22} color={tc(U.ink)} /></TouchableOpacity>
          <Text style={s.title}>Earnings</Text>
        </View>

        <View style={s.card}>
          <View style={{ padding: 20 }}>
            <Text style={s.label}>To be paid</Text>
            <Text style={s.big}>{money(toBePaid, 2)}</Text>
            {next?.date ? <View style={s.nextRow}><CalendarDays size={16} color={tc(U.green)} /><Text style={s.nextTxt}>Next payout {short(next.date)}{next.amount ? ` · ${money(next.amount, 2)}` : ""}</Text></View> : <Text style={s.small}>Finished jobs are paid out automatically.</Text>}
            {w.overdue > 0 && <Text style={[s.small, { marginTop: 6 }]}>{money(w.overdue, 2)} from earlier jobs is being checked by the office. They'll confirm it with you.</Text>}
          </View>
          <View style={s.strip}>
            {[["This month", money(w.earnedThisMonth || 0)], ["Paid out", money(w.withdrawn || 0)], ["Jobs done", String(w.jobsDone ?? finished.length)]].map(([k, v], i) => (
              <View key={k} style={[s.stripCell, i > 0 && s.stripLine]}><Text style={s.small}>{k}</Text><Text style={s.stripVal}>{v}</Text></View>
            ))}
          </View>
        </View>

        {planCard}
        {stripeCard}

        <View style={[s.card, { padding: 18 }]}>
          <View style={s.rowBetween}><Text style={s.cardTitle}>Last {WEEKS} weeks</Text><Text style={s.small}>£ per week</Text></View>
          <View style={s.chart} accessibilityLabel={`Weekly earnings: ${weeks.map((x) => money(x.total)).join(", ")}`}>
            {weeks.map((x, i) => (
              <View key={i} style={s.barCol}>
                <Text style={s.barVal}>{x.total ? money(x.total) : ""}</Text>
                <View style={[s.bar, { height: `${Math.max(4, (x.total / top) * 78)}%`, backgroundColor: tc(i === WEEKS - 1 ? U.green : "#CDE9FB", "bg") }]} />
                <Text style={s.barDay}>{x.from.getDate()}/{x.from.getMonth() + 1}</Text>
              </View>
            ))}
          </View>
        </View>

        <Text style={s.sec}>Recent</Text>
        <View style={s.card}>
          {recent.length === 0 ? <Text style={[s.small, { padding: 18 }]}>Nothing yet. Finished jobs show here.</Text> : recent.map((r, i) => (
            <View key={i} style={[s.item, i > 0 && s.itemLine]}>
              {r.state === "Paid" ? <CheckCircle2 size={20} color={tc(U.green)} /> : <Clock size={20} color={tc(U.amber)} />}
              <View style={{ flex: 1 }}><Text style={s.itemTitle}>{r.title}</Text><Text style={s.small}>{r.sub}</Text></View>
              <View style={{ alignItems: "flex-end" }}><Text style={s.itemAmt}>{money(r.amount, 2)}</Text><Text style={[s.state, { color: tc(r.state === "Paid" ? U.green : U.amber) }]}>{r.state}</Text></View>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: U.bg },
  center: { alignItems: "center", justifyContent: "center" },
  head: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingTop: 8, marginBottom: 6 },
  back: { width: 40, height: 40, borderRadius: 12, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, fontWeight: "800", color: U.ink, letterSpacing: -0.5 },
  card: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line, marginHorizontal: 20, marginTop: 12, overflow: "hidden" },
  label: { fontSize: 14, fontWeight: "600", color: U.sub },
  big: { fontSize: 40, fontWeight: "800", color: U.ink, letterSpacing: -1, marginTop: 2 },
  nextRow: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 8 },
  nextTxt: { fontSize: 14, fontWeight: "600", color: U.green },
  small: { fontSize: 13, fontWeight: "500", color: U.sub },
  strip: { flexDirection: "row", borderTopWidth: 1, borderTopColor: U.line },
  stripCell: { flex: 1, paddingVertical: 14, paddingHorizontal: 16 },
  stripLine: { borderLeftWidth: 1, borderLeftColor: U.line },
  stripVal: { fontSize: 17, fontWeight: "800", color: U.ink, marginTop: 2 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  cardTitle: { fontSize: 16, fontWeight: "800", color: U.ink },
  chart: { flexDirection: "row", alignItems: "flex-end", gap: 8, height: 150, marginTop: 14 },
  barCol: { flex: 1, height: "100%", justifyContent: "flex-end", alignItems: "center" },
  barVal: { fontSize: 10, fontWeight: "700", color: U.sub, marginBottom: 4 },
  bar: { width: "100%", borderRadius: 8 },
  barDay: { fontSize: 10, fontWeight: "600", color: U.faint, marginTop: 5 },
  sec: { fontSize: 18, fontWeight: "800", color: U.ink, marginHorizontal: 20, marginTop: 22 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  itemLine: { borderTopWidth: 1, borderTopColor: U.line },
  itemTitle: { fontSize: 15, fontWeight: "700", color: U.ink },
  itemAmt: { fontSize: 15, fontWeight: "800", color: U.ink },
  state: { fontSize: 12, fontWeight: "700", marginTop: 2 },
  planRow: { flexDirection: "row", gap: 10, marginTop: 12 },
  planBtn: { flex: 1, minHeight: 64, justifyContent: "center", borderRadius: 14, borderWidth: 1.5, borderColor: U.line, paddingVertical: 12, paddingHorizontal: 14 },
  planOn: { borderColor: U.green, backgroundColor: U.mint },
  planLabel: { fontSize: 16, fontWeight: "800", color: U.ink },
  planLabelOn: { color: U.green },
  stripe: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  stripeIcon: { width: 42, height: 42, borderRadius: 12, alignItems: "center", justifyContent: "center" },
}));
