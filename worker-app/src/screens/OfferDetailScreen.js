import React, { useState, useEffect, useContext } from "react";
import { getDisplayTime } from "../utils/timeUtils";
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Modal,
  TextInput,
  StatusBar,
} from "react-native";
import { AuthContext, API_URL } from "../context/AuthContext";
import { NotificationContext } from "../context/NotificationContext";
import {
  ChevronLeft,
  MapPin,
  Calendar,
  Clock,
  CheckCircle,
  X,
  DollarSign,
  User,
  Home,
  Briefcase,
  Car,
  Key,
  PawPrint,
  FileText,
  Repeat,
  Timer,
  AlertCircle,
  Navigation,
} from "lucide-react-native";
import RegularCleanCard from "../components/RegularCleanCard";
import axios from "axios";
import {
  NEU_BG,
  neuRaised,
  neuRaisedSm,
  neuInset,
  neuCircle,
  neuGreenRaised,
} from "../theme/neumorphic";
import { tc, themed, ts, isDark } from "../theme/dark";
import { U } from "../theme/ui";
import { SectionTitle, AddressCard, HomeCard, PayCard, SpecCard } from "../components/JobInfo";

const OfferDetailScreen = ({ route, navigation }) => {
  const { offerId } = route.params;
  const { workerInfo } = useContext(AuthContext);
  const { triggerNotificationUpdate } = useContext(NotificationContext);

  const [offer, setOffer] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(null);
  const [showSuggestTime, setShowSuggestTime] = useState(false);
  const [suggestedTime, setSuggestedTime] = useState("");
  const [showSuccessModal, setShowSuccessModal] = useState(false);

  useEffect(() => {
    fetchOfferDetails();
  }, [offerId]);

  const fetchOfferDetails = async () => {
    try {
      // workerId → the server adds availability, travel estimate and pay for this cleaner
      const offerRes = await axios.get(`${API_URL}/workers/jobs/${offerId}`, { params: { workerId: workerInfo?.id } });
      setOffer(offerRes.data);
      if (offerRes.data.customer) {
        // customer is embedded
      }
    } catch (error) {
      console.error("Error fetching offer details:", error);
      Alert.alert("Error", "Failed to load offer details");
      navigation.goBack();
    } finally {
      setLoading(false);
    }
  };

  const handleAcceptOffer = async () => {
    Alert.alert(
      "Accept Proposal",
      "Are you sure you want to accept this job?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Accept",
          style: "default",
          onPress: async () => {
            setActionLoading("accept");
            try {
              await axios.post(`${API_URL}/workers/jobs/${offerId}/accept`, {
                workerId: workerInfo.id,
                workerName: `${workerInfo.firstName} ${workerInfo.lastName}`,
              });

              // Trigger notification update to fetch new "Job Accepted" notification immediately
              triggerNotificationUpdate();
              setShowSuccessModal(true);
            } catch (error) {
              Alert.alert(
                "Error",
                error.response?.data?.error || "Failed to accept proposal",
              );
            } finally {
              setActionLoading(null);
            }
          },
        },
      ],
    );
  };

  const handleSuggestTime = async () => {
    if (!suggestedTime.trim()) {
      Alert.alert("Error", "Please enter a suggested time");
      return;
    }
    setActionLoading("suggest");
    try {
      await axios.post(`${API_URL}/workers/jobs/${offerId}/suggest-time`, {
        workerId: workerInfo.id,
        suggestedTime,
      });
      setShowSuggestTime(false);
      Alert.alert("Sent!", "Your suggested time has been sent to the admin.");
    } catch (error) {
      Alert.alert(
        "Error",
        error.response?.data?.error || "Failed to send suggestion",
      );
    } finally {
      setActionLoading(null);
    }
  };

  const handleRejectOffer = async () => {
    Alert.alert(
      "Turn Down Proposal",
      "Are you sure? This job will no longer appear in your feed.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Turn Down",
          style: "destructive",
          onPress: async () => {
            setActionLoading("reject");
            try {
              await axios.post(`${API_URL}/workers/jobs/${offerId}/reject`, {
                workerId: workerInfo.id,
              });
              Alert.alert("Done", "You have turned down this proposal.", [
                { text: "OK", onPress: () => navigation.goBack() },
              ]);
            } catch (error) {
              Alert.alert(
                "Error",
                error.response?.data?.error || "Failed to reject proposal",
              );
            } finally {
              setActionLoading(null);
            }
          },
        },
      ],
    );
  };

  // Extract rooms and services from details object
  const extractDetails = (detailsObj) => {
    if (!detailsObj) return { rooms: [], services: [], info: {} };

    const rooms = [];
    const roomKeys = [
      "Bedroom",
      "Bathroom",
      "Kitchen",
      "Living Room",
      "Cloakroom",
      "Conservatory",
      "Reception Room",
      "Utility Room",
    ];

    roomKeys.forEach((key) => {
      if (detailsObj[key] && detailsObj[key] > 0) {
        rooms.push(`${key} (x${detailsObj[key]})`);
      }
    });

    const services = [];
    let extrasList = [];

    // Sometimes extras is a JSON string, sometimes it's an array
    if (typeof detailsObj.extras === "string") {
      try {
        extrasList = JSON.parse(detailsObj.extras);
      } catch (e) {
        extrasList = [];
      }
    } else if (Array.isArray(detailsObj.extras)) {
      extrasList = detailsObj.extras;
    }

    if (Array.isArray(extrasList)) {
      extrasList.forEach((extra) => {
        if (typeof extra === "string") {
          const lower = extra.toLowerCase();
          if (
            !roomKeys.some((k) => lower.includes(k.toLowerCase())) &&
            !lower.startsWith("parking") &&
            !lower.startsWith("entry") &&
            !lower.startsWith("pet") &&
            !lower.startsWith("instructions")
          ) {
            services.push(extra);
          }
        } else if (typeof extra === "object" && extra !== null) {
          if (extra.name && extra.qty > 0) {
            services.push(`${extra.name} (x${extra.qty})`);
          }
        }
      });
    }

    const info = {
      parking: detailsObj.parking,
      entry: detailsObj.keyAccess,
      pet: detailsObj.hasPet,
      instructions: detailsObj.specialInstructions,
    };

    return { rooms, services, info };
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={tc("#0F6B4C")} />
        <Text style={styles.loadingText}>Loading job details...</Text>
      </View>
    );
  }

  if (!offer) return null;

  const cust = offer.customer || {};
  const { rooms, services, info } = extractDetails(offer.details);
  const offerDate = new Date(offer.schedule?.date || new Date());
  const timeReceived = new Date(offer.createdAt || new Date());

  const parking = info.parking;
  const entry = info.entry;
  const pet = info.pet;
  const instructions = info.instructions;

  const o = offer.offer || {};
  const pay = o.pay || {};
  const hours = Number(pay.hours || offer.details?.duration || offer.workerDuration || offer.duration || 0);
  const total = pay.total != null ? Number(pay.total) : (offer.workerRate || 0) * hours;
  const freq = pay.frequency || offer.details?.frequency;
  const freqLabel = { Weekly: "Every week", Fortnightly: "Every 2 weeks", "Bi-weekly": "Every 2 weeks", Monthly: "Every month", Quarterly: "Every 3 months" }[freq];
  const status = {
    taken: { text: "Another cleaner has already taken this job.", tone: "red" },
    unavailable: { text: "This job is no longer available.", tone: "red" },
    mine: { text: "You've accepted this job. It's in your schedule.", tone: "green" },
  }[o.availability];
  const open = (o.availability || "open") === "open";
  const addr = offer.details?.address || "";
  const postcode = offer.details?.postcode || "";
  const fullAddr = addr + (postcode && !addr.includes(postcode) ? ", " + postcode : "");

  return (
    <SafeAreaView style={styles.nxRoot}>
      <StatusBar barStyle={isDark() ? "light-content" : "dark-content"} backgroundColor={tc(U.bg, "bg")} />

      <View style={styles.nxHead}>
        <TouchableOpacity style={styles.nxIconBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <ChevronLeft size={22} color={tc(U.ink)} />
        </TouchableOpacity>
        <Text style={styles.nxRef}>{offer.bookingId}</Text>
        <View style={{ width: 42 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: open ? 170 : 40 }}>
        <View style={styles.nxTitleWrap}>
          {open && <Text style={styles.nxNew}>NEW JOB</Text>}
          <Text style={styles.nxTitle}>{offer.service || "Cleaning"}</Text>
          <Text style={styles.nxSub}>
            {offerDate.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · {getDisplayTime(offer.schedule)}
          </Text>
          <View style={styles.nxChips}>
            {hours > 0 && <Text style={styles.nxChip}>{hours} hours</Text>}
            <Text style={styles.nxChip}>{freqLabel || "One-off"}</Text>
            {(o.area || offer.details?.postcode) && <Text style={styles.nxChip}>{o.area || String(offer.details.postcode).split(" ")[0]}</Text>}
          </View>
        </View>

        {status && (
          <View style={[styles.nxStatus, status.tone === "green" && styles.nxStatusGreen]}>
            <AlertCircle size={17} color={tc(status.tone === "green" ? U.green : "#B91C1C")} />
            <Text style={[styles.nxStatusTxt, status.tone === "green" && { color: U.green }]}>{status.text}</Text>
          </View>
        )}

        {/* Pay first: what the cleaner earns, then how far it is */}
        <SectionTitle>Your pay</SectionTitle>
        <PayCard total={total > 0 ? total : null} rate={pay.firstRate || offer.workerRate} hours={hours}>
          {!!pay.followingRate && pay.followingRate !== pay.firstRate && (
            <Text style={styles.nxPayNote}>From the second clean: £{Number(pay.followingRate).toFixed(2)} an hour</Text>
          )}
          {!!pay.monthlyEstimate && (
            <View style={styles.nxPayMonth}>
              <Text style={styles.nxPayMonthLbl}>About a month</Text>
              <Text style={styles.nxPayMonthVal}>£{Number(pay.monthlyEstimate).toFixed(0)}</Text>
            </View>
          )}
          {!(total > 0) && <Text style={styles.nxPayNote}>The office will confirm the pay.</Text>}
          {o.travelMinutes != null && (
            <View style={styles.nxTravel}>
              <Navigation size={15} color={tc(U.green)} />
              <Text style={styles.nxTravelTxt}>
                About {o.travelMinutes} min by {o.travelMode === "bike" ? "bike" : o.travelMode === "transit" ? "public transport" : "car"}
                {o.distanceMiles != null ? ` · ${o.distanceMiles} miles from home` : ""}
              </Text>
            </View>
          )}
        </PayCard>

        {offer.regular && (
          <View style={{ marginHorizontal: 20, marginTop: 14 }}>
            <RegularCleanCard regular={offer.regular} bookingId={offer._id} workerId={workerInfo?.id} mode="offer" navigation={navigation} />
          </View>
        )}

        <SectionTitle>Where</SectionTitle>
        <AddressCard point={offer.point} address={fullAddr} />

        {(rooms.length > 0 || services.length > 0 || parking || entry || pet || (instructions && instructions !== "None")) && (
          <>
            <SectionTitle>The home</SectionTitle>
            <HomeCard rooms={rooms} services={services} parking={parking} entry={entry} pet={pet} instructions={instructions} customerName={cust.firstName} />
          </>
        )}

        {!!offer.serviceSpec?.length && (
          <>
            <SectionTitle>What's included</SectionTitle>
            <SpecCard spec={offer.serviceSpec} service={offer.service} />
          </>
        )}

        <Text style={styles.nxReceived}>
          {cust.firstName ? `For ${cust.firstName}${cust.lastName ? ` ${cust.lastName[0]}` : ""} · ` : ""}Sent {timeReceived.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} at {timeReceived.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}
        </Text>
      </ScrollView>

      {/* Accept at the bottom, always in reach */}
      {open && (
        <View style={styles.nxBar}>
          <TouchableOpacity style={styles.nxAccept} onPress={handleAcceptOffer} disabled={actionLoading !== null} activeOpacity={0.85}>
            {actionLoading === "accept" ? <ActivityIndicator color="#fff" /> : (
              <>
                <CheckCircle size={19} color="#fff" />
                <Text style={styles.nxAcceptTxt}>Accept job{total > 0 ? ` · £${total.toFixed(0)}` : ""}</Text>
              </>
            )}
          </TouchableOpacity>
          <View style={styles.nxBarRow}>
            <TouchableOpacity style={styles.nxBarLink} onPress={() => setShowSuggestTime(true)} disabled={actionLoading !== null}>
              <Clock size={16} color={tc(U.green)} />
              <Text style={styles.nxBarLinkTxt}>Suggest a time</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.nxBarLink} onPress={handleRejectOffer} disabled={actionLoading !== null}>
              {actionLoading === "reject" ? <ActivityIndicator color={tc(U.red)} /> : (
                <>
                  <X size={16} color={tc(U.sub)} />
                  <Text style={[styles.nxBarLinkTxt, { color: U.sub }]}>Not for me</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Suggest Time Modal */}
      <Modal
        visible={showSuggestTime}
        animationType="slide"
        transparent
        onRequestClose={() => setShowSuggestTime(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Suggest Another Time</Text>
              <TouchableOpacity onPress={() => setShowSuggestTime(false)}>
                <X size={22} color={tc("#6B7280")} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSub}>
              e.g. "Tomorrow at 3 PM" or "Next Monday 10:00 AM"
            </Text>
            <TextInput
              style={styles.timeInput}
              placeholder="Enter your preferred time..."
              placeholderTextColor={tc("#9CA3AF")}
              value={suggestedTime}
              onChangeText={setSuggestedTime}
              multiline
            />
            <TouchableOpacity
              style={styles.sendBtn}
              onPress={handleSuggestTime}
              disabled={actionLoading === "suggest"}
            >
              {actionLoading === "suggest" ? (
                <ActivityIndicator color={tc("#fff")} />
              ) : (
                <Text style={styles.sendBtnText}>Send Suggestion</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Job Accepted — Success Modal */}
      <Modal
        visible={showSuccessModal}
        animationType="fade"
        transparent
        onRequestClose={() => setShowSuccessModal(false)}
      >
        <View style={styles.successOverlay}>
          <View style={styles.successCard}>
            <View style={styles.successIconRing}>
              <View style={styles.successIconCircle}>
                <CheckCircle size={36} color={tc("#fff")} />
              </View>
            </View>
            <Text style={styles.successTitle}>Job Accepted!</Text>
            <Text style={styles.successSub}>
              {offer.service || "This cleaning job"} has been added to your
              schedule.
            </Text>

            <View style={styles.successSummary}>
              <View style={styles.successSummaryRow}>
                <Calendar size={14} color={tc("#0F6B4C")} />
                <Text style={styles.successSummaryText}>
                  {offerDate.toLocaleDateString("en-GB", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                </Text>
              </View>
              <View style={styles.successSummaryRow}>
                <Clock size={14} color={tc("#0F6B4C")} />
                <Text style={styles.successSummaryText}>
                  {getDisplayTime(offer.schedule)}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.successPrimaryBtn}
              onPress={() => {
                setShowSuccessModal(false);
                navigation.navigate("MainTabs", {
                  screen: "HomeTab",
                  params: { tab: "activity" },
                });
              }}
            >
              <Text style={styles.successPrimaryBtnText}>View My Jobs</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.successSecondaryBtn}
              onPress={() => setShowSuccessModal(false)}
            >
              <Text style={styles.successSecondaryBtnText}>Stay Here</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = themed(StyleSheet.create({
  nxRoot: { flex: 1, backgroundColor: U.bg },
  nxHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 6, paddingBottom: 6 },
  nxIconBtn: { width: 42, height: 42, borderRadius: 13, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  nxRef: { fontSize: 15, fontWeight: "700", color: U.sub },
  nxTitleWrap: { paddingHorizontal: 20, paddingTop: 8 },
  nxNew: { alignSelf: "flex-start", fontSize: 11, fontWeight: "800", letterSpacing: 0.8, color: U.green, backgroundColor: U.mint, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 999, overflow: "hidden", marginBottom: 8 },
  nxTitle: { fontSize: 26, fontWeight: "800", color: U.ink, letterSpacing: -0.4 },
  nxSub: { fontSize: 15, fontWeight: "500", color: U.sub, marginTop: 3 },
  nxChips: { flexDirection: "row", gap: 8, marginTop: 12, flexWrap: "wrap" },
  nxChip: { fontSize: 12, fontWeight: "700", color: U.ink, backgroundColor: "#EEF1F7", paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, overflow: "hidden" },
  nxStatus: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 20, marginTop: 16, padding: 14, borderRadius: 16, backgroundColor: "#FDECEC" },
  nxStatusGreen: { backgroundColor: U.mint },
  nxStatusTxt: { flex: 1, fontSize: 14, fontWeight: "700", color: "#B91C1C" },
  nxPayNote: { fontSize: 13, fontWeight: "600", color: U.amber, marginTop: 8 },
  nxPayMonth: { flexDirection: "row", justifyContent: "space-between", marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: U.line },
  nxPayMonthLbl: { fontSize: 14, fontWeight: "600", color: U.sub },
  nxPayMonthVal: { fontSize: 16, fontWeight: "800", color: U.ink },
  nxTravel: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: U.line },
  nxTravelTxt: { flex: 1, fontSize: 14, fontWeight: "600", color: U.ink },
  nxReceived: { fontSize: 12, fontWeight: "500", color: U.faint, textAlign: "center", marginTop: 18, marginHorizontal: 20 },
  nxBar: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 26, backgroundColor: U.bg, borderTopWidth: 1, borderTopColor: U.line },
  nxAccept: { height: 56, borderRadius: 16, backgroundColor: U.green, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  nxAcceptTxt: { color: "#fff", fontSize: 17, fontWeight: "800" },
  nxBarRow: { flexDirection: "row", marginTop: 6 },
  nxBarLink: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 10 },
  nxBarLinkTxt: { fontSize: 15, fontWeight: "700", color: U.green },
  container: { flex: 1, backgroundColor: NEU_BG },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: NEU_BG,
  },
  loadingText: { marginTop: 12, color: "#5B6A63", fontSize: 14 },

  // Header
  header: {
    backgroundColor: "#0F6B4C",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    paddingTop: 18,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.18)",
    justifyContent: "center",
    alignItems: "center",
  },
  headerTitle: { fontSize: 17, fontWeight: "700", color: "#fff" },

  content: { flex: 1, backgroundColor: NEU_BG },

  // Hero Card
  heroCard: {
    backgroundColor: "#0F6B4C",
    marginHorizontal: 0,
    paddingHorizontal: 16,
    paddingBottom: 20,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  heroTop: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  serviceIconBox: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.18)",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  heroInfo: { flex: 1 },
  heroService: {
    fontSize: 18,
    fontWeight: "800",
    color: "#fff",
    marginBottom: 2,
  },
  heroRef: { fontSize: 12, color: "rgba(255,255,255,0.65)" },
  newBadge: {
    backgroundColor: "#F59E0B",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  newBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#fff",
    letterSpacing: 0.5,
  },
  payBanner: {
    backgroundColor: "rgba(255,255,255,0.14)",
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    justifyContent: "space-around",
  },
  payItem: { alignItems: "center" },
  payLabel: {
    fontSize: 10,
    color: "rgba(255,255,255,0.7)",
    fontWeight: "600",
    marginBottom: 4,
    textTransform: "uppercase",
  },
  payValue: { fontSize: 22, fontWeight: "800", color: "#fff" },
  payUnit: { fontSize: 13, fontWeight: "500" },
  payDivider: { width: 1, backgroundColor: "rgba(255,255,255,0.2)" },

  // Sections
  section: { marginHorizontal: 16, marginTop: 20 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#5B6A63",
    marginBottom: 10,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },

  // Schedule
  scheduleRow: { flexDirection: "row", gap: 10 },
  scheduleCard: {
    ...neuRaisedSm,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 14,
    padding: 14,
  },
  scheduleLabel: {
    fontSize: 10,
    color: "#8C9BC4",
    fontWeight: "600",
    textTransform: "uppercase",
  },
  scheduleValue: {
    fontSize: 13,
    fontWeight: "700",
    color: "#10201A",
    marginTop: 2,
  },

  // Location
  locationCard: {
    ...neuRaisedSm,
    borderRadius: 14,
    padding: 16,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  locationText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "600",
    color: "#10201A",
    lineHeight: 20,
  },

  // Rooms & Services Tags
  tagsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  roomTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#E3F3EA",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#A8E0C4",
  },
  roomTagText: { fontSize: 13, fontWeight: "600", color: "#0F6B4C" },
  serviceTag: { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" },

  // Property Info
  infoGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 10,
  },
  infoChip: {
    ...neuRaisedSm,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
  },
  infoChipText: { fontSize: 12, color: "#3D4E80", fontWeight: "500" },
  instructionBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#E3F3EA",
    borderRadius: 12,
    padding: 12,
    borderWidth: 0.5,
    borderColor: "#A8E0C4",
  },
  instructionText: { flex: 1, fontSize: 13, color: "#0F6B4C", lineHeight: 18 },

  // Customer
  customerCard: {
    ...neuRaisedSm,
    borderRadius: 14,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  customerAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#0F6B4C",
    justifyContent: "center",
    alignItems: "center",
  },
  customerAvatarText: { fontSize: 18, fontWeight: "800", color: "#fff" },
  customerName: { fontSize: 15, fontWeight: "700", color: "#10201A" },

  receivedText: {
    textAlign: "center",
    fontSize: 12,
    color: "#9CA3AF",
    marginTop: 20,
    marginBottom: 4,
  },

  // Action Buttons
  actionsContainer: { paddingHorizontal: 16, marginTop: 16, gap: 10 },
  acceptBtn: {
    ...neuGreenRaised,
    borderRadius: 16,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  acceptBtnText: { fontSize: 16, fontWeight: "800", color: "#fff" },
  suggestBtn: {
    ...neuInset,
    borderRadius: 16,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  suggestBtnText: { fontSize: 14, fontWeight: "700", color: "#0F6B4C" },
  rejectBtn: {
    ...neuInset,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: "center",
  },
  rejectBtnText: { fontSize: 14, fontWeight: "700", color: "#EF4444" },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  modalCard: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 24,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  modalTitle: { fontSize: 18, fontWeight: "800", color: "#10201A" },
  modalSub: { fontSize: 13, color: "#6B7280", marginBottom: 16 },
  timeInput: {
    ...neuInset,
    borderRadius: 14,
    padding: 14,
    fontSize: 14,
    color: "#10201A",
    minHeight: 80,
    textAlignVertical: "top",
    marginBottom: 16,
  },
  sendBtn: {
    backgroundColor: "#0F6B4C",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  sendBtnText: { fontSize: 15, fontWeight: "700", color: "#fff" },

  // Job Accepted success modal
  successOverlay: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.55)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 28,
  },
  successCard: {
    ...neuRaised,
    borderRadius: 28,
    padding: 28,
    width: "100%",
    alignItems: "center",
  },
  successIconRing: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: "#D1FAE5",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 18,
  },
  successIconCircle: {
    ...neuCircle,
    width: 64,
    height: 64,
    backgroundColor: "#0F6B4C",
    justifyContent: "center",
    alignItems: "center",
  },
  successTitle: {
    fontSize: 20,
    fontWeight: "900",
    color: "#10201A",
    marginBottom: 6,
    textAlign: "center",
  },
  successSub: {
    fontSize: 13,
    color: "#6B7280",
    textAlign: "center",
    lineHeight: 19,
    marginBottom: 18,
  },
  successSummary: {
    flexDirection: "row",
    gap: 16,
    backgroundColor: "#F4F6F8",
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 18,
    marginBottom: 22,
  },
  successSummaryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  successSummaryText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#10201A",
  },
  successPrimaryBtn: {
    ...neuGreenRaised,
    borderRadius: 14,
    paddingVertical: 14,
    width: "100%",
    alignItems: "center",
    marginBottom: 10,
  },
  successPrimaryBtnText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#fff",
  },
  successSecondaryBtn: {
    paddingVertical: 10,
    width: "100%",
    alignItems: "center",
  },
  successSecondaryBtnText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#6B7280",
  },
  wcCard: { backgroundColor: "#fff", marginHorizontal: 16, marginTop: 14, borderRadius: 18, padding: 16, shadowColor: "#0F172A", shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  wcStatus: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderRadius: 12, marginBottom: 12 },
  wcStatusTxt: { flex: 1, fontSize: 13, fontWeight: "700", lineHeight: 18 },
  wcTags: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 },
  wcTag: { backgroundColor: "#F1F5F9", color: "#0F172A", fontWeight: "800", fontSize: 12, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, overflow: "hidden" },
  wcRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 4 },
  wcRowLbl: { fontSize: 14, fontWeight: "700", color: "#334155" },
  wcRowVal: { fontSize: 15, fontWeight: "900", color: "#0F172A" },
  wcRowValBig: { fontSize: 16, fontWeight: "900", color: "#0F6B4C" },
  wcNote: { fontSize: 12, color: "#64748B", marginTop: 2, lineHeight: 17 },
  wcTravel: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12, backgroundColor: "#E3F3EA", alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10 },
  wcTravelTxt: { fontSize: 12, fontWeight: "800", color: "#0F6B4C" },
}));

export default OfferDetailScreen;
