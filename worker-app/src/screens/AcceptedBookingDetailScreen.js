import React, {
  useState,
  useEffect,
  useContext,
  useCallback,

} from "react";
import { startSharing, stopSharing, sharingFor, onSharingChange, hereNow } from "../utils/liveLocation";
import * as ImagePicker from "expo-image-picker";
import { getDisplayTime } from "../utils/timeUtils";
import { U, jobStart } from "../theme/ui";
import { SectionTitle, AddressCard, HomeCard, PayCard, SpecCard } from "../components/JobInfo";

const AUTO_SHARE_MIN = 90; // same as the Today screen
import {
  NEU_BG,
  neuRaised,
  neuRaisedSm,
  neuInset,
  neuCircle,
  neuGreenRaised,
} from "../theme/neumorphic";
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Linking,
  StatusBar,
  Image,
  TextInput,
  Dimensions,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { AuthContext, API_URL } from "../context/AuthContext";
import {
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  MapPin,
  Calendar,
  Clock,
  CheckCircle,
  Navigation,
  Home,
  Sparkles,
  Car,
  Key,
  PawPrint,
  FileText,
  Repeat,
  Play,
  Flag,
  AlertCircle,
  Camera,
  ImageIcon,
  CheckCircle2,
  Pencil,
  Trash2,
  Plus,
  Check,
  X,
  Timer,
} from "lucide-react-native";

const EXTRA_TIME_REASONS = [
  "Property significantly dirtier than described",
  "Heavy build-up of grease in kitchen",
  "Bathroom/toilet requires deep clean",
  "Additional rooms need cleaning",
  "Carpets and floors need extra attention",
  "Clutter needs clearing before cleaning can begin",
  "Property not cleaned for a long time",
  "More rooms than specified at booking",
];
import RegularCleanCard from "../components/RegularCleanCard";
import axios from "axios";
import { tc, themed, ts, isDark } from "../theme/dark";

// Job photos are served from the API's origin, e.g. https://api.cleaniqservices.com/uploads/x.jpg.
// Only strip a trailing "/api": replace("/api") would hit the "//api." in the domain and break the link.
const API_ORIGIN = API_URL.replace(/\/api\/?$/, "");
const photoUrl = (url) => {
  if (!url) return "";
  if (/^(https?:|data:|file:)/.test(url)) return url;
  return `${API_ORIGIN}/${url.replace(/^\/+/, "")}`;
};

