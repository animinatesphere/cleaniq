import React, { useState, useEffect, useContext, useRef } from "react";
import { feeForService } from "../utils/setupFee";
import {
  View, Text, StyleSheet, SafeAreaView, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert, Platform, Dimensions, BackHandler,
} from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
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
  Clock,
  CalendarDays,
  CreditCard,
  SprayCan,
  Ban,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { openPayment, waitForPaid } from "../utils/payment";
import { AuthContext, API_URL } from "../context/AuthContext";
import { C, cardShadow } from "../theme/flat";
import { tc, tcs, themed, ts, isDark } from "../theme/dark";
import { ff } from "../theme/fonts";
import KeyboardSafeView from "../components/KeyboardSafeView";
import ServiceArt, { artFor } from "../components/flow/ServiceArt";
import { f, P, FlowHeader, H1, H2, Lead, Strong, Opt, Pill, Cell, Tag, Note, Go, PriceBar, Rows, Sheet } from "../components/flow/ui";
import { U, useLayout } from "../theme/ui";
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
// 2.5 → "2h30"
const hShort = (h) => `${Math.floor(h)}h${h % 1 ? "30" : ""}`;

// ─── One question per screen ("often" is left out when there's only one choice) ──
const ALL_PAGES = ["where", "clean", "often", "home", "long", "extras", "pets", "date", "time", "access", "check"];
const HOW_OFTEN = { Once: "Just once", Weekly: "Once a week", Fortnightly: "Every 2 weeks", Monthly: "Once a month", Quarterly: "Every 3 months" };
const roomRank = (n) => (/^bed/i.test(n) ? 0 : /^bath/i.test(n) ? 1 : /kitchen/i.test(n) ? 2 : /living|reception/i.test(n) ? 3 : 4);
// "12 High St, Salford, M5 4WT" → address + postcode (prices, maps and cleaners need them apart).
const splitAddress = (line = "") => {
  const m = [...line.matchAll(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/gi)].pop();
  if (!m) return { address: line.trim(), postcode: "" };
  const rest = line.slice(0, m.index) + line.slice(m.index + m[0].length);
  return { address: rest.replace(/\s*,(\s*,)+/g, ",").replace(/^[\s,]+|[\s,]+$/g, ""), postcode: `${m[1]} ${m[2]}`.toUpperCase() };
};
const joinAddress = ({ address = "", postcode = "" }) => {
  const a = String(address || "").trim(), p = String(postcode || "").trim();
  return !p || splitAddress(a).postcode ? a : [a, p].filter(Boolean).join(", ");
};
// Short points under a chosen service: the ones written in admin → Services, else our usual ones.
const pointsFor = (s) => {
  if (s.oneOff || /one.?off/i.test(s.id)) return ["A single clean whenever you need it", "No contract, no set-up fee"];
  if (s.bullets?.length) return s.bullets;
  if (/standard|regular/i.test(s.id)) return ["Weekly, every 2 weeks or monthly", "DBS-checked, fully insured cleaners", "Pause or cancel free with 24 hours' notice", "Keep the same cleaner when you book 10 hours or more"];
  if (/deep/i.test(s.id)) return ["Top to bottom, in the places a normal clean misses", "DBS-checked, fully insured cleaners"];
  return ["DBS-checked, fully insured cleaners", "At a time that suits you"];
};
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

  const [page,           setPage]           = useState("where");
  const [error,          setError]          = useState("");
  const [showBill,       setShowBill]       = useState(false);
  const [showSpec,       setShowSpec]       = useState(false);
  const [maxHours,       setMaxHours]       = useState(7);
  const focused = useIsFocused();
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
    line:                "", // the address as typed; split into address + postcode below
    address:             "",
    postcode:            "",
    frequency:           "",
    duration:            2,
    rooms:               {},
    kitchens:            1,
    receptionRooms:      1,
    hasPet:              null,
    parking:             "",
    keyAccess:           "",
    suppliesProvidedBy:  "Customer",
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
  // "Standard One-off Cleaning" (like the website): Standard Regular Cleaning booked once, at the one-off price.
  // It isn't a separate service in admin, so it is a choice of its own here.
  const [oneOff, setOneOff] = useState(route?.params?.oneOff === true);
  const preset = useRef(""); // applied once, so a fresh price list doesn't undo the customer's choices
  useEffect(() => {
    const want = route?.params?.service;
    const svc = want && liveServices.find((x) => x.id === want);
    const key = [want, route?.params?.frequency, route?.params?.oneOff].join("|");
    if (!svc || preset.current === key) return;
    preset.current = key;
    chooseService({ ...svc, oneOff: route?.params?.oneOff === true || (svc === standardSvc && !hasRealOneOff && route?.params?.frequency === "Once") }, route?.params?.frequency);
  }, [route?.params?.service, route?.params?.frequency, route?.params?.oneOff, liveServices]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from signing in: everything they chose is put back, on the screen they left.
  useEffect(() => {
    if (!route?.params?.resumeBooking) return;
    AsyncStorage.getItem("@cleaniq_pending_booking").then((raw) => {
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved.form) return;
      const was = saved.form;
      preset.current = [route?.params?.service, route?.params?.frequency, route?.params?.oneOff].join("|");
      setHoursTouched(true);
      setOneOff(!!saved.oneOff);
      setForm((x) => ({ ...x, ...was, line: was.line || joinAddress(was), date: was.date ? new Date(was.date) : null }));
      if (saved.calYear) setCalYear(saved.calYear);
      if (saved.calMonth != null) setCalMonth(saved.calMonth);
      setPage(saved.page || "check");
    }).catch(() => {});
  }, [route?.params?.resumeBooking]); // eslint-disable-line react-hooks/exhaustive-deps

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
            .map((s) => ({ id: s.name, label: s.name, sub: s.description || "", rate: s.rate || 0, bullets: (Array.isArray(s.bullets) ? s.bullets : []).filter(Boolean), spec: (Array.isArray(s.spec) ? s.spec : []).filter((r) => r && (r.title || r.text)), setupFee: s.setupFee ?? null, setupFeePer: s.setupFeePer, ...svcAssets(s.name) }))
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
        const names = [...new Set([...rooms.map((s) => s.name), "Living Room"])].sort((a, b) => roomRank(a) - roomRank(b));
        setLiveRooms(names);
        // Start from a typical home; they change it on "Tell us about your home".
        setForm((x) => (Object.keys(x.rooms).length ? x : { ...x, rooms: Object.fromEntries(names.filter((n) => roomRank(n) < 4).map((n) => [n, roomRank(n) === 0 ? 2 : 1])) }));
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
        const line = joinAddress({ address: a, postcode: p });
        setForm((x) => (x.line || !line ? x : { ...x, line, ...splitAddress(line) }));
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

  const set    = (key, val) => { setError(""); setForm((x) => ({ ...x, [key]: val })); };
  const setAddress = (line) => { setError(""); setForm((x) => ({ ...x, line, ...splitAddress(line) })); };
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
  const top    = () => scrollRef.current?.scrollTo({ y: 0, animated: false });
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
  // The lowest hourly price of a service: one-off or any priced repeat (e.g. weekly).
  const lowestRate = (name, fallback) => {
    const all = [rates[name] ?? fallback, ...Object.values(regularRates[name] || {})].map(Number).filter((n) => n > 0);
    return all.length ? Math.min(...all) : Number(fallback) || 0;
  };
  // Cheapest first (e.g. Weekly £18.50 before One-off £20.50); equal prices keep their usual order.
  const frequencyRate = (f) => Number(regularRates[form.serviceType]?.[f]) || Number(rates[form.serviceType]) || 0;
  const offeredFor = (name) => ["Once", ...REGULAR_FREQUENCIES.filter((x) => regularRates[name]?.[x] > 0 || defaultFrequencies(name).includes(x))];
  const offeredFrequencies = offeredFor(form.serviceType).sort((a, b) => frequencyRate(a) - frequencyRate(b));
  const isRegular = form.frequency !== "Once" && offeredFrequencies.includes(form.frequency);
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
    ? liveServices.flatMap((x) => (x === standardSvc ? [x, { ...x, key: "__one-off", label: "Standard One-off Cleaning", sub: "A single clean, no contract", oneOff: true }] : [x]))
    : liveServices;
  const displayExtras   = liveExtras;
  const BASE_ROOMS      = ["Bedrooms", "Bathrooms", "Kitchens", "Living Room"];
  const displayRooms    = liveRooms.length > 0
    ? liveRooms
    : BASE_ROOMS;
  const selSvc = liveServices.find((s) => s.id === form.serviceType);
  const baseRate = regularRate || rates[form.serviceType] || selSvc?.rate || 0;
  // Standard Regular Cleaning booked as a single clean is called "Standard One-off Cleaning", like the website.
  const svcName = oneOff && form.serviceType === standardSvc?.id ? "Standard One-off Cleaning" : form.serviceType;

  // "How often?" choices: Standard is the repeat clean (booked once it is Standard One-off Cleaning).
  const repeatsOnly = (svc, once) => svc === standardSvc?.id && !hasRealOneOff && !once;
  const freqOptions = oneOff ? ["Once"] : repeatsOnly(form.serviceType, oneOff) ? offeredFrequencies.filter((x) => x !== "Once") : offeredFrequencies;
  const chooseService = (s, often = "") => {
    const once = !!s.oneOff;
    const choices = once ? ["Once"] : offeredFor(s.id).filter((x) => !(repeatsOnly(s.id, once) && x === "Once"));
    setError(""); setShowSpec(false); setOneOff(once);
    setForm((x) => ({
      ...x, serviceType: s.id,
      frequency: choices.length === 1 ? choices[0] : choices.includes(often) ? often : x.serviceType === s.id && once === oneOff && choices.includes(x.frequency) ? x.frequency : "",
    }));
  };
  const PAGES = ALL_PAGES.filter((x) => x !== "often" || freqOptions.length > 1);

  // ── Validation: what is still needed on a screen ("" when it's done) ─────────
  const problem = (p) => {
    if (p === "where") {
      if (form.address.trim().length < 5) return "Please type your full address.";
      if (!form.postcode) return "Please add your postcode at the end, e.g. M1 1AA.";
    }
    if (p === "clean" && !selSvc) return "Please choose your clean.";
    if (p === "often" && !freqOptions.includes(form.frequency)) return "Please choose how often.";
    if (p === "home" && !Object.values(form.rooms).some((n) => n > 0)) return "Please add at least one room.";
    if (p === "extras") {
      const missing = Object.keys(form.extras).find((n) => form.extras[n] > 0 && levelsOf(liveExtras.find((e) => e.name === n)).length && !chosenLevel(n));
      if (missing) return `Please choose how dirty it is for ${missing}.`;
    }
    if (p === "pets" && form.hasPet === null) return "Please tell us if you have pets.";
    if (p === "date" && (!form.date || dateStr(form.date) < dateStr(new Date()))) return "Please pick a date.";
    if (p === "time" && (!form.timeSlot || bookedSlots.includes(form.timeSlot) || (dateStr(form.date) === dateStr(new Date()) && isPastSlot(form.timeSlot)))) return "Please choose a start time.";
    if (p === "access" && !form.keyAccess) return "Please tell us how we get in.";
    if (p === "access" && !form.parking) return "Please tell us where we can park.";
    if (p === "check" && isRegular && !regularConsent) return "Please tick the box to agree to your following cleans.";
    return "";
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

  const goTo = (p) => { setError(""); setPage(p); top(); };
  const nextStep = () => {
    const why = problem(page);
    if (why) { setError(why); return; }
    const i = PAGES.indexOf(page);
    if (i < PAGES.length - 1) { goTo(PAGES[i + 1]); return; }
    const missed = PAGES.find((p) => problem(p)); // e.g. the time has just been taken
    if (missed) { goTo(missed); setError(problem(missed)); return; }
    handleSubmit();
  };
  const prevStep = () => {
    const i = PAGES.indexOf(page);
    if (i < 1) navigation.goBack(); else goTo(PAGES[i - 1]);
  };
  // The phone's own Back goes back one question, not out of the booking.
  const backRef = useRef(null);
  useEffect(() => { backRef.current = prevStep; });
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: page === "where" || submitted });
    if (page === "where" || submitted || !focused) return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { backRef.current?.(); return true; });
    return () => sub.remove();
  }, [page, submitted, focused, navigation]);

  // Sign in without losing the booking.
  const goSignIn = async () => {
    await AsyncStorage.setItem("@cleaniq_pending_booking", JSON.stringify({ form, calYear, calMonth, oneOff, page }));
    navigation.navigate("Login", { fromBooking: true });
  };

  // ── Submit ──────────────────────────────────────────────────────────────────
  const handleSubmit = async () => {
    if (isRegular && !regularConsent) {
      Alert.alert("One more step", "Please tick the box to agree to your following cleans being charged to your card.");
      return;
    }
    const token = await AsyncStorage.getItem("customerToken");
    if (!token) {
      goSignIn();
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
                <Text style={styles.successSvcName}>{svcName}</Text>
                <Text style={styles.successSvcFreq}>{HOW_OFTEN[form.frequency] || ""}</Text>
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
              <Text style={styles.successTotalLabel}>{isRegular ? "First clean" : "Total"}</Text>
              <Text style={styles.successTotalAmt}>£{amountToday.toFixed(2)}</Text>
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

  // ── One question per screen ──────────────────────────────────────────────────
  const guest = !userToken;
  const at = PAGES.indexOf(page);
  const priced = at >= PAGES.indexOf("long"); // hours are chosen: show the full price
  const gbp = (n) => `£${Number(n).toFixed(2)}`;
  const billRows = [
    [`${hShort(form.duration)} x ${gbp(baseRate)}/hr`, gbp(baseRate * form.duration)],
    ...Object.entries(form.extras).filter(([, q]) => q > 0).map(([name, qty]) => [
      `${name}${chosenLevel(name) ? ` (${chosenLevel(name).name.toLowerCase()})` : ""}${qty > 1 ? ` x${qty}` : ""}`,
      gbp((levelPrices[name] ?? extraPrices[name] ?? 0) * qty),
    ]),
    ...(form.suppliesProvidedBy === "Cleaniq" ? [["Cleaning products", gbp(suppliesRate * form.duration)]] : []),
    ...(discount > 0 ? [[`Discount (${couponApplied.discountPercent}%)`, `-${gbp(discount)}`]] : []),
    ...(tax.enabled && taxAmount > 0 ? [[`${tax.label} (${tax.rate}%)`, gbp(taxAmount)]] : []),
    ...(feeToday > 0 ? [[`${setupFee.label}, first clean only${setupFee.per === "clean" ? "" : ` (${gbp(setupFee.amount)}/hr)`}`, gbp(feeToday)]] : []),
  ];
  const cellW = (cols) => (Math.min(L.width, 720) - L.gutter * 2 - 10 * (cols - 1)) / cols;
  const topHours = Math.min(50, Math.max(7, (bestFit || 0) + 1, form.duration, maxHours));
  const longDay = (d) => d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const weekday = form.date ? form.date.toLocaleDateString("en-GB", { weekday: "long" }) : "";
  const thenText = { Weekly: `every ${weekday}`, Fortnightly: `every other ${weekday}`, Monthly: "every month", Quarterly: "every 3 months" }[form.frequency];
  const visibleTimes = TIME_SLOTS.filter((t) => !isPastTime(t));
  const firstMonth = calYear === today.getFullYear() && calMonth === today.getMonth();
  const moveMonth = (by) => { const d = new Date(calYear, calMonth + by, 1); setCalYear(d.getFullYear()); setCalMonth(d.getMonth()); };
  const toggleExtra = (name) => {
    const extras = { ...form.extras }, extraLevels = { ...form.extraLevels };
    if (extras[name]) { delete extras[name]; delete extraLevels[name]; } else extras[name] = 1;
    setError(""); setForm((x) => ({ ...x, extras, extraLevels }));
  };

  return (
    <View style={f.root}>
      {focused && <StatusBar style={isDark() ? "light" : "dark"} />}
      <FlowHeader onBack={prevStep} onSignIn={guest ? goSignIn : null} at={at + 1} of={PAGES.length} />
      <KeyboardSafeView style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={[L.frame, { paddingHorizontal: L.gutter, paddingTop: 22, paddingBottom: 32 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

          {page === "where" && (
            <>
              <H1>Where will your clean take place?</H1>
              <Lead>Type it in this order: <Strong>number</Strong>, street, city, postcode.</Lead>
              <View style={q.field}>
                <Text style={q.fieldLbl}>Your full address</Text>
                <TextInput style={q.input} value={form.line} onChangeText={setAddress} placeholder="12 Example Street, Manchester, M1 1AA" placeholderTextColor={tc("#8B9992")}
                  autoCapitalize="words" autoCorrect={false} textContentType="fullStreetAddress" autoComplete="street-address" returnKeyType="next" onSubmitEditing={nextStep} accessibilityLabel="Your full address" />
              </View>
              <Note>We clean across Manchester and Greater Manchester.</Note>
            </>
          )}

          {page === "clean" && (
            <>
              <H1>Choose your clean</H1>
              {servicesState === "loading" && !displayServices.length && <ActivityIndicator color={tc(P.green)} style={{ marginTop: 40 }} />}
              {servicesState === "error" && !displayServices.length && (
                <View style={{ marginTop: 24, gap: 16, alignItems: "flex-start" }}>
                  <Lead>We couldn't load our services. Check your connection and try again.</Lead>
                  <Go title="Try again" onPress={loadServices} />
                </View>
              )}
              <View style={q.stack}>
                {displayServices.map((s) => {
                  const on = form.serviceType === s.id && !!s.oneOff === oneOff;
                  const full = Number(rates[s.id] ?? s.rate);
                  const low = s.oneOff ? full : lowestRate(s.id, s.rate);
                  const regularOnly = s === standardSvc && !hasRealOneOff;
                  return (
                    <Opt key={s.key || s.id} on={on} onPress={() => chooseService(s)} style={q.svc} label={`${s.label}, ${low < full ? "from " : ""}${gbp(low)} per hour`}>
                      <View style={q.svcRow}>
                        <View style={q.tile}><ServiceArt {...artFor(s)} size={78} /></View>
                        <View style={{ flex: 1 }}>
                          {regularOnly && <View style={{ marginBottom: 5 }}><Tag>Popular</Tag></View>}
                          <Text style={q.svcName}>{s.label}</Text>
                          <Text style={[q.svcPrice, regularOnly && low < full && q.svcPriceOn]}>{low < full ? "from " : ""}{gbp(low)}/hr{regularOnly && low < full ? <>{"  "}<Text style={q.was}>{gbp(full)}</Text></> : null}</Text>
                        </View>
                      </View>
                      {on && (
                        <View style={q.points}>
                          {pointsFor(s).map((t) => (
                            <View key={t} style={q.point}><Check size={18} color={tc(P.green)} strokeWidth={3} /><Text style={q.pointTxt}>{t}</Text></View>
                          ))}
                          {s.spec.length > 0 && (
                            <TouchableOpacity onPress={() => setShowSpec((v) => !v)} style={q.more} accessibilityRole="button">
                              <Text style={q.moreTxt}>{showSpec ? "Hide what's included" : "See what's included"}</Text>
                            </TouchableOpacity>
                          )}
                          {showSpec && s.spec.map((r, i) => (
                            <Text key={i} style={q.specTxt}>{!!r.title && <Strong>{r.title}{r.text ? ": " : ""}</Strong>}{r.text}</Text>
                          ))}
                        </View>
                      )}
                    </Opt>
                  );
                })}
              </View>
            </>
          )}

          {page === "often" && (
            <>
              <H1>How often do you want your clean?</H1>
              <View style={q.stack}>
                {freqOptions.map((x) => (
                  <Pill key={x} on={form.frequency === x} onPress={() => set("frequency", x)} title={HOW_OFTEN[x]} note={`${gbp(frequencyRate(x))}/hr`} tag={x === "Weekly" ? "Popular" : ""} />
                ))}
              </View>
              {isRegular && (
                <Note>
                  Pause or cancel free with 24 hours' notice.
                  {setupFee.enabled && setupFee.amount > 0 ? ` A one-off ${setupFee.label.toLowerCase()} of ${gbp(setupFee.amount)}${setupFee.per === "clean" ? "" : " per hour"} is added to your first clean.` : ""}
                </Note>
              )}
            </>
          )}

          {page === "home" && (
            <>
              <H1>Tell us about your home</H1>
              <Lead>We use this to suggest how long you need.</Lead>
              <View style={q.stack}>
                {displayRooms.map((r) => {
                  const n = form.rooms[r] || 0;
                  const change = (v) => set("rooms", { ...form.rooms, [r]: v });
                  return (
                    <View key={r} style={q.room}>
                      <Text style={q.roomTxt}>{r}</Text>
                      <TouchableOpacity style={q.roomBtn} onPress={() => change(n - 1)} disabled={n <= 0} accessibilityRole="button" accessibilityLabel={`Fewer: ${r}`}><Minus size={20} color={tc(n <= 0 ? "#B3BEB8" : P.green)} strokeWidth={2.8} /></TouchableOpacity>
                      <Text style={q.roomNum} accessibilityLabel={`${r}: ${n}`}>{n}</Text>
                      <TouchableOpacity style={q.roomBtn} onPress={() => change(n + 1)} disabled={n >= 10} accessibilityRole="button" accessibilityLabel={`More: ${r}`}><Plus size={20} color={tc(n >= 10 ? "#B3BEB8" : P.green)} strokeWidth={2.8} /></TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </>
          )}

          {page === "long" && (
            <>
              <H1>How long?</H1>
              <View style={q.grid}>
                {Array.from({ length: (topHours - 2) * 2 + 1 }, (_, i) => 2 + i / 2).map((h) => (
                  <Cell key={h} width={cellW(2)} on={form.duration === h} onPress={() => setHours(h)} title={hShort(h)} tag={h === bestFit ? "Best fit" : ""} />
                ))}
                {topHours < 50 && <Cell width={cellW(2)} role="button" onPress={() => setMaxHours(topHours + 4)} title="More hours" />}
              </View>
              {bestFit > 0 && <Note>Best fit for your home: <Strong>{fmtHours(bestFit)}</Strong>, from the rooms{extraMinutes > 0 ? " and extras" : ""} you chose. You can change it.</Note>}
              {isRegular && form.serviceType === standardSvc?.id && form.duration < 10 && <Note>Want the same cleaner every time? Book 10 hours or more.</Note>}
            </>
          )}

          {page === "extras" && (
            <>
              <H1>Do you need anything else?</H1>
              <Lead>Optional. Tap to add.</Lead>
              <View style={q.stack}>
                {displayExtras.map((ex) => {
                  const on = form.extras[ex.name] > 0;
                  return (
                    <React.Fragment key={ex.name}>
                      <Pill role="checkbox" Icon={ex.Icon} on={on} onPress={() => toggleExtra(ex.name)} title={ex.name}
                        note={ex.levels.length ? `from ${gbp(Math.min(...ex.levels.map((l) => Number(l.price))))}` : gbp(ex.price)} />
                      {on && ex.levels.length > 0 && (
                        <View>
                          <Text style={q.ask}>How dirty is it?</Text>
                          <View style={[q.grid, { marginTop: 8 }]}>
                            {ex.levels.map((l) => (
                              <Cell key={l.name} width={cellW(Math.min(3, ex.levels.length))} on={form.extraLevels?.[ex.name] === l.name} title={l.name} note={gbp(l.price)}
                                onPress={() => set("extraLevels", { ...form.extraLevels, [ex.name]: l.name })} />
                            ))}
                          </View>
                        </View>
                      )}
                    </React.Fragment>
                  );
                })}
                <Pill role="checkbox" Icon={SprayCan} on={form.suppliesProvidedBy === "Cleaniq"} title="Cleaning products" note={`+${gbp(suppliesRate)}/hr`}
                  onPress={() => set("suppliesProvidedBy", form.suppliesProvidedBy === "Cleaniq" ? "Customer" : "Cleaniq")} />
              </View>
              {extraMinutes > 0 && !hoursTouched && <Note>We've added {fmtHours(extraMinutes / 60)} for your extras. Your clean is now <Strong>{fmtHours(form.duration)}</Strong>.</Note>}
              {extraMinutes > 0 && hoursTouched && form.duration < bestFit && <Note onPress={() => goTo("long")}>With your extras, we suggest <Strong>{fmtHours(bestFit)}</Strong>. You chose {fmtHours(form.duration)}. Tap to change it.</Note>}
              <Note>Please have a vacuum cleaner and mop ready at your home. We don't bring these. If you don't add cleaning products, please have your own ready too.</Note>
            </>
          )}

          {page === "pets" && (
            <>
              <H1>Do you have any pets?</H1>
              <View style={q.stack}>
                <Pill Icon={PawPrint} on={form.hasPet === true} onPress={() => set("hasPet", true)} title="Yes, I do" />
                <Pill Icon={Ban} on={form.hasPet === false} onPress={() => set("hasPet", false)} title="No pets" />
              </View>
              <Note>We ask because some cleaners are allergic to pets.</Note>
            </>
          )}

          {page === "date" && (
            <>
              <H1>{isRegular ? "Date of your first clean" : "Pick a date"}</H1>
              <View style={q.calHead}>
                <TouchableOpacity style={[q.calBtn, firstMonth && { opacity: 0.35 }]} disabled={firstMonth} onPress={() => moveMonth(-1)} accessibilityRole="button" accessibilityLabel="Previous month"><ChevronLeft size={21} color="#fff" strokeWidth={3} /></TouchableOpacity>
                <Text style={q.calMonth}>{MONTH_NAMES[calMonth]} {calYear}</Text>
                <TouchableOpacity style={q.calBtn} onPress={() => moveMonth(1)} accessibilityRole="button" accessibilityLabel="Next month"><ChevronRight size={21} color="#fff" strokeWidth={3} /></TouchableOpacity>
              </View>
              <View style={q.week}>{DAY_LABELS.map((d) => <Text key={d} style={q.weekDay}>{d}</Text>)}</View>
              <View style={q.days}>
                {calDays.map((d, i) => {
                  if (!d) return <View key={`e${i}`} style={q.dayBox} />;
                  const on = dateStr(d) === dateStr(form.date), rep = !on && isRepeatDay(d), past = isPast(d);
                  return (
                    <View key={dateStr(d)} style={q.dayBox}>
                      <TouchableOpacity disabled={past} onPress={() => { setError(""); setForm((x) => ({ ...x, date: d, timeSlot: "" })); }} activeOpacity={0.75}
                        style={[q.day, rep && q.dayRep, on && q.dayOn]} accessibilityRole="button" accessibilityLabel={longDay(d)} accessibilityState={{ selected: on, disabled: past }}>
                        <Text style={[q.dayTxt, rep && q.dayTxtRep, past && q.dayTxtPast, on && q.dayTxtOn]}>{d.getDate()}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
              {form.date && (
                <Text style={q.say}>
                  {isRegular ? "First clean" : "Your clean"} on <Strong>{longDay(form.date)}</Strong>
                  {isRegular ? <>, then <Strong>{thenText}</Strong>.{"\n"}You can change a date later.</> : "."}
                </Text>
              )}
            </>
          )}

          {page === "time" && (
            <>
              <H1>What time should we start?</H1>
              {availLoading ? <ActivityIndicator color={tc(P.green)} style={{ marginTop: 40 }} />
                : !visibleTimes.length ? <Lead>There are no times left on this day. Please go back and choose another date.</Lead>
                : (
                  <View style={q.grid}>
                    {visibleTimes.map((t) => {
                      const full = bookedSlots.includes(t);
                      return <Cell key={t} width={cellW(3)} on={form.timeSlot === t} disabled={full} onPress={() => set("timeSlot", t)} title={t} note={full ? "Full" : ""} />;
                    })}
                  </View>
                )}
            </>
          )}

          {page === "access" && (
            <>
              <H1>How do we get in?</H1>
              <View style={q.stack}>{ACCESS_OPTIONS.map((a) => <Pill key={a} on={form.keyAccess === a} onPress={() => set("keyAccess", a)} title={a} />)}</View>
              <H2 style={{ marginTop: 30 }}>Where can we park?</H2>
              <View style={[q.stack, { marginTop: 14 }]}>{PARKING_OPTIONS.map((p) => <Pill key={p} on={form.parking === p} onPress={() => set("parking", p)} title={p} />)}</View>
              <View style={[q.field, { marginTop: 24 }]}>
                <Text style={q.fieldLbl}>Anything else? (optional)</Text>
                <TextInput style={[q.input, { minHeight: 60, textAlignVertical: "top" }]} value={form.specialInstructions} onChangeText={(v) => set("specialInstructions", v)} multiline accessibilityLabel="Anything else, optional" />
              </View>
            </>
          )}

          {page === "check" && (
            <>
              <H1>Check and pay</H1>
              {[
                ["Your clean", "clean", [
                  `${svcName}${isRegular ? `, ${HOW_OFTEN[form.frequency].toLowerCase()}` : ""}`,
                  fmtHours(form.duration),
                  Object.entries(form.rooms).filter(([, n]) => n > 0).map(([r, n]) => `${r}: ${n}`).join(", "),
                  form.hasPet ? "Pets at home" : "No pets",
                ]],
                ["When and where", "where", [form.date ? `${longDay(form.date)}, ${form.timeSlot}` : "", `${form.address}, ${form.postcode}`, `${form.keyAccess}. ${form.parking}.`, form.specialInstructions.trim()]],
              ].map(([title, to, lines]) => (
                <View key={title} style={q.box}>
                  <View style={q.boxHead}>
                    <Text style={q.boxTitle}>{title}</Text>
                    <TouchableOpacity onPress={() => goTo(to)} style={q.edit} accessibilityRole="button" accessibilityLabel={`Edit: ${title}`}><Text style={q.moreTxt}>Edit</Text></TouchableOpacity>
                  </View>
                  {lines.filter(Boolean).map((l) => <Text key={l} style={q.boxTxt}>{l}</Text>)}
                </View>
              ))}

              <View style={q.box}><Rows rows={billRows} total={gbp(amountToday)} totalLabel={isRegular ? "Pay today" : "Total"} /></View>

              <View style={q.box}>
                <Text style={q.boxTitle}>Referral or discount code</Text>
                {couponApplied ? (
                  <View style={[q.codeRow, { alignItems: "center" }]}>
                    <Text style={[q.boxTxt, { flex: 1 }]}>{couponApplied.message || `${couponApplied.code}: ${couponApplied.discountPercent}% off`}</Text>
                    <TouchableOpacity style={q.edit} onPress={() => { setCouponApplied(null); setCouponCode(""); setCouponError(""); }} accessibilityRole="button"><Text style={q.moreTxt}>Remove</Text></TouchableOpacity>
                  </View>
                ) : (
                  <View style={q.codeRow}>
                    <TextInput style={q.code} value={couponCode} onChangeText={(t) => { setCouponCode(t.toUpperCase()); setCouponError(""); }} placeholder="Optional" placeholderTextColor={tc("#8B9992")} autoCapitalize="characters" autoCorrect={false} accessibilityLabel="Referral or discount code" />
                    <Go title="Apply" busy={couponLoading} soft={!couponCode.trim()} onPress={validateCoupon} />
                  </View>
                )}
                {!!couponError && <Text style={q.codeErr}>{couponError}</Text>}
              </View>

              {isRegular && (
                <TouchableOpacity style={q.agree} onPress={() => { setError(""); setRegularConsent((v) => !v); }} activeOpacity={0.85} accessibilityRole="checkbox" accessibilityState={{ checked: regularConsent }}>
                  <View style={[q.tick, regularConsent && q.tickOn]}>{regularConsent && <Check size={17} color="#fff" strokeWidth={3.4} />}</View>
                  <Text style={q.agreeTxt}>
                    I agree that Cleaniq Services can save my card and charge {gbp(visitPrice)} for each following clean 24 hours before the clean, until I pause or cancel. It's free with 24 hours' notice; otherwise a late-notice charge applies.
                  </Text>
                </TouchableOpacity>
              )}
              <Note>{guest ? "You'll sign in or create an account first, then pay. Your booking is kept." : isRegular ? "You pay for your first clean on a secure Stripe page." : "You pay on a secure Stripe page. Your card is held and only charged once your clean is done."}</Note>
            </>
          )}
        </ScrollView>
      </KeyboardSafeView>

      <PriceBar error={error} onPrice={() => setShowBill(true)}
        price={at < 1 || !form.serviceType || !baseRate ? "" : priced ? gbp(amountToday) : `${gbp(form.frequency ? baseRate : lowestRate(form.serviceType, baseRate))}/hr`}
        note={priced ? "See price details" : form.frequency ? "Price per hour" : "From, per hour"}>
        <Go full={at < 1 || !form.serviceType || !baseRate} busy={submitting} soft={!!problem(page)} onPress={nextStep} title={page !== "check" ? "Next" : guest ? "Sign in and pay" : "Pay now"} />
      </PriceBar>

      <Sheet open={showBill} onClose={() => setShowBill(false)} title="Price details">
        {priced ? <Rows rows={billRows} total={gbp(amountToday)} totalLabel={isRegular ? "Pay today" : "Total"} /> : (
          <>
            <Rows rows={[[svcName, `${gbp(form.frequency ? baseRate : lowestRate(form.serviceType, baseRate))}/hr`]]} />
            <Lead>{tax.enabled && tax.rate > 0 ? `Plus ${tax.label}. ` : ""}You'll see the full price once you choose your hours.</Lead>
          </>
        )}
      </Sheet>
    </View>
  );
};

const q = themed(StyleSheet.create({
  stack: { gap: 12, marginTop: 22 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 24 },
  field: { borderWidth: 1.5, borderColor: "#8B9992", borderRadius: 13, paddingVertical: 9, paddingHorizontal: 15, marginTop: 18 },
  fieldLbl: { ...ff(700), fontSize: 13, color: P.sub },
  input: { ...ff(500), fontSize: 16.5, color: P.ink, paddingVertical: 4, paddingHorizontal: 0 },
  svc: { padding: 15 },
  svcRow: { flexDirection: "row", alignItems: "center", gap: 15 },
  tile: { width: 78, height: 78, borderRadius: 14, overflow: "hidden" },
  svcName: { ...ff(700), fontSize: 17.5, lineHeight: 21, color: P.ink },
  svcPrice: { ...ff(600), fontSize: 16, color: P.ink, marginTop: 2 },
  svcPriceOn: { ...ff(800), color: P.green },
  was: { ...ff(600), color: "#7A8781", textDecorationLine: "line-through" },
  points: { gap: 8, marginTop: 14 },
  point: { flexDirection: "row", gap: 9 },
  pointTxt: { ...ff(500), flex: 1, fontSize: 15, lineHeight: 21, color: P.ink },
  more: { minHeight: 40, justifyContent: "center", alignSelf: "flex-start" },
  moreTxt: { ...ff(800), fontSize: 15.5, color: P.green },
  specTxt: { ...ff(500), fontSize: 14.5, lineHeight: 21, color: P.sub },
  room: { flexDirection: "row", alignItems: "center", backgroundColor: P.card, borderRadius: 15, paddingVertical: 9, paddingLeft: 18, paddingRight: 9 },
  roomTxt: { ...ff(700), flex: 1, fontSize: 16, color: P.ink },
  roomBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  roomNum: { ...ff(800), width: 38, textAlign: "center", fontSize: 18, color: P.ink },
  ask: { ...ff(800), fontSize: 16, color: P.ink },
  calHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 22, marginBottom: 10 },
  calBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: P.green, alignItems: "center", justifyContent: "center" },
  calMonth: { ...ff(800), fontSize: 17.5, color: P.ink },
  week: { flexDirection: "row" },
  weekDay: { ...ff(700), width: "14.2857%", textAlign: "center", fontSize: 13, color: P.ink, paddingVertical: 8 },
  days: { flexDirection: "row", flexWrap: "wrap" },
  dayBox: { width: "14.2857%", height: 48, alignItems: "center", justifyContent: "center" },
  day: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  dayRep: { backgroundColor: P.mint },
  dayOn: { backgroundColor: P.green },
  dayTxt: { ...ff(600), fontSize: 16, color: P.ink },
  dayTxtRep: { color: P.green },
  dayTxtPast: { color: "#A5B0AA" },
  dayTxtOn: { ...ff(800), color: "#FFFFFF" },
  say: { ...ff(500), textAlign: "center", fontSize: 16, lineHeight: 23, color: P.sub, marginTop: 16 },
  box: { backgroundColor: P.card, borderRadius: 16, padding: 16, marginTop: 14 },
  boxHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  boxTitle: { ...ff(900), fontSize: 16, color: P.ink },
  boxTxt: { ...ff(500), fontSize: 15.5, lineHeight: 23, color: P.sub },
  edit: { minHeight: 44, justifyContent: "center", paddingLeft: 12 },
  codeRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  code: { ...ff(600), flex: 1, minWidth: 0, height: 54, borderRadius: 13, borderWidth: 1.5, borderColor: "#8B9992", backgroundColor: "#FFFFFF", paddingHorizontal: 14, fontSize: 16, color: P.ink },
  codeErr: { ...ff(700), fontSize: 14, color: "#B42318", marginTop: 8 },
  agree: { flexDirection: "row", gap: 13, marginTop: 14, padding: 16, borderRadius: 16, borderWidth: 1.5, borderColor: P.line },
  agreeTxt: { ...ff(500), flex: 1, fontSize: 14.5, lineHeight: 21, color: P.ink },
  tick: { width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: P.green, alignItems: "center", justifyContent: "center" },
  tickOn: { backgroundColor: P.green },
}));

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
