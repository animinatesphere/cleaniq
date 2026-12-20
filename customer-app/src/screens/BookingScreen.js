import React, { useState, useEffect, useContext, useRef } from "react";
import { feeForService } from "../utils/setupFee";
import {
  View, Text, StyleSheet, SafeAreaView, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert, Platform, Dimensions, ImageBackground, Image,
} from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import * as bookingData from "../utils/bookingData";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  MapPin,
  Home,
  Building2,
  Hotel,
  HardHat,
  KeyRound,
  Plus,
  Minus,
  Droplets,
  Package,
  ShoppingBag,
  CheckCircle2,
  Flame,
  Snowflake,
  Archive,
  AppWindow,
  Layers,
  Shirt,
  PawPrint,
  Car,
  Key,
  User,
  Clock,
  CalendarDays,
  MessageSquare,
  CreditCard,
  Phone,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { openPayment, waitForPaid } from "../utils/payment";
import { AuthContext, API_URL } from "../context/AuthContext";
import { C, cardShadow } from "../theme/flat";
import { tc, tcs, themed, ts } from "../theme/dark";
import { U, PHOTOS, photoFor, useLayout } from "../theme/ui";
import { byLowestPrice } from "../utils/serviceOrder";
import { TIME_SLOTS, isPastSlot } from "../utils/slots";

const { width } = Dimensions.get("window");

// ─── Constants ────────────────────────────────────────────────────────────────

// Map a service name to icon + colour based on keywords
const svcAssets = (name = "") => {
  const n = name.toLowerCase();
  if (n.includes("residential") || n.includes("domestic"))
    return { Icon: Home,      color: "#0F6B4C", bg: "#E8F5EE" };
  if (n.includes("tenancy") || n.includes("move"))
    return { Icon: KeyRound,  color: "#7C3AED", bg: "#F3EEFF" };
  if (n.includes("office") || n.includes("commercial"))
    return { Icon: Building2, color: "#2563EB", bg: "#EFF6FF" };
  if (n.includes("deep"))
    return { Icon: Droplets,  color: "#DB2777", bg: "#FDF2F8" };
  if (n.includes("airbnb") || n.includes("holiday") || n.includes("rental"))
    return { Icon: Hotel,     color: "#EA580C", bg: "#FFF7ED" };
  if (n.includes("construction") || n.includes("builder") || n.includes("post"))
    return { Icon: HardHat,   color: "#B45309", bg: "#FFFBEB" };
  return { Icon: Droplets, color: "#0F6B4C", bg: "#E8F5EE" };
};

// Map an extra name to an icon based on keywords
const extraIcon = (name = "") => {
  const n = name.toLowerCase();
  if (n.includes("oven"))                         return Flame;
  if (n.includes("fridge") || n.includes("freezer")) return Snowflake;
  if (n.includes("cabinet") || n.includes("cupboard")) return Archive;
  if (n.includes("window"))                       return AppWindow;
  if (n.includes("carpet") || n.includes("rug"))  return Layers;
  if (n.includes("laundry") || n.includes("fold") || n.includes("ironing")) return Shirt;
  if (n.includes("pet") || n.includes("animal"))  return PawPrint;
  if (n.includes("car") || n.includes("vehicle")) return Car;
  return Package;
};

// Same choices as the website: one-off always, plus the regular frequencies admin has priced
// for the chosen service (e.g. Regular cleaning weekly/fortnightly, Deep cleaning monthly/every 3 months).
const REGULAR_FREQUENCIES = ["Weekly", "Fortnightly", "Monthly", "Quarterly"];
const FREQUENCY_LABEL = { Once: "One-off", Weekly: "Weekly", Fortnightly: "Every 2 weeks", Monthly: "Every month", Quarterly: "Every 3 months" };
const REGULAR_EVERY   = { Weekly: "every week", Fortnightly: "every two weeks", Monthly: "every month", Quarterly: "every 3 months" };
// Until admin prices any regular option for a service, these are offered at the one-off price
// (same rule as the server's utils/pricing.js).
const defaultFrequencies = (name = "") => {
  const n = String(name).toLowerCase();
  if (n.includes("regular") || n.includes("standard")) return ["Weekly", "Fortnightly", "Monthly"];
  if (n.includes("deep")) return ["Monthly", "Quarterly"];
  if (n.includes("office")) return ["Weekly", "Monthly"];
  return [];
};

const PARKING_OPTIONS = ["On-site parking", "Street parking", "Paid parking nearby", "No parking"];
const ACCESS_OPTIONS  = ["I will be home", "Key in lockbox", "Key under mat", "Concierge"];
const SUPPLY_OPTIONS  = [
  { id: "Customer", label: "I'll provide supplies",   sub: "You supply cleaning products",  Icon: ShoppingBag },
  { id: "Cleaniq",  label: "Cleaniq Services brings supplies", sub: "£2.50 per hour of your clean", Icon: Package     },
];
const STEPS      = ["Your clean", "When & where", "Check & pay"];
// 2.5 → "2 hrs 30 mins" (same as the website)
const fmtHours = (h) => {
  const n = Number(h) || 0;
  const whole = Math.floor(n);
  const mins = Math.round((n - whole) * 60);
  return `${whole} hr${whole === 1 ? "" : "s"}${mins ? ` ${mins} mins` : ""}`;
};
// Dirt levels of an extra (admin → Services), only those with a name and a price.
const levelsOf = (extra) => (Array.isArray(extra?.levels) ? extra.levels : []).filter((l) => l && l.name && Number(l.price) > 0);
// Same guide as the website: 1 hour plus 30 mins for each room, except the first kitchen and the
// first living / reception room. Deep cleans take half as long again; extras with a dirt level add
// their minutes. Rounded up to the half hour, 2 hours at least. Customers can always change it.
const recommendedHours = (rooms = {}, serviceName = "", extraMinutes = 0) => {
  let count = 0, h = 1, freeKitchen = 1, freeLiving = 1;
  for (const [name, qty] of Object.entries(rooms)) {
    let q = Number(qty) || 0;
    if (q <= 0) continue;
    count += q;
    const k = name.toLowerCase();
    if (k.includes("kitchen")) { const f = Math.min(q, freeKitchen); freeKitchen -= f; q -= f; }
    else if (k.includes("living") || k.includes("reception")) { const f = Math.min(q, freeLiving); freeLiving -= f; q -= f; }
    h += 0.5 * q;
  }
  if (!count) return 0;
  if (/deep/i.test(serviceName)) h *= 1.5;
  h += (Number(extraMinutes) || 0) / 60;
  return Math.min(50, Math.max(2, Math.ceil(h * 2 - 1e-9) / 2));
};
// 2 hrs to 15 hrs in half hours (more with the + button, up to 50).
const HOUR_CHOICES = Array.from({ length: 27 }, (_, i) => 2 + i * 0.5);
const MONTH_NAMES = ["January","February","March","April","May","June",
                     "July","August","September","October","November","December"];