const AcceptedBookingDetailScreen = ({ route, navigation }) => {
  const { bookingId } = route.params;
  const { workerInfo } = useContext(AuthContext);

  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(null);
  // Live location: from "On my way" until the job is done (see utils/liveLocation.js).
  const [sharingLocation, setSharingLocation] = useState(() => sharingFor(bookingId));
  const [locationLoading, setLocationLoading] = useState(false);
  useEffect(() => onSharingChange(() => setSharingLocation(sharingFor(bookingId))), [bookingId]);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!booking?._id || !workerInfo?.id || sharingFor(booking._id)) return;
    if (["Completed", "Completed - Unpaid", "Cancelled"].includes(booking.status)) return;
    const start = jobStart(booking);
    const mins = start ? (start - Date.now()) / 60000 : Infinity;
    const live = booking.jobOnTheWayTime || ["Arrived", "In Progress", "Cleaning"].includes(booking.status);
    if (live || mins <= AUTO_SHARE_MIN) startSharing(workerInfo.id, booking._id).catch(() => {});
  }, [booking?._id, booking?.status, booking?.jobOnTheWayTime, workerInfo?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const iv = setInterval(() => setTick((n) => n + 1), 1000); return () => clearInterval(iv); }, []);

  // Before & after photos (arrays for multiple uploads)
  const [beforePhotos, setBeforePhotos] = useState([]);
  const [afterPhotos, setAfterPhotos] = useState([]);
  const [photoUploading, setPhotoUploading] = useState(null); // "before" | "after" | null

  // Completion modal state
  const [showCompletionModal, setShowCompletionModal] = useState(false);
  const [damagePhotos, setDamagePhotos] = useState([]); // [{uri, base64}]
  const [workerReport, setWorkerReport] = useState("");
  const [submittingCompletion, setSubmittingCompletion] = useState(false);

  // Extra time request modal
  const [showExtraTimeModal, setShowExtraTimeModal] = useState(false);
  const [extraTimePhotos, setExtraTimePhotos]       = useState([]); // [{uri, base64}]
  const [extraTimeReasons, setExtraTimeReasons]     = useState([]);
  const [extraHours, setExtraHours]                 = useState(1);
  const [extraNotes, setExtraNotes]                 = useState("");
  const [submittingExtraTime, setSubmittingExtraTime] = useState(false);

  // Cleaning checklist
  const [checkedTasks, setCheckedTasks] = useState({});
  const [tasks, setTasks] = useState([]);
  const [editingIndex, setEditingIndex] = useState(null); // index being edited
  const [editingText, setEditingText] = useState("");
  const [addingTask, setAddingTask] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(""); // "2 of 5" while sending several photos
  const [editList, setEditList] = useState(false); // checklist: Edit shows change/remove/add
  const [newTaskText, setNewTaskText] = useState("");

  const isJobTomorrowOrLater = useCallback(() => {
    if (!booking || !booking.schedule || !booking.schedule.date) return false;
    const jobDate = new Date(booking.schedule.date);
    const today = new Date();
    jobDate.setHours(0, 0, 0, 0);
    today.setHours(0, 0, 0, 0);
    return jobDate >= today;
  }, [booking]);

  const fetchBookingDetails = async () => {
    try {
      const res = await axios.get(`${API_URL}/workers/jobs/${bookingId}`);
      setBooking(res.data);
      // Always sync photo arrays from server — clears stale local URIs on every fetch
      setBeforePhotos((res.data.photos || []).filter(p => p.photoType === "before").map(p => photoUrl(p.url)));
      setAfterPhotos((res.data.photos || []).filter(p => p.photoType === "after").map(p => photoUrl(p.url)));
    } catch (error) {
      console.error("Error fetching booking:", error);
      Alert.alert("Error", "Failed to load booking details");
      navigation.goBack();
    } finally {
      setLoading(false);
    }
  };

  const getChecklistForService = (service) => {
    const name = (service || "").toLowerCase();
    if (name.includes("tenancy") || name.includes("deep")) {
      return [
        "Dust ceiling corners & light fixtures",
        "Deep clean inside cupboards & oven",
        "Scrub bath, tiles & shower cabin",
        "Clean inside windows & window sills",
        "Clean doors, skirting boards & door frames",
        "Vacuum and mop all floor surfaces",
        "Descale taps, showerhead & toilet",
        "Empty and clean all bins",
        "Check all rooms for any items left behind",
      ];
    }
    if (name.includes("airbnb") || name.includes("commercial")) {
      return [
        "Replace all bed linen and towels",
        "Restock bathroom consumables (soap, toilet roll)",
        "Dust all surfaces and furniture",
        "Clean bathroom — scrub toilet, sink, bath/shower",
        "Wipe kitchen worktops, hob & appliances",
        "Vacuum all carpets and rugs",
        "Mop hard floor surfaces",
        "Empty all bins and replace bin liners",
        "Check for lost property and damage",
        "Take before and after photos",
      ];
    }
    return [
      "Dust and polish all hard surfaces",
      "Empty bins and replace liners",
      "Vacuum all rugs and carpets",
      "Scrub toilet, sink and shower/bath",
      "Wipe down kitchen exterior worktops",
      "Clean kitchen appliance exteriors",
      "Mop hard floors",
    ];
  };

  const toggleTask = (index) => {
    const key = `${bookingId}_${index}`;
    setCheckedTasks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const takePhoto = async (type) => {
    Alert.alert(
      `${type === "before" ? "Before" : "After"} Photo`,
      "Take a photo, or choose one or more from your gallery.",
      [
        {
          text: "Take Photo",
          onPress: () => capturePhoto(type, "camera"),
        },
        {
          text: "Choose from Gallery (several)",
          onPress: () => capturePhoto(type, "gallery"),
        },
        { text: "Cancel", style: "cancel" },
      ]
    );
  };

  const capturePhoto = async (type, source) => {
    let result;
    if (source === "camera") {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Camera Permission Required", "Please allow camera access to take photos.");
        return;
      }
      result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [4, 3],
        quality: 0.75,
        base64: true,
      });
    } else {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Gallery Permission Required", "Please allow gallery access to choose photos.");
        return;
      }
      // Several photos at once (cropping only works for one, so it's off here).
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        selectionLimit: 10,
        orderedSelection: true,
        quality: 0.6,
        base64: true,
      });
    }

    if (result.canceled || !result.assets?.length) return;
    const assets = result.assets.filter((a) => a.base64);
    const setList = type === "before" ? setBeforePhotos : setAfterPhotos;

    // Show them all straight away, then send one by one (small uploads work on weak signal).
    setList((prev) => [...prev, ...assets.map((a) => a.uri)]);
    setPhotoUploading(type);
    let failed = 0;
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i];
      setUploadProgress(assets.length > 1 ? `${i + 1} of ${assets.length}` : "");
      try {
        await axios.post(`${API_URL}/workers/jobs/${bookingId}/photos`, {
          photos: [{ photoType: type, base64: `data:image/jpeg;base64,${asset.base64}` }],
        }, { timeout: 60000 });
      } catch {
        failed++;
        setList((prev) => prev.filter((u) => u !== asset.uri));
      }
    }
    setUploadProgress("");
    setPhotoUploading(null);
    // Replace the previews with the saved photos
    await fetchBookingDetails();
    if (failed) {
      Alert.alert(
        "Upload Failed",
        failed === assets.length
          ? "Could not upload. Please check your connection and try again."
          : `${assets.length - failed} of ${assets.length} photos were added. Please try the other ${failed} again.`,
        [{ text: "OK" }]
      );
    }
  };

  const pickDamagePhoto = async () => {
    Alert.alert("Add Damage Photo", "Take a photo, or choose one or more from your gallery.", [
      { text: "Take Photo", onPress: () => captureDamagePhoto("camera") },
      { text: "Choose from Gallery (several)", onPress: () => captureDamagePhoto("gallery") },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const captureDamagePhoto = async (source) => {
    let result;
    if (source === "camera") {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") { Alert.alert("Permission Required", "Camera access is needed."); return; }
      result = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.75, base64: true });
    } else {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") { Alert.alert("Permission Required", "Gallery access is needed."); return; }
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsMultipleSelection: true, selectionLimit: 6, quality: 0.6, base64: true });
    }
    if (result.canceled || !result.assets?.length) return;
    const picked = result.assets.filter((a) => a.base64).map((a) => ({ uri: a.uri, base64: `data:image/jpeg;base64,${a.base64}` }));
    setDamagePhotos(prev => [...prev, ...picked]);
  };

  const pickExtraTimePhoto = async () => {
    Alert.alert("Add Photo", "Show what's making the job take longer", [
      { text: "Take Photo",           onPress: () => captureExtraTimePhoto("camera")  },
      { text: "Choose from Gallery (several)",  onPress: () => captureExtraTimePhoto("gallery") },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const captureExtraTimePhoto = async (source) => {
    let result;
    if (source === "camera") {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== "granted") { Alert.alert("Permission Required", "Camera access is needed."); return; }
      result = await ImagePicker.launchCameraAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.72, base64: true });
    } else {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== "granted") { Alert.alert("Permission Required", "Gallery access is needed."); return; }
      result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsMultipleSelection: true, selectionLimit: 6, quality: 0.6, base64: true });
    }
    if (result.canceled || !result.assets?.length) return;
    const picked = result.assets.filter((a) => a.base64).map((a) => ({ uri: a.uri, base64: `data:image/jpeg;base64,${a.base64}` }));
    setExtraTimePhotos(prev => [...prev, ...picked]);
  };

  const handleSubmitExtraTimeRequest = async () => {
    if (extraTimeReasons.length === 0) {
      Alert.alert("Select a Reason", "Please tick at least one reason why more time is needed.");
      return;
    }
    setSubmittingExtraTime(true);
    try {
      await axios.post(`${API_URL}/workers/jobs/${bookingId}/extra-time-request`, {
        photos:      extraTimePhotos.map(p => ({ base64: p.base64 })),
        reasons:     extraTimeReasons,
        extraHours,
        notes:       extraNotes.trim(),
        workerName:  workerInfo?.firstName ? `${workerInfo.firstName} ${workerInfo.lastName || ""}`.trim() : undefined,
      });
      setShowExtraTimeModal(false);
      setExtraTimePhotos([]);
      setExtraTimeReasons([]);
      setExtraNotes("");
      Alert.alert(
        "✅ Request Sent",
        "Your extra time request has been sent to the admin. They will contact the customer and confirm.",
      );
    } catch (error) {
      Alert.alert("Error", error.response?.data?.error || "Could not send request. Please try again.");
    } finally {
      setSubmittingExtraTime(false);
    }
  };

  const handleCompleteWithSubmission = async () => {
    if (afterPhotos.length === 0) {
      Alert.alert("After Photo Required", "Please take an after photo before completing the job.");
      return;
    }
    setSubmittingCompletion(true);
    try {
      // Upload damage photos + report in one request
      if (damagePhotos.length > 0 || workerReport.trim()) {
        await axios.post(`${API_URL}/workers/jobs/${bookingId}/photos`, {
          photos: damagePhotos.map(p => ({ photoType: "damage", base64: p.base64 })),
          workerReport: workerReport.trim() || undefined,
        });
      }
      // Mark job complete
      await axios.post(`${API_URL}/workers/jobs/${bookingId}/complete`);
      setBooking(prev => ({ ...prev, status: "Completed" }));
      stopSharingLocation();
      setShowCompletionModal(false);
      Alert.alert("✅ Job Complete", "Great work! The job has been marked as completed.");
    } catch (error) {
      Alert.alert("Error", error.response?.data?.error || "Failed to complete job. Please try again.");
    } finally {
      setSubmittingCompletion(false);
    }
  };

  useEffect(() => {
    fetchBookingDetails();
  }, [bookingId]);

  // Seed checklist from service type once booking loads (only if not yet set)
  useEffect(() => {
    if (booking && tasks.length === 0) {
      setTasks(getChecklistForService(booking.service));
    }
  }, [booking]);

  useFocusEffect(
    useCallback(() => {
      fetchBookingDetails();
    }, [bookingId]),
  );

  const extractDetails = (detailsObj, propertyObj) => {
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

    // Admin-created format: rooms stored as details.Bedroom, details.Bathroom etc.
    roomKeys.forEach((key) => {
      if (detailsObj[key] && detailsObj[key] > 0) {
        rooms.push(`${key} (x${detailsObj[key]})`);
      }
    });

    // Customer app format: rooms stored in booking.property.bedrooms etc.
    if (rooms.length === 0 && propertyObj) {
      if (propertyObj.bedrooms      > 0) rooms.push(`Bedroom (x${propertyObj.bedrooms})`);
      if (propertyObj.bathrooms     > 0) rooms.push(`Bathroom (x${propertyObj.bathrooms})`);
      if (propertyObj.kitchens      > 0) rooms.push(`Kitchen (x${propertyObj.kitchens})`);
      if (propertyObj.receptionRooms > 0) rooms.push(`Reception Room (x${propertyObj.receptionRooms})`);
    }

    const services = [];
    let extrasList = [];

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

  const handleMessage = () => {
    navigation.navigate("ChatWithCustomer", {
      bookingId: booking?.bookingId || bookingId,
      customerName: `${booking?.customer?.firstName || "Customer"} ${booking?.customer?.lastName || ""}`,
    });
  };

  const stopSharingLocation = useCallback(() => stopSharing(), []);

  const toggleLocationSharing = async () => {
    if (sharingLocation) { await stopSharing(); return; }
    setLocationLoading(true);
    try {
      const ok = await startSharing(workerInfo.id, booking?._id);
      if (!ok) Alert.alert("Location is off", "Turn on location for Cleaniq in your phone's settings so the customer can see you're on the way.");
    } catch {
      Alert.alert("Error", "Could not start sharing your location.");
    } finally {
      setLocationLoading(false);
    }
  };

  // "On my way": the customer is told (phone + email) and can follow you until the job is done.
  const goOnTheWay = async () => {
    setActionLoading("on-the-way");
    try {
      const here = await hereNow().catch(() => null);
      if (!here) Alert.alert("Location is off", "The customer is still told you're on the way, but they can't follow you. Turn on location for Cleaniq in your phone's settings.");
      const r = await axios.post(`${API_URL}/workers/jobs/${bookingId}/on-the-way`, { workerId: workerInfo.id, ...(here || {}) });
      setBooking((prev) => ({ ...prev, jobOnTheWayTime: r.data?.booking?.jobOnTheWayTime || new Date().toISOString() }));
      if (here) await startSharing(workerInfo.id, booking?._id);
      const eta = r.data?.eta;
      Alert.alert("Customer told", eta ? `About ${eta.minutes} min away (${eta.miles} miles). Tap "I've arrived" when you get there.` : `Tap "I've arrived" when you get there.`);
    } catch (error) {
      // An older server without this step: still share the location.
      if (error.response?.status === 404) {
        await startSharing(workerInfo.id, booking?._id).catch(() => {});
        setBooking((prev) => ({ ...prev, jobOnTheWayTime: new Date().toISOString() }));
      } else Alert.alert("Error", error.response?.data?.error || "Couldn't tell the customer. Please try again.");
    } finally {
      setActionLoading(null);
    }
  };

  const startSharingLocation = (bkgId) => startSharing(workerInfo.id, bkgId).catch(() => false);

  const doAction = async (endpoint, nextStatus, successMsg) => {
    if (endpoint === "start" && beforePhotos.length === 0) {
      Alert.alert("Before Photo Required", "Please take a before photo of the property before you start cleaning.");
      return;
    }
    setActionLoading(endpoint);
    try {
      await axios.post(`${API_URL}/workers/jobs/${bookingId}/${endpoint}`);
      setBooking((prev) => ({ ...prev, status: nextStatus }));

      // Auto-start location sharing when worker arrives so admin + customer
      // can see live position without the worker needing to toggle it manually.
      if (endpoint === "arrive" && !sharingLocation) {
        await startSharingLocation(booking?._id);
      }

      if (nextStatus === "Completed") stopSharingLocation();
      Alert.alert("✅ Done", successMsg);
    } catch (error) {
      Alert.alert("Error", error.response?.data?.error || "Action failed");
    } finally {
      setActionLoading(null);
    }
  };

  const getStatusConfig = (status) => {
    const configs = {
      Assigned: booking?.jobOnTheWayTime ? {
        color: "#0B1B8F",
        bg: "#EAF6FF",
        label: "On the way",
        next: "arrive",
        nextLabel: "I've Arrived",
        nextColor: "#F59E0B",
      } : {
        color: "#3B82F6",
        bg: "#EFF6FF",
        label: "Assigned",
        next: "on-the-way",
        nextLabel: "I'm On My Way",
        nextColor: "#0B1B8F",
      },
      Arrived: {
        color: "#F59E0B",
        bg: "#FFFBEB",
        label: "Arrived",
        next: "start",
        nextLabel: "Start Cleaning",
        nextColor: "#8B5CF6",
      },
      "In Progress": {
        color: "#8B5CF6",
        bg: "#F5F3FF",
        label: "In Progress",
        next: "complete",
        nextLabel: "Complete Service",
        nextColor: "#0B1B8F",
      },
      Cleaning: {
        color: "#8B5CF6",
        bg: "#F5F3FF",
        label: "In Progress",
        next: "complete",
        nextLabel: "Complete Service",
        nextColor: "#0B1B8F",
      },
      Completed: {
        color: "#0B1B8F",
        bg: "#EAF6FF",
        label: "Completed",
        next: null,
        nextLabel: null,
        nextColor: null,
      },
    };
    return (
      configs[status] || {
        color: "#6B7280",
        bg: "#F9FAFB",
        label: status,
        next: null,
      }
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={tc("#0B1B8F")} />
        <Text style={styles.loadingText}>Loading booking...</Text>
      </View>
    );
  }

  if (!booking) return null;

  const cust = booking.customer || {};
  const { rooms, services, info } = extractDetails(booking.details, booking.property);
  const parking = info.parking;
  const entry = info.entry;
  const pet = info.pet;
  const instructions = info.instructions;
  const bookingDate = new Date(booking.schedule?.date || new Date());
  const statusCfg = getStatusConfig(booking.status);
  const nextStatusMap = {
    arrive: "Arrived",
    start: "In Progress",
    complete: "Completed",
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark() ? "light-content" : "dark-content"} backgroundColor={tc(U.bg, "bg")} />

      {/* Header */}
      <View style={styles.nhHead}>
        <TouchableOpacity style={styles.nhIconBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <ChevronLeft size={22} color={tc(U.ink)} />
        </TouchableOpacity>
        <Text style={styles.nhRef}>{booking.bookingId}</Text>
        <TouchableOpacity style={styles.nhIconBtn} onPress={handleMessage} accessibilityLabel="Message the customer">
          <MessageSquare size={19} color={tc(U.ink)} />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 130 }}>
        {(() => {
          const stage = booking.status === "Completed" ? 4 : ["In Progress", "Cleaning"].includes(booking.status) ? 3 : booking.status === "Arrived" ? 2 : booking.jobOnTheWayTime ? 1 : 0;
          const hours = Number(booking.workerDuration || booking.details?.duration || booking.duration || 0);
          const pay = (booking.workerRate || 0) * hours;
          const started = booking.jobStartTime ? new Date(booking.jobStartTime) : null;
          const secs = started && stage === 3 ? Math.max(0, Math.floor((Date.now() - started) / 1000)) : 0;
          const pct = hours ? Math.min(100, Math.round((secs / (hours * 3600)) * 100)) : 0;
          const hms = `${Math.floor(secs / 3600)}:${String(Math.floor((secs % 3600) / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
          return (
            <>
              <View style={styles.nhTitleWrap}>
                <Text style={styles.nhTitle}>{booking.service || "Cleaning"}</Text>
                <Text style={styles.nhSub}>{cust.firstName || "Customer"}{cust.lastName ? ` ${cust.lastName[0]}` : ""} · {bookingDate.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} · {getDisplayTime(booking.schedule)}</Text>
                <View style={styles.nhChips}>
                  {pay > 0 && <Text style={styles.nhPay}>£{pay.toFixed(0)}</Text>}
                  {hours > 0 && <Text style={styles.nhChip}>{hours} hours</Text>}
                  {!!booking.details?.frequency && booking.details.frequency !== "Once" && <Text style={styles.nhChip}>{booking.details.frequency}</Text>}
                </View>
              </View>
              <View style={styles.nhSteps}>
                {["On my way", "Arrived", "Cleaning", "Done"].map((label, n) => {
                  const done = stage > n + 1 || (stage === 4 && n === 3);
                  const now = stage === n + 1 && stage !== 4;
                  return (
                    <React.Fragment key={label}>
                      <View style={styles.nhStep}>
                        <View style={[styles.nhDot, (done || now) && styles.nhDotOn, now && styles.nhDotNow]}>
                          {done && <Check size={15} color="#fff" strokeWidth={3} />}
                        </View>
                        <Text style={[styles.nhStepTxt, (done || now) && styles.nhStepTxtOn]}>{label}</Text>
                      </View>
                      {n < 3 && <View style={[styles.nhLine, stage > n + 1 && styles.nhLineOn]} />}
                    </React.Fragment>
                  );
                })}
              </View>
              {stage === 3 && (
                <View style={styles.nhTimer}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.nhTimerLbl}>Cleaning time</Text>
                    <Text style={styles.nhTimerVal}>{hms}</Text>
                    {hours > 0 && <Text style={styles.nhTimerLbl}>of {hours} hours booked</Text>}
                  </View>
                  {hours > 0 && (
                    <View style={styles.nhRing}><Text style={styles.nhRingTxt}>{pct}%</Text></View>
                  )}
                </View>
              )}
            </>
          );
        })()}

        {/* ── Regular clean: every date, and drop a date / stop being the regular cleaner ── */}
        {booking.regular && (
          <View style={{ marginHorizontal: 16, marginTop: 14 }}>
            <RegularCleanCard
              regular={booking.regular}
              bookingId={booking._id}
              workerId={workerInfo?.id}
              mode="accepted"
              navigation={navigation}
              onChanged={(kind) => (kind === "dropped" ? navigation.goBack() : fetchBookingDetails())}
            />
          </View>
        )}

        {/* ── Needs more time (while there) ── */}
        {booking.status === "Arrived" && (
          <TouchableOpacity style={styles.nxMore} onPress={() => setShowExtraTimeModal(true)} activeOpacity={0.85}>
            <View style={styles.nxMoreIcon}><Timer size={18} color={tc(U.amber)} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.nxMoreTitle}>Home needs more time?</Text>
              <Text style={styles.nxMoreSub}>Ask the office for extra time</Text>
            </View>
            <ChevronRight size={18} color={tc(U.amber)} />
          </TouchableOpacity>
        )}

        {/* ── Where: map, address, Directions / Message, location sharing ── */}
        {(() => {
          const addr = booking.details?.address || "";
          const postcode = booking.details?.postcode || "";
          const full = addr + (postcode && !addr.includes(postcode) ? ", " + postcode : "");
          const live = booking.status !== "Completed";
          return (
            <>
              <SectionTitle>Where</SectionTitle>
              <AddressCard
                point={booking.point}
                showMap={live}
                address={full}
                onDirections={live ? () => Linking.openURL(`https://www.google.com/maps/search/${encodeURIComponent(full || addr)}`) : null}
                onMessage={handleMessage}
                sharing={live ? {
                  on: sharingLocation,
                  text: sharingLocation
                    ? `${cust.firstName || "The customer"} can follow you on the map until you finish`
                    : `Your location is shared by itself from ${AUTO_SHARE_MIN} min before the job`,
                } : null}
              />
            </>
          );
        })()}

        {/* ── The home ── */}
        {(rooms.length > 0 || services.length > 0 || parking || entry || pet || (instructions && instructions !== "None")) && (
          <>
            <SectionTitle>The home</SectionTitle>
            <HomeCard rooms={rooms} services={services} parking={parking} entry={entry} pet={pet} instructions={instructions} customerName={cust.firstName} />
          </>
        )}

        {!!booking.serviceSpec?.length && (
          <>
            <SectionTitle>What's included</SectionTitle>
            <SpecCard spec={booking.serviceSpec} service={booking.service} />
          </>
        )}

        {/* ── Checklist: tap a task to tick it; Edit to change the list ── */}
        {["Assigned", "Arrived", "In Progress", "Cleaning", "Completed"].includes(booking.status) && (() => {
          const doneCount = tasks.filter((_, i) => checkedTasks[`${bookingId}_${i}`]).length;
          const canEdit = booking.status !== "Completed";
          return (
            <>
              <SectionTitle right={canEdit && (
                <TouchableOpacity onPress={() => { setEditList((v) => !v); setEditingIndex(null); setAddingTask(false); }} hitSlop={10}>
                  <Text style={styles.nxLink}>{editList ? "Done" : "Edit"}</Text>
                </TouchableOpacity>
              )}>Checklist</SectionTitle>
              <View style={styles.nxCard}>
                <View style={styles.nxProgHead}>
                  <Text style={styles.nxProgTxt}>{doneCount === tasks.length && tasks.length ? "All done" : `${doneCount} of ${tasks.length} done`}</Text>
                  <View style={styles.nxProg}><View style={[styles.nxProgFill, { width: tasks.length > 0 ? `${(doneCount / tasks.length) * 100}%` : "0%" }]} /></View>
                </View>
                {tasks.map((task, i) => {
                  const key = `${bookingId}_${i}`;
                  const done = !!checkedTasks[key];
                  const isEditing = editingIndex === i;
                  return (
                    <View key={i} style={[styles.nxTask, i === tasks.length - 1 && !editList && { borderBottomWidth: 0 }]}>
                      {isEditing ? (
                        <>
                          <TextInput style={styles.checkEditInput} value={editingText} onChangeText={setEditingText} autoFocus multiline />
                          <TouchableOpacity style={styles.checkIconBtn} onPress={() => {
                            if (editingText.trim()) setTasks(prev => prev.map((t, idx) => idx === i ? editingText.trim() : t));
                            setEditingIndex(null); setEditingText("");
                          }}>
                            <Check size={17} color={tc(U.green)} strokeWidth={2.5} />
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.checkIconBtn} onPress={() => { setEditingIndex(null); setEditingText(""); }}>
                            <X size={17} color={tc(U.sub)} strokeWidth={2.5} />
                          </TouchableOpacity>
                        </>
                      ) : (
                        <>
                          <TouchableOpacity style={styles.nxTaskTap} onPress={() => (editList ? null : toggleTask(i))} activeOpacity={0.7} disabled={editList}>
                            <View style={[styles.nxTick, done && styles.nxTickOn]}>{done && <Check size={15} color="#fff" strokeWidth={3} />}</View>
                            <Text style={[styles.nxTaskTxt, done && styles.nxTaskDone]}>{task}</Text>
                          </TouchableOpacity>
                          {editList && (
                            <>
                              <TouchableOpacity style={styles.checkIconBtn} onPress={() => { setEditingIndex(i); setEditingText(task); }} accessibilityLabel="Change task">
                                <Pencil size={16} color={tc(U.sub)} strokeWidth={2} />
                              </TouchableOpacity>
                              <TouchableOpacity style={styles.checkIconBtn} accessibilityLabel="Remove task" onPress={() => {
                                Alert.alert("Remove task?", task, [
                                  { text: "Cancel", style: "cancel" },
                                  { text: "Remove", style: "destructive", onPress: () => {
                                    setTasks(prev => prev.filter((_, idx) => idx !== i));
                                    setCheckedTasks(prev => { const n = { ...prev }; delete n[key]; return n; });
                                  }},
                                ]);
                              }}>
                                <Trash2 size={16} color={tc(U.red)} strokeWidth={2} />
                              </TouchableOpacity>
                            </>
                          )}
                        </>
                      )}
                    </View>
                  );
                })}
                {editList && (addingTask ? (
                  <View style={[styles.nxTask, { borderBottomWidth: 0 }]}>
                    <TextInput style={styles.checkEditInput} value={newTaskText} onChangeText={setNewTaskText} placeholder="New task…" placeholderTextColor={tc(U.faint)} autoFocus multiline />
                    <TouchableOpacity style={styles.checkIconBtn} onPress={() => { if (newTaskText.trim()) setTasks(prev => [...prev, newTaskText.trim()]); setNewTaskText(""); setAddingTask(false); }}>
                      <Check size={17} color={tc(U.green)} strokeWidth={2.5} />
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.checkIconBtn} onPress={() => { setNewTaskText(""); setAddingTask(false); }}>
                      <X size={17} color={tc(U.sub)} strokeWidth={2.5} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity style={styles.nxAdd} onPress={() => setAddingTask(true)}>
                    <Plus size={17} color={tc(U.green)} strokeWidth={2.5} />
                    <Text style={styles.nxLink}>Add a task</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          );
        })()}

        {/* ── Photos: before (when there) and after (while cleaning) ── */}
        {["Arrived", "In Progress", "Cleaning", "Completed"].includes(booking.status) && (
          <>
            <SectionTitle>Photos</SectionTitle>
            {[
              { kind: "before", label: "Before", list: beforePhotos, need: "Needed before you start cleaning", show: true },
              { kind: "after", label: "After", list: afterPhotos, need: "Needed before you finish", show: ["In Progress", "Cleaning", "Completed"].includes(booking.status) },
            ].filter((x) => x.show).map((x) => (
              <View key={x.kind} style={[styles.nxCard, { padding: 14, marginBottom: 10 }]}>
                <View style={styles.nxPhotoHead}>
                  <Text style={styles.nxPhotoLbl}>{x.label}</Text>
                  <Text style={[styles.nxPhotoCount, x.list.length > 0 && { color: U.green }]}>
                    {x.list.length > 0 ? `${x.list.length} photo${x.list.length > 1 ? "s" : ""}` : booking.status !== "Completed" ? x.need : "None"}
                  </Text>
                </View>
                <View style={styles.nxPhotoGrid}>
                  {x.list.map((uri, i) => (
                    <Image key={i} source={{ uri }} style={styles.nxPhoto} resizeMode="cover" />
                  ))}
                  {booking.status !== "Completed" && (
                    photoUploading === x.kind ? (
                      <View style={[styles.nxPhoto, styles.nxPhotoAdd]}><ActivityIndicator color={tc(U.green)} />{!!uploadProgress && <Text style={styles.nxPhotoAddTxt}>{uploadProgress}</Text>}</View>
                    ) : (
                      <TouchableOpacity style={[styles.nxPhoto, styles.nxPhotoAdd]} onPress={() => takePhoto(x.kind)} accessibilityLabel={`Add ${x.kind} photo`}>
                        <Camera size={22} color={tc(U.green)} />
                        <Text style={styles.nxPhotoAddTxt}>Add</Text>
                      </TouchableOpacity>
                    )
                  )}
                </View>
              </View>
            ))}
          </>
        )}

        {/* ── Pay ── */}
        {(() => {
          const hours = Number(booking.details?.duration || booking.workerDuration || booking.duration || 0);
          return (
            <>
              <SectionTitle>Your pay</SectionTitle>
              <PayCard total={(booking.workerRate || 0) * hours} rate={booking.workerRate} hours={hours} />
            </>
          );
        })()}

        {/* ── Finished ── */}
        {booking.status === "Completed" && (
          <View style={styles.nxDone}>
            <CheckCircle size={22} color={tc(U.green)} />
            <Text style={styles.nxDoneTxt}>Job finished. Well done!</Text>
          </View>
        )}

      </ScrollView>

      {/* Bottom bar: photos + the next step */}
      {statusCfg.next && (
        <View style={styles.nhBar}>
          {["Arrived", "In Progress", "Cleaning"].includes(booking.status) && (
            <TouchableOpacity style={styles.nhCam} onPress={() => takePhoto(booking.status === "Arrived" ? "before" : "after")} accessibilityLabel="Take a photo">
              <Camera size={22} color={tc(U.ink)} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={[styles.nhMain, statusCfg.next === "start" && !isJobTomorrowOrLater() && styles.mainActionBtnDisabled]}
            onPress={() => {
              if (statusCfg.next === "complete") setShowCompletionModal(true);
              else if (statusCfg.next === "on-the-way") goOnTheWay();
              else doAction(statusCfg.next, nextStatusMap[statusCfg.next], `Status updated to ${nextStatusMap[statusCfg.next]}`);
            }}
            disabled={actionLoading !== null || (statusCfg.next === "start" && !isJobTomorrowOrLater())}
            activeOpacity={0.85}
          >
            {actionLoading === statusCfg.next ? <ActivityIndicator color="#fff" /> : (
              <>
                {statusCfg.next === "on-the-way" && <Navigation size={19} color="#fff" />}
                {statusCfg.next === "arrive" && <Flag size={19} color="#fff" />}
                {statusCfg.next === "start" && <Play size={19} color="#fff" />}
                {statusCfg.next === "complete" && <CheckCircle size={19} color="#fff" />}
                <Text style={styles.nhMainTxt}>{statusCfg.next === "start" && !isJobTomorrowOrLater() ? "Available on the day" : statusCfg.next === "complete" ? "Finish job" : statusCfg.nextLabel}</Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}

      {/* ── Extra Time Modal ── */}
      {showExtraTimeModal && (
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>Request Extra Time</Text>
                <Text style={styles.sheetSub}>Photos + reasons → sent to admin</Text>
              </View>
              <TouchableOpacity onPress={() => setShowExtraTimeModal(false)} style={styles.sheetClose}>
                <X size={20} color={tc("#4A5B8C")} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 28 }} showsVerticalScrollIndicator={false}>
              <Text style={styles.sheetSectionLbl}>📸 Step 1 — Take Photos</Text>
              <Text style={styles.sheetHint}>Show the areas that need more work — kitchen grease, dirty bathrooms, cluttered rooms, etc.</Text>
              <View style={styles.photoThumbGrid}>
                {extraTimePhotos.map((p, i) => (
                  <View key={i} style={styles.thumbWrap}>
                    <Image source={{ uri: p.uri }} style={styles.thumb} resizeMode="cover" />
                    <TouchableOpacity style={styles.thumbRemove} onPress={() => setExtraTimePhotos(prev => prev.filter((_, idx) => idx !== i))}>
                      <X size={12} color={tc("#fff")} strokeWidth={3} />
                    </TouchableOpacity>
                  </View>
                ))}
                <TouchableOpacity style={styles.thumbAdd} onPress={pickExtraTimePhoto}>
                  <Camera size={22} color={tc("#000066")} />
                  <Text style={styles.thumbAddTxt}>Add</Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.sheetSectionLbl, { marginTop: 20 }]}>✅ Step 2 — Select Reasons</Text>
              <Text style={styles.sheetHint}>Tick everything that applies.</Text>
              <View style={{ marginTop: 8 }}>
                {EXTRA_TIME_REASONS.map((reason) => {
                  const selected = extraTimeReasons.includes(reason);
                  return (
                    <TouchableOpacity key={reason} onPress={() => setExtraTimeReasons(prev => selected ? prev.filter(r => r !== reason) : [...prev, reason])} style={[styles.reasonRow, selected && styles.reasonRowSel]} activeOpacity={0.7}>
                      <View style={[styles.reasonCheck, selected && styles.reasonCheckSel]}>
                        {selected && <Check size={12} color={tc("#fff")} strokeWidth={3} />}
                      </View>
                      <Text style={[styles.reasonTxt, selected && styles.reasonTxtSel]}>{reason}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.sheetSectionLbl, { marginTop: 20 }]}>⏱ Step 3 — How Many Extra Hours?</Text>
              <View style={styles.hoursRow}>
                {[0.5, 1, 1.5, 2, 2.5, 3, 4].map(h => (
                  <TouchableOpacity key={h} onPress={() => setExtraHours(h)} style={[styles.hoursBtn, extraHours === h && styles.hoursBtnSel]}>
                    <Text style={[styles.hoursBtnTxt, extraHours === h && styles.hoursBtnTxtSel]}>+{h}h</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {booking.details?.duration ? (
                <View style={styles.hoursSummary}>
                  <View style={styles.hoursSumItem}>
                    <Text style={styles.hoursSumVal}>{booking.details.duration}h</Text>
                    <Text style={styles.hoursSumLbl}>Booked</Text>
                  </View>
                  <Text style={styles.hoursSumOp}>+</Text>
                  <View style={styles.hoursSumItem}>
                    <Text style={[styles.hoursSumVal, ts({ color: "#B45309" })]}>{extraHours}h</Text>
                    <Text style={styles.hoursSumLbl}>Extra</Text>
                  </View>
                  <Text style={styles.hoursSumOp}>=</Text>
                  <View style={styles.hoursSumItem}>
                    <Text style={[styles.hoursSumVal, ts({ color: "#000066" })]}>{parseFloat(booking.details.duration) + extraHours}h</Text>
                    <Text style={styles.hoursSumLbl}>New Total</Text>
                  </View>
                </View>
              ) : null}

              <Text style={[styles.sheetSectionLbl, { marginTop: 20 }]}>📝 Step 4 — Any Extra Notes?</Text>
              <TextInput style={styles.reportInput} placeholder="e.g. Kitchen oven has heavy grease build-up, bathroom tiles need scrubbing..." placeholderTextColor={tc("#9CA3AF")} value={extraNotes} onChangeText={setExtraNotes} multiline textAlignVertical="top" />

              <TouchableOpacity
                style={[styles.submitBtn, ts({ backgroundColor: "#B45309", marginTop: 20 }), (submittingExtraTime || extraTimeReasons.length === 0) && { opacity: 0.55 }]}
                onPress={handleSubmitExtraTimeRequest}
                disabled={submittingExtraTime || extraTimeReasons.length === 0}
              >
                {submittingExtraTime ? <ActivityIndicator color={tc("#fff")} /> : (
                  <>
                    <Timer size={18} color={tc("#fff")} />
                    <Text style={styles.submitBtnTxt}>Send Request to Admin</Text>
                  </>
                )}
              </TouchableOpacity>
              {extraTimeReasons.length === 0 && <Text style={styles.warnTxt}>⚠️ Select at least one reason to continue.</Text>}
            </ScrollView>
          </View>
        </View>
      )}

      {/* ── Completion Modal ── */}
      {showCompletionModal && (
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <View>
                <Text style={styles.sheetTitle}>Complete Job</Text>
                <Text style={styles.sheetSub}>Submit photos & report before finishing</Text>
              </View>
              <TouchableOpacity onPress={() => setShowCompletionModal(false)} style={styles.sheetClose}>
                <X size={20} color={tc("#4A5B8C")} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20 }} showsVerticalScrollIndicator={false}>
              <Text style={styles.sheetSectionLbl}>📸 Job Photos</Text>
              <View style={styles.photoStatusRow}>
                <View style={[styles.photoStatusChip, beforePhotos.length > 0 ? styles.photoStatusDone : styles.photoStatusWarn]}>
                  {beforePhotos.length > 0 ? <CheckCircle2 size={14} color={tc("#000066")} strokeWidth={2.5} /> : <AlertCircle size={14} color={tc("#B45309")} />}
                  <Text style={beforePhotos.length > 0 ? styles.photoStatusTxtDone : styles.photoStatusTxtWarn}>Before {beforePhotos.length > 0 ? `${beforePhotos.length} photo${beforePhotos.length > 1 ? "s" : ""} ✓` : "missing"}</Text>
                </View>
                <View style={[styles.photoStatusChip, afterPhotos.length > 0 ? styles.photoStatusDone : styles.photoStatusWarn]}>
                  {afterPhotos.length > 0 ? <CheckCircle2 size={14} color={tc("#000066")} strokeWidth={2.5} /> : <AlertCircle size={14} color={tc("#B45309")} />}
                  <Text style={afterPhotos.length > 0 ? styles.photoStatusTxtDone : styles.photoStatusTxtWarn}>After {afterPhotos.length > 0 ? `${afterPhotos.length} photo${afterPhotos.length > 1 ? "s" : ""} ✓` : "missing — required"}</Text>
                </View>
              </View>

              <Text style={styles.sheetSectionLbl}>⚠️ Damage Photos (optional)</Text>
              <Text style={styles.sheetHint}>Add photos of any damage found at the property.</Text>
              <View style={styles.photoThumbGrid}>
                {damagePhotos.map((p, i) => (
                  <View key={i} style={styles.thumbWrap}>
                    <Image source={{ uri: p.uri }} style={styles.thumb} resizeMode="cover" />
                    <TouchableOpacity style={styles.thumbRemove} onPress={() => setDamagePhotos(prev => prev.filter((_, idx) => idx !== i))}>
                      <X size={12} color={tc("#fff")} strokeWidth={3} />
                    </TouchableOpacity>
                  </View>
                ))}
                <TouchableOpacity style={styles.thumbAdd} onPress={pickDamagePhoto}>
                  <Camera size={22} color={tc("#000066")} />
                  <Text style={styles.thumbAddTxt}>Add</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.sheetSectionLbl}>📝 Written Report (optional)</Text>
              <Text style={styles.sheetHint}>Note any issues, access problems, or extra work done.</Text>
              <TextInput style={styles.reportInput} placeholder="e.g. Found mould behind washing machine. Notified customer. Extra 20 min spent on oven..." placeholderTextColor={tc("#9CA3AF")} value={workerReport} onChangeText={setWorkerReport} multiline textAlignVertical="top" />

              <TouchableOpacity
                style={[styles.submitBtn, (afterPhotos.length === 0 || submittingCompletion) && { opacity: 0.6 }]}
                onPress={handleCompleteWithSubmission}
                disabled={afterPhotos.length === 0 || submittingCompletion}
              >
                {submittingCompletion ? <ActivityIndicator color={tc("#fff")} /> : (
                  <>
                    <CheckCircle size={18} color={tc("#fff")} />
                    <Text style={styles.submitBtnTxt}>Submit & Complete Job</Text>
                  </>
                )}
              </TouchableOpacity>
              {afterPhotos.length === 0 && <Text style={styles.warnTxt}>⚠️ Go back and take an after photo before you can complete this job.</Text>}
            </ScrollView>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
};

const SCREEN_W = Dimensions.get("window").width;
const PHOTO_TILE = (SCREEN_W - 64 - 6) / 2; // card padding 32px each side + 6px gap

const styles = themed(StyleSheet.create({
  container: { flex: 1, backgroundColor: U.bg },
  nhHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 6, paddingBottom: 6 },
  nhIconBtn: { width: 42, height: 42, borderRadius: 13, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  nhRef: { fontSize: 15, fontWeight: "700", color: U.sub },
  nhTitleWrap: { paddingHorizontal: 20, paddingTop: 8 },
  nhTitle: { fontSize: 26, fontWeight: "800", color: U.ink, letterSpacing: -0.4 },
  nhSub: { fontSize: 15, fontWeight: "500", color: U.sub, marginTop: 3 },
  nhChips: { flexDirection: "row", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" },
  nhPay: { fontSize: 20, fontWeight: "800", color: U.green, marginRight: 4 },
  nhChip: { fontSize: 12, fontWeight: "700", color: U.ink, backgroundColor: "#EEF1F7", paddingVertical: 5, paddingHorizontal: 10, borderRadius: 999, overflow: "hidden" },
  nhSteps: { flexDirection: "row", alignItems: "flex-start", marginHorizontal: 20, marginTop: 18 },
  nhStep: { alignItems: "center", width: 64 },
  nhDot: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: U.line, backgroundColor: U.card, alignItems: "center", justifyContent: "center" },
  nhDotOn: { backgroundColor: U.green, borderColor: U.green },
  nhDotNow: { backgroundColor: U.card, borderWidth: 3 },
  nhStepTxt: { fontSize: 12, fontWeight: "600", color: U.faint, marginTop: 6, textAlign: "center" },
  nhStepTxtOn: { color: U.ink, fontWeight: "800" },
  nhLine: { flex: 1, height: 3, borderRadius: 2, backgroundColor: U.line, marginTop: 14 },
  nhLineOn: { backgroundColor: U.green },
  nhTimer: { flexDirection: "row", alignItems: "center", marginHorizontal: 20, marginTop: 16, padding: 18, borderRadius: 20, backgroundColor: U.card, borderWidth: 1, borderColor: U.line },
  nhTimerLbl: { fontSize: 13, fontWeight: "600", color: U.sub },
  nhTimerVal: { fontSize: 34, fontWeight: "800", color: U.ink, letterSpacing: -1, marginVertical: 2 },
  nhRing: { width: 70, height: 70, borderRadius: 35, borderWidth: 7, borderColor: U.green, alignItems: "center", justifyContent: "center" },
  nhRingTxt: { fontSize: 15, fontWeight: "800", color: U.ink },
  nhBar: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, backgroundColor: U.bg, borderTopWidth: 1, borderTopColor: U.line },
  nhCam: { width: 56, height: 56, borderRadius: 16, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  nhMain: { flex: 1, height: 56, borderRadius: 16, backgroundColor: U.green, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  nhMainTxt: { color: "#fff", fontSize: 17, fontWeight: "800" },
  nxCard: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line, marginHorizontal: 20, overflow: "hidden" },
  nxLink: { fontSize: 15, fontWeight: "700", color: U.green },
  nxMore: { flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 20, marginTop: 16, padding: 14, borderRadius: 18, backgroundColor: "#FFF8E6", borderWidth: 1, borderColor: "#F6E3B4" },
  nxMoreIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: "#FDEFC8", alignItems: "center", justifyContent: "center" },
  nxMoreTitle: { fontSize: 15, fontWeight: "800", color: U.ink },
  nxMoreSub: { fontSize: 13, fontWeight: "500", color: U.sub, marginTop: 1 },
  nxProgHead: { padding: 16, paddingBottom: 6 },
  nxProgTxt: { fontSize: 14, fontWeight: "700", color: U.sub, marginBottom: 8 },
  nxProg: { height: 6, borderRadius: 3, backgroundColor: U.line, overflow: "hidden" },
  nxProgFill: { height: 6, borderRadius: 3, backgroundColor: U.green },
  nxTask: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: U.line, minHeight: 54 },
  nxTaskTap: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  nxTick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: "#C9D0E0", alignItems: "center", justifyContent: "center" },
  nxTickOn: { backgroundColor: U.green, borderColor: U.green },
  nxTaskTxt: { flex: 1, fontSize: 15, fontWeight: "600", color: U.ink, lineHeight: 20 },
  nxTaskDone: { color: U.faint, textDecorationLine: "line-through" },
  nxAdd: { flexDirection: "row", alignItems: "center", gap: 8, padding: 16 },
  nxPhotoHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  nxPhotoLbl: { fontSize: 16, fontWeight: "800", color: U.ink },
  nxPhotoCount: { fontSize: 13, fontWeight: "600", color: U.sub, flexShrink: 1, textAlign: "right", marginLeft: 10 },
  nxPhotoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  nxPhoto: { width: 76, height: 76, borderRadius: 12, backgroundColor: U.bg },
  nxPhotoAdd: { borderWidth: 1.5, borderStyle: "dashed", borderColor: "#A6D6F5", backgroundColor: U.mint, alignItems: "center", justifyContent: "center", gap: 2 },
  nxPhotoAddTxt: { fontSize: 12, fontWeight: "700", color: U.green },
  nxDone: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 20, marginTop: 20, padding: 16, borderRadius: 18, backgroundColor: U.mint },
  nxDoneTxt: { fontSize: 15, fontWeight: "800", color: U.green },
  loadingContainer: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F4F6F5" },
  loadingText: { marginTop: 12, color: "#4A5B8C", fontSize: 14 },

  // Header
  header: {
    backgroundColor: "#000066",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    paddingTop: 16,
    gap: 8,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center", justifyContent: "center",
  },
  headerCenter: { flex: 1, alignItems: "center" },
  headerTitle: { fontSize: 16, fontWeight: "700", color: "#fff", marginBottom: 3 },
  statusPill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10 },
  statusPillText: { fontSize: 10, fontWeight: "800", color: "#fff", textTransform: "uppercase", letterSpacing: 0.5 },

  scroll: { flex: 1 },

  // Hero card
  heroCard: {
    flexDirection: "row",
    alignItems: "center",
    margin: 16,
    marginBottom: 0,
    backgroundColor: "#fff",
    borderRadius: 18,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 3,
  },
  heroLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  heroIconWrap: {
    width: 48, height: 48, borderRadius: 14,
    backgroundColor: "#DCFCE7",
    alignItems: "center", justifyContent: "center",
  },
  heroInfo: { flex: 1 },
  heroService: { fontSize: 16, fontWeight: "800", color: "#111827" },
  heroCustomer: { fontSize: 13, color: "#374151", marginTop: 1, fontWeight: "500" },
  heroRef: { fontSize: 11, color: "#9CA3AF", marginTop: 2 },
  heroEarnings: {
    alignItems: "center",
    backgroundColor: "#F2FAFF",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  heroEarningsAmt: { fontSize: 20, fontWeight: "900", color: "#000066" },
  heroEarningsLbl: { fontSize: 9, color: "#059669", marginTop: 1, fontWeight: "700", textTransform: "uppercase" },

  // Schedule strip
  scheduleStrip: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: 16,
    marginTop: 10,
    backgroundColor: "#fff",
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
    flexWrap: "wrap",
  },
  scheduleItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  scheduleItemTxt: { fontSize: 12, fontWeight: "600", color: "#374151" },
  scheduleDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: "#D1D5DB" },

  // Action
  actionWrap: { marginHorizontal: 16, marginTop: 14 },
  mainActionBtn: {
    borderRadius: 16,
    paddingVertical: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  mainActionBtnDisabled: { opacity: 0.5 },
  mainActionTxt: { fontSize: 16, fontWeight: "800", color: "#fff" },

  // Extra time button
  extraTimeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginTop: 10,
    backgroundColor: "#FFF7ED",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1.5,
    borderColor: "#FED7AA",
  },
  extraTimeBtnIcon: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: "#FEF3C7",
    alignItems: "center", justifyContent: "center",
  },
  extraTimeBtnBody: { flex: 1 },
  extraTimeBtnTitle: { fontSize: 13, fontWeight: "700", color: "#92400E" },
  extraTimeBtnSub: { fontSize: 11, color: "#B45309", marginTop: 1 },

  // Quick actions
  quickRow: { flexDirection: "row", gap: 10, marginHorizontal: 16, marginTop: 14 },
  quickCard: {
    flex: 1, backgroundColor: "#fff", borderRadius: 14,
    paddingVertical: 12, alignItems: "center", gap: 6,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05, shadowRadius: 4, elevation: 1,
  },
  quickIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  quickTxt: { fontSize: 11, fontWeight: "600", color: "#374151" },

  // Card (generic content block)
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 1,
  },

  // Location sharing
  locationShareRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  locationShareIconWrap: {
    width: 40, height: 40, borderRadius: 12,
    backgroundColor: "#DCFCE7", alignItems: "center", justifyContent: "center",
  },
  locationShareIconActive: { backgroundColor: "#000066" },
  locationShareBody: { flex: 1 },
  locationShareTitle: { fontSize: 13, fontWeight: "700", color: "#111827" },
  locationShareSub: { fontSize: 11, color: "#6B7280", marginTop: 1 },
  locationToggle: {
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: 10, backgroundColor: "#000066",
    minWidth: 58, alignItems: "center",
  },
  locationToggleActive: { backgroundColor: "#EF4444" },
  locationToggleTxt: { fontSize: 12, fontWeight: "700", color: "#fff" },

  // Section headers
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: 16,
    marginTop: 20,
    marginBottom: 4,
  },
  sectionTitle: { fontSize: 11, fontWeight: "800", color: "#374151", textTransform: "uppercase", letterSpacing: 0.6 },
  sectionTitleIcon: { fontSize: 14 },

  // Location
  locationAddr: { fontSize: 14, fontWeight: "600", color: "#111827", lineHeight: 20 },

  // Chips
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20,
    backgroundColor: "#F2FAFF", borderWidth: 1, borderColor: "#BBF7D0",
  },
  chipTxt: { fontSize: 12, fontWeight: "600", color: "#000066" },
  chipGold: { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" },

  // Property info
  infoChipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  infoChip: {
    flexDirection: "row", alignItems: "center", gap: 6,
    paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: 20, backgroundColor: "#F9FAFB", borderWidth: 1, borderColor: "#E5E7EB",
  },
  infoChipTxt: { fontSize: 12, color: "#374151", fontWeight: "500" },
  instructionBox: {
    backgroundColor: "#F2FAFF", borderRadius: 10, padding: 12,
    borderWidth: 1, borderColor: "#BBF7D0",
  },
  instructionLbl: { fontSize: 10, fontWeight: "700", color: "#059669", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 4 },
  instructionTxt: { fontSize: 13, color: "#14237A", lineHeight: 18 },

  // Checklist
  checklistBadge: {
    marginLeft: "auto",
    backgroundColor: "#000066", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8,
  },
  checklistBadgeTxt: { fontSize: 11, fontWeight: "800", color: "#fff" },
  progressBar: { height: 4, borderRadius: 4, backgroundColor: "#D1FAE5", marginBottom: 12, overflow: "hidden" },
  progressFill: { height: "100%", borderRadius: 4, backgroundColor: "#000066" },
  checkRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#F3F4F6",
  },
  checkRowDone: { backgroundColor: "#F9FFFE" },
  checkCircle: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 2,
    borderColor: "#D1D5DB", alignItems: "center", justifyContent: "center", backgroundColor: "#fff",
  },
  checkCircleDone: { backgroundColor: "#000066", borderColor: "#000066" },
  checkTxt: { flex: 1, fontSize: 13, fontWeight: "500", color: "#111827", lineHeight: 18 },
  checkTxtDone: { color: "#9CA3AF", textDecorationLine: "line-through" },
  checkIconBtn: { width: 28, height: 28, alignItems: "center", justifyContent: "center", borderRadius: 8 },
  checkEditInput: {
    flex: 1, fontSize: 13, fontWeight: "500", color: "#111827",
    borderWidth: 1.5, borderColor: "#BBF7D0", borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 6, backgroundColor: "#F2FAFF", minHeight: 36,
  },
  addTaskBtn: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 12 },
  addTaskTxt: { fontSize: 13, fontWeight: "700", color: "#000066" },

  // Photos
  photoLabelRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  photoBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  photoBadgeTxt: { fontSize: 10, fontWeight: "900", letterSpacing: 0.8 },
  photoTakenTag: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: "#DCFCE7", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8,
  },
  photoTakenTxt: { fontSize: 10, fontWeight: "700", color: "#000066" },
  photoSnapBtn: { alignItems: "center", paddingVertical: 24, gap: 8 },
  photoSnapIcon: {
    width: 60, height: 60, borderRadius: 30,
    backgroundColor: "#F2FAFF", alignItems: "center", justifyContent: "center",
  },
  photoSnapTxt: { fontSize: 14, fontWeight: "700", color: "#111827" },
  photoSnapSub: { fontSize: 11, color: "#6B7280", fontWeight: "500" },
  photoPreviewWrap: { width: "100%", height: 200, borderRadius: 12, overflow: "hidden" },
  photoPreview: { width: "100%", height: "100%" },
  retakeBtn: {
    position: "absolute", bottom: 10, right: 10,
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: "rgba(0,0,0,0.6)", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10,
  },
  retakeTxt: { fontSize: 11, fontWeight: "700", color: "#fff" },
  photoOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,0,0.45)",
    alignItems: "center", justifyContent: "center", gap: 6,
  },
  photoUploadTxt: { fontSize: 12, fontWeight: "700", color: "#6B7280" },
  photoGrid: {
    flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10,
  },
  photoGridItem: {
    width: PHOTO_TILE, height: PHOTO_TILE,
    borderRadius: 12, backgroundColor: "#F3F4F6",
  },
  photoThumb: {
    width: 90, height: 90, borderRadius: 12, overflow: "hidden",
    backgroundColor: "#F3F4F6",
  },
  photoAddBtn: {
    alignItems: "center", justifyContent: "center", gap: 4,
    backgroundColor: "#FEF3C7", borderWidth: 1.5, borderColor: "#FCD34D",
    borderStyle: "dashed",
  },
  photoAddTxt: { fontSize: 10, fontWeight: "800" },
  photoAddMoreBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: "#FEF3C7", borderWidth: 1.5, borderColor: "#FCD34D",
    borderStyle: "dashed", borderRadius: 12, paddingVertical: 12,
  },
  photoAddMoreTxt: { fontSize: 13, fontWeight: "800" },

  // Pay
  payRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 10 },
  payLbl: { fontSize: 13, color: "#6B7280" },
  payVal: { fontSize: 15, fontWeight: "700", color: "#111827" },
  payDivider: { height: 1, backgroundColor: "#F3F4F6" },

  // Completed
  completedBanner: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: "#DCFCE7", marginHorizontal: 16, marginTop: 16,
    borderRadius: 14, padding: 16, borderWidth: 1, borderColor: "#BBF7D0",
  },
  completedTxt: { fontSize: 14, fontWeight: "700", color: "#166534" },

  // Modal overlay + bottom sheet
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(0,0,60,0.55)",
    justifyContent: "flex-end",
    zIndex: 100,
  },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    maxHeight: "92%", flex: 1, marginTop: "auto", paddingTop: 4,
  },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: "#E5E7EB", alignSelf: "center", marginTop: 8, marginBottom: 4 },
  sheetHeader: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start",
    paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#F3F4F6",
  },
  sheetTitle: { fontSize: 18, fontWeight: "800", color: "#111827" },
  sheetSub: { fontSize: 12, color: "#6B7280", marginTop: 2 },
  sheetClose: { width: 36, height: 36, borderRadius: 18, backgroundColor: "#F3F4F6", alignItems: "center", justifyContent: "center" },
  sheetSectionLbl: { fontSize: 11, fontWeight: "800", color: "#374151", textTransform: "uppercase", letterSpacing: 0.5, marginTop: 18, marginBottom: 6 },
  sheetHint: { fontSize: 12, color: "#9CA3AF", marginBottom: 10 },

  // Photo grid (in modals)
  photoThumbGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 4 },
  thumbWrap: { width: 80, height: 80, borderRadius: 12, overflow: "hidden", position: "relative" },
  thumb: { width: "100%", height: "100%" },
  thumbRemove: {
    position: "absolute", top: 4, right: 4,
    width: 20, height: 20, borderRadius: 10,
    backgroundColor: "rgba(239,68,68,0.85)",
    alignItems: "center", justifyContent: "center",
  },
  thumbAdd: {
    width: 80, height: 80, borderRadius: 12,
    backgroundColor: "#F2FAFF", borderWidth: 1.5,
    borderColor: "#BBF7D0", borderStyle: "dashed",
    alignItems: "center", justifyContent: "center", gap: 4,
  },
  thumbAddTxt: { fontSize: 11, fontWeight: "700", color: "#000066" },

  // Photo status chips (completion modal)
  photoStatusRow: { flexDirection: "row", gap: 8, flexWrap: "wrap", marginBottom: 4 },
  photoStatusChip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1 },
  photoStatusDone: { backgroundColor: "#DCFCE7", borderColor: "#86EFAC" },
  photoStatusWarn: { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" },
  photoStatusTxtDone: { fontSize: 12, fontWeight: "700", color: "#000066" },
  photoStatusTxtWarn: { fontSize: 12, fontWeight: "700", color: "#92400E" },

  // Report input
  reportInput: {
    backgroundColor: "#F9FAFB", borderWidth: 1, borderColor: "#E5E7EB",
    borderRadius: 14, padding: 14, fontSize: 13, color: "#111827",
    minHeight: 110, lineHeight: 20, marginBottom: 4,
  },

  // Submit button
  submitBtn: {
    backgroundColor: "#000066", borderRadius: 16,
    paddingVertical: 17, flexDirection: "row",
    alignItems: "center", justifyContent: "center",
    gap: 8, marginTop: 18,
  },
  submitBtnTxt: { fontSize: 16, fontWeight: "800", color: "#fff" },
  warnTxt: { fontSize: 12, color: "#92400E", textAlign: "center", marginTop: 10, fontWeight: "600" },

  // Extra time reasons
  reasonRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingVertical: 11, paddingHorizontal: 12,
    borderRadius: 10, borderWidth: 1.5, borderColor: "#E5E7EB",
    marginBottom: 7, backgroundColor: "#fff",
  },
  reasonRowSel: { borderColor: "#F59E0B", backgroundColor: "#FFFBEB" },
  reasonCheck: { width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: "#D1D5DB", alignItems: "center", justifyContent: "center" },
  reasonCheckSel: { backgroundColor: "#F59E0B", borderColor: "#F59E0B" },
  reasonTxt: { flex: 1, fontSize: 13, color: "#374151", fontWeight: "500" },
  reasonTxtSel: { color: "#92400E", fontWeight: "700" },

  // Extra hours
  hoursRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  hoursBtn: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: "#F3F4F6", borderWidth: 1.5, borderColor: "#E5E7EB" },
  hoursBtnSel: { backgroundColor: "#FFF7ED", borderColor: "#F59E0B" },
  hoursBtnTxt: { fontSize: 14, fontWeight: "700", color: "#6B7280" },
  hoursBtnTxtSel: { color: "#92400E", fontWeight: "800" },
  hoursSummary: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-around",
    marginTop: 14, padding: 14, borderRadius: 12,
    backgroundColor: "#F2FAFF", borderWidth: 1, borderColor: "#BBF7D0",
  },
  hoursSumItem: { alignItems: "center" },
  hoursSumVal: { fontSize: 22, fontWeight: "900", color: "#111827" },
  hoursSumLbl: { fontSize: 10, color: "#4A5B8C", fontWeight: "700", marginTop: 3, textTransform: "uppercase" },
  hoursSumOp: { fontSize: 22, fontWeight: "700", color: "#D1D5DB" },
}));

export default AcceptedBookingDetailScreen;
