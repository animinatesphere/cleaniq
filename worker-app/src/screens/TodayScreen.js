// Today: the first screen. The cleaner's next job with one big button for the next step, the rest
// of today, and new jobs near them. Pay is one small line at the top (Earnings has the details).
// Location sharing starts by itself from 90 minutes before a job (while the app is open) and stops
// when the job is finished.
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Alert, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import axios from "axios";
import { Bell, Wallet, ChevronRight, Clock, MapPin, Navigation, Flag, MessageSquare, KeyRound, PawPrint, Briefcase, Radio, CalendarDays } from "lucide-react-native";
import { API_URL } from "../context/AuthContext";
import useWork from "../hooks/useWork";
import { startSharing, sharingFor, onSharingChange, hereNow } from "../utils/liveLocation";
import { U, jobStart, timeOf, hoursOf, payOf, money, sameDay, dayLabel, untilText, firstName, addressOf, DONE } from "../theme/ui";
import { tc, themed, tcs } from "../theme/dark";

const AUTO_SHARE_MIN = 90; // location sharing starts this long before a job

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const say = (title, msg) => (Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg));

export default function TodayScreen({ navigation, route }) {
  const w = useWork({ wallet: true });
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const [sharing, setSharing] = useState(false);

  // Old links (notifications, offer page) that asked for a tab of the old home screen.
  useEffect(() => {
    const t = route?.params?.tab;
    if (t === "offers") navigation.navigate("JobsTab");
    else if (t === "payments") navigation.navigate("Earnings");
  }, [route?.params?.tab]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const iv = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(iv); }, []);

  const now = new Date();
  const mine = w.myJobs
    .filter((j) => !DONE.includes(j.status))
    .map((j) => ({ j, start: jobStart(j) }))
    .sort((a, b) => (a.start || 0) - (b.start || 0));
  const todays = mine.filter((x) => sameDay(x.start, now) || ["Arrived", "In Progress", "Cleaning"].includes(x.j.status));
  const next = todays[0] || mine.find((x) => x.start && x.start > now) || null;
  const later = todays.filter((x) => x !== next);
  const job = next?.j;

  // Share location by itself from 90 minutes before the next job until it's finished.
  useEffect(() => {
    const off = onSharingChange(() => setSharing(job ? sharingFor(job._id) : false));
    setSharing(job ? sharingFor(job._id) : false);
    if (!job || !next?.start || !w.workerInfo?.id) return off;
    const mins = (next.start - Date.now()) / 60000;
    const live = ["Arrived", "In Progress", "Cleaning"].includes(job.status) || job.jobOnTheWayTime;
    if ((mins <= AUTO_SHARE_MIN || live) && !sharingFor(job._id)) startSharing(w.workerInfo.id, job._id).catch(() => {});
    return off;
  }, [job?._id, job?.status, next?.start?.getTime?.()]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = async () => {
    if (!job) return;
    if (job.status === "Assigned" && !job.jobOnTheWayTime) {
      setBusy(true);
      try {
        const here = await hereNow().catch(() => null);
        const r = await axios.post(`${API_URL}/workers/jobs/${job._id}/on-the-way`, { workerId: w.workerInfo.id, ...(here || {}) });
        if (here) await startSharing(w.workerInfo.id, job._id);
        const eta = r.data?.eta;
        say("Customer told", eta ? `${firstName(job)} knows you're about ${eta.minutes} min away.` : `${firstName(job)} knows you're on the way.`);
        w.reload();
      } catch (e) {
        say("Couldn't tell the customer", e.response?.data?.error || "Please try again.");
      } finally { setBusy(false); }
      return;
    }
    if (job.status === "Assigned") {
      setBusy(true);
      try { await axios.post(`${API_URL}/workers/jobs/${job._id}/arrive`); w.reload(); navigation.navigate("AcceptedBookingDetail", { bookingId: job._id }); }
      catch (e) { say("Error", e.response?.data?.error || "Please try again."); }
      finally { setBusy(false); }
      return;
    }
    navigation.navigate("AcceptedBookingDetail", { bookingId: job._id });
  };
  const stepLabel = !job ? "" : job.status === "Assigned" ? (job.jobOnTheWayTime ? "I've arrived" : "I'm on my way") : "Open job";
  const StepIcon = !job ? Navigation : job.status === "Assigned" ? (job.jobOnTheWayTime ? Flag : Navigation) : ChevronRight;

  const wallet = w.wallet || {};
  const toBePaid = wallet.toBePaid ?? ((wallet.onHold || 0) + (wallet.balance || 0));
  const payDay = wallet.nextPayout?.date ? new Date(wallet.nextPayout.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "";
  const info = job?.details || {};
  const pet = /^y/i.test(String(info.hasPet || ""));
  const keyNote = info.keyAccess && !/home|in$/i.test(String(info.keyAccess)) ? String(info.keyAccess) : "";

  if (w.loading) return <View style={[s.root, s.center]}><ActivityIndicator size="large" color={tc(U.green)} /></View>;

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 30 }} refreshControl={<RefreshControl refreshing={w.refreshing} onRefresh={w.refresh} tintColor={tc(U.green)} />}>
        <View style={s.head}>
          <View style={{ flex: 1 }}>
            <Text style={s.date}>{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}</Text>
            <Text style={s.hello}>{greeting()}, {w.workerInfo?.firstName || "there"}</Text>
          </View>
          <TouchableOpacity style={s.bell} onPress={() => navigation.navigate("Notifications")} accessibilityLabel="Notifications">
            <Bell size={21} color={tc(U.ink)} />
            {w.unread > 0 && <View style={s.dot} />}
          </TouchableOpacity>
        </View>

        <TouchableOpacity style={s.payLine} onPress={() => navigation.navigate("Earnings")} accessibilityRole="button">
          <Wallet size={18} color={tc(U.green)} />
          <Text style={s.payTxt}>{money(toBePaid, 2)} to be paid</Text>
          <Text style={s.payDay}>{payDay}</Text>
          <ChevronRight size={15} color={tc(U.faint)} />
        </TouchableOpacity>

        <View style={s.secHead}>
          <Text style={s.sec}>{next && !sameDay(next.start, now) && !["Arrived", "In Progress", "Cleaning"].includes(job.status) ? "Your next job" : "Next job"}</Text>
          {todays.length > 0 && <Text style={s.secSide}>{todays.length} job{todays.length === 1 ? "" : "s"} today</Text>}
        </View>

        {job ? (
          <LinearGradient colors={tcs([U.green, U.greenDark])} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.next}>
            <TouchableOpacity activeOpacity={0.9} onPress={() => navigation.navigate("AcceptedBookingDetail", { bookingId: job._id })}>
              <View style={s.rowBetween}>
                <View style={s.glassPill}><Clock size={13} color="#fff" /><Text style={s.glassTxt}>{sameDay(next.start, now) ? timeOf(job) : `${dayLabel(next.start)} · ${timeOf(job)}`}{untilText(next.start) ? ` · ${untilText(next.start)}` : ""}</Text></View>
                {payOf(job) != null && <Text style={s.nextPay}>{money(payOf(job))}</Text>}
              </View>
              <Text style={s.nextSvc}>{job.service || "Cleaning"}</Text>
              <Text style={s.nextSub}>{firstName(job)}{hoursOf(job) ? ` · ${hoursOf(job)} hours` : ""}{job.details?.frequency && job.details.frequency !== "Once" ? ` · ${String(job.details.frequency).toLowerCase()}` : ""}</Text>
              <View style={s.addr}><MapPin size={17} color="#9FE0C2" /><Text style={s.addrTxt} numberOfLines={2}>{addressOf(job)}</Text></View>
              {(keyNote || pet) && (
                <View style={s.tags}>
                  {!!keyNote && <View style={s.glassPill}><KeyRound size={13} color="#fff" /><Text style={s.glassTxt} numberOfLines={1}>{keyNote}</Text></View>}
                  {pet && <View style={s.glassPill}><PawPrint size={13} color="#fff" /><Text style={s.glassTxt}>Pet in the home</Text></View>}
                </View>
              )}
            </TouchableOpacity>
            <View style={s.actions}>
              <TouchableOpacity style={[s.mainBtn, { backgroundColor: "#FFFFFF" }]} onPress={step} disabled={busy} accessibilityRole="button">
                {busy ? <ActivityIndicator color={U.green} /> : <><StepIcon size={18} color={U.green} /><Text style={[s.mainTxt, { color: U.green }]}>{stepLabel}</Text></>}
              </TouchableOpacity>
              <TouchableOpacity style={s.sideBtn} accessibilityLabel={`Message ${firstName(job)}`}
                onPress={() => navigation.navigate("ChatWithCustomer", { bookingId: job.bookingId, customerName: `${job.customer?.firstName || "Customer"} ${job.customer?.lastName || ""}`.trim() })}>
                <MessageSquare size={20} color="#fff" />
              </TouchableOpacity>
            </View>
            {sharing && <View style={s.live}><Radio size={13} color="#9FE0C2" /><Text style={s.liveTxt}>{firstName(job)} can see you on the map until the job is done</Text></View>}
          </LinearGradient>
        ) : (
          <View style={[s.card, s.empty]}>
            <CalendarDays size={26} color={tc(U.faint)} />
            <Text style={s.emptyTitle}>No jobs booked</Text>
            <Text style={s.emptySub}>New jobs near you are below. Accept one and it shows here.</Text>
          </View>
        )}

        {later.length > 0 && <Text style={[s.sec, s.secAlone]}>Later today</Text>}
        {later.map(({ j }) => (
          <TouchableOpacity key={j._id} style={[s.card, s.row]} onPress={() => navigation.navigate("AcceptedBookingDetail", { bookingId: j._id })}>
            <View style={s.timeCol}><Text style={s.time}>{timeOf(j)}</Text>{hoursOf(j) ? <Text style={s.small}>{hoursOf(j)} hrs</Text> : null}</View>
            <View style={s.vline} />
            <View style={{ flex: 1 }}><Text style={s.rowTitle} numberOfLines={1}>{j.service}</Text><Text style={s.small} numberOfLines={1}>{addressOf(j)}</Text></View>
            {payOf(j) != null && <Text style={s.rowPay}>{money(payOf(j))}</Text>}
          </TouchableOpacity>
        ))}

        <View style={[s.secHead, { marginTop: 22 }]}>
          <Text style={s.sec}>New jobs near you</Text>
          {w.offers.length > 0 && <TouchableOpacity onPress={() => navigation.navigate("JobsTab")}><Text style={s.link}>See all {w.offers.length}</Text></TouchableOpacity>}
        </View>
        {w.offers.length === 0 ? (
          <View style={[s.card, s.empty]}><Briefcase size={24} color={tc(U.faint)} /><Text style={s.emptySub}>No new jobs right now. We'll notify you when one comes in.</Text></View>
        ) : w.offers.slice(0, 3).map((o) => (
          <TouchableOpacity key={o._id} style={[s.card, s.row]} onPress={() => navigation.navigate("OfferDetail", { offerId: o._id, offer: o })}>
            <View style={s.offerIcon}><Briefcase size={20} color={tc(U.green)} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.rowTitle} numberOfLines={1}>{o.service}</Text>
              <Text style={s.small} numberOfLines={1}>{dayLabel(jobStart(o))} · {timeOf(o)}{o.offer?.distanceMiles != null ? ` · ${o.offer.distanceMiles} mi` : o.offer?.area ? ` · ${o.offer.area}` : ""}</Text>
            </View>
            <View style={{ alignItems: "flex-end" }}>{payOf(o) != null && <Text style={s.rowPay}>{money(payOf(o))}</Text>}{hoursOf(o) ? <Text style={s.small}>{hoursOf(o)} hrs</Text> : null}</View>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: U.bg },
  center: { alignItems: "center", justifyContent: "center" },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 8 },
  date: { fontSize: 15, fontWeight: "500", color: U.sub },
  hello: { fontSize: 27, fontWeight: "800", color: U.ink, letterSpacing: -0.5, marginTop: 2 },
  bell: { width: 44, height: 44, borderRadius: 14, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 9, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: U.red, borderWidth: 2, borderColor: U.card },
  payLine: { marginHorizontal: 20, marginTop: 14, flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 11, paddingHorizontal: 14, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, borderRadius: 14 },
  payTxt: { flex: 1, fontSize: 14, fontWeight: "700", color: U.ink },
  payDay: { fontSize: 14, fontWeight: "500", color: U.sub },
  secHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginHorizontal: 20, marginTop: 22, marginBottom: 10 },
  sec: { fontSize: 19, fontWeight: "800", color: U.ink },
  secAlone: { marginHorizontal: 20, marginTop: 22, marginBottom: 10 },
  secSide: { fontSize: 14, fontWeight: "600", color: U.sub },
  link: { fontSize: 14, fontWeight: "700", color: U.green },
  next: { marginHorizontal: 20, borderRadius: 24, padding: 18 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  glassPill: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.16)", maxWidth: 230 },
  glassTxt: { color: "#fff", fontSize: 12, fontWeight: "700" },
  nextPay: { color: "#fff", fontSize: 22, fontWeight: "800" },
  nextSvc: { color: "#fff", fontSize: 23, fontWeight: "800", marginTop: 12, letterSpacing: -0.3 },
  nextSub: { color: "rgba(255,255,255,0.85)", fontSize: 15, fontWeight: "500", marginTop: 3 },
  addr: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 12 },
  addrTxt: { flex: 1, color: "#fff", fontSize: 15, fontWeight: "600" },
  tags: { flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" },
  actions: { flexDirection: "row", gap: 10, marginTop: 16 },
  mainBtn: { flex: 1, height: 52, borderRadius: 15, backgroundColor: "#fff", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  mainTxt: { color: U.green, fontSize: 16, fontWeight: "800" },
  sideBtn: { width: 52, height: 52, borderRadius: 15, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center" },
  live: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12 },
  liveTxt: { flex: 1, color: "rgba(255,255,255,0.85)", fontSize: 12, fontWeight: "600" },
  card: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line, marginHorizontal: 20 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, paddingHorizontal: 16, marginBottom: 10 },
  timeCol: { width: 52, alignItems: "center" },
  time: { fontSize: 17, fontWeight: "800", color: U.ink },
  vline: { width: 1, alignSelf: "stretch", backgroundColor: U.line },
  rowTitle: { fontSize: 16, fontWeight: "700", color: U.ink },
  rowPay: { fontSize: 16, fontWeight: "800", color: U.ink },
  small: { fontSize: 13, fontWeight: "500", color: U.sub, marginTop: 2 },
  offerIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: U.mint, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", padding: 22, gap: 6 },
  emptyTitle: { fontSize: 16, fontWeight: "800", color: U.ink },
  emptySub: { fontSize: 14, color: U.sub, textAlign: "center", lineHeight: 20 },
}));
