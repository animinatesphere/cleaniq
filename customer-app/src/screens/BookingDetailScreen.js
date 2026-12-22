import React, { useState, useEffect, useCallback } from "react";
import { statusView, canCustomerCancel, isRegularVisit } from "../utils/bookingStatus";
import { useFocusEffect } from "@react-navigation/native";
import {
  View, Text, StyleSheet, SafeAreaView, ScrollView,
  TouchableOpacity, Alert, ActivityIndicator, Linking, Platform,
  Modal, Dimensions,
} from "react-native";
import {
  ChevronLeft, CalendarDays, Clock, MapPin, User, CreditCard,
  CheckCircle2, XCircle, Radio, Package, FileText,
  AlertTriangle, RefreshCw, Phone, MessageCircle, ChevronRight, Check,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_URL } from "../context/AuthContext";
import { C, cardShadow } from "../theme/flat";
import RateCleanerCard from "../components/RateCleanerCard";
import { openPayment, paymentPageFor, waitForPaid } from "../utils/payment";
import LiveMap from "../components/LiveMap";
import { tc, themed, ts } from "../theme/dark";

// Customer-facing wording for booking statuses (stored values stay the same).
const STATUS_LABEL = {
  Assigned: "Cleaner Assigned",
  Arrived: "Cleaner Arrived",
  Cleaning: "In Progress",
  Authorized: "Payment Authorised",
  "Completed - Unpaid": "Completed – Payment Due",
};

const STATUS_MAP = {
  Completed:     { color: C.success,  bg: C.successBg,  icon: CheckCircle2 },
  Cancelled:     { color: C.error,    bg: C.errorBg,    icon: XCircle },
  Cleaning:      { color: C.warning,  bg: C.warningBg,  icon: RefreshCw },
  "In Progress": { color: C.warning,  bg: C.warningBg,  icon: RefreshCw },
  Arrived:       { color: C.warning,  bg: C.warningBg,  icon: MapPin },
  Assigned:      { color: C.info,     bg: C.infoBg,     icon: User },
  Pending:       { color: "#F59E0B",  bg: C.warningBg,  icon: Clock },
  Confirmed:     { color: C.purple,   bg: C.purpleBg,   icon: CheckCircle2 },
  Authorized:    { color: "#06B6D4",  bg: "#ECFEFF",    icon: CreditCard },
};

const PAYMENT_STATUS_MAP = {
  Pending:    { color: "#F59E0B", bg: C.warningBg, label: "Payment Pending" },
  Processing: { color: "#06B6D4", bg: "#ECFEFF",   label: "Payment Processing" },
  Authorized: { color: "#06B6D4", bg: "#ECFEFF",   label: "Payment Authorised" },
  Completed:  { color: C.success, bg: C.successBg, label: "Paid" },
  Paid:       { color: C.success, bg: C.successBg, label: "Paid" },
  Failed:     { color: C.error,   bg: C.errorBg,   label: "Payment Needed" },
  Refunded:   { color: C.error,   bg: C.errorBg,   label: "Refunded" },
};

const fmtWhen = (d) =>
  d ? new Date(d).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

const DONE_STATUSES = ["Completed", "Completed - Unpaid"];
// How far along the job is, so the progress steps follow what the cleaner does.
const STAGE = { Pending: 0, "Awaiting Payment": 0, Confirmed: 1, Authorized: 1, Accepted: 1, Assigned: 2, Arrived: 3, "In Progress": 4, Cleaning: 4, Completed: 5, "Completed - Unpaid": 5 };

function buildTimeline(b) {
  const stage = Math.max(
    STAGE[b.status] ?? 0,
    b.jobEndTime ? 5 : b.jobStartTime ? 4 : b.jobArrivedTime ? 3 : b.assignedWorker ? 2 : 0,
  );
  const first = (b.assignedWorkerName || "").split(" ")[0];
  const start = b.schedule?.preferredTime || b.schedule?.timeSlot || "";
  const paidAt = b.payment?.authorizedAt || b.payment?.capturedAt;
  const confirmedAt = paidAt && (!b.jobAcceptedTime || new Date(paidAt) <= new Date(b.jobAcceptedTime)) ? paidAt : null;
  const waiting = [
    "",
    "Waiting for confirmation.",
    "We're finding you a cleaner.",
    b.jobOnTheWayTime ? `${first || "Your cleaner"} is on the way.` : `${first || "Your cleaner"} will arrive on ${b.schedule?.date ? new Date(b.schedule.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) : "the day"}${/^\d{1,2}:\d{2}$/.test(start) ? ` at ${start}` : ""}.`,
    "Cleaning will start shortly.",
    "Your clean is under way.",
  ];
  const steps = [
    { label: "Booking received", time: b.createdAt, sub: "We've got your booking." },
    // Regular-clean visits are paid 24 hours before the clean, so only show a payment time that fits the order.
    { label: "Booking confirmed", time: confirmedAt, sub: "Your clean is confirmed. We're finding you a cleaner." },
    { label: first ? `${first} is your cleaner` : "Cleaner assigned", time: b.jobAcceptedTime, sub: first ? `${first} has accepted your job.` : "A cleaner has accepted your job." },
    { label: "Cleaner arrived", time: b.jobArrivedTime, sub: `${first || "Your cleaner"} is at your property.` },
    { label: "Cleaning in progress", time: b.jobStartTime, sub: `${first || "Your cleaner"} has started cleaning.` },
    { label: "Cleaning complete", time: b.jobEndTime, sub: "All done. Thanks for choosing Cleaniq!" },
  ];
  return steps.map((st, i) => ({ ...st, waiting: waiting[i], done: i <= stage, current: i === Math.min(stage + 1, steps.length - 1) && stage < 5 }));
}