const DAY_LABELS  = ["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
// Supplies are charged per hour of the clean: a fixed £2.50 an hour (owner's price).
// Old way, kept to put back: the "Cleaning Supply" price in admin → Services.
const SUPPLIES_PER_HOUR = 2.5;

// ─── Helpers ──────────────────────────────────────────────────────────────────

const buildCalendar = (year, month) => {
  const days = [];
  const startDay = new Date(year, month, 1).getDay();
  const total    = new Date(year, month + 1, 0).getDate();
  for (let i = 0; i < (startDay === 0 ? 6 : startDay - 1); i++) days.push(null);
  for (let d = 1; d <= total; d++) days.push(new Date(year, month, d));
  return days;
};

const dateStr = (d) =>
  d ? `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}` : "";

const fmtDate = (d) =>
  d ? d.toLocaleDateString("en-GB", { weekday:"short", day:"numeric", month:"short", year:"numeric" }) : "";

const calcTotal = (form, rates, extraPrices = {}, suppliesRate = 0, levelPrices = {}) => {
  const base = rates[form.serviceType] || 0;
  let total  = base * form.duration;
  Object.entries(form.extras).forEach(([name, qty]) => {
    const livePrice = levelPrices[name] ?? extraPrices[name];
    const price = livePrice !== undefined ? livePrice : 0;
    total += price * qty;
  });
  if (form.suppliesProvidedBy === "Cleaniq") total += suppliesRate * (Number(form.duration) || 1);
  return Math.round(total * 100) / 100;
};

// ─── Step progress bar ────────────────────────────────────────────────────────
const StepBar = ({ current, steps = STEPS }) => (
  <View style={styles.nSteps} accessibilityLabel={`Step ${current + 1} of ${steps.length}: ${steps[current]}`}>
    {steps.map((label, i) => (
      <View key={label} style={{ flex: 1 }}>
        <View style={[styles.nSeg, i <= current && styles.nSegOn]} />
        <Text style={[styles.nSegTxt, i === current && styles.nSegTxtOn]} numberOfLines={1}>{label}</Text>
      </View>
    ))}
  </View>
);

// ─── Reusable option pill ─────────────────────────────────────────────────────
const OptionPill = ({ label, selected, onPress }) => (
  <TouchableOpacity
    style={[styles.optPill, selected && styles.optPillOn]}
    onPress={onPress}
    activeOpacity={0.8}
  >
    {selected && <Check size={11} color={tc(C.primary)} strokeWidth={3} style={{ marginRight: 5 }} />}
    <Text style={[styles.optPillTxt, selected && styles.optPillTxtOn]}>{label}</Text>
  </TouchableOpacity>
);

// ─── Room stepper ─────────────────────────────────────────────────────────────
const RoomStepper = ({ label, value, onChange, min = 0, max = 10 }) => (
  <View style={styles.roomRow}>
    <Text style={styles.roomLabel}>{label}</Text>
    <View style={styles.roomControls}>
      <TouchableOpacity
        style={[styles.roomBtn, value <= min && styles.roomBtnOff]}
        onPress={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
      >
        <Minus size={14} color={tc(value <= min ? C.textMuted : C.primary)} strokeWidth={2.5} />
      </TouchableOpacity>
      <Text style={styles.roomVal}>{value}</Text>
      <TouchableOpacity
        style={[styles.roomBtn, value >= max && styles.roomBtnOff]}
        onPress={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
      >
        <Plus size={14} color={tc(value >= max ? C.textMuted : C.primary)} strokeWidth={2.5} />
      </TouchableOpacity>
    </View>
  </View>
);

// ─── Section label ────────────────────────────────────────────────────────────
const SectionLabel = ({ title, sub }) => (
  <View style={styles.sectionLabelWrap}>
    <View style={styles.sectionAccent} />
    <View style={{ flex: 1 }}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {sub && <Text style={styles.sectionSub}>{sub}</Text>}
    </View>
  </View>
);

// ═══════════════════════════════════════════════════════════════════════════════
//  MAIN SCREEN
// ═══════════════════════════════════════════════════════════════════════════════
const BookingScreen = ({ navigation, route }) => {
  const L = useLayout();
  const { customerInfo, userToken } = useContext(AuthContext);
  const scrollRef = useRef(null);

  const [step,           setStep]           = useState(0);
  const [submitting,     setSubmitting]     = useState(false);
  const sendingRef = useRef(false); // stops a second press sending the booking twice
  const [submitted,      setSubmitted]      = useState(false);
  const [bookingRef,     setBookingRef]     = useState("");
  const [rates,          setRates]          = useState({});
  // Weekly/fortnightly hourly prices set in admin → Services, by service name.
  const [regularRates,   setRegularRates]   = useState({});
  const [liveServices,   setLiveServices]   = useState([]);
  const [liveExtras,     setLiveExtras]     = useState([]);
  const [liveRooms,      setLiveRooms]      = useState([]);
  const [extraPrices,    setExtraPrices]    = useState({});
  const [suppliesRate,   setSuppliesRate]   = useState(0); // £ per hour
  const [bookedSlots,    setBookedSlots]    = useState([]);
  const [availLoading,   setAvailLoading]   = useState(false);
  const [autoSubmit,     setAutoSubmit]     = useState(false);
  const [couponCode,     setCouponCode]     = useState("");
  const [couponApplied,  setCouponApplied]  = useState(null); // { code, discountPercent }
  // Tax (e.g. VAT) set by admin in Settings → Tax, added on top of the price.
  const [tax, setTax] = useState({ enabled: false, rate: 0, label: "VAT" });
  useEffect(() => {
    bookingData.load("tax", (t) => t && setTax({ enabled: !!t.enabled, rate: Number(t.rate) || 0, label: t.label || "VAT" })).catch(() => {});
  }, []);
  const [couponError,    setCouponError]    = useState("");
  const [couponLoading,  setCouponLoading]  = useState(false);

  const today = new Date();
  const [calYear,  setCalYear]  = useState(today.getFullYear());
  const [calMonth, setCalMonth] = useState(today.getMonth());

  const [form, setForm] = useState({
    serviceType:         "",
    address:             "",
    postcode:            "",
    frequency:           "Once",
    duration:            2,
    rooms:               {},
    kitchens:            1,
    receptionRooms:      1,
    hasPet:              null,
    parking:             "",
    keyAccess:           "",
    suppliesProvidedBy:  "",
    extras:              {},
    extraLevels:         {}, // dirt level chosen for an extra, e.g. { "Oven Cleaning": "Very dirty" }
    date:                null,
    timeSlot:            "",
    specialInstructions: "",
  });

  const firstName = customerInfo?.firstName || "";
  const lastName  = customerInfo?.lastName  || "";
  const email     = customerInfo?.email     || "";
  const phone     = customerInfo?.phone     || "";

  // Opened from a service on Home (or the weekly cleaning banner): start with that service — and
  // how often — already chosen, and don't ask for the service again (it can still be changed).
  const [pickService, setPickService] = useState(!route?.params?.service);
  // "One-off Cleaning" (like the website): Standard House Cleaning booked once, at the one-off price.
  // It isn't a separate service in admin, so it is a choice of its own here.
  const [oneOff, setOneOff] = useState(route?.params?.oneOff === true);
  useEffect(() => {
    const want = route?.params?.service;
    if (!want || !liveServices.some((x) => x.id === want)) return;
    const often = route?.params?.frequency;
    setForm((f) => ({ ...f, serviceType: want, ...(often ? { frequency: often } : {}) }));
    setOneOff(route?.params?.oneOff === true);
  }, [route?.params?.service, route?.params?.frequency, route?.params?.oneOff, liveServices]);
  // The chosen service isn't one we offer (any more): show the list.
  const askService = pickService || (liveServices.length > 0 && !liveServices.some((x) => x.id === route?.params?.service));

  // Restore pending booking after guest logs in
  useEffect(() => {
    if (!route?.params?.resumeBooking) return;
    AsyncStorage.getItem("@cleaniq_pending_booking").then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw);
        if (saved.form) setForm(saved.form);
        if (saved.calYear)  setCalYear(saved.calYear);
        if (saved.calMonth) setCalMonth(saved.calMonth);
        setStep(2);
        setAutoSubmit(true);
      } catch {}
    });
  }, [route?.params?.resumeBooking]);

  // Trigger auto-submit once form is restored (runs on next render after state settles)
  useEffect(() => {
    if (!autoSubmit || !form.serviceType) return;
    setAutoSubmit(false);
    handleSubmit();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSubmit, form.serviceType]);

  // Fetch live service rates + load saved address from profile
  // Only real services and prices from admin → Services; nothing made up while they load.
  const [servicesState, setServicesState] = useState("loading"); // loading | ready | error
  const applyServices = (data) => {
      const all = Array.isArray(data) ? data : [];

      // Build rates map for base services
      const rateMap = {};
      all.forEach((s) => { if (s.name && s.rate) rateMap[s.name] = s.rate; });
      setRates(rateMap);
      const regularMap = {};
      all.forEach((s) => {
        if (s.name) regularMap[s.name] = {
          Weekly: Number(s.weeklyRate) || 0,
          Fortnightly: Number(s.fortnightlyRate) || 0,
          Monthly: Number(s.monthlyRate) || 0,
          Quarterly: Number(s.quarterlyRate) || 0,
        };
      });
      setRegularRates(regularMap);

      // Build live base services list (category === "Base")
      const bases = all.filter((s) => s.category === "Base" || (!s.category && s.type !== "per_item" && s.type !== "fixed"));
      if (bases.length > 0) {
        setLiveServices(
          [...bases].sort(byLowestPrice)
            .map((s) => ({ id: s.name, label: s.name, sub: s.description || "", rate: s.rate || 0, spec: (Array.isArray(s.spec) ? s.spec : []).filter((r) => r && (r.title || r.text)), setupFee: s.setupFee ?? null, setupFeePer: s.setupFeePer, ...svcAssets(s.name) }))
        );
      }

      const supplyLine = all.find((s) => /^cleaning suppl/i.test(s.name || ""));
      // setSuppliesRate(Number(supplyLine?.rate) || 0); // old: price from admin → Services → "Cleaning Supply"
      void supplyLine;
      setSuppliesRate(SUPPLIES_PER_HOUR);

      // Build live extras list (category === "Extras"), exclude "Cleaning Supply"
      const extras = all.filter((s) => s.category === "Extras" && s.name !== "Cleaning Supply");
      if (extras.length > 0) {
        const priceMap = {};
        extras.forEach((s) => { priceMap[s.name] = s.rate || 0; });
        setExtraPrices(priceMap);
        setLiveExtras(extras.map((s) => ({
          name:  s.name,
          price: s.rate || 0,
          levels: levelsOf(s),
          Icon:  extraIcon(s.name),
        })));
      }

      // Build live rooms list (category === "Rooms")
      const rooms = all.filter((s) => s.category === "Rooms");
      if (rooms.length > 0) {
        setLiveRooms(rooms.map((s) => s.name));
      }
      setServicesState(bases.length ? "ready" : "error");
  };
  // The copy saved on the phone shows at once; the fresh one from the server replaces it.
  const loadServices = () => {
    setServicesState((st) => (st === "ready" ? st : "loading"));
    bookingData.load("services", applyServices).catch(() => setServicesState("error"));
  };
  useEffect(() => {
    loadServices();

    AsyncStorage.getItem("@cleaniq_saved_address").then((raw) => {
      if (!raw) return;
      try {
        const { address: a, postcode: p } = JSON.parse(raw);
        if (a) set("address",  a);
        if (p) set("postcode", p);
      } catch {}
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch availability whenever date or service changes (step 3)
  useEffect(() => {
    if (!form.date || !form.serviceType) return;
    setAvailLoading(true);
    setBookedSlots([]);
    const d   = dateStr(form.date);
    const svc = encodeURIComponent(form.serviceType);
    bookingData.fetchWithTimeout(`${API_URL}/bookings/availability/${d}/${svc}`)
      .then((r) => r.json())
      .then((data) => setBookedSlots(data?.bookedSlots || []))
      .catch(() => setBookedSlots([]))
      .finally(() => setAvailLoading(false));
  }, [form.date, form.serviceType]);

  const set    = (key, val) => setForm((f) => ({ ...f, [key]: val }));
  // Extras with dirt levels: the chosen level's price and minutes (same as the website).
  const chosenLevel = (name) => levelsOf(liveExtras.find((e) => e.name === name)).find((l) => l.name === form.extraLevels?.[name]);
  const levelPrices = Object.fromEntries(Object.keys(form.extras).map((n) => [n, chosenLevel(n)]).filter(([, l]) => l).map(([n, l]) => [n, Number(l.price)]));
  const extraMinutes = Object.entries(form.extras).reduce((sum, [n, q]) => sum + (q > 0 ? (Number(chosenLevel(n)?.minutes) || 0) * q : 0), 0);
  const bestFit = recommendedHours(form.rooms, form.serviceType, extraMinutes);
  // Hours follow the rooms-based Best fit until the customer chooses hours themselves.
  const [hoursTouched, setHoursTouched] = useState(false);
  useEffect(() => {
    if (!hoursTouched && bestFit) setForm((f) => (f.duration === bestFit ? f : { ...f, duration: bestFit }));
  }, [bestFit, hoursTouched]);
  const setHours = (h) => { setHoursTouched(true); set("duration", Math.min(50, Math.max(2, h))); };
  const top    = () => scrollRef.current?.scrollTo({ y: 0, animated: true });
  // Weekly/fortnightly cleans use their own price when admin has set one.
  const regularRate = regularRates[form.serviceType]?.[form.frequency] || 0;
  const rawTotal = calcTotal(form, regularRate ? { ...rates, [form.serviceType]: regularRate } : rates, extraPrices, suppliesRate, levelPrices);
  const discount = couponApplied ? Math.round((rawTotal * couponApplied.discountPercent) / 100 * 100) / 100 : 0;
  const taxRate = tax.enabled ? tax.rate : 0;
  const addTax = (n) => Math.round(n * (100 + taxRate)) / 100;
  const net    = Math.round((rawTotal - discount) * 100) / 100;
  const taxAmount = Math.round(net * taxRate) / 100;
  const total  = addTax(net);
  // Regular cleans: first clean paid now (card saved), each following clean charged when the
  // cleaner arrives. The customer must agree before booking.
  const pricedFrequencies = REGULAR_FREQUENCIES.filter((f) => regularRates[form.serviceType]?.[f] > 0);
  // The lowest hourly price of a service: one-off or any priced repeat (e.g. weekly).
  const lowestRate = (name, fallback) => {
    const all = [rates[name] ?? fallback, ...Object.values(regularRates[name] || {})].map(Number).filter((n) => n > 0);
    return all.length ? Math.min(...all) : Number(fallback) || 0;
  };
  // Cheapest first (e.g. Weekly £18.50 before One-off £20.50); equal prices keep their usual order.
  const frequencyRate = (f) => Number(regularRates[form.serviceType]?.[f]) || Number(rates[form.serviceType]) || 0;
  const offeredFrequencies = ["Once", ...REGULAR_FREQUENCIES.filter((f) => pricedFrequencies.includes(f) || defaultFrequencies(form.serviceType).includes(f))]
    .sort((a, b) => frequencyRate(a) - frequencyRate(b));
  const isRegular = form.frequency !== "Once" && offeredFrequencies.includes(form.frequency);
  // Switching to a service that isn't offered at the chosen frequency goes back to one-off.
  const frequencyOffered = offeredFrequencies.includes(form.frequency);
  useEffect(() => {
    if (!frequencyOffered && Object.keys(regularRates).length) setForm((f) => ({ ...f, frequency: "Once" }));
  }, [frequencyOffered, regularRates]);
  const visitPrice = addTax(Math.round(rawTotal * 100) / 100);
  // One-off set-up fee on the first payment of a new regular clean (admin → Regular Cleans).
  const [baseSetupFee, setSetupFee] = useState({ enabled: false, amount: 0, per: "hour", label: "Sign-up fee" });
  useEffect(() => {
    bookingData.load("setupFee", (f) => { if (f && typeof f.amount === "number") setSetupFee(f); }).catch(() => {});
  }, []);
  // The chosen service's own set-up fee (admin → Services), or the main one.
  const setupFee = feeForService(baseSetupFee, liveServices.find((x) => x.id === form.serviceType));
  // £ per hour of the first clean (or a flat amount), same as the server.
  const feeToday = isRegular && setupFee.enabled
    ? Math.round((setupFee.per === "clean" ? setupFee.amount : setupFee.amount * (Number(form.duration) || 1)) * 100) / 100
    : 0;
  const amountToday = Math.round((total + feeToday) * 100) / 100;
  const [regularConsent, setRegularConsent] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState("");
  const [bookingDbId, setBookingDbId] = useState("");
  const [payState, setPayState] = useState(""); // "", "checking", "paid"
  const standardSvc = liveServices.find((x) => /standard|regular/i.test(x.id) && !/one.?off/i.test(x.id));
  const hasRealOneOff = liveServices.some((x) => /one.?off/i.test(x.id));
  const displayServices = standardSvc && !hasRealOneOff
    ? liveServices.flatMap((x) => (x === standardSvc ? [x, { ...x, key: "__one-off", label: "One-off Cleaning", sub: "A single clean, no contract", oneOff: true }] : [x]))
    : liveServices;
  const displayExtras   = liveExtras;
  const BASE_ROOMS      = ["Bedrooms", "Bathrooms", "Kitchens", "Living Room"];
  const displayRooms    = liveRooms.length > 0
    ? [...new Set([...liveRooms, "Living Room"])]
    : BASE_ROOMS;
  const selSvc = liveServices.find((s) => s.id === form.serviceType);
  const baseRate = regularRate || rates[form.serviceType] || selSvc?.rate || 0;
  // Standard House Cleaning booked as a single clean is called "One-off Cleaning", like the website.
  const svcName = oneOff && form.serviceType === standardSvc?.id ? "One-off Cleaning" : form.serviceType;

  // ── Validation ──────────────────────────────────────────────────────────────
  const validate = () => {
    if (step === 0) {
      if (!form.serviceType)      { Alert.alert("Choose a service", "Please select the type of cleaning."); return false; }
      if (!Object.values(form.rooms || {}).some((q) => q > 0)) { Alert.alert("Your home", "Please add at least one room."); return false; }
      if (form.hasPet === null) { Alert.alert("Pets at home?", "Please let us know if there are pets."); return false; }
      if (!form.suppliesProvidedBy) { Alert.alert("Cleaning products", "Please choose who provides the cleaning products."); return false; }
      const missing = Object.entries(form.extras).find(([n, q]) => q > 0 && levelsOf(liveExtras.find((e) => e.name === n)).length && !chosenLevel(n));
      if (missing) { Alert.alert("How dirty is it?", `Please choose how dirty it is for ${missing[0]}.`); return false; }
    }
    if (step === 1) {
      if (!form.address.trim())   { Alert.alert("Address required",  "Please enter your full address."); return false; }
      if (!form.postcode.trim())  { Alert.alert("Postcode required", "Please enter your postcode."); return false; }
      if (!form.parking)          { Alert.alert("Parking needed",   "Please select a parking option."); return false; }
      if (!form.keyAccess)        { Alert.alert("Property access",  "Please tell us how we'll access the property."); return false; }
      if (!form.date)     { Alert.alert("No date selected",  "Please pick your preferred date."); return false; }
      if (!form.timeSlot) { Alert.alert("No time selected",  "Please select a start time."); return false; }
    }
    return true;
  };

  const validateCoupon = async (codeArg) => {
    const code = (typeof codeArg === "string" ? codeArg : couponCode).trim();
    if (!code) return;
    setCouponLoading(true);
    setCouponError("");
    try {
      const res = await fetch(`${API_URL}/coupons/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, email, source: "app" }),
      });
      const data = await res.json();
      if (data.valid) {
        setCouponApplied({ code: code.toUpperCase(), discountPercent: data.discountPercent, message: data.message });
        setCouponError("");
      } else {
        setCouponError(data.message || "Code not found");
        setCouponApplied(null);
      }
    } catch {
      setCouponError("Could not validate coupon. Try again.");
    } finally {
      setCouponLoading(false);
    }
  };

  // Signed up with a creator's referral code: their code is filled in and applied here.
  useEffect(() => {
    if (!email) return;
    let live = true;
    (async () => {
      try {
        const token = await AsyncStorage.getItem("customerToken");
        if (!token) return;
        const r = await fetch(`${API_URL}/creators/my-referral`, { headers: { Authorization: `Bearer ${token}` } });
        const d = await r.json();
        if (live && d?.code && !couponApplied && !couponCode) {
          setCouponCode(d.code);
          validateCoupon(d.code);
        }
      } catch { /* no referral */ }
    })();
    return () => { live = false; };
  }, [email]); // eslint-disable-line react-hooks/exhaustive-deps

  const nextStep = () => {
    if (!validate()) return;
    if (step < 2) { setStep(step + 1); top(); }
    else handleSubmit();
  };
  const prevStep = () => { setStep(Math.max(0, step - 1)); top(); };

  // ── Submit ──────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (isRegular && !regularConsent) {
      Alert.alert("One more step", "Please tick the box to agree to your following cleans being charged to your card.");
      return;
    }
    const token = await AsyncStorage.getItem("customerToken");
    if (!token) {
      // Guest — save form, send to login then auto-complete after
      await AsyncStorage.setItem(
        "@cleaniq_pending_booking",
        JSON.stringify({ form, calYear, calMonth }),
      );
      navigation.navigate("Login", { fromBooking: true });
      return;
    }
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSubmitting(true);
    try {
      // Convert extras object {name: qty} → array [{name, qty, price}] so admin/worker can read it
      const extrasArray = Object.entries(form.extras)
        .filter(([, qty]) => qty > 0)
        .map(([name, qty]) => {
          const level = chosenLevel(name);
          const price = level ? Number(level.price) : extraPrices[name] !== undefined
            ? extraPrices[name]
            : (displayExtras.find((e) => e.name === name)?.price || 0);
          return { name: level ? `${name} (${level.name})` : name, qty, price, ...(level ? { level: level.name } : {}) };
        });

      const payload = {
        bookingId: `BK-${Math.floor(1000 + Math.random() * 9000)}`,
        service:   form.serviceType,
        customer:  { firstName, lastName, email, phone },
        details: {
          address:             `${form.address.trim()}, ${form.postcode.trim()}`,
          postcode:            form.postcode.trim(),
          frequency:           form.frequency,
          duration:            form.duration,
          parking:             form.parking,
          keyAccess:           form.keyAccess,
          suppliesProvidedBy:  form.suppliesProvidedBy,
          specialInstructions: form.specialInstructions,
          notes:               form.specialInstructions,
          hasPet:              form.hasPet === true ? "Yes" : form.hasPet === false ? "No" : null,
          extras:              extrasArray,
        },
        property: form.rooms,
        schedule: { date: dateStr(form.date), timeSlot: form.timeSlot, preferredTime: form.timeSlot },
        suppliesProvidedBy: form.suppliesProvidedBy,
        payment: {
          amount: amountToday, method: "Invoice", status: "Pending", billingType: "hourly",
          ...(tax.enabled ? { taxRate: tax.rate, taxAmount, taxLabel: tax.label } : {}),
        },
        status:  "Awaiting Payment",
        region:  "UK",
        meta:    { source: "Customer App" },
        ...(isRegular ? { subscribe: true, subscription: { visitPrice, ...(feeToday ? { setupFee: feeToday } : {}) } } : {}),
      };

      const res = await bookingData.fetchWithTimeout(`${API_URL}/customer-bookings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      }, 45000);
      const resData = await res.json();
      if (!res.ok) throw new Error(resData.message || "Booking failed");

      if (couponApplied) {
        try {
          await fetch(`${API_URL}/coupons/apply`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: couponApplied.code, customerEmail: email, bookingId: resData._id || resData.bookingId || "" }),
          });
        } catch { /* non-blocking */ }
      }
      await AsyncStorage.removeItem("@cleaniq_pending_booking");
      setBookingRef(resData.bookingId || resData._id || payload.bookingId);
      setSubmitted(true);
      // Pay with Stripe straight away: the secure page opens inside the app (regular cleans: the
      // first clean is paid and the card saved; one-off: the card is held until the clean is done).
      if (resData.checkoutUrl) {
        setCheckoutUrl(resData.checkoutUrl);
        setBookingDbId(resData._id || "");
        setTimeout(() => pay(resData.checkoutUrl, resData._id), 600);
      }
    } catch (err) {
      if (err?.name === "AbortError") {
        // No answer in time: the booking may still have gone through, so don't invite a double booking.
        Alert.alert(
          "Still waiting for a reply",
          "Your connection is slow. Your booking may already have been received. Please look in Bookings before trying again.",
          [
            { text: "Open Bookings", onPress: () => navigation.navigate("Bookings") },
            { text: "OK", style: "cancel" },
          ],
        );
      } else {
        Alert.alert("Booking failed", err?.message && err.message !== "Booking failed" && !/network|fetch/i.test(err.message) ? err.message : "Something went wrong. Please check your connection and try again.");
      }
    } finally {
      sendingRef.current = false;
      setSubmitting(false);
    }
  };

  async function pay(url = checkoutUrl, id = bookingDbId) {
    if (!url) return;
    const how = await openPayment(url);
    if (how === "outside") return; // paying in Safari: their booking updates when they come back
    setPayState("checking");
    const b = await waitForPaid(id, how === "paid" ? 6 : 2);
    setPayState(["Authorized", "Completed", "Paid", "Processing"].includes(b?.payment?.status) || b?.status === "Confirmed" ? "paid" : "");
  }

  // ── Success ─────────────────────────────────────────────────────────────────
  if (submitted) {
    return (
      <SafeAreaView style={styles.root}>
        <LinearGradient colors={tcs(["#0F6B4C", "#083d2b"], "bg")} style={styles.successHeader}>
          <View style={styles.successCircle}>
            <CheckCircle2 size={48} color={tc("#fff")} strokeWidth={1.6} />
          </View>
          <Text style={styles.successTitle}>{payState === "paid" ? "Booking confirmed!" : "Booking Received!"}</Text>
          <Text style={styles.successRef}>Reference: {bookingRef}</Text>
          <Text style={styles.successNote}>
            {payState === "paid"
              ? isRegular
                ? "Thank you! Your first clean is paid and your card is saved. Each following clean is charged 24 hours before it."
                : "Thank you! Your card has been authorised. The money is only taken once your clean is done."
              : checkoutUrl
                ? isRegular
                  ? "Pay for your first clean securely with Stripe. Your card is saved and each following clean is charged 24 hours before it."
                  : "Pay securely with Stripe to confirm your booking. Your card is held and only charged once your clean is done."
                : "A payment link has been sent to\n"}
            {!checkoutUrl && <Text style={{ fontWeight: "800" }}>{email}</Text>}
            {!checkoutUrl && "\nYour booking will be confirmed once payment is complete."}
          </Text>
          {!!checkoutUrl && payState !== "paid" && (
            <TouchableOpacity onPress={() => pay()} disabled={payState === "checking"} style={styles.regularPayBtn} accessibilityRole="button">
              {payState === "checking" ? <ActivityIndicator color={tc("#0F6B4C")} /> : <CreditCard size={16} color={tc("#0F6B4C")} />}
              <Text style={styles.regularPayTxt}>{payState === "checking" ? "Checking payment…" : isRegular ? "Pay first clean" : `Pay £${total.toFixed(2)} now`}</Text>
            </TouchableOpacity>
          )}
          {!!checkoutUrl && payState !== "paid" && <Text style={[styles.successNote, { fontSize: 12, marginTop: 10, opacity: 0.85 }]}>We've also emailed the payment link to {email}.</Text>}
        </LinearGradient>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.successBody}>
          <View style={[styles.successCard, cardShadow]}>
            <View style={styles.successCardHeader}>
              {selSvc && (
                <View style={[styles.successSvcIcon, ts({ backgroundColor: selSvc.bg })]}>
                  <selSvc.Icon size={22} color={tc(selSvc.color)} strokeWidth={1.8} />
                </View>
              )}
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={styles.successSvcName}>{form.serviceType}</Text>
                <Text style={styles.successSvcFreq}>{form.frequency}</Text>
              </View>
            </View>
            <View style={styles.successDivider} />
            <View style={styles.successDetail}>
              <CalendarDays size={15} color={tc(C.textMuted)} />
              <Text style={styles.successDetailTxt}>{fmtDate(form.date)}</Text>
            </View>
            <View style={styles.successDetail}>
              <Clock size={15} color={tc(C.textMuted)} />
              <Text style={styles.successDetailTxt}>{form.timeSlot} — {form.duration} hrs</Text>
            </View>
            <View style={styles.successDetail}>
              <MapPin size={15} color={tc(C.textMuted)} />
              <Text style={styles.successDetailTxt} numberOfLines={2}>{form.address}, {form.postcode}</Text>
            </View>
            <View style={styles.successDivider} />
            <View style={styles.successTotalRow}>
              <Text style={styles.successTotalLabel}>Total</Text>
              <Text style={styles.successTotalAmt}>£{total.toFixed(2)}</Text>
            </View>
          </View>
          <TouchableOpacity style={styles.doneBtn} onPress={() => navigation.goBack()} activeOpacity={0.85}>
            <Text style={styles.doneBtnTxt}>Back to Home</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Calendar ─────────────────────────────────────────────────────────────────
  const calDays = buildCalendar(calYear, calMonth);
  // Regular cleans: after the first date is picked, the following cleans are highlighted too.
  const isRepeatDay = (d) => {
    if (!isRegular || !form.date || !d) return false;
    const first = new Date(form.date); first.setHours(0, 0, 0, 0);
    const day = new Date(d); day.setHours(0, 0, 0, 0);
    if (day <= first) return false;
    if (form.frequency === "Monthly" || form.frequency === "Quarterly") {
      const months = (day.getFullYear() - first.getFullYear()) * 12 + day.getMonth() - first.getMonth();
      return day.getDate() === first.getDate() && months % (form.frequency === "Quarterly" ? 3 : 1) === 0;
    }
    const step = form.frequency === "Weekly" ? 7 : 14;
    return Math.round((day - first) / 86400000) % step === 0;
  };
  const isPast  = (d) => { if (!d) return false; const t = new Date(); t.setHours(0,0,0,0); return d < t; };

  // Hide time slots that have already passed on today's date (30-min buffer)
  const isPastTime = (slot) => {
    if (!form.date) return false;
    if (dateStr(form.date) !== dateStr(new Date())) return false;
    return isPastSlot(slot);
  };

  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.root}>

      {/* Header: the chosen service's photo, title, price */}
      <ImageBackground source={form.serviceType ? photoFor(form.serviceType) : PHOTOS.hero} style={styles.nHero} resizeMode="cover">
        <LinearGradient colors={["rgba(6,40,29,0.88)", "rgba(6,40,29,0.55)"]} style={styles.nHeroShade}>
          <View style={[styles.nHeroRow, L.frame]}>
            <TouchableOpacity onPress={() => (step === 0 ? navigation.goBack() : prevStep())} style={[styles.nBack, { backgroundColor: "rgba(255,255,255,0.18)", borderWidth: 1, borderColor: "rgba(255,255,255,0.28)" }]} accessibilityLabel="Back">
              <ChevronLeft size={21} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={{ flex: 1, marginHorizontal: 12 }}>
              <Text style={styles.nHeroTitle} numberOfLines={1}>{svcName || "Book a clean"}</Text>
              <Text style={styles.nHeroSub}>Step {step + 1} of {STEPS.length} · {STEPS[step]}</Text>
            </View>
            {form.serviceType ? <View style={styles.nPrice}><Text style={styles.nPriceTxt}>£{total.toFixed(2)}</Text></View> : null}
          </View>
        </LinearGradient>
      </ImageBackground>
      <View style={[L.frame, { paddingHorizontal: L.gutter }]}><StepBar current={step} /></View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, L.frame, { paddingHorizontal: L.gutter }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >

        {/* ══ STEP 1: Your clean ═══════════════════════════════════════════ */}
        {step === 0 && (
          <View style={styles.stepBody}>
            {!askService && selSvc ? (
              <>
                <SectionLabel title="Your service" />
                <View style={[styles.svcRow, styles.svcRowOn, ts({ borderColor: U.green })]}>
                  <Image source={photoFor(selSvc.id)} style={styles.nSvcPhoto} resizeMode="cover" />
                  <View style={styles.svcMid}>
                    <Text style={[styles.svcName, ts({ color: U.green })]}>{oneOff && selSvc.id === standardSvc?.id ? "One-off Cleaning" : selSvc.label}</Text>
                    <Text style={styles.svcSub}>£{Number(baseRate).toFixed(2)}/hr{isRegular ? ` · ${FREQUENCY_LABEL[form.frequency].toLowerCase()}` : ""}</Text>
                  </View>
                  <TouchableOpacity onPress={() => setPickService(true)} style={styles.svcChange} accessibilityRole="button" accessibilityLabel="Change service">
                    <Text style={styles.svcChangeTxt}>Change</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
            <>
            <SectionLabel title="What type of cleaning?" sub="Select the service you need" />

            {servicesState === "loading" && displayServices.length === 0 && (
              <View style={styles.svcState}><ActivityIndicator color={tc(C.primary)} /><Text style={styles.svcStateTxt}>Loading services…</Text></View>
            )}
            {servicesState === "error" && displayServices.length === 0 && (
              <View style={styles.svcState}>
                <Text style={styles.svcStateTxt}>We couldn't load our services. Check your connection and try again.</Text>
                <TouchableOpacity style={styles.svcRetry} onPress={loadServices} activeOpacity={0.85}><Text style={styles.svcRetryTxt}>Try again</Text></TouchableOpacity>
              </View>
            )}

            {displayServices.map((s) => {
              const isStd = standardSvc && s.id === standardSvc.id && !hasRealOneOff;
              const sel = form.serviceType === s.id && (!isStd || !!s.oneOff === oneOff);
              return (
                <TouchableOpacity
                  key={s.key || s.id}
                  style={[styles.svcRow, sel && styles.svcRowOn, sel && ts({ borderColor: U.green })]}
                  onPress={() => {
                    setOneOff(!!s.oneOff);
                    setForm((f) => ({ ...f, serviceType: s.id, ...(s.oneOff ? { frequency: "Once" } : {}) }));
                  }}
                  activeOpacity={0.85}
                >
                  <Image source={photoFor(s.id)} style={styles.nSvcPhoto} resizeMode="cover" />
                  <View style={styles.svcMid}>
                    <Text style={[styles.svcName, sel && ts({ color: U.green })]}>{s.label}</Text>
                    {!!s.sub && <Text style={styles.svcSub}>{s.sub}</Text>}
                  </View>
                  <View style={styles.svcRight}>
                    {s.oneOff
                      ? <Text style={[styles.svcRate, sel && ts({ color: U.green })]}>£{Number(rates[s.id] ?? s.rate).toFixed(2)}/hr</Text>
                      : <Text style={[styles.svcRate, sel && ts({ color: U.green })]}>{lowestRate(s.id, s.rate) < (rates[s.id] ?? s.rate) ? "From " : ""}£{lowestRate(s.id, s.rate).toFixed(2)}/hr</Text>}
                    {sel
                      ? <View style={[styles.svcCheckBox, ts({ backgroundColor: U.green })]}><Check size={11} color={tc("#fff")} strokeWidth={3} /></View>
                      : <View style={styles.svcCheckEmpty} />
                    }
                  </View>
                </TouchableOpacity>
              );
            })}
            </>
            )}

            {!!selSvc?.spec?.length && (
              <View style={styles.specBox}>
                <Text style={styles.specKicker}>WHAT'S INCLUDED</Text>
                {selSvc.spec.map((r, i) => (
                  <View key={i} style={styles.specRow}>
                    <View style={styles.specTick}><Check size={11} color={tc("#fff")} strokeWidth={3} /></View>
                    <Text style={styles.specTxt}>
                      {!!r.title && <Text style={styles.specTitle}>{r.title}{r.text ? ": " : ""}</Text>}
                      {r.text}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {!(oneOff && form.serviceType === standardSvc?.id) && <>
            <SectionLabel title="How often?" />
            <View style={styles.freqRow}>
              {offeredFrequencies.map((value) => ({ value, label: FREQUENCY_LABEL[value], popular: value === "Weekly" })).map((f) => {
                const on = form.frequency === f.value;
                return (
                  <TouchableOpacity
                    key={f.value}
                    style={[styles.freqBtn, on && styles.freqBtnOn]}
                    onPress={() => set("frequency", f.value)}
                    activeOpacity={0.85}
                  >
                    {f.popular && (
                      <View style={styles.freqBadge}><Text style={styles.freqBadgeTxt}>POPULAR</Text></View>
                    )}
                    <Text style={[styles.freqTxt, on && styles.freqTxtOn]} numberOfLines={1} adjustsFontSizeToFit>{f.label}</Text>
                    {!!form.serviceType && (() => {
                      const r = regularRates[form.serviceType]?.[f.value] || rates[form.serviceType];
                      return r ? <Text style={[styles.freqPrice, on && styles.freqPriceOn]}>£{Number(r).toFixed(2)}/hr</Text> : null;
                    })()}
                  </TouchableOpacity>
                );
              })}
            </View>
            </>}
            {isRegular && (
              <View style={styles.regularInfo}>
                <Text style={styles.regularInfoTitle}>
                  {form.serviceType}, {REGULAR_EVERY[form.frequency]}
                </Text>
                {[
                  `${["Weekly", "Fortnightly"].includes(form.frequency) ? "Same day and time" : "Same date and time"} ${REGULAR_EVERY[form.frequency]}`,
                  feeToday > 0 ? `Pay for your first clean today, plus a one-off ${setupFee.label.toLowerCase()} of £${feeToday.toFixed(2)}` : "Pay for your first clean today",
                  "Each following clean is charged 24 hours before the clean",
                  "Pause or cancel free with 24 hours' notice",
                  "Fully insured, vetted cleaners",
                  // Standard House Clean: the same cleaner every time needs 10 hours or more per clean.
                  ...(/standard|regular|house/i.test(form.serviceType || "")
                    ? [Number(form.duration) >= 10
                      ? "Same cleaner every time (you've booked 10 hours or more)"
                      : "Want the same cleaner every time? Book 10 hours or more. Shorter cleans may have a different cleaner"]
                    : []),
                ].map((t) => (
                  <Text key={t} style={styles.regularInfoItem}>•  {t}</Text>
                ))}
              </View>
            )}

            <SectionLabel title="Your home" sub="So we can suggest the right time" />
            <View style={[styles.roomsCard, cardShadow]}>
              {displayRooms.map((roomName, i) => (
                <React.Fragment key={roomName}>
                  {i > 0 && <View style={styles.roomDivider} />}
                  <RoomStepper
                    label={roomName}
                    value={form.rooms[roomName] || 0}
                    onChange={(v) => set("rooms", { ...form.rooms, [roomName]: v })}
                  />
                </React.Fragment>
              ))}
            </View>

            <SectionLabel title="Any pets at home?" />
            <View style={styles.petRow}>
              {["Yes", "No"].map((v) => {
                const sel = form.hasPet === (v === "Yes");
                return (
                  <TouchableOpacity
                    key={v}
                    style={[styles.petCard, sel && styles.petCardOn]}
                    onPress={() => set("hasPet", v === "Yes")}
                    activeOpacity={0.85}
                  >
                    <PawPrint size={22} color={tc(sel ? C.primary : C.textMuted)} strokeWidth={1.8} />
                    <Text style={[styles.petLabel, sel && ts({ color: C.primary })]}>{v}</Text>
                    {sel && <Check size={14} color={tc(C.primary)} strokeWidth={3} style={{ position: "absolute", top: 10, right: 10 }} />}
                  </TouchableOpacity>
                );
              })}
            </View>

            <SectionLabel title="How many hours?" sub={bestFit ? `Best fit for your home: ${fmtHours(bestFit)}. You can change it.` : "Minimum 2 hours"} />
            <View style={[styles.durationCard, cardShadow]}>
              <TouchableOpacity
                style={[styles.durationBtn, form.duration <= 2 && styles.durationBtnOff]}
                onPress={() => setHours(form.duration - 0.5)}
                disabled={form.duration <= 2}
                accessibilityLabel="Less time"
              >
                <Minus size={20} color={tc(form.duration <= 2 ? C.textMuted : C.primary)} strokeWidth={2.5} />
              </TouchableOpacity>
              <View style={styles.durationCenter}>
                <Text style={styles.durationNum}>{fmtHours(form.duration)}</Text>
                {form.duration === bestFit && <View style={styles.bestFit}><Text style={styles.bestFitTxt}>BEST FIT</Text></View>}
                <Text style={styles.durationEst}>
                  Est. <Text style={ts({ color: C.primary, fontWeight: "800" })}>£{(baseRate * form.duration).toFixed(2)}</Text>
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.durationBtn, form.duration >= 50 && styles.durationBtnOff]}
                onPress={() => setHours(form.duration + 0.5)}
                disabled={form.duration >= 50}
                accessibilityLabel="More time"
              >
                <Plus size={20} color={tc(form.duration >= 50 ? C.textMuted : C.primary)} strokeWidth={2.5} />
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hourChips}>
              {HOUR_CHOICES.map((h) => {
                const on = form.duration === h;
                return (
                  <TouchableOpacity key={h} style={[styles.hourChip, on && styles.hourChipOn]} onPress={() => setHours(h)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${fmtHours(h)}${h === bestFit ? ", best fit" : ""}`}>
                    {h === bestFit && <View style={styles.hourChipBadge}><Text style={styles.hourChipBadgeTxt}>BEST FIT</Text></View>}
                    <Text style={[styles.hourChipTxt, on && styles.hourChipTxtOn]}>{fmtHours(h).replace(" hrs", "h").replace(" hr", "h").replace(" mins", "m")}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <SectionLabel title="Cleaning supplies?" sub="We don't provide cleaning equipment (such as a vacuum cleaner and mop), so please have it ready at the property." />
            {SUPPLY_OPTIONS.map((o) => {
              const sel = form.suppliesProvidedBy === o.id;
              return (
                <TouchableOpacity
                  key={o.id}
                  style={[styles.supplyCard, sel && styles.supplyCardOn, cardShadow]}
                  onPress={() => set("suppliesProvidedBy", o.id)}
                  activeOpacity={0.85}
                >
                  <View style={[styles.supplyIcon, sel && styles.supplyIconOn]}>
                    <o.Icon size={20} color={tc(sel ? C.primary : C.textMuted)} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 14 }}>
                    <Text style={[styles.supplyLabel, sel && ts({ color: C.primary })]}>{o.label}</Text>
                    <Text style={styles.supplySub}>{o.id === "Cleaniq" ? (suppliesRate > 0 ? `+ £${suppliesRate.toFixed(2)} per hour of your clean` : "Included") : o.sub}</Text>
                  </View>
                  <View style={[styles.supplyCheck, sel && styles.supplyCheckOn]}>
                    {sel && <Check size={12} color={tc(C.primary)} strokeWidth={3} />}
                  </View>
                </TouchableOpacity>
              );
            })}

            {displayExtras.length > 0 && <SectionLabel title="Add extras" sub="Optional add-ons billed to your total" />}
            {displayExtras.length > 0 && <View style={[styles.extrasCard, cardShadow]}>
              {displayExtras.map((ex, i) => {
                const qty = form.extras[ex.name] || 0;
                const on  = qty > 0;
                return (
                  <React.Fragment key={ex.name}>
                    {i > 0 && <View style={styles.extraDivider} />}
                    <View style={styles.extraRow}>
                      <View style={[styles.extraIconBox, on && styles.extraIconBoxOn]}>
                        <ex.Icon size={16} color={tc(on ? C.primary : C.textMuted)} strokeWidth={1.8} />
                      </View>
                      <View style={styles.extraMid}>
                        <Text style={[styles.extraName, on && ts({ color: C.primary })]}>{ex.name}</Text>
                        <Text style={styles.extraPrice}>{ex.levels?.length ? `from £${Math.min(...ex.levels.map((l) => Number(l.price))).toFixed(2)}` : `+ £${ex.price.toFixed(2)}`}</Text>
                      </View>
                      <View style={styles.extraControls}>
                        <TouchableOpacity
                          style={[styles.extraBtn, !on && styles.extraBtnOff]}
                          onPress={() => {
                            const next = { ...form.extras };
                            if (qty <= 1) delete next[ex.name]; else next[ex.name] = qty - 1;
                            set("extras", next);
                          }}
                          disabled={!on}
                        >
                          <Minus size={12} color={tc(on ? C.primary : C.textMuted)} strokeWidth={2.5} />
                        </TouchableOpacity>
                        <Text style={[styles.extraQty, on && ts({ color: C.primary })]}>{qty}</Text>
                        <TouchableOpacity
                          style={styles.extraBtn}
                          onPress={() => set("extras", { ...form.extras, [ex.name]: qty + 1 })}
                        >
                          <Plus size={12} color={tc(C.primary)} strokeWidth={2.5} />
                        </TouchableOpacity>
                      </View>
                    </View>
                    {on && ex.levels?.length > 0 && (
                      <View style={styles.levelWrap}>
                        <Text style={styles.levelAsk}>How dirty is it?</Text>
                        <View style={styles.levelRow}>
                          {ex.levels.map((l) => {
                            const picked = form.extraLevels?.[ex.name] === l.name;
                            return (
                              <TouchableOpacity key={l.name} style={[styles.levelChip, picked && styles.levelChipOn]} onPress={() => set("extraLevels", { ...form.extraLevels, [ex.name]: l.name })} accessibilityRole="radio" accessibilityState={{ selected: picked }}>
                                <Text style={[styles.levelTxt, picked && styles.levelTxtOn]}>{l.name}</Text>
                                <Text style={[styles.levelPrice, picked && styles.levelTxtOn]}>£{Number(l.price).toFixed(2)}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    )}
                  </React.Fragment>
                );
              })}
            </View>}
          </View>
        )}

        {/* ══ STEP 2: When & where ════════════════════════════════════════ */}
        {step === 1 && (
          <View style={styles.stepBody}>
            <SectionLabel
              title="Where are we cleaning?"
              sub={form.address ? "Auto-filled from your saved profile" : "Enter the full property address"}
            />
            <View style={[styles.inputCard, cardShadow]}>
              <View style={styles.inputRow}>
                <MapPin size={16} color={tc(C.primary)} />
                <TextInput
                  style={styles.inputField}
                  placeholder="Full address"
                  placeholderTextColor={tc(C.textMuted)}
                  value={form.address}
                  onChangeText={(v) => set("address", v)}
                  autoCapitalize="words"
                />
              </View>
              <View style={styles.inputDivider} />
              <View style={styles.inputRow}>
                <MapPin size={16} color={tc(C.textMuted)} />
                <TextInput
                  style={styles.inputField}
                  placeholder="Postcode"
                  placeholderTextColor={tc(C.textMuted)}
                  value={form.postcode}
                  onChangeText={(v) => set("postcode", v.toUpperCase())}
                  autoCapitalize="characters"
                />
              </View>
            </View>

            <SectionLabel title="Parking available?" />
            <View style={styles.pillWrap}>
              {PARKING_OPTIONS.map((p) => (
                <OptionPill key={p} label={p} selected={form.parking === p} onPress={() => set("parking", p)} />
              ))}
            </View>

            <SectionLabel title="How will we access?" />
            <View style={styles.pillWrap}>
              {ACCESS_OPTIONS.map((a) => (
                <OptionPill key={a} label={a} selected={form.keyAccess === a} onPress={() => set("keyAccess", a)} />
              ))}
            </View>

            <SectionLabel title="Pick a date" sub="Choose your preferred cleaning day" />
            <View style={[styles.calCard, cardShadow]}>
              <View style={styles.calNav}>
                <TouchableOpacity
                  style={styles.calNavBtn}
                  onPress={() => { if (calMonth === 0) { setCalMonth(11); setCalYear(calYear-1); } else setCalMonth(calMonth-1); }}
                >
                  <ChevronLeft size={18} color={tc(C.textMed)} />
                </TouchableOpacity>
                <Text style={styles.calMonth}>{MONTH_NAMES[calMonth]} {calYear}</Text>
                <TouchableOpacity
                  style={styles.calNavBtn}
                  onPress={() => { if (calMonth === 11) { setCalMonth(0); setCalYear(calYear+1); } else setCalMonth(calMonth+1); }}
                >
                  <ChevronRight size={18} color={tc(C.textMed)} />
                </TouchableOpacity>
              </View>
              <View style={styles.calDaysHeader}>
                {DAY_LABELS.map((d) => <Text key={d} style={styles.calDayLbl}>{d}</Text>)}
              </View>
              <View style={styles.calGrid}>
                {calDays.map((d, i) => {
                  if (!d) return <View key={`e-${i}`} style={styles.calCell} />;
                  const past = isPast(d);
                  const sel  = form.date && dateStr(d) === dateStr(form.date);
                  const now  = dateStr(d) === dateStr(new Date());
                  const repeat = !sel && isRepeatDay(d);
                  return (
                    <TouchableOpacity
                      key={dateStr(d)}
                      style={[
                        styles.calCell,
                        now  && styles.calCellNow,
                        repeat && styles.calCellRepeat,
                        sel  && styles.calCellSel,
                        past && styles.calCellPast,
                      ]}
                      onPress={() => {
                        if (past) return;
                        set("date", d);
                        // Clear time if switching to today and chosen time is now past
                        if (form.timeSlot) {
                          const now = new Date();
                          const todayStr = dateStr(new Date());
                          const selStr = dateStr(d);
                          if (selStr === todayStr) {
                            const [h, mm] = form.timeSlot.split(":").map(Number);
                            if (h * 60 + mm <= now.getHours() * 60 + now.getMinutes() + 30) {
                              set("timeSlot", "");
                            }
                          }
                        }
                      }}
                      disabled={past}
                      activeOpacity={0.75}
                    >
                      <Text style={[
                        styles.calCellTxt,
                        now  && styles.calCellTxtNow,
                        repeat && styles.calCellTxtRepeat,
                        sel  && styles.calCellTxtSel,
                        past && styles.calCellTxtPast,
                      ]}>
                        {d.getDate()}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
            {isRegular && !!form.date && (
              <Text style={styles.repeatCaption}>
                First clean on{" "}
                <Text style={styles.repeatCaptionStrong}>
                  {new Date(form.date).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
                </Text>
                , then{" "}
                <Text style={styles.repeatCaptionStrong}>
                  {form.frequency === "Weekly"
                    ? `every ${new Date(form.date).toLocaleDateString("en-GB", { weekday: "long" })}`
                    : form.frequency === "Fortnightly"
                    ? `every other ${new Date(form.date).toLocaleDateString("en-GB", { weekday: "long" })}`
                    : form.frequency === "Quarterly"
                    ? "every 3 months"
                    : "the same date every month"}
                </Text>
                .{"\n"}You can change a date later.
              </Text>
            )}

            <SectionLabel
              title="Start time"
              sub={
                availLoading
                  ? "Checking availability..."
                  : bookedSlots.length > 0
                  ? `${bookedSlots.length} slot(s) already taken on this date`
                  : "Choose your preferred start time"
              }
            />
            {availLoading ? (
              <View style={styles.availLoader}>
                <ActivityIndicator size="small" color={tc(C.primary)} />
                <Text style={styles.availLoaderTxt}>Checking availability for this date...</Text>
              </View>
            ) : (
              (() => {
                const visible = TIME_SLOTS.filter(t => !isPastTime(t));
                if (visible.length === 0) {
                  return (
                    <View style={{ alignItems: "center", paddingVertical: 20, gap: 6 }}>
                      <Clock size={28} color={tc(C.textMuted)} strokeWidth={1.5} />
                      <Text style={ts({ fontSize: 13, fontWeight: "700", color: C.textMuted })}>No times available today</Text>
                      <Text style={ts({ fontSize: 12, color: C.textLight, textAlign: "center" })}>All time slots for today have passed. Please choose a different date.</Text>
                    </View>
                  );
                }
                return (
                  <View style={styles.timeGrid}>
                    {visible.map((t) => {
                      const sel    = form.timeSlot === t;
                      const booked = bookedSlots.includes(t);
                      return (
                        <TouchableOpacity
                          key={t}
                          style={[
                            styles.timeChip,
                            sel    && styles.timeChipOn,
                            booked && styles.timeChipBooked,
                          ]}
                          onPress={() => !booked && set("timeSlot", t)}
                          disabled={booked}
                          activeOpacity={0.8}
                        >
                          <Clock size={12} color={tc(booked ? "#C0CACC" : sel ? "#fff" : C.textMuted)} style={{ marginRight: 5 }} />
                          <Text style={[styles.timeChipTxt, sel && styles.timeChipTxtOn, booked && styles.timeChipTxtBooked]}>
                            {t}
                          </Text>
                          {booked && <Text style={styles.timeChipBookedTag}> Full</Text>}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                );
              })()
            )}

            <SectionLabel title="Special instructions" sub="Anything specific we should know?" />
            <TextInput
              style={styles.textarea}
              placeholder="e.g. Focus on kitchen, skip spare room..."
              placeholderTextColor={tc(C.textMuted)}
              value={form.specialInstructions}
              onChangeText={(v) => set("specialInstructions", v)}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />
          </View>
        )}

        {/* ══ STEP 3: Check & pay ═══════════════════════════════════════════ */}
        {step === 2 && (
          <View style={styles.stepBody}>
            <SectionLabel title="Check your booking" />
            <View style={[styles.reviewCard, cardShadow]}>
              {[
                ["Your clean", 0, [svcName, isRegular ? FREQUENCY_LABEL[form.frequency] : svcName === "One-off Cleaning" ? "" : "One-off", fmtHours(form.duration), Object.entries(form.rooms).filter(([, q]) => q > 0).map(([n, q]) => `${q} ${(q === 1 ? n.replace(/s$/i, "") : n).toLowerCase()}`).join(", ")]],
                ["When & where", 1, [form.date ? `${fmtDate(form.date)}${form.timeSlot ? `, ${form.timeSlot}` : ""}` : "", [form.address.trim(), form.postcode.trim()].filter(Boolean).join(", ")]],
              ].map(([title, to, lines]) => (
                <View key={title} style={styles.reviewBlock}>
                  <View style={styles.reviewHead}>
                    <Text style={styles.reviewTitle}>{title}</Text>
                    <TouchableOpacity onPress={() => { setStep(to); top(); }} accessibilityRole="button" accessibilityLabel={`Edit ${title}`}><Text style={styles.reviewEdit}>Edit</Text></TouchableOpacity>
                  </View>
                  {lines.filter(Boolean).map((l) => <Text key={l} style={styles.reviewLine}>{l}</Text>)}
                </View>
              ))}
            </View>
            {/* Price breakdown */}
            <View style={[styles.summaryCard, cardShadow]}>
              <View style={styles.summaryTop}>
                <Text style={styles.summaryHeading}>Price Breakdown</Text>
                <View style={styles.summaryServiceBadge}>
                  <Text style={styles.summaryServiceBadgeTxt}>{svcName}</Text>
                </View>
              </View>
              <View style={styles.summaryBody}>
                <View style={styles.summaryLine}>
                  <Text style={styles.summaryKey}>{fmtHours(form.duration)} x £{baseRate.toFixed(2)}/hr</Text>
                  <Text style={styles.summaryVal}>£{(baseRate * form.duration).toFixed(2)}</Text>
                </View>
                {Object.entries(form.extras).map(([name, qty]) => {
                  const price = levelPrices[name] ?? (extraPrices[name] !== undefined
                    ? extraPrices[name]
                    : (displayExtras.find((e) => e.name === name)?.price || 0));
                  return (
                    <View key={name} style={styles.summaryLine}>
                      <Text style={styles.summaryKey}>{name}{chosenLevel(name) ? ` (${chosenLevel(name).name})` : ""} x{qty}</Text>
                      <Text style={styles.summaryVal}>£{(price * qty).toFixed(2)}</Text>
                    </View>
                  );
                })}
                {form.suppliesProvidedBy === "Cleaniq" && (
                  <View style={styles.summaryLine}>
                    <Text style={styles.summaryKey}>Cleaning supplies ({Number(form.duration) || 1} hr{Number(form.duration) === 1 ? "" : "s"})</Text>
                    <Text style={styles.summaryVal}>£{(suppliesRate * (Number(form.duration) || 1)).toFixed(2)}</Text>
                  </View>
                )}
              </View>
              {/* Coupon Code */}
              <View style={styles.couponSection}>
                <Text style={styles.couponLabel}>Referral or discount code</Text>
                {couponApplied ? (
                  <View style={styles.couponApplied}>
                    <Text style={styles.couponAppliedTxt}>
                      {couponApplied.message || `${couponApplied.code} — ${couponApplied.discountPercent}% off applied!`}
                    </Text>
                    <TouchableOpacity onPress={() => { setCouponApplied(null); setCouponCode(""); setCouponError(""); }}>
                      <Text style={styles.couponRemoveTxt}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.couponRow}>
                    <TextInput
                      style={styles.couponInput}
                      value={couponCode}
                      onChangeText={t => { setCouponCode(t.toUpperCase()); setCouponError(""); }}
                      placeholder="e.g. AMAKA24"
                      placeholderTextColor={tc(C.textMuted)}
                      autoCapitalize="characters"
                    />
                    <TouchableOpacity
                      style={[styles.couponBtn, (!couponCode.trim() || couponLoading) && { opacity: 0.5 }]}
                      onPress={validateCoupon}
                      disabled={!couponCode.trim() || couponLoading}
                    >
                      {couponLoading
                        ? <ActivityIndicator size="small" color={tc("#fff")} />
                        : <Text style={styles.couponBtnTxt}>Apply</Text>
                      }
                    </TouchableOpacity>
                  </View>
                )}
                {!!couponError && <Text style={styles.couponErrorTxt}>{couponError}</Text>}
              </View>

              {isRegular && (
                <View style={styles.regularBox}>
                  <Text style={styles.regularTitle}>Your recurring clean · {FREQUENCY_LABEL[form.frequency]}</Text>
                  <View style={styles.regularRow}>
                    <Text style={styles.regularLbl}>First clean</Text>
                    <Text style={styles.regularAmt}>£{total.toFixed(2)}</Text>
                  </View>
                  {feeToday > 0 && (
                    <View style={styles.regularRow}>
                      <Text style={styles.regularLbl}>{setupFee.label} ({setupFee.per === "clean" ? "first clean only" : `£${setupFee.amount.toFixed(2)}/hr × ${form.duration}h`})</Text>
                      <Text style={styles.regularAmt}>£{feeToday.toFixed(2)}</Text>
                    </View>
                  )}
                  {feeToday > 0 && (
                    <View style={styles.regularRow}>
                      <Text style={[styles.regularLbl, { fontWeight: "900" }]}>Paid today</Text>
                      <Text style={styles.regularAmt}>£{amountToday.toFixed(2)}</Text>
                    </View>
                  )}
                  <View style={styles.regularRow}>
                    <Text style={styles.regularLbl}>Each following clean</Text>
                    <Text style={styles.regularAmt}>£{visitPrice.toFixed(2)}</Text>
                  </View>
                  <Text style={styles.regularNote}>
                    Following cleans are charged to your card 24 hours before each clean. Pause or cancel
                    any time in Bookings → Recurring cleans: free with 24 hours' notice, otherwise a late-notice charge applies.
                  </Text>
                  <TouchableOpacity style={styles.consentRow} onPress={() => setRegularConsent((v) => !v)} activeOpacity={0.8}>
                    <View style={[styles.consentBox, regularConsent && styles.consentBoxOn]}>
                      {regularConsent && <CheckCircle2 size={14} color={tc("#fff")} />}
                    </View>
                    <Text style={styles.consentTxt}>
                      I agree that Cleaniq Services can save my card and charge £{visitPrice.toFixed(2)} for each following clean
                      24 hours before the clean, until I pause or cancel.
                    </Text>
                  </TouchableOpacity>
                  {!regularConsent && (
                    <Text style={styles.consentHint}>Tick the box above to continue to payment.</Text>
                  )}
                </View>
              )}

              <View style={styles.summaryFooter}>
                <Text style={styles.summaryTotalLbl}>Total due</Text>
                <View>
                  {couponApplied?.discountPercent > 0 && (
                    <Text style={ts({ fontSize: 11, fontWeight: "700", color: C.primary, textAlign: "right" })}>
                      {couponApplied.discountPercent}% discount applied
                    </Text>
                  )}
                  <Text style={styles.summaryTotalAmt}>£{amountToday.toFixed(2)}</Text>
                  {feeToday > 0 && (
                    <Text style={ts({ fontSize: 11, fontWeight: "700", color: C.textMuted, textAlign: "right" })}>
                      Includes {setupFee.label.toLowerCase()} £{feeToday.toFixed(2)}
                    </Text>
                  )}
                  {tax.enabled && taxAmount > 0 && (
                    <Text style={ts({ fontSize: 11, fontWeight: "700", color: C.textMuted, textAlign: "right" })}>
                      Includes {tax.label} ({tax.rate}%) £{taxAmount.toFixed(2)}
                    </Text>
                  )}
                </View>
              </View>
              <View style={styles.summaryNote}>
                <CreditCard size={13} color={tc(C.textMuted)} />
                <Text style={styles.summaryNoteTxt}>
                  {isRegular
                    ? "You'll pay for your first clean on a secure Stripe page after tapping the button."
                    : `Secure payment link sent to ${email} after booking.`}
                </Text>
              </View>
            </View>
          </View>
        )}

        <View style={{ height: 120 }} />
      </ScrollView>

      {/* Footer */}
      <View style={styles.footer}>
       <View style={[L.frame, { flexDirection: "row", gap: 10, flexWrap: "wrap" }]}>
        {!!form.serviceType && (
          <View style={styles.nTotalRow}>
            <Text style={styles.nTotalLbl} numberOfLines={1}>{fmtHours(form.duration)}{form.frequency && form.frequency !== "Once" ? ` · ${String(form.frequency).toLowerCase()}` : ""}{form.date ? ` · ${form.date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}` : ""}</Text>
            <Text style={styles.nTotal}>£{total.toFixed(2)}</Text>
          </View>
        )}
        {step > 0 && (
          <TouchableOpacity style={styles.footerBack} onPress={prevStep} activeOpacity={0.8}>
            <ChevronLeft size={18} color={tc(C.primary)} />
            <Text style={styles.footerBackTxt}>Back</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.footerNext, submitting && { opacity: 0.65 }, step === 0 && { flex: 1 }]}
          onPress={nextStep}
          disabled={submitting || (step === 2 && isRegular && !regularConsent)}
          activeOpacity={0.88}
        >
          <LinearGradient
            colors={tcs(step === 2 && isRegular && !regularConsent ? ["#94A3B8", "#94A3B8"] : ["#0F6B4C", "#0a5233"], "bg")}
            style={styles.footerNextGrad}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
          >
            {submitting ? (
              <ActivityIndicator color={tc("#fff")} />
            ) : (
              <>
                <Text style={styles.footerNextTxt}>
                  {step === 2
                    ? isRegular
                      ? regularConsent ? `Pay first clean  £${total.toFixed(2)}` : "Tick the box to continue"
                      : `Confirm Booking  £${total.toFixed(2)}`
                    : "Continue"}
                </Text>
                <ChevronRight size={18} color={tc("#fff")} />
              </>
            )}
          </LinearGradient>
        </TouchableOpacity>
       </View>
      </View>
    </SafeAreaView>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const CELL_W = (Math.min(width, 720) - 76) / 7;

const styles = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: U.bg },
  nHero: { width: "100%", overflow: "hidden" },
  nHeroShade: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 18 },
  nHeroRow: { flexDirection: "row", alignItems: "center" },
  nBack: { width: 40, height: 40, borderRadius: 13, backgroundColor: "rgba(255,255,255,0.92)", alignItems: "center", justifyContent: "center" },
  nHeroTitle: { color: "#fff", fontSize: 20, fontWeight: "800", letterSpacing: -0.3 },
  nHeroSub: { color: "rgba(255,255,255,0.8)", fontSize: 13, fontWeight: "600", marginTop: 2 },
  nPrice: { paddingHorizontal: 12, height: 34, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.18)", justifyContent: "center" },
  nPriceTxt: { color: "#fff", fontSize: 15, fontWeight: "800" },
  nSteps: { flexDirection: "row", gap: 6, paddingTop: 14, paddingBottom: 4 },
  nSeg: { height: 5, borderRadius: 3, backgroundColor: U.line },
  nSegOn: { backgroundColor: U.green },
  nSegTxt: { fontSize: 11, fontWeight: "600", color: U.faint, marginTop: 5 },
  nSegTxtOn: { color: U.ink, fontWeight: "800" },
  nSvcPhoto: { width: 56, height: 56, borderRadius: 14 },
  nTotalRow: { width: "100%", flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginBottom: 2 },
  nTotalLbl: { flex: 1, fontSize: 13, fontWeight: "600", color: U.sub, marginRight: 10 },
  nTotal: { fontSize: 22, fontWeight: "800", color: U.ink },

  // Header
  header: {
    paddingTop: Platform.OS === "android" ? 40 : 8,
    paddingBottom: 22,
    paddingHorizontal: 20,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
  },
  headerTitle: { fontSize: 17, fontWeight: "800", color: "#fff" },
  headerSub:   { fontSize: 11, color: "rgba(255,255,255,0.55)", marginTop: 2 },
  backBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center", justifyContent: "center",
  },
  priceBadge: {
    width: 56, height: 30, borderRadius: 15,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center", justifyContent: "center",
  },
  priceBadgeTxt: { fontSize: 13, fontWeight: "900", color: "#fff" },

  // Step bar
  stepBar: { flexDirection: "row", alignItems: "center" },
  stepItem: { alignItems: "center" },
  stepConnector: { flex: 1, paddingBottom: 16 },
  stepLine: { height: 2, backgroundColor: "rgba(255,255,255,0.18)", flex: 1 },
  stepLineDone: { backgroundColor: "rgba(255,255,255,0.65)" },
  stepDot: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center", justifyContent: "center",
    marginBottom: 5,
  },
  stepDotDone:   { backgroundColor: "rgba(255,255,255,0.42)" },
  stepDotActive: { backgroundColor: "#fff" },
  stepNum:       { fontSize: 12, fontWeight: "700", color: "rgba(255,255,255,0.65)" },
  stepNumActive: { color: C.primary },
  stepLabel:     { fontSize: 9.5, color: "rgba(255,255,255,0.5)", fontWeight: "600" },
  stepLabelActive: { color: "#fff", fontWeight: "800" },

  // Scroll
  scroll: { flex: 1 },
  scrollContent: { padding: 20 },
  stepBody: { gap: 18 },

  // Section label
  sectionLabelWrap: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 2 },
  sectionAccent: { width: 4, height: "100%", borderRadius: 2, backgroundColor: C.primary, minHeight: 20 },
  sectionTitle: { fontSize: 16, fontWeight: "800", color: C.textDark },
  sectionSub:   { fontSize: 12, color: C.textMed, marginTop: 2 },

  // Service rows (full-width list)
  svcState: { alignItems: "center", gap: 10, paddingVertical: 28, paddingHorizontal: 16 },
  svcStateTxt: { fontSize: 14, color: C.textMed, textAlign: "center", lineHeight: 20 },
  svcRetry: { backgroundColor: C.primary, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10 },
  svcRetryTxt: { color: "#fff", fontWeight: "700", fontSize: 14 },
  svcRow: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: "#fff", borderRadius: 18, padding: 14,
    borderWidth: 1.5, borderColor: "#EEF1F4",
    ...Platform.select({
      ios: { shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 6 },
      android: { elevation: 1 },
    }),
  },
  svcRowOn: { backgroundColor: "#FAFFFE" },
  specBox: { marginTop: 12, padding: 14, borderRadius: 16, backgroundColor: U.mint, borderWidth: 1, borderColor: "rgba(15,107,76,0.15)", gap: 9 },
  specKicker: { fontSize: 11, fontWeight: "900", color: U.green, letterSpacing: 0.8 },
  specRow: { flexDirection: "row", gap: 9, alignItems: "flex-start" },
  specTick: { width: 18, height: 18, borderRadius: 9, backgroundColor: U.green, alignItems: "center", justifyContent: "center", marginTop: 1 },
  specTxt: { flex: 1, fontSize: 13.5, lineHeight: 19, color: U.ink },
  specTitle: { fontWeight: "800" },
  svcChange: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: U.mint },
  svcChangeTxt: { color: U.green, fontSize: 13, fontWeight: "800" },
  svcIconBox: {
    width: 46, height: 46, borderRadius: 14,
    alignItems: "center", justifyContent: "center",
  },
  svcMid:  { flex: 1, marginLeft: 12 },
  svcName: { fontSize: 14, fontWeight: "800", color: C.textDark },
  svcSub:  { fontSize: 11, color: C.textMuted, marginTop: 2 },
  svcRight: { alignItems: "flex-end", gap: 6 },
  svcRate:  { fontSize: 12, fontWeight: "700", color: C.textMed },
  svcCheckBox:   { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  svcCheckEmpty: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: "#DDE3EA" },

  // Address inputs
  inputCard: {
    backgroundColor: "#fff", borderRadius: 18, overflow: "hidden",
    borderWidth: 1.5, borderColor: "#EEF1F4",
  },
  inputRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, height: 54, gap: 10 },
  inputDivider: { height: 1, backgroundColor: "#F2F5F8", marginHorizontal: 16 },
  inputField: { flex: 1, fontSize: 14, fontWeight: "500", color: C.textDark },

  // Frequency pills
  pillWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  optPill: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999,
    backgroundColor: "#fff", borderWidth: 1.5, borderColor: "#EEF1F4",
  },
  optPillOn: { backgroundColor: C.primaryLight, borderColor: C.primary },
  optPillTxt:   { fontSize: 13, fontWeight: "600", color: C.textMed },
  optPillTxtOn: { color: C.primary, fontWeight: "700" },

  // Duration card
  durationCard: {
    backgroundColor: "#fff", borderRadius: 22, padding: 24,
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
  },
  durationBtn: {
    width: 52, height: 52, borderRadius: 26,
    backgroundColor: C.primaryLight,
    alignItems: "center", justifyContent: "center",
    borderWidth: 1.5, borderColor: "#BBE8D5",
  },
  durationBtnOff: { backgroundColor: "#F4F6F8", borderColor: "#E8EDF0" },
  durationCenter: { alignItems: "center" },
  bestFit: { marginTop: 4, paddingVertical: 2, paddingHorizontal: 8, borderRadius: 99, backgroundColor: "#FCD34D" },
  bestFitTxt: { fontSize: 9, fontWeight: "900", color: "#78350F", letterSpacing: 0.5 },
  hourChips: { gap: 8, paddingTop: 12, paddingBottom: 4, paddingHorizontal: 2 },
  hourChip: { minWidth: 58, height: 44, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1.5, borderColor: U.line, backgroundColor: U.card, alignItems: "center", justifyContent: "center", marginTop: 8 },
  hourChipOn: { backgroundColor: U.green, borderColor: U.green },
  hourChipTxt: { fontSize: 13, fontWeight: "800", color: U.ink },
  hourChipTxtOn: { color: "#fff" },
  hourChipBadge: { position: "absolute", top: -9, paddingVertical: 1, paddingHorizontal: 5, borderRadius: 99, backgroundColor: "#FCD34D" },
  hourChipBadgeTxt: { fontSize: 8, fontWeight: "900", color: "#78350F" },
  levelWrap: { paddingHorizontal: 14, paddingBottom: 12 },
  levelAsk: { fontSize: 12, fontWeight: "800", color: U.sub, marginBottom: 8 },
  levelRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  levelChip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1.5, borderColor: U.line, backgroundColor: U.card, minHeight: 44, justifyContent: "center" },
  levelChipOn: { backgroundColor: U.green, borderColor: U.green },
  levelTxt: { fontSize: 13, fontWeight: "800", color: U.ink },
  levelPrice: { fontSize: 12, fontWeight: "600", color: U.sub, marginTop: 1 },
  levelTxtOn: { color: "#fff" },
  reviewCard: { backgroundColor: U.card, borderRadius: 18, borderWidth: 1, borderColor: U.line, paddingHorizontal: 16, marginBottom: 8 },
  reviewBlock: { paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: U.line },
  reviewHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  reviewTitle: { fontSize: 12, fontWeight: "900", color: U.sub, letterSpacing: 0.6, textTransform: "uppercase" },
  reviewEdit: { fontSize: 14, fontWeight: "800", color: U.green, paddingVertical: 6, paddingLeft: 12 },
  reviewLine: { fontSize: 14, fontWeight: "600", color: U.ink, marginTop: 2 },
  durationNum:  { fontSize: 30, fontWeight: "900", color: C.textDark, lineHeight: 36, textAlign: "center" },
  durationUnit: { fontSize: 13, color: C.textMed, fontWeight: "600", marginTop: 2 },
  durationEst:  { fontSize: 12, color: C.textMuted, marginTop: 6 },

  // Rooms card
  roomsCard: { backgroundColor: "#fff", borderRadius: 20, padding: 18 },
  roomRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
  roomDivider: { height: 1, backgroundColor: "#F2F5F8" },
  roomLabel:    { fontSize: 14, fontWeight: "600", color: C.textDark, flex: 1 },
  roomControls: { flexDirection: "row", alignItems: "center", gap: 16 },
  roomBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: C.primaryLight, alignItems: "center", justifyContent: "center",
  },
  roomBtnOff: { backgroundColor: "#F4F6F8" },
  roomVal: { fontSize: 17, fontWeight: "800", color: C.textDark, width: 22, textAlign: "center" },

  // Pets
  petRow: { flexDirection: "row", gap: 12 },
  petCard: {
    flex: 1, backgroundColor: "#fff", borderRadius: 18,
    alignItems: "center", justifyContent: "center", paddingVertical: 22,
    borderWidth: 1.5, borderColor: "#EEF1F4", gap: 8,
    ...Platform.select({
      ios: { shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 6 },
      android: { elevation: 1 },
    }),
  },
  petCardOn: { borderColor: C.primary, backgroundColor: C.primaryLight },
  petLabel:  { fontSize: 14, fontWeight: "700", color: C.textMed },

  // Supply cards
  supplyCard: {
    backgroundColor: "#fff", borderRadius: 18, padding: 16,
    flexDirection: "row", alignItems: "center",
    borderWidth: 1.5, borderColor: "#EEF1F4",
  },
  supplyCardOn: { borderColor: C.primary, backgroundColor: "#FAFFFE" },
  supplyIcon: {
    width: 46, height: 46, borderRadius: 14,
    backgroundColor: "#F4F6F8",
    alignItems: "center", justifyContent: "center",
  },
  supplyIconOn: { backgroundColor: C.primaryLight },
  supplyLabel: { fontSize: 14, fontWeight: "700", color: C.textDark },
  supplySub:   { fontSize: 12, color: C.textMuted, marginTop: 2 },
  supplyCheck: {
    width: 24, height: 24, borderRadius: 12,
    borderWidth: 1.5, borderColor: "#DDE3EA",
    alignItems: "center", justifyContent: "center",
  },
  supplyCheckOn: { backgroundColor: C.primaryLight, borderColor: C.primary },

  // Extras card
  extrasCard: { backgroundColor: "#fff", borderRadius: 20, overflow: "hidden" },
  extraRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 14, gap: 12 },
  extraDivider: { height: 1, backgroundColor: "#F2F5F8", marginHorizontal: 16 },
  extraIconBox: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: "#F4F6F8", alignItems: "center", justifyContent: "center",
  },
  extraIconBoxOn: { backgroundColor: C.primaryLight },
  extraMid:   { flex: 1 },
  extraName:  { fontSize: 13, fontWeight: "700", color: C.textDark },
  extraPrice: { fontSize: 11, color: C.textMuted, marginTop: 2 },
  extraControls: { flexDirection: "row", alignItems: "center", gap: 12 },
  extraBtn: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: C.primaryLight, alignItems: "center", justifyContent: "center",
  },
  extraBtnOff: { backgroundColor: "#F4F6F8" },
  extraQty: { fontSize: 15, fontWeight: "800", color: C.textMed, width: 18, textAlign: "center" },

  // Calendar
  calCard: { backgroundColor: "#fff", borderRadius: 20, padding: 18 },
  calNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
  calNavBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "#F4F6F8", alignItems: "center", justifyContent: "center",
  },
  calMonth: { fontSize: 16, fontWeight: "800", color: C.textDark },
  calDaysHeader: { flexDirection: "row", marginBottom: 8 },
  calDayLbl: { width: CELL_W, textAlign: "center", fontSize: 11, fontWeight: "700", color: C.textMuted },
  calGrid: { flexDirection: "row", flexWrap: "wrap" },
  calCell: { width: CELL_W, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  calCellNow: { backgroundColor: "#F0F4F8" },
  calCellSel: { backgroundColor: C.primary },
  calCellPast: {},
  calCellTxt:     { fontSize: 13, fontWeight: "600", color: C.textDark },
  calCellTxtNow:  { color: C.primary, fontWeight: "800" },
  calCellTxtSel:  { color: "#fff", fontWeight: "800" },
  calCellTxtPast: { color: "#D1D9E0" },

  // Availability loader
  availLoader: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: "#fff", borderRadius: 16, padding: 16,
    borderWidth: 1, borderColor: "#EEF1F4",
  },
  availLoaderTxt: { fontSize: 13, color: C.textMuted, fontWeight: "500" },

  // Time grid
  timeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  timeChip: {
    flexDirection: "row", alignItems: "center",
    paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
    backgroundColor: "#fff", borderWidth: 1.5, borderColor: "#EEF1F4",
  },
  timeChipOn:     { backgroundColor: C.primary, borderColor: C.primary },
  timeChipBooked: { backgroundColor: "#F8F9FA", borderColor: "#EEF1F4", opacity: 0.6 },
  timeChipTxt:       { fontSize: 13, fontWeight: "700", color: C.textMed },
  timeChipTxtOn:     { color: "#fff" },
  timeChipTxtBooked: { color: "#C0CACC" },
  timeChipBookedTag: { fontSize: 10, color: "#C0CACC", fontWeight: "600" },

  // Textarea
  textarea: {
    backgroundColor: "#fff", borderRadius: 18, padding: 16,
    fontSize: 14, fontWeight: "500", color: C.textDark,
    minHeight: 100, borderWidth: 1.5, borderColor: "#EEF1F4",
  },

  // Summary card
  summaryCard: { backgroundColor: "#fff", borderRadius: 22, overflow: "hidden" },
  summaryTop: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    padding: 18, borderBottomWidth: 1, borderBottomColor: "#F2F5F8",
  },
  summaryHeading: { fontSize: 16, fontWeight: "800", color: C.textDark },
  summaryServiceBadge: {
    backgroundColor: C.primaryLight, borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 4,
  },
  summaryServiceBadgeTxt: { fontSize: 11, fontWeight: "700", color: C.primary },
  summaryBody: { padding: 18, gap: 10 },
  summaryLine: { flexDirection: "row", justifyContent: "space-between" },
  summaryKey: { fontSize: 13, color: C.textMed },
  summaryVal: { fontSize: 13, fontWeight: "700", color: C.textDark },
  summaryFooter: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    paddingHorizontal: 18, paddingVertical: 16,
    backgroundColor: C.primaryLight,
  },
  summaryTotalLbl: { fontSize: 15, fontWeight: "800", color: C.primaryDark },
  summaryTotalAmt: { fontSize: 22, fontWeight: "900", color: C.primary },
  couponSection: {
    paddingHorizontal: 18, paddingVertical: 14,
    borderTopWidth: 1, borderTopColor: "rgba(0,0,0,0.06)",
  },
  couponLabel: { fontSize: 11, fontWeight: "800", color: "#6B7280", marginBottom: 10, textTransform: "uppercase", letterSpacing: 0.5 },
  couponRow: { flexDirection: "row", gap: 8 },
  couponInput: {
    flex: 1, backgroundColor: "#F9FAFB", borderWidth: 1.5, borderColor: "#E5E7EB",
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10,
    fontSize: 14, fontWeight: "700", color: "#111",
  },
  couponBtn: {
    backgroundColor: "#0A5C43", borderRadius: 12,
    paddingHorizontal: 18, justifyContent: "center", alignItems: "center",
  },
  couponBtnTxt: { fontSize: 13, fontWeight: "900", color: "#fff" },
  couponApplied: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    backgroundColor: "#ECFDF5", borderWidth: 1, borderColor: "#6EE7B7",
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10,
  },
  couponAppliedTxt: { fontSize: 13, fontWeight: "800", color: "#065F46", flex: 1 },
  couponRemoveTxt: { fontSize: 12, fontWeight: "700", color: "#EF4444" },
  couponErrorTxt: { fontSize: 12, fontWeight: "700", color: "#EF4444", marginTop: 6 },
  summaryNote: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 18, paddingVertical: 12,
    borderTopWidth: 1, borderTopColor: "#F2F5F8",
  },
  summaryNoteTxt: { fontSize: 11, color: C.textMuted, flex: 1, lineHeight: 16 },

  // Footer
  footer: {
    padding: 16,
    paddingBottom: Platform.OS === "ios" ? 30 : 16,
    backgroundColor: "#fff",
    borderTopWidth: 1, borderTopColor: "#EEF1F4",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.06, shadowRadius: 10, elevation: 10,
  },
  footerBack: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 18, paddingVertical: 14,
    borderRadius: 999, borderWidth: 1.5, borderColor: C.primary,
  },
  footerBackTxt: { fontSize: 14, fontWeight: "700", color: C.primary },
  footerNext: { flex: 1, borderRadius: 999, overflow: "hidden" },
  footerNextGrad: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, height: 54,
  },
  footerNextTxt: { fontSize: 15, fontWeight: "800", color: "#fff" },

  // Success screen
  successHeader: {
    paddingTop: Platform.OS === "android" ? 52 : 64,
    paddingBottom: 40, paddingHorizontal: 24,
    alignItems: "center",
  },
  successCircle: {
    width: 86, height: 86, borderRadius: 43,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center", justifyContent: "center",
    borderWidth: 2, borderColor: "rgba(255,255,255,0.28)",
    marginBottom: 20,
  },
  successTitle: { fontSize: 26, fontWeight: "900", color: "#fff", marginBottom: 4 },
  successRef:   { fontSize: 13, color: "rgba(255,255,255,0.6)", marginBottom: 12 },
  successNote:  { fontSize: 13, color: "rgba(255,255,255,0.8)", textAlign: "center", lineHeight: 21 },
  successBody:  { padding: 20, paddingBottom: 40 },
  successCard:  { backgroundColor: "#fff", borderRadius: 22, overflow: "hidden", marginBottom: 20 },
  successCardHeader: {
    flexDirection: "row", alignItems: "center",
    padding: 18, borderBottomWidth: 1, borderBottomColor: "#F2F5F8",
  },
  successSvcIcon: { width: 50, height: 50, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  successSvcName: { fontSize: 16, fontWeight: "800", color: C.textDark },
  successSvcFreq: { fontSize: 12, color: C.textMuted, marginTop: 3 },
  successDivider: { height: 1, backgroundColor: "#F2F5F8" },
  successDetail: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 12 },
  successDetailTxt: { fontSize: 14, color: C.textMed, flex: 1, lineHeight: 20 },
  successTotalRow: {
    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
    padding: 18, backgroundColor: C.primaryLight,
  },
  successTotalLabel: { fontSize: 15, fontWeight: "800", color: C.primaryDark },
  successTotalAmt:   { fontSize: 22, fontWeight: "900", color: C.primary },
  doneBtn: {
    backgroundColor: C.primary, borderRadius: 999, height: 54,
    alignItems: "center", justifyContent: "center",
    shadowColor: C.primary, shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3, shadowRadius: 14, elevation: 6,
  },
  doneBtnTxt: { fontSize: 15, fontWeight: "800", color: "#fff" },
  regularBox:    { marginTop: 14, padding: 14, borderRadius: 16, backgroundColor: "#E8F5EE", borderWidth: 1, borderColor: "#0F6B4C22" },
  regularTitle:  { fontSize: 11, fontWeight: "900", color: "#0F6B4C", textTransform: "uppercase", letterSpacing: 1, marginBottom: 8 },
  regularRow:    { flexDirection: "row", justifyContent: "space-between", marginBottom: 4 },
  regularLbl:    { fontSize: 13, fontWeight: "700", color: "#334155" },
  regularAmt:    { fontSize: 13, fontWeight: "800", color: "#0F172A" },
  regularNote:   { fontSize: 11, color: "#64748B", lineHeight: 16, marginTop: 6 },
  consentRow:    { flexDirection: "row", alignItems: "flex-start", marginTop: 10, gap: 10 },
  consentBox:    { width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: "#0F6B4C", alignItems: "center", justifyContent: "center", marginTop: 1 },
  consentBoxOn:  { backgroundColor: "#0F6B4C" },
  consentTxt:    { flex: 1, fontSize: 12, fontWeight: "700", color: "#334155", lineHeight: 17 },
  regularPayBtn: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "center", marginTop: 14, backgroundColor: "#fff", paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12 },
  regularPayTxt: { fontSize: 14, fontWeight: "800", color: "#0F6B4C" },
  calCellRepeat:       { backgroundColor: "#E8F5EE", borderWidth: 2, borderColor: "#0F6B4C88" },
  calCellTxtRepeat:    { color: "#0F6B4C", fontWeight: "800" },
  repeatCaption:       { textAlign: "center", fontSize: 13, color: "#475569", marginTop: 10, marginBottom: 4, lineHeight: 19 },
  repeatCaptionStrong: { fontWeight: "800", color: "#0F172A" },
  // 2 × 2 grid so each option has room: label on one line, price under it, both centred.
  freqRow:          { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12, marginTop: 8 },
  freqBtn:          { width: "48.5%", minHeight: 72, paddingVertical: 14, paddingHorizontal: 10, borderRadius: 16, borderWidth: 1.5, borderColor: "#E2E8F0", backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  freqBtnOn:        { backgroundColor: "#10B981", borderColor: "#10B981" },
  freqTxt:          { fontSize: 15, fontWeight: "900", color: "#334155", textAlign: "center" },
  freqTxtOn:        { color: "#fff" },
  freqBadge:        { position: "absolute", top: -9, right: 10, backgroundColor: "#FCD34D", borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  freqBadgeTxt:     { fontSize: 8, fontWeight: "900", color: "#78350F" },
  regularInfo:      { marginTop: 12, padding: 14, borderRadius: 16, backgroundColor: "#10B9811A", borderWidth: 1, borderColor: "#10B98133" },
  regularInfoTitle: { fontSize: 13, fontWeight: "900", color: "#0F6B4C", marginBottom: 4 },
  regularInfoItem:  { fontSize: 12, fontWeight: "600", color: "#475569", lineHeight: 18 },
  consentHint:      { fontSize: 11, fontWeight: "700", color: "#94A3B8", textAlign: "center", marginTop: 10 },
  freqPrice:        { fontSize: 13, fontWeight: "800", color: "#0F6B4C", marginTop: 4, textAlign: "center" },
  freqPriceOn:      { color: "#ffffffE6" },
}));

// The quote screen uses the same pieces, so both look and work the same.
export {
  styles as bookingStyles, StepBar, SectionLabel, OptionPill, RoomStepper, extraIcon, recommendedHours, fmtHours,
  buildCalendar, dateStr, fmtDate, PARKING_OPTIONS, ACCESS_OPTIONS, SUPPLY_OPTIONS, SUPPLIES_PER_HOUR, MONTH_NAMES, DAY_LABELS,
};

export default BookingScreen;
