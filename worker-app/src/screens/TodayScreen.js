// Home: the first screen (new design, white and green). New jobs near the cleaner as cards they can
// turn down or open, their next job with one big button for the next step, the rest of today, their
// pay, a few house rules, and a way to message Cleaniq Services.
// Location sharing starts by itself from 90 minutes before a job (while the app is open) and stops
// when the job is finished.
import React, { useEffect, useState } from "react";
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Alert, Platform, Image } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import axios from "axios";
import { Bell, ChevronRight, Clock, MapPin, Navigation, Flag, MessageSquare, KeyRound, PawPrint, Briefcase, Radio, CalendarDays, HelpCircle } from "lucide-react-native";
import { API_URL } from "../context/AuthContext";
import useWork from "../hooks/useWork";
import { startSharing, sharingFor, onSharingChange, hereNow } from "../utils/liveLocation";
import { U, jobStart, timeOf, hoursOf, payOf, money, sameDay, dayLabel, untilText, firstName, addressOf, DONE } from "../theme/ui";
import { tc, themed, isDark } from "../theme/dark";
import { ff } from "../theme/fonts";
import ServiceArt, { artFor } from "../components/ServiceArt";

const AUTO_SHARE_MIN = 90; // location sharing starts this long before a job

const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
};
const ask = (title, msg, yes, onYes) => {
  if (Platform.OS === "web") { if (window.confirm(`${title}\n${msg}`)) onYes(); return; }
  Alert.alert(title, msg, [{ text: "Keep it", style: "cancel" }, { text: yes, style: "destructive", onPress: onYes }]);
};
const say = (title, msg) => (Platform.OS === "web" ? window.alert(`${title}\n${msg}`) : Alert.alert(title, msg));