const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "TBC";

const formatTimeRange = (startTime, duration) => {
  if (!startTime || !String(startTime).includes(":")) return startTime || "—";
  const [h, m] = String(startTime).split(":").map(Number);
  const fmt = (totalMin) => {
    const hr = Math.floor(totalMin / 60) % 24;
    const mn = totalMin % 60;
    const period = hr >= 12 ? "PM" : "AM";
    return `${hr % 12 || 12}:${String(mn).padStart(2, "0")} ${period}`;
  };
  const startMin = h * 60 + m;
  if (!duration || isNaN(Number(duration))) return fmt(startMin);
  return `${fmt(startMin)} — ${fmt(startMin + Number(duration) * 60)}`;
};

const InfoRow = ({ icon: Icon, label, value, valueStyle }) => (
  <View style={styles.infoRow}>
    <View style={styles.infoIcon}><Icon size={15} color={tc(C.primary)} /></View>
    <View style={styles.infoContent}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, valueStyle]}>{value || "—"}</Text>
    </View>
  </View>
);

const SectionCard = ({ title, children }) => (
  <View style={[styles.sectionCard, cardShadow]}>
    <Text style={styles.sectionTitle}>{title}</Text>
    <View style={styles.sectionAccent} />
    {children}
  </View>
);

const BookingDetailScreen = ({ route, navigation }) => {
  const [booking,       setBooking]       = useState(route.params?.booking || null);
  const [refreshing,    setRefreshing]    = useState(false);
  const [cancelling,    setCancelling]    = useState(false);
  const [workerLoc,     setWorkerLoc]     = useState(null);
  const [workerAddress, setWorkerAddress] = useState(null);
  const [showReschedule,setShowReschedule]= useState(false);
  const [newDate,       setNewDate]       = useState(null);
  const [newTime,       setNewTime]       = useState("");
  const [rescheduling,  setRescheduling]  = useState(false);
  const [calYear,       setCalYear]       = useState(new Date().getFullYear());
  const [calMonth,      setCalMonth]      = useState(new Date().getMonth());

  const bookingId = booking?._id || route.params?.bookingId;
  const [paying, setPaying] = useState(false);
  const payNow = async () => {
    setPaying(true);
    try {
      const how = await openPayment(await paymentPageFor(bookingId));
      if (how !== "outside") {
        const b = await waitForPaid(bookingId, how === "paid" ? 6 : 2);
        if (b) setBooking(b);
      }
    } catch (e) {
      Alert.alert("Payment", e.message || "We couldn't open the payment page. Please try again.");
    } finally { setPaying(false); }
  };

  const fetchBooking = async () => {
    if (!bookingId) return;
    setRefreshing(true);
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const res = await fetch(`${API_URL}/customer-bookings`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const list = await res.json();
      const found = (list || []).find((b) => b._id === bookingId);
      if (found) setBooking(found);
    } catch {} finally { setRefreshing(false); }
  };

  // Refresh when the screen opens, then every 15 seconds while the job is active,
  // so the progress follows the cleaner (assigned → arrived → cleaning → complete).
  useFocusEffect(useCallback(() => { fetchBooking(); }, [bookingId])); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!bookingId) return;
    const active = ![...DONE_STATUSES, "Cancelled"].includes(booking?.status);
    if (!active) return;
    const iv = setInterval(fetchBooking, 15000);
    return () => clearInterval(iv);
  }, [bookingId, booking?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll worker location for active bookings
  useEffect(() => {
    if (!bookingId || !booking?.assignedWorker) return;
    const active = ![...DONE_STATUSES, "Cancelled"].includes(booking.status);
    if (!active) return;
    let iv;
    const poll = async () => {
      try {
        const token = await AsyncStorage.getItem("customerToken");
        const r = await fetch(`${API_URL}/workers/jobs/${bookingId}/worker-location`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!r.ok) { setWorkerLoc(null); return; }
        const data = await r.json();
        setWorkerLoc(data);
        // Reverse geocode address when location is shared
        if (data?.sharing && data?.lat && data?.lng) {
          try {
            const geo = await fetch(
              `https://nominatim.openstreetmap.org/reverse?lat=${data.lat}&lon=${data.lng}&format=json`,
              { headers: { "Accept-Language": "en", "User-Agent": "CleaniqApp/1.0" } }
            );
            const geoData = await geo.json();
            const road = geoData.address?.road || geoData.address?.street || "";
            const suburb = geoData.address?.suburb || geoData.address?.neighbourhood || geoData.address?.city_district || "";
            setWorkerAddress([road, suburb].filter(Boolean).join(", ") || geoData.display_name?.split(",").slice(0,2).join(","));
          } catch { setWorkerAddress(null); }
        } else {
          setWorkerAddress(null);
        }
      } catch { setWorkerLoc(null); }
    };
    poll();
    iv = setInterval(poll, 10000);
    return () => clearInterval(iv);
  }, [bookingId, booking?.status, booking?.assignedWorker]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCancel = async () => {
    // Regular-clean visits are paid 24h ahead: say what will be refunded before confirming.
    let message = "Are you sure you want to cancel this booking? If you've paid, a refund will be processed.";
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const r = await fetch(`${API_URL}/customer-bookings/${bookingId}/cancel-preview`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const p = await r.json();
      if (p?.regular) {
        message = !p.paid
          ? "Cancel this clean? It hasn't been paid yet, so there's no charge. Your recurring clean carries on."
          : p.fee > 0
            ? `This clean is already paid. £${Number(p.refund).toFixed(2)} will be refunded (£${Number(p.fee).toFixed(2)} kept for ${p.rule}). Your recurring clean carries on.`
            : `This clean is already paid. £${Number(p.refund).toFixed(2)} will be refunded in full. Your recurring clean carries on.`;
      }
    } catch { /* show the general message */ }
    Alert.alert(
      "Cancel Booking",
      message,
      [
        { text: "Keep Booking", style: "cancel" },
        {
          text: "Cancel Booking",
          style: "destructive",
          onPress: async () => {
            setCancelling(true);
            try {
              const token = await AsyncStorage.getItem("customerToken");
              const res = await fetch(
                `${API_URL}/customer-bookings/${bookingId}/cancel`,
                {
                  method: "PUT",
                  headers: {
                    "Content-Type": "application/json",
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                  },
                  body: JSON.stringify({}),
                },
              );
              const data = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(data.message || "Could not cancel");
              setBooking((b) => ({ ...b, status: "Cancelled" }));
              // Regular-clean visits: the message says what's refunded (late-notice fee kept, if any).
              Alert.alert("Cancelled", data.refund != null || data.fee != null ? data.message : "Your booking has been cancelled.");
            } catch (err) {
              Alert.alert("Failed", err.message || "Could not cancel. Please call us.");
            } finally { setCancelling(false); }
          },
        },
      ],
    );
  };

  const handleReschedule = async () => {
    if (!newDate || !newTime) {
      Alert.alert("Missing info", "Please select both a date and time.");
      return;
    }
    setRescheduling(true);
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const dateStr = `${newDate.getFullYear()}-${String(newDate.getMonth()+1).padStart(2,"0")}-${String(newDate.getDate()).padStart(2,"0")}`;
      const res = await fetch(`${API_URL}/customer-bookings/${bookingId}/reschedule`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ date: dateStr, timeSlot: newTime }),
      });
      if (!res.ok) {
        const err = await res.json();
        Alert.alert("Failed", err.message || "Could not reschedule.");
        return;
      }
      setBooking((b) => ({
        ...b,
        schedule: { ...b.schedule, date: newDate.toISOString(), timeSlot: newTime, preferredTime: newTime },
      }));
      setShowReschedule(false);
      Alert.alert("Rescheduled", "Your booking has been updated.");
    } catch {
      Alert.alert("Error", "Could not reschedule. Please try again.");
    } finally { setRescheduling(false); }
  };

  if (!booking) return (
    <SafeAreaView style={styles.root}>
      <View style={styles.loadingWrap}><ActivityIndicator size="large" color={tc(C.primary)} /></View>
    </SafeAreaView>
  );

  const statusMeta   = STATUS_MAP[booking.status]   || { color: C.textMuted, bg: C.surfaceAlt, icon: Clock };
  const paymentMeta  = PAYMENT_STATUS_MAP[booking.payment?.status] || { color: C.textMuted, bg: C.surfaceAlt, label: booking.payment?.status || "—" };
  const canCancel    = canCustomerCancel(booking);
  const view         = statusView(booking);
  const isActive     = ![...DONE_STATUSES, "Cancelled"].includes(booking.status);
  const isCancelled  = booking.status === "Cancelled";
  const cleanerFirst = (booking.assignedWorkerName || "").split(" ")[0];
  const headline = {
    Assigned: booking.jobOnTheWayTime ? `${cleanerFirst || "Your cleaner"} is on the way` : cleanerFirst ? `${cleanerFirst} is your cleaner` : "Cleaner assigned",
    Arrived: `${cleanerFirst || "Your cleaner"} has arrived`,
    "In Progress": `${cleanerFirst || "Your cleaner"} is cleaning now`,
    Completed: "Cleaning complete",
    "Completed - Unpaid": "Cleaning complete",
    Cancelled: "This booking was cancelled",
  }[booking.status];
  const payStatus    = booking.payment?.status;
  const chargeLater  = booking.payment?.chargeOnArrival && !["Completed", "Paid"].includes(payStatus) && payStatus !== "Failed";
  const StatusIcon   = statusMeta.icon;

  // Support old root-level object format {name: qty} and new details.extras array [{name, qty}]
  const extrasObj = booking.extras || {};
  const extrasArr = Array.isArray(booking.details?.extras) ? booking.details.extras : [];
  const extrasFromArr = extrasArr.filter(e => e?.qty > 0).map(e => [e.name, e.qty]);
  const extrasFromObj = Object.entries(extrasObj).filter(([, v]) => v > 0);
  const extras = extrasFromArr.length > 0 ? extrasFromArr : extrasFromObj;

  const timeline = buildTimeline(booking);
  const canChat = !!booking.assignedWorker && !["Cancelled"].includes(booking.status);
  const openChat = () => navigation.navigate("Chat", {
    bookingId: booking.bookingId,
    bookingRef: booking.bookingId,
    workerName: booking.assignedWorkerName || "Your Cleaner",
    service: booking.service,
    date: booking.schedule?.date,
  });

  return (
    <SafeAreaView style={styles.root}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
            <ChevronLeft size={20} color={tc("#10201A")} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle} numberOfLines={1}>{booking.service}</Text>
            <Text style={styles.headerRef}>{booking.bookingId || ""}</Text>
          </View>
          <TouchableOpacity style={styles.refreshBtn} onPress={fetchBooking} disabled={refreshing}>
            {refreshing
              ? <ActivityIndicator size="small" color={tc("#0F6B4C")} />
              : <RefreshCw size={16} color={tc("#5B6A63")} />}
          </TouchableOpacity>
        </View>
        {/* Status pill */}
        <View style={[styles.statusPill, ts({ backgroundColor: statusMeta.bg })]}>
          <StatusIcon size={14} color={tc(statusMeta.color)} strokeWidth={2.5} />
          <Text style={[styles.statusPillTxt, ts({ color: view.color })]}>{view.label}</Text>
        </View>
        {!!headline && <Text style={styles.headline}>{headline}</Text>}
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        {/* Worker live location */}
        {workerLoc?.sharing && isActive && (
          <View style={styles.liveTrackCard}>
            {workerLoc.lat != null && workerLoc.lng != null && (
              <LiveMap cleaner={{ lat: workerLoc.lat, lng: workerLoc.lng }} home={workerLoc.home} initial={(cleanerFirst || "C")[0]} height={Math.round(Math.min(Math.max(Dimensions.get("window").width * 0.55, 190), 340))} />
            )}
            <View style={styles.liveTrackHead}>
              <View style={styles.liveTrackDot}><Radio size={11} color={tc("#fff")} /></View>
              <Text style={[styles.liveMapLiveTxt, { color: tc(C.primary) }]}>LIVE</Text>
            </View>
            <View style={styles.liveTrackInfo}>
              <Text style={styles.liveTrackTitle}>
                {booking.status === "Assigned"
                  ? `${cleanerFirst || "Your cleaner"} is ${workerLoc.milesAway != null && workerLoc.milesAway <= 0.5 ? "nearly there" : "on the way"}`
                  : `${cleanerFirst || "Your cleaner"} is at your property`}
              </Text>
              {booking.status === "Assigned" && workerLoc.minutesAway != null && (
                <View style={styles.etaRow}>
                  <Text style={styles.etaBig}>{workerLoc.minutesAway <= 1 ? "Arriving" : `About ${workerLoc.minutesAway} min`}</Text>
                  <Text style={styles.etaSmall}>{workerLoc.milesAway} miles away</Text>
                </View>
              )}
              <Text style={styles.liveTrackAddr}>{workerAddress || "Locating…"}</Text>
              <TouchableOpacity
                style={styles.liveMapBtn}
                onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${workerLoc.lat},${workerLoc.lng}`)}
                activeOpacity={0.8}
              >
                <MapPin size={12} color={tc(C.primary)} />
                <Text style={styles.liveMapBtnTxt}>See on map</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Rate the cleaner once the clean is finished */}
        {DONE_STATUSES.includes(booking.status) && !!booking.assignedWorker && (
          <RateCleanerCard
            booking={booking}
            onRated={(cleanerRating) => setBooking((b) => ({ ...b, cleanerRating }))}
          />
        )}

        {/* Message the cleaner — as soon as one is assigned */}
        {canChat && (
          <TouchableOpacity style={styles.messageCard} onPress={openChat} activeOpacity={0.85}>
            <View style={styles.messageAvatar}>
              <Text style={styles.messageAvatarTxt}>
                {(booking.assignedWorkerName || "C").split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.messageTitle}>Message {cleanerFirst || "your cleaner"}</Text>
              <Text style={styles.messageSub}>Share access details, parking or anything they should know</Text>
            </View>
            <View style={styles.messageBtn}><MessageCircle size={18} color={tc("#fff")} /></View>
          </TouchableOpacity>
        )}

        {/* Timeline */}
        <SectionCard title="Progress">
          {isCancelled ? (
            <View style={styles.cancelledBox}>
              <XCircle size={18} color={tc(C.error)} />
              <Text style={styles.cancelledTxt}>This booking was cancelled.</Text>
            </View>
          ) : (
            timeline.map((step, i) => (
              <View key={step.label} style={styles.timelineRow}>
                <View style={styles.timelineLeft}>
                  <View style={[styles.timelineDot, step.done && styles.timelineDotDone, step.current && styles.timelineDotCurrent]}>
                    {step.done && <CheckCircle2 size={10} color={tc("#fff")} strokeWidth={3} />}
                  </View>
                  {i < timeline.length - 1 && (
                    <View style={[styles.timelineLine, step.done && styles.timelineLineDone]} />
                  )}
                </View>
                <View style={styles.timelineBody}>
                  <Text style={[styles.timelineLabel, step.done && styles.timelineLabelDone, step.current && styles.timelineLabelCurrent]}>
                    {step.label}
                  </Text>
                  {step.done && !!step.time && <Text style={styles.timelineTime}>{fmtWhen(step.time)}</Text>}
                  {(step.current || (step.done && i === timeline.filter((t) => t.done).length - 1)) && (
                    <Text style={styles.timelineSub}>{step.current ? step.waiting : step.sub}</Text>
                  )}
                </View>
              </View>
            ))
          )}
        </SectionCard>

        {/* Booking info */}
        <SectionCard title="Booking Details">
          <InfoRow icon={CalendarDays} label="Date"     value={fmtDate(booking.schedule?.date)} />
          <InfoRow icon={Clock}        label="Time"     value={formatTimeRange(booking.schedule?.preferredTime || booking.schedule?.time || booking.schedule?.timeSlot, booking.details?.duration)} />
          <InfoRow icon={MapPin}       label="Address"  value={booking.details?.address} />
          <InfoRow icon={Clock}        label="Duration" value={`${booking.details?.duration || "—"} hours`} />
          <InfoRow icon={User}         label="Worker"   value={booking.assignedWorkerName || "Not yet assigned"} />
          {booking.details?.frequency && booking.details.frequency !== "Once" && (
            <InfoRow icon={RefreshCw} label="Frequency" value={booking.details.frequency} />
          )}
          {booking.details?.specialInstructions && (
            <InfoRow icon={FileText} label="Notes" value={booking.details.specialInstructions} />
          )}
        </SectionCard>

        {/* Property */}
        {booking.property && Object.values(booking.property).some((v) => v > 0) && (
          <SectionCard title="Property">
            {booking.property.bedrooms      > 0 && <InfoRow icon={Package} label="Bedrooms"        value={`${booking.property.bedrooms}`} />}
            {booking.property.bathrooms     > 0 && <InfoRow icon={Package} label="Bathrooms"       value={`${booking.property.bathrooms}`} />}
            {booking.property.kitchens      > 0 && <InfoRow icon={Package} label="Kitchens"        value={`${booking.property.kitchens}`} />}
            {booking.property.receptionRooms > 0 && <InfoRow icon={Package} label="Reception rooms" value={`${booking.property.receptionRooms}`} />}
          </SectionCard>
        )}

        {/* Extras */}
        {extras.length > 0 && (
          <SectionCard title="Extras">
            {extras.map(([name, qty]) => (
              <InfoRow key={name} icon={CheckCircle2} label={name} value={`× ${qty}`} />
            ))}
          </SectionCard>
        )}

        {/* What's included: the same cleaning specification shown when booking (the cleaner sees it too) */}
        {Array.isArray(booking.serviceSpec) && booking.serviceSpec.length > 0 && (
          <SectionCard title="What's included">
            {booking.serviceSpec.map((r, i) => (
              <View key={i} style={styles.specRow}>
                <View style={styles.specTick}><Check size={11} color="#fff" strokeWidth={3} /></View>
                <Text style={styles.specTxt}>
                  {!!r.title && <Text style={styles.specTitle}>{r.title}{r.text ? ": " : ""}</Text>}
                  {r.text}
                </Text>
              </View>
            ))}
            <Text style={styles.specNote}>Your cleaner sees this same list for your booking.</Text>
          </SectionCard>
        )}

        {/* Payment */}
        <SectionCard title="Payment">
          <View style={[styles.paymentBadge, ts({ backgroundColor: paymentMeta.bg })]}>
            <CreditCard size={14} color={tc(paymentMeta.color)} />
            <Text style={[styles.paymentBadgeTxt, ts({ color: paymentMeta.color })]}>{paymentMeta.label}</Text>
          </View>
          <View style={styles.priceRow}>
            <Text style={styles.priceLbl}>Total</Text>
            <Text style={styles.priceVal}>£{Number(booking.payment?.amount || 0).toFixed(2)}</Text>
          </View>
          <View style={styles.priceRow}>
            <Text style={styles.priceLbl}>Method</Text>
            <Text style={styles.priceMetaTxt}>{booking.payment?.method || "Invoice"}</Text>
          </View>
          {chargeLater && (
            <View style={styles.payNotice}>
              <CreditCard size={14} color={tc(C.info)} />
              <Text style={styles.payNoticeTxt}>
                £{Number(booking.payment?.amount || 0).toFixed(2)} will be charged to your saved card 24 hours before this clean.
              </Text>
            </View>
          )}
          {payStatus === "Failed" && (
            <View style={[styles.payNotice, ts({ backgroundColor: C.errorBg })]}>
              <AlertTriangle size={14} color={tc(C.error)} />
              <View style={{ flex: 1 }}>
                <Text style={styles.payNoticeTxt}>We couldn't charge your saved card for this clean. Please pay to settle it.</Text>
                {!!booking.payment?.paymentLinkUrl && (
                  <TouchableOpacity style={styles.payNowBtn} onPress={() => Linking.openURL(booking.payment.paymentLinkUrl)}>
                    <Text style={styles.payNowTxt}>Pay now</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}
          {payStatus === "Pending" && !booking.payment?.chargeOnArrival && (
            booking.meta?.subscriptionId || !["Pending", "Awaiting Payment"].includes(booking.status) ? (
              <View style={styles.payNotice}>
                <AlertTriangle size={14} color={tc(C.warning)} />
                <Text style={styles.payNoticeTxt}>A payment link was emailed to you. Check your inbox to complete payment.</Text>
              </View>
            ) : (
              <View style={styles.payNotice}>
                <CreditCard size={14} color={tc(C.warning)} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.payNoticeTxt}>Pay securely with Stripe to confirm this booking. Your card is held and only charged once your clean is done.</Text>
                  <TouchableOpacity style={[styles.payNowBtn, styles.payNowBig]} onPress={payNow} disabled={paying} accessibilityRole="button">
                    {paying ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.payNowTxt}>Pay £{Number(booking.payment?.amount || 0).toFixed(2)} now</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            )
          )}
        </SectionCard>

        {/* Actions */}
        <View style={styles.actions}>
          {/* Chat with worker — only when a worker is assigned */}
          {booking.assignedWorker && !["Completed", "Cancelled"].includes(booking.status) && (
            <TouchableOpacity
              style={styles.chatBtn}
              onPress={openChat}
              activeOpacity={0.85}
            >
              <MessageCircle size={18} color={tc("#fff")} />
              <Text style={styles.chatBtnTxt}>
                Chat with {booking.assignedWorkerName?.split(" ")[0] || "Cleaner"}
              </Text>
            </TouchableOpacity>
          )}

          {/* Contact */}
          <TouchableOpacity
            style={styles.contactBtn}
            onPress={() => Linking.openURL("tel:+447846726428")}
            activeOpacity={0.8}
          >
            <Phone size={16} color={tc(C.primary)} />
            <Text style={styles.contactBtnTxt}>Call Cleaniq Services</Text>
          </TouchableOpacity>

          {/* Regular clean: pause or cancel the whole thing */}
          {isRegularVisit(booking) && !isCancelled && (
            <TouchableOpacity style={styles.contactBtn} onPress={() => navigation.navigate("RegularCleans")} activeOpacity={0.8}>
              <RefreshCw size={16} color={tc(C.primary)} />
              <Text style={styles.contactBtnTxt}>Pause / cancel recurring clean</Text>
            </TouchableOpacity>
          )}

          {/* Reschedule */}
          {canCancel && !isRegularVisit(booking) && (
            <TouchableOpacity
              style={styles.rescheduleBtn}
              onPress={() => setShowReschedule(true)}
              activeOpacity={0.85}
            >
              <CalendarDays size={16} color={tc("#fff")} />
              <Text style={styles.rescheduleBtnTxt}>Reschedule</Text>
            </TouchableOpacity>
          )}

          {/* Cancel */}
          {canCancel && (
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={handleCancel}
              disabled={cancelling}
              activeOpacity={0.85}
            >
              {cancelling
                ? <ActivityIndicator size="small" color={tc(C.error)} />
                : <><XCircle size={16} color={tc(C.error)} /><Text style={styles.cancelBtnTxt}>{isRegularVisit(booking) ? "Cancel this clean" : "Cancel Booking"}</Text></>}
            </TouchableOpacity>
          )}
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>

      {/* Reschedule Modal */}
      <Modal visible={showReschedule} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Reschedule Booking</Text>

            {/* Mini calendar */}
            <View style={styles.miniCalNav}>
              <TouchableOpacity onPress={() => { if (calMonth === 0) { setCalMonth(11); setCalYear(calYear-1); } else setCalMonth(calMonth-1); }}>
                <ChevronLeft size={20} color={tc(C.textMed)} />
              </TouchableOpacity>
              <Text style={styles.miniCalMonthTxt}>
                {["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][calMonth]} {calYear}
              </Text>
              <TouchableOpacity onPress={() => { if (calMonth === 11) { setCalMonth(0); setCalYear(calYear+1); } else setCalMonth(calMonth+1); }}>
                <ChevronRight size={20} color={tc(C.textMed)} />
              </TouchableOpacity>
            </View>
            <View style={styles.miniCalGrid}>
              {["M","T","W","T","F","S","S"].map((d,i) => (
                <Text key={i} style={styles.miniCalDayLbl}>{d}</Text>
              ))}
              {(() => {
                const days = [];
                const startDay = new Date(calYear, calMonth, 1).getDay();
                const total = new Date(calYear, calMonth+1, 0).getDate();
                const blanks = startDay === 0 ? 6 : startDay - 1;
                for (let i = 0; i < blanks; i++) days.push(null);
                for (let d = 1; d <= total; d++) days.push(new Date(calYear, calMonth, d));
                return days.map((d, i) => {
                  if (!d) return <View key={`e-${i}`} style={styles.miniCalCell} />;
                  const past = d < new Date(new Date().setHours(0,0,0,0));
                  const sel  = newDate && d.toDateString() === newDate.toDateString();
                  return (
                    <TouchableOpacity key={i} style={[styles.miniCalCell, sel && styles.miniCalCellSel, past && { opacity: 0.3 }]}
                      onPress={() => !past && setNewDate(d)} disabled={past} activeOpacity={0.7}>
                      <Text style={[styles.miniCalCellTxt, sel && styles.miniCalCellTxtSel]}>{d.getDate()}</Text>
                    </TouchableOpacity>
                  );
                });
              })()}
            </View>

            {/* Time slots */}
            <Text style={styles.modalSubLabel}>Pick a time</Text>
            <View style={styles.timeGrid}>
              {["07:00","08:00","09:00","10:00","11:00","12:00","13:00","14:00","15:00","16:00"].map((t) => (
                <TouchableOpacity key={t} style={[styles.timeChip, newTime === t && styles.timeChipOn]}
                  onPress={() => setNewTime(t)} activeOpacity={0.8}>
                  <Text style={[styles.timeChipTxt, newTime === t && styles.timeChipTxtOn]}>{t}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setShowReschedule(false)}>
                <Text style={styles.modalCancelTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalConfirm, rescheduling && { opacity: 0.6 }]}
                onPress={handleReschedule} disabled={rescheduling}>
                {rescheduling
                  ? <ActivityIndicator size="small" color={tc("#fff")} />
                  : <Text style={styles.modalConfirmTxt}>Confirm</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = themed(StyleSheet.create({
  root:        { flex: 1, backgroundColor: C.bg },
  loadingWrap: { flex: 1, alignItems: "center", justifyContent: "center" },

  // Header
  header: {
    paddingTop:        Platform.OS === "android" ? 36 : 8,
    paddingBottom:     14,
    paddingHorizontal: 20,
    backgroundColor:   "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#DFE6E2",
  },
  headerRow: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  backBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: "#F2F4F3",
    alignItems: "center", justifyContent: "center",
    marginRight: 12,
  },
  headerCenter: { flex: 1 },
  headerTitle:  { fontSize: 20, fontFamily: "Figtree-900", color: "#10201A", letterSpacing: -0.3 },
  headerRef:    { fontFamily: "Figtree-500", fontSize: 12, color: "#5B6A63", marginTop: 2 },
  refreshBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "#F2F4F3",
    alignItems: "center", justifyContent: "center",
  },
  statusPill: {
    flexDirection: "row", alignItems: "center", gap: 7,
    alignSelf: "flex-start",
    paddingHorizontal: 14, paddingVertical: 7,
    borderRadius: 9999,
  },
  statusPillTxt: { fontSize: 13, fontFamily: "Figtree-700" },

  // Scroll
  scroll:        { flex: 1 },
  scrollContent: { padding: 16, gap: 14, width: "100%", maxWidth: 720, alignSelf: "center" },

  // Live track card
  liveTrackCard: {
    backgroundColor: C.surface, borderRadius: 20,
    overflow: "hidden", borderWidth: 1, borderColor: "#BBE8D5",
  },
  liveMapThumb: { width: "100%", height: 110, position: "relative" },
  liveMapImg: { width: "100%", height: "100%", backgroundColor: "#E8F5F0" },
  liveMapOverlay: {
    position: "absolute", top: 10, left: 10,
    backgroundColor: "rgba(15,107,76,0.85)", borderRadius: 20, padding: 4,
  },
  liveMapLiveTxt: {
    fontSize: 9, fontWeight: "800", color: "#fff", letterSpacing: 1,
    textShadowColor: "rgba(0,0,0,0.4)", textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2,
  },
  liveTrackDot: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: C.primary, alignItems: "center", justifyContent: "center",
  },
  liveTrackInfo: { padding: 14, gap: 4 },
  liveTrackTitle: { fontSize: 14, fontFamily: "Figtree-700", color: C.primaryDark },
  etaRow:   { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: 2 },
  etaBig:   { fontSize: 22, fontFamily: "Figtree-800", color: C.primary },
  etaSmall: { fontSize: 13, fontFamily: "Figtree-600", color: C.textMed },
  liveTrackAddr:  { fontFamily: "Figtree-500", fontSize: 12, color: C.textMed, lineHeight: 17 },
  liveTrackSub:   { fontFamily: "Figtree-500", fontSize: 12, color: C.primary, marginTop: 2 },
  liveMapBtn: {
    flexDirection: "row", alignItems: "center", gap: 4,
    marginTop: 6, alignSelf: "flex-start",
    backgroundColor: C.primaryLight, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5,
  },
  liveMapBtnTxt: { fontSize: 12, fontFamily: "Figtree-700", color: C.primary },

  // Section card
  sectionCard: {
    backgroundColor: C.surface, borderRadius: 20,
    padding: 18, borderWidth: 1, borderColor: C.border,
  },
  sectionTitle:  { fontSize: 15, fontFamily: "Figtree-800", color: C.textDark, marginBottom: 8 },
  specRow: { flexDirection: "row", gap: 9, alignItems: "flex-start", marginBottom: 9 },
  specTick: { width: 18, height: 18, borderRadius: 9, backgroundColor: C.primary, alignItems: "center", justifyContent: "center", marginTop: 1 },
  specTxt: { flex: 1, fontFamily: "Figtree-500", fontSize: 13.5, lineHeight: 19, color: C.textDark },
  specTitle: { fontWeight: "800" },
  specNote: { fontFamily: "Figtree-500", fontSize: 12, color: C.textMuted || "#64748b", marginTop: 4 },
  sectionAccent: { width: 28, height: 2, backgroundColor: C.primary, borderRadius: 1, marginBottom: 16 },

  // Info row
  infoRow: { flexDirection: "row", alignItems: "flex-start", gap: 12, marginBottom: 12 },
  infoIcon: {
    width: 30, height: 30, borderRadius: 9,
    backgroundColor: C.primaryLight, alignItems: "center", justifyContent: "center",
    marginTop: 2,
  },
  infoContent: { flex: 1 },
  infoLabel:   { fontSize: 11, color: C.textMuted, fontFamily: "Figtree-700", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 },
  infoValue:   { fontSize: 14, fontFamily: "Figtree-600", color: C.textDark },

  // Timeline
  timelineRow: { flexDirection: "row", alignItems: "flex-start", gap: 14, marginBottom: 4 },
  timelineLeft: { alignItems: "center", width: 22 },
  timelineDot: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: C.border, alignItems: "center", justifyContent: "center",
    borderWidth: 1.5, borderColor: C.borderDark,
  },
  timelineDotDone: { backgroundColor: C.primary, borderColor: C.primary },
  timelineLine:     { width: 2, height: 24, backgroundColor: C.border, marginVertical: 3 },
  timelineLineDone: { backgroundColor: C.primary },
  timelineLabel:    { fontSize: 13, fontFamily: "Figtree-600", color: C.textMuted, paddingTop: 3 },
  timelineLabelDone:{ color: C.textDark },

  // Payment
  paymentBadge: {
    flexDirection: "row", alignItems: "center", gap: 8,
    alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: 9999, marginBottom: 14,
  },
  paymentBadgeTxt: { fontSize: 12, fontFamily: "Figtree-700" },
  priceRow: {
    flexDirection: "row", justifyContent: "space-between",
    alignItems: "center", marginBottom: 8,
  },
  priceLbl:     { fontFamily: "Figtree-500", fontSize: 14, color: C.textMed },
  priceVal:     { fontSize: 24, fontFamily: "Figtree-900", color: C.primary },
  priceMetaTxt: { fontSize: 14, fontFamily: "Figtree-600", color: C.textDark },
  payNotice: {
    flexDirection: "row", alignItems: "flex-start", gap: 8,
    backgroundColor: C.warningBg, borderRadius: 12, padding: 12, marginTop: 8,
  },
  payNoticeTxt: { flex: 1, fontFamily: "Figtree-500", fontSize: 12, color: "#92400E", lineHeight: 17 },

  // Actions
  actions: { gap: 10 },
  chatBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    height: 52, borderRadius: 16,
    backgroundColor: C.primary,
    shadowColor: C.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25, shadowRadius: 8, elevation: 4,
  },
  chatBtnTxt: { fontSize: 15, fontFamily: "Figtree-800", color: "#fff" },
  contactBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    height: 52, borderRadius: 16,
    borderWidth: 1.5, borderColor: C.primary,
    backgroundColor: C.primaryLight,
  },
  contactBtnTxt: { fontSize: 14, fontFamily: "Figtree-700", color: C.primary },
  cancelBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    height: 52, borderRadius: 16,
    borderWidth: 1.5, borderColor: C.error,
    backgroundColor: C.errorBg,
  },
  cancelBtnTxt: { fontSize: 14, fontFamily: "Figtree-700", color: C.error },
  rescheduleBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    height: 52, borderRadius: 16, backgroundColor: C.primary,
  },
  rescheduleBtnTxt: { fontSize: 14, fontFamily: "Figtree-700", color: "#fff" },
  // Modal
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  modalSheet: {
    backgroundColor: "#fff", borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: 24, paddingBottom: 40,
  },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: "#E0E0E0", alignSelf: "center", marginBottom: 18 },
  modalTitle: { fontSize: 18, fontFamily: "Figtree-800", color: C.textDark, marginBottom: 16, textAlign: "center" },
  modalSubLabel: { fontSize: 12, fontFamily: "Figtree-700", color: C.textMuted, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 10, marginTop: 16 },
  miniCalNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  miniCalMonthTxt: { fontSize: 15, fontFamily: "Figtree-800", color: C.textDark },
  miniCalGrid: { flexDirection: "row", flexWrap: "wrap" },
  miniCalDayLbl: { width: "14.28%", textAlign: "center", fontSize: 11, fontFamily: "Figtree-700", color: C.textMuted, paddingVertical: 4 },
  miniCalCell: { width: "14.28%", aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  miniCalCellSel: { backgroundColor: C.primary },
  miniCalCellTxt: { fontSize: 13, fontFamily: "Figtree-600", color: C.textDark },
  miniCalCellTxtSel: { color: "#fff", fontWeight: "800" },
  timeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  timeChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: "#F4F6F8", borderWidth: 1.5, borderColor: "#E8EDF0" },
  timeChipOn: { backgroundColor: C.primary, borderColor: C.primary },
  timeChipTxt: { fontSize: 13, fontFamily: "Figtree-700", color: C.textMed },
  timeChipTxtOn: { color: "#fff" },
  modalActions: { flexDirection: "row", gap: 12, marginTop: 24 },
  modalCancel: { flex: 1, height: 50, borderRadius: 14, borderWidth: 1.5, borderColor: "#E0E0E0", alignItems: "center", justifyContent: "center" },
  modalCancelTxt: { fontSize: 14, fontFamily: "Figtree-700", color: C.textMed },
  modalConfirm: { flex: 2, height: 50, borderRadius: 14, backgroundColor: C.primary, alignItems: "center", justifyContent: "center" },
  modalConfirmTxt: { fontSize: 14, fontFamily: "Figtree-800", color: "#fff" },
  headline:             { color: "#10201A", fontSize: 15, fontFamily: "Figtree-800", textAlign: "center", marginTop: 8 },
  liveTrackHead:        { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingTop: 12 },
  timelineBody:         { flex: 1, paddingBottom: 14 },
  timelineTime:         { fontFamily: "Figtree-500", fontSize: 11, color: C.textMuted, marginTop: 2 },
  timelineSub:          { fontFamily: "Figtree-500", fontSize: 12, color: C.textMed, marginTop: 3, lineHeight: 17 },
  timelineDotCurrent:   { borderColor: C.primary, borderWidth: 2, backgroundColor: "#E8F5EE" },
  timelineLabelCurrent: { color: C.primary, fontWeight: "800" },
  cancelledBox:         { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, backgroundColor: C.errorBg },
  cancelledTxt:         { fontSize: 14, fontFamily: "Figtree-700", color: C.error },
  payNowBtn:            { alignSelf: "flex-start", marginTop: 8, backgroundColor: C.primary, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  payNowTxt:            { color: "#fff", fontFamily: "Figtree-800", fontSize: 13 },
  payNowBig:            { alignSelf: "stretch", alignItems: "center", paddingVertical: 12, marginTop: 10 },
  messageCard:      { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#fff", borderRadius: 18, padding: 14, marginBottom: 14, borderWidth: 1, borderColor: "#CFE3D8" },
  messageAvatar:    { width: 44, height: 44, borderRadius: 22, backgroundColor: "#0F6B4C", alignItems: "center", justifyContent: "center" },
  messageAvatarTxt: { color: "#fff", fontFamily: "Figtree-900", fontSize: 15 },
  messageTitle:     { fontSize: 15, fontFamily: "Figtree-800", color: "#0F172A" },
  messageSub:       { fontFamily: "Figtree-500", fontSize: 12, color: "#64748B", marginTop: 2 },
  messageBtn:       { width: 40, height: 40, borderRadius: 20, backgroundColor: "#0F6B4C", alignItems: "center", justifyContent: "center" },
}));

export default BookingDetailScreen;