export default function TodayScreen({ navigation, route }) {
  const w = useWork({ wallet: true });
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [turning, setTurning] = useState(null);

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
  // Turn down a new job from its card (same as Turn down on the job page).
  const turnDown = (o) => ask("Turn down this job?", `${o.service || "This job"} won't be offered to you again.`, "Turn down", async () => {
    setTurning(o._id);
    try { await axios.post(`${API_URL}/workers/jobs/${o._id}/reject`, { workerId: w.workerInfo.id }); await w.reload(); }
    catch (e) { say("Couldn't turn it down", e.response?.data?.error || "Please try again."); }
    finally { setTurning(null); }
  });
  const stepLabel = !job ? "" : job.status === "Assigned" ? (job.jobOnTheWayTime ? "I've arrived" : "I'm on my way") : "Open job";
  const StepIcon = !job ? Navigation : job.status === "Assigned" ? (job.jobOnTheWayTime ? Flag : Navigation) : ChevronRight;

  const wallet = w.wallet || {};
  const toBePaid = wallet.toBePaid ?? ((wallet.onHold || 0) + (wallet.balance || 0));
  const payDay = wallet.nextPayout?.date ? new Date(wallet.nextPayout.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "";
  const info = job?.details || {};
  const pet = /^y/i.test(String(info.hasPet || ""));
  const keyNote = info.keyAccess && !/home|in$/i.test(String(info.keyAccess)) ? String(info.keyAccess) : "";

  if (w.loading) return <View style={[s.root, s.center]}><ActivityIndicator size="large" color={tc(U.green)} /></View>;

  const n = w.offers.length;
  const liveNow = job && ["Arrived", "In Progress", "Cleaning"].includes(job.status);
  const logo = isDark() ? require("../../assets/logo-light.png") : require("../../assets/logo-dark.png");
  const areaOf = (o) => (o.offer?.distanceMiles != null ? `${o.offer.distanceMiles} mi away` : o.offer?.area || o.details?.postcode?.split(" ")[0] || "");

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 34 }} refreshControl={<RefreshControl refreshing={w.refreshing} onRefresh={w.refresh} tintColor={tc(U.green)} />}>
        <View style={s.head}>
          <Image source={logo} style={s.logo} resizeMode="contain" accessibilityLabel="Cleaniq Services" />
          <TouchableOpacity style={s.payPill} onPress={() => navigation.navigate("Earnings")} accessibilityRole="button" accessibilityLabel={`${money(toBePaid, 2)} to be paid. See my pay`}>
            <Text style={s.payPillTxt}>{money(toBePaid, 2)}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.bell} onPress={() => navigation.navigate("Notifications")} accessibilityLabel="Notifications">
            <Bell size={21} color={tc(U.ink)} />
            {w.unread > 0 && <View style={s.dot} />}
          </TouchableOpacity>
        </View>

        <Text style={s.hello}>{greeting()}, {w.workerInfo?.firstName || "there"}</Text>
        <Text style={s.lead}>
          {n > 0 ? <>you have <Text style={s.leadStrong}>{n} new job{n === 1 ? "" : "s"}</Text> near you</> : "no new jobs right now. We'll notify you when one comes in."}
        </Text>

        {n > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.rail} snapToInterval={312} decelerationRate="fast">
            {w.offers.slice(0, 10).map((o) => {
              const a = artFor(o.service);
              const chips = [areaOf(o), hoursOf(o) ? `${hoursOf(o)} hrs` : "", o.details?.frequency && o.details.frequency !== "Once" ? String(o.details.frequency) : ""].filter(Boolean);
              return (
                <View key={o._id} style={s.offer}>
                  <TouchableOpacity style={s.offerTop} activeOpacity={0.85} onPress={() => navigation.navigate("OfferDetail", { offerId: o._id, offer: o })}>
                    <View style={[s.tile, { backgroundColor: a.bg }]}><ServiceArt art={a.art} size={74} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      {payOf(o) != null && <Text style={s.offerPay}>{money(payOf(o), 2)}</Text>}
                      <Text style={s.offerSvc} numberOfLines={2}>{o.service || "Cleaning"}</Text>
                      <Text style={s.offerWhen} numberOfLines={1}>{dayLabel(jobStart(o))} · {timeOf(o)}</Text>
                      <View style={s.chips}>{chips.slice(0, 2).map((c) => <Text key={c} style={s.chip} numberOfLines={1}>{c}</Text>)}</View>
                    </View>
                  </TouchableOpacity>
                  <View style={s.offerBtns}>
                    <TouchableOpacity style={[s.offerBtn, s.offerBtnLeft]} onPress={() => turnDown(o)} disabled={turning === o._id} accessibilityRole="button">
                      {turning === o._id ? <ActivityIndicator color={tc(U.ink)} /> : <Text style={s.offerBtnTxt}>Turn down</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity style={s.offerBtn} onPress={() => navigation.navigate("OfferDetail", { offerId: o._id, offer: o })} accessibilityRole="button">
                      <Text style={[s.offerBtnTxt, { color: tc(U.green), ...ff(800) }]}>See job</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}
        {n > 0 && <TouchableOpacity onPress={() => navigation.navigate("JobsTab")} style={s.linkWrap}><Text style={s.link}>See all {n} new job{n === 1 ? "" : "s"}</Text></TouchableOpacity>}

        <View style={s.secHead}>
          <Text style={s.sec}>{next && !sameDay(next.start, now) && !liveNow ? "Your next job" : "Today"}</Text>
          {todays.length > 0 && <Text style={s.secSide}>{todays.length} job{todays.length === 1 ? "" : "s"} today</Text>}
        </View>

        {job ? (
          <View style={s.next}>
            <TouchableOpacity activeOpacity={0.85} onPress={() => navigation.navigate("AcceptedBookingDetail", { bookingId: job._id })}>
              <View style={s.rowBetween}>
                <View style={s.whenRow}><Clock size={15} color={tc(U.green)} /><Text style={s.nextWhen}>{sameDay(next.start, now) ? timeOf(job) : `${dayLabel(next.start)} · ${timeOf(job)}`}</Text></View>
                {payOf(job) != null && <Text style={s.nextPay}>{money(payOf(job))}</Text>}
              </View>
              {!!untilText(next.start) && <Text style={s.until}>{untilText(next.start)}</Text>}
              <Text style={s.nextSvc}>{job.service || "Cleaning"}</Text>
              <Text style={s.nextSub}>{firstName(job)}{hoursOf(job) ? ` · ${hoursOf(job)} hours` : ""}{job.details?.frequency && job.details.frequency !== "Once" ? ` · ${String(job.details.frequency).toLowerCase()}` : ""}</Text>
              <View style={s.addr}><MapPin size={16} color={tc(U.sub)} /><Text style={s.addrTxt} numberOfLines={2}>{addressOf(job)}</Text></View>
              {(keyNote || pet) && (
                <View style={s.tags}>
                  {!!keyNote && <View style={s.tag}><KeyRound size={13} color={tc(U.ink)} /><Text style={s.tagTxt} numberOfLines={1}>{keyNote}</Text></View>}
                  {pet && <View style={s.tag}><PawPrint size={13} color={tc(U.ink)} /><Text style={s.tagTxt}>Pet in the home</Text></View>}
                </View>
              )}
            </TouchableOpacity>
            <View style={s.actions}>
              <TouchableOpacity style={s.mainBtn} onPress={step} disabled={busy} accessibilityRole="button">
                {busy ? <ActivityIndicator color="#fff" /> : <><StepIcon size={18} color="#fff" /><Text style={s.mainTxt}>{stepLabel}</Text></>}
              </TouchableOpacity>
              <TouchableOpacity style={s.sideBtn} accessibilityRole="button" accessibilityLabel={`Message ${firstName(job)}`}
                onPress={() => navigation.navigate("ChatWithCustomer", { bookingId: job.bookingId, customerName: `${job.customer?.firstName || "Customer"} ${job.customer?.lastName || ""}`.trim() })}>
                <MessageSquare size={18} color={tc(U.ink)} /><Text style={s.sideTxt}>Message</Text>
              </TouchableOpacity>
            </View>
            {sharing && <View style={s.live}><Radio size={13} color={tc(U.green)} /><Text style={s.liveTxt}>{firstName(job)} can see you on the map until the job is done</Text></View>}
          </View>
        ) : (
          <View style={s.empty}>
            <CalendarDays size={26} color={tc(U.faint)} />
            <Text style={s.emptyTitle}>No jobs booked</Text>
            <Text style={s.emptySub}>Accept a new job and it shows here.</Text>
          </View>
        )}

        {later.length > 0 && <Text style={[s.sec, s.secAlone]}>Later today</Text>}
        {later.map(({ j }) => (
          <TouchableOpacity key={j._id} style={s.row} onPress={() => navigation.navigate("AcceptedBookingDetail", { bookingId: j._id })}>
            <View style={s.timeCol}><Text style={s.time}>{timeOf(j)}</Text>{hoursOf(j) ? <Text style={s.small}>{hoursOf(j)} hrs</Text> : null}</View>
            <View style={s.vline} />
            <View style={{ flex: 1 }}><Text style={s.rowTitle} numberOfLines={1}>{j.service}</Text><Text style={s.small} numberOfLines={1}>{addressOf(j)}</Text></View>
            {payOf(j) != null && <Text style={s.rowPay}>{money(payOf(j))}</Text>}
          </TouchableOpacity>
        ))}
        <TouchableOpacity onPress={() => navigation.navigate("ScheduleTab")} style={s.linkWrap}><Text style={s.link}>See all my jobs</Text></TouchableOpacity>

        <Text style={[s.sec, s.secAlone]}>Your pay</Text>
        <View style={s.payGrid}>
          <View style={s.payBox}><Text style={s.payLabel}>To be paid</Text><Text style={s.payBig}>{money(toBePaid, 2)}</Text></View>
          <View style={s.payBox}><Text style={s.payLabel}>Next payday</Text><Text style={s.payBig} numberOfLines={1} adjustsFontSizeToFit>{payDay || "—"}</Text></View>
        </View>
        <TouchableOpacity style={s.outlineBtn} onPress={() => navigation.navigate("Earnings")} accessibilityRole="button"><Text style={s.outlineTxt}>See my pay</Text></TouchableOpacity>

        <Text style={[s.sec, s.secAlone]}>Good to know</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.rail}>
          <TouchableOpacity style={[s.tip, { backgroundColor: tc("#FFF0C2", "bg") }]} onPress={() => navigation.navigate("PersonalPreferences")} activeOpacity={0.85}>
            <Text style={s.tipTitle}>Want oven jobs?</Text>
            <Text style={s.tipTxt}>Turn on Oven cleaning in Personal preferences.</Text>
          </TouchableOpacity>
          <View style={[s.tip, { backgroundColor: tc("#D5EEFB", "bg") }]}>
            <Text style={s.tipTitle}>Can't make a job?</Text>
            <Text style={s.tipTxt}>Give it back early. Less than 1 hour before it starts counts as a 1-star rating.</Text>
          </View>
          <TouchableOpacity style={[s.tip, { backgroundColor: tc("#FFE3D6", "bg") }]} onPress={() => navigation.navigate("Tips")} activeOpacity={0.85}>
            <Text style={s.tipTitle}>Tips and advice</Text>
            <Text style={s.tipTxt}>Cleaning guides from Cleaniq Services.</Text>
          </TouchableOpacity>
        </ScrollView>

        <TouchableOpacity style={s.help} onPress={() => navigation.navigate("Chat")} accessibilityRole="button">
          <HelpCircle size={22} color="#fff" />
          <Text style={s.helpTxt}>A question? <Text style={ff(800)}>Message Cleaniq Services</Text></Text>
          <ChevronRight size={20} color="#fff" />
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: U.bg },
  center: { alignItems: "center", justifyContent: "center" },
  head: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingTop: 8 },
  logo: { height: 38, width: 38 * (480 / 178), marginRight: "auto" },
  payPill: { height: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5, borderColor: U.ink, alignItems: "center", justifyContent: "center" },
  payPillTxt: { fontSize: 14, color: U.ink, ...ff(800) },
  bell: { width: 40, height: 40, borderRadius: 20, backgroundColor: U.soft, alignItems: "center", justifyContent: "center" },
  dot: { position: "absolute", top: 8, right: 9, width: 9, height: 9, borderRadius: 5, backgroundColor: U.red, borderWidth: 2, borderColor: U.soft },
  hello: { fontSize: 30, color: U.ink, letterSpacing: -0.5, marginTop: 22, paddingHorizontal: 20, ...ff(900) },
  lead: { fontSize: 17, color: U.sub, marginTop: 4, paddingHorizontal: 20, lineHeight: 23, ...ff(500) },
  leadStrong: { color: U.ink, ...ff(800) },
  rail: { paddingHorizontal: 20, gap: 12, paddingTop: 16 },
  offer: { width: 300, backgroundColor: U.soft, borderRadius: 18, overflow: "hidden" },
  offerTop: { flexDirection: "row", gap: 14, padding: 14 },
  tile: { width: 84, height: 104, borderRadius: 14, alignItems: "center", justifyContent: "flex-end", overflow: "hidden" },
  offerPay: { fontSize: 23, color: U.ink, ...ff(900) },
  offerSvc: { fontSize: 16, color: U.ink, lineHeight: 20, marginTop: 2, ...ff(800) },
  offerWhen: { fontSize: 14, color: U.ink, marginTop: 6, ...ff(700) },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 },
  chip: { backgroundColor: U.card, borderRadius: 6, paddingVertical: 3, paddingHorizontal: 7, fontSize: 12.5, color: U.ink, overflow: "hidden", maxWidth: 160, ...ff(700) },
  offerBtns: { flexDirection: "row", borderTopWidth: 1, borderTopColor: U.line },
  offerBtn: { flex: 1, height: 52, alignItems: "center", justifyContent: "center" },
  offerBtnLeft: { borderRightWidth: 1, borderRightColor: U.line },
  offerBtnTxt: { fontSize: 16, color: U.ink, ...ff(700) },
  linkWrap: { alignSelf: "center", paddingVertical: 12, marginTop: 4 },
  link: { fontSize: 15, color: U.green, ...ff(800) },
  secHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginHorizontal: 20, marginTop: 20, marginBottom: 12 },
  sec: { fontSize: 22, color: U.ink, ...ff(900) },
  secAlone: { marginHorizontal: 20, marginTop: 26, marginBottom: 12 },
  secSide: { fontSize: 14, color: U.sub, ...ff(600) },
  next: { marginHorizontal: 20, borderRadius: 18, padding: 16, backgroundColor: U.mint },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  whenRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  nextWhen: { fontSize: 17, color: U.ink, ...ff(800) },
  until: { fontSize: 13, color: U.green, marginTop: 2, ...ff(800) },
  nextPay: { fontSize: 20, color: U.ink, ...ff(900) },
  nextSvc: { fontSize: 19, color: U.ink, marginTop: 10, ...ff(800) },
  nextSub: { fontSize: 15, color: U.sub, marginTop: 2, ...ff(500) },
  addr: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 10 },
  addrTxt: { flex: 1, fontSize: 15, color: U.ink, ...ff(600) },
  tags: { flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" },
  tag: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, backgroundColor: U.card, maxWidth: 230 },
  tagTxt: { fontSize: 12.5, color: U.ink, ...ff(700) },
  actions: { flexDirection: "row", gap: 10, marginTop: 14 },
  mainBtn: { flex: 1.3, height: 48, borderRadius: 999, backgroundColor: U.green, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  mainTxt: { color: "#fff", fontSize: 15, ...ff(800) },
  sideBtn: { flex: 1, height: 48, borderRadius: 999, borderWidth: 1.5, borderColor: U.ink, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  sideTxt: { color: U.ink, fontSize: 15, ...ff(800) },
  live: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12 },
  liveTxt: { flex: 1, color: U.sub, fontSize: 12.5, ...ff(600) },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, paddingHorizontal: 16, marginBottom: 10, marginHorizontal: 20, borderRadius: 16, backgroundColor: U.soft },
  timeCol: { width: 52, alignItems: "center" },
  time: { fontSize: 17, color: U.ink, ...ff(800) },
  vline: { width: 1, alignSelf: "stretch", backgroundColor: U.line },
  rowTitle: { fontSize: 16, color: U.ink, ...ff(700) },
  rowPay: { fontSize: 16, color: U.ink, ...ff(800) },
  small: { fontSize: 13, color: U.sub, marginTop: 2, ...ff(500) },
  empty: { alignItems: "center", padding: 22, gap: 6, marginHorizontal: 20, borderRadius: 18, backgroundColor: U.soft },
  emptyTitle: { fontSize: 16, color: U.ink, ...ff(800) },
  emptySub: { fontSize: 14, color: U.sub, textAlign: "center", lineHeight: 20, ...ff(500) },
  payGrid: { flexDirection: "row", gap: 10, marginHorizontal: 20 },
  payBox: { flex: 1, backgroundColor: U.soft, borderRadius: 16, padding: 14 },
  payLabel: { fontSize: 13, color: U.sub, ...ff(700) },
  payBig: { fontSize: 23, color: U.ink, marginTop: 2, ...ff(900) },
  outlineBtn: { height: 48, marginTop: 12, marginHorizontal: 20, borderRadius: 999, borderWidth: 1.5, borderColor: U.ink, alignItems: "center", justifyContent: "center" },
  outlineTxt: { fontSize: 15, color: U.ink, ...ff(800) },
  tip: { width: 230, borderRadius: 16, padding: 16 },
  tipTitle: { fontSize: 16, color: U.ink, ...ff(800) },
  tipTxt: { fontSize: 14, lineHeight: 19, color: U.ink, marginTop: 4, opacity: 0.85, ...ff(500) },
  help: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 26, marginHorizontal: 20, padding: 16, borderRadius: 16, backgroundColor: U.ink },
  helpTxt: { flex: 1, fontSize: 15, color: "#fff", ...ff(500) },
}));
