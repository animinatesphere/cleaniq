import React, { useState, useEffect, useRef } from "react";
import { getCreatorRef } from "../utils/creatorRef";
import LoadingOverlay from "../component/LoadingOverlay";
import { motion, AnimatePresence } from "framer-motion";
import { useRegion } from "../context/RegionContext";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import ServiceArt, { artFor } from "../component/ServiceArt";
import siteLogo from "../assets/logo-dark.png";
import { minQuantity, priceNote } from "../utils/serviceRules";
import {
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Sparkles,
  Home as HomeIcon,
  Briefcase,
  Plus,
  Minus,
  Check,
  CheckCircle2,
  CalendarDays,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  Heart,
  Star,
  Zap,
  AlertCircle,
  ArrowRight,
  Truck,
  Key,
  Lock,
  Car,
  Layout,
  Coffee,
  Waves,
  Refrigerator,
  Wind,
  Flame,
} from "lucide-react";
// Stripe will be loaded lazily to reduce initial JS bundle size
import { Helmet } from "react-helmet-async";
import { Elements } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import StripePayment from "../component/StripePayment";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { buildBookedRanges, overlapsExistingRange } from "../utils/timeOverlap";
import { trackPurchase } from "../utils/analytics";
import { serviceRank } from "../utils/serviceOrder";
import { feeForService, findService } from "../utils/setupFee";
import servicePageList from "../content/servicePages.json";
import { CUSTOMER_IOS, CUSTOMER_PLAY } from "../utils/appStores";

// Services whose website page is switched off in content admin (e.g. Airbnb, Office) aren't offered
// here either, unless a link picked one (?service=...).
const HIDDEN_SERVICE_WORDS = (servicePageList?.pages || [])
  .filter((p) => p.hidden)
  .map((p) => String(p.name || "").toLowerCase().split(" ")[0])
  .filter(Boolean);
const isHiddenService = (name) => HIDDEN_SERVICE_WORDS.some((w) => String(name || "").toLowerCase().includes(w));

const stripePromise = loadStripe(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY);

// Regular cleans: later dates are highlighted too — every N days (7 weekly, 14 fortnightly)
// or every N months on the same date (1 monthly, 3 every 3 months).
const CustomCalendar = ({ selectedDate, onDateSelect, bookedDates = [], repeatEveryDays = 0, repeatEveryMonths = 0 }) => {
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const daysInMonth = (year, month) => new Date(year, month + 1, 0).getDate();
  const startDayOfMonth = (year, month) => new Date(year, month, 1).getDay();
  const handlePrevMonth = () =>
    setCurrentMonth(
      new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1),
    );
  const handleNextMonth = () =>
    setCurrentMonth(
      new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1),
    );
  const days = [];
  const totalDays = daysInMonth(
    currentMonth.getFullYear(),
    currentMonth.getMonth(),
  );
  const startDay = startDayOfMonth(
    currentMonth.getFullYear(),
    currentMonth.getMonth(),
  );
  for (let i = 0; i < startDay; i++) days.push(null);
  for (let i = 1; i <= totalDays; i++)
    days.push(new Date(currentMonth.getFullYear(), currentMonth.getMonth(), i));
  const isToday = (date) => {
    if (!date) return false;
    const today = new Date();
    return (
      date.getDate() === today.getDate() &&
      date.getMonth() === today.getMonth() &&
      date.getFullYear() === today.getFullYear()
    );
  };
  const isSelected = (date) => {
    if (!date || !selectedDate) return false;
    const sel = new Date(selectedDate);
    return (
      date.getDate() === sel.getDate() &&
      date.getMonth() === sel.getMonth() &&
      date.getFullYear() === sel.getFullYear()
    );
  };
  const isRepeat = (date) => {
    if (!date || !selectedDate || (!repeatEveryDays && !repeatEveryMonths)) return false;
    const [y, m, d] = String(selectedDate).split("-").map(Number);
    const first = new Date(y, m - 1, d);
    if (date <= first) return false;
    if (repeatEveryMonths) {
      const months = (date.getFullYear() - first.getFullYear()) * 12 + date.getMonth() - first.getMonth();
      return date.getDate() === first.getDate() && months % repeatEveryMonths === 0;
    }
    return Math.round((date - first) / 86400000) % repeatEveryDays === 0;
  };
  const isPast = (date) => {
    if (!date) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return date < today;
  };
  const isBooked = (date) => {
    if (!date) return false;
    const dStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return bookedDates.includes(dStr);
  };

  return (
    <div className="bg-white text-black rounded-3xl border border-slate-200 shadow-sm p-4 md:p-6">
      <div className="flex justify-between items-center mb-6 md:mb-8">
        <h3 className="font-black text-black tracking-tighter text-base md:text-lg">
          {currentMonth.toLocaleString("default", { month: "long" })}{" "}
          <span className="text-[#0F6B4C]">{currentMonth.getFullYear()}</span>
        </h3>
        <div className="flex gap-1 md:gap-2">
          <button
            onClick={handlePrevMonth}
            className="p-1.5 md:p-2 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-[#0F6B4C] transition-all"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            onClick={handleNextMonth}
            className="p-1.5 md:p-2 rounded-lg bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-[#0F6B4C] transition-all"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 mb-2">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div
            key={d}
            className="text-[8px] md:text-[10px] font-black text-slate-400 uppercase text-center py-2"
          >
            {d}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 md:gap-2">
        {days.map((date, i) => {
          const booked = isBooked(date);
          const past = isPast(date);
          const disabled = booked || past;
          const repeat = isRepeat(date);
          return (
            <div key={i} className="aspect-square">
              {date ? (
                <button
                  disabled={disabled}
                  onClick={() =>
                    onDateSelect(
                      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
                    )
                  }
                  className={`w-full h-full rounded-xl text-center flex items-center justify-center relative font-black text-sm transition-all ${isSelected(date) ? "bg-[#0F6B4C] text-white shadow-lg" : repeat ? "bg-[#0F6B4C]/15 text-[#0F6B4C] ring-2 ring-[#0F6B4C]/60" : booked ? "bg-rose-50 text-rose-500 cursor-not-allowed" : past ? "bg-slate-100 text-slate-300 cursor-not-allowed" : "bg-slate-50 text-slate-700 hover:bg-slate-100 hover:text-[#0F6B4C]"}`}
                >
                  <span className="text-xs md:text-sm font-black">
                    {date.getDate()}
                  </span>
                  {booked && (
                    <span className="text-[6px] md:text-[7px] font-black uppercase text-rose-500 absolute top-0.5 md:top-1">
                      Taken
                    </span>
                  )}
                  {isToday(date) && !isSelected(date) && (
                    <div className="w-0.5 h-0.5 md:w-1 md:h-1 rounded-full absolute bottom-1.5 md:bottom-2 bg-[#0F6B4C]" />
                  )}
                </button>
              ) : (
                <div className="w-full h-full" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// 2.5 → "2 hrs 30 mins"
const fmtHours = (h) => {
  const n = Number(h) || 0;
  const whole = Math.floor(n);
  const mins = Math.round((n - whole) * 60);
  return `${whole} hr${whole === 1 ? "" : "s"}${mins ? ` ${mins} mins` : ""}`;
};
// Dirt levels of an extra (admin → Services), only those with a name and a price.
const levelsOf = (service) => (Array.isArray(service?.levels) ? service.levels : []).filter((l) => l && l.name && Number(l.price) > 0);
// A guide only: 1 hour plus 30 mins for each bedroom, bathroom and other room (2 bed + 2 bath = 3 hrs);
// the first kitchen and the first living / reception room are included.
// Deep cleans take about half as long again. Customers can always change it.
const recommendedHours = (property = {}, serviceName = "", extraMinutes = 0) => {
  // Every room adds 30 mins, except the first kitchen and the first living / reception room.
  let rooms = 0;
  let h = 1;
  let freeKitchen = 1;
  let freeLiving = 1;
  for (const [name, qty] of Object.entries(property)) {
    let q = Number(qty) || 0;
    if (q <= 0) continue;
    rooms += q;
    const k = name.toLowerCase();
    if (k.includes("kitchen")) { const f = Math.min(q, freeKitchen); freeKitchen -= f; q -= f; }
    else if (k.includes("living") || k.includes("reception")) { const f = Math.min(q, freeLiving); freeLiving -= f; q -= f; }
    h += 0.5 * q;
  }
  if (!rooms) return 0;
  if (/deep/i.test(serviceName)) h *= 1.5;
  // Extras with a dirt level add their minutes (e.g. a very dirty oven), rounded up to the half hour.
  h += (Number(extraMinutes) || 0) / 60;
  return Math.min(50, Math.max(2, Math.ceil(h * 2 - 1e-9) / 2));
};
// 2 hrs to 15 hrs in half hours (more with the + button, up to 50).
const HOUR_CHOICES = Array.from({ length: 27 }, (_, i) => 2 + i * 0.5);

// One question per screen (same as the customer app): each screen's question is its big heading.
const StepHeading = ({ title, text, small }) => (
  <div className={small ? "mb-4" : "mb-7"}>
    {small
      ? <h2 className="text-[21px] md:text-2xl leading-tight font-black tracking-[-0.3px] text-[#10201A]">{title}</h2>
      : <h1 className="text-[29px] md:text-[36px] leading-[1.12] font-black tracking-[-0.6px] text-[#10201A]">{title}</h1>}
    {text && <p className="mt-2.5 text-base md:text-[17px] leading-relaxed font-medium text-[#5B6A63]">{text}</p>}
  </div>
);

const REGULAR_FREQUENCIES = ["Weekly", "Fortnightly", "Monthly", "Quarterly"];
// Short points under the picked service, the same as the app (customer-app BookingScreen pointsFor).
const pointsFor = (o) => {
  if (o.isOneOffOption) return ["A single clean whenever you need it", "No contract, no set-up fee"];
  if (o.isRegularOption) return ["Weekly, every 2 weeks or monthly", "DBS-checked, fully insured cleaners", "Pause or cancel free with 24 hours' notice", "Keep the same cleaner when you book 10 hours or more"];
  if (/deep/i.test(o.serviceName || "")) return ["Top to bottom, in the places a normal clean misses", "DBS-checked, fully insured cleaners"];
  return ["DBS-checked, fully insured cleaners", "At a time that suits you"];
};
const isOneOffStandardFor = (f) => /standard|regular/i.test(f.serviceType || "") && f.frequency === "Once";
const FREQUENCY_LABEL = { Once: "One-off", Weekly: "Weekly", Fortnightly: "Every 2 weeks", Monthly: "Every month", Quarterly: "Every 3 months" };
const REGULAR_EVERY = { Weekly: "every week", Fortnightly: "every two weeks", Monthly: "every month", Quarterly: "every 3 months" };
// Until admin prices any regular option for a service, these are offered at the one-off price
// (same rule as the server's utils/pricing.js).
const defaultFrequencies = (name = "") => {
  const n = String(name).toLowerCase();
  if (n.includes("regular") || n.includes("standard")) return ["Weekly", "Fortnightly", "Monthly"];
  if (n.includes("deep")) return ["Monthly", "Quarterly"];
  if (n.includes("office")) return ["Weekly", "Monthly"];
  return [];
};


const cleanKey = (str) =>
  (str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();

// Matches the "Cleaning Supply" extra service in the database — its rate is
// added to the total when Cleaniq provides supplies, and skipped when the
// customer provides their own. Admin can change the price anytime from the
// Services list since it's just a normal Extras-category service.
const SUPPLIES_EXTRA_NAME = "Cleaning Supply";
// Cleaning supplies are a fixed £2.50 per hour of the clean (owner's price).
// Old way, kept to put back: the price came from admin → Services → "Cleaning Supply".
const SUPPLIES_PER_HOUR = 2.5;

const Booking = () => {
  const { region } = useRegion();
  const { customer, loading: authLoading } = useCustomerAuth();
  const [searchParams] = useSearchParams();
  const preSelectedService = searchParams.get("service");
  const returnedStep = Math.min(Math.max(parseInt(searchParams.get("step") || "1", 10) || 1, 1), 3);
  const crmMode =
    searchParams.get("crm") === "1" ||
    searchParams.get("crm") === "true" ||
    searchParams.get("crm") === "yes";

  const [step, setStep] = useState(returnedStep);
  const [sub, setSub] = useState(0); // which question of the step is on screen
  const [showSpec, setShowSpec] = useState(false); // "See what's included" on the picked service card
  const navigate = useNavigate();
  // Came from a service page (?service=…): show that service as chosen, with a "Change" button.
  const [pickService, setPickService] = useState(!preSelectedService);
  // Hours follow the rooms-based recommendation until the customer chooses hours themselves.
  const [hoursTouched, setHoursTouched] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submittedBooking, setSubmittedBooking] = useState(null);

  const [bookedDates, setBookedDates] = useState([]);
  const [flexibleRangesByDate, setFlexibleRangesByDate] = useState({});

  // Draft persistence removed — the form always starts fresh on page
  // load/refresh. Any old saved draft from a previous version is wiped.
  const [formData, setFormData] = useState(() => {
    localStorage.removeItem("ciq_booking_draft");
    return {
      address: "",
      addressLine2: "",
      postcode: "",
      serviceType: preSelectedService || "",
      // ?frequency=Weekly (from a service page) starts the booking on that frequency.
      frequency: ["Once", "Weekly", "Fortnightly", "Monthly", "Quarterly"].includes(searchParams.get("frequency")) ? searchParams.get("frequency") : "Once",
      duration: 2,
      property: {},
      extras: {},
      // Dirt level chosen for an extra, e.g. { "Oven Cleaning": "Very dirty" }.
      extraLevels: {},
      parking: "Available on-site",
      keyAccess: "I will be home",
      date: "",
      timeSlot: "",
      preferredTime: "",
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      specialInstructions: "",
      hasPet: null,
      leadSource: "",
      suppliesProvidedBy: "",
    };
  });

  // "Finish your booking": once a valid email is typed, what's filled in is saved on our server
  // (not in the browser). If the customer leaves, one reminder email links back here with
  // ?resume=<token>, which puts their answers back.
  const draftToken = useRef(sessionStorage.getItem("ciq_booking_draft_token") || "");
  const resumeToken = searchParams.get("resume");
  useEffect(() => {
    if (!resumeToken || !/^[a-f0-9]{48}$/.test(resumeToken)) return;
    fetch(`${import.meta.env.VITE_API_URL}/booking-drafts/${resumeToken}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.form) return;
        const today = new Date().toISOString().slice(0, 10);
        const past = d.form.date && d.form.date < today; // the day they picked has gone: choose again
        setFormData((prev) => ({ ...prev, ...d.form, ...(past ? { date: "", timeSlot: "", preferredTime: "" } : {}) }));
        if (d.form.serviceType) setPickService(false);
        setHoursTouched(true);
        setStep(past ? 2 : Math.min(Math.max(d.step || 2, 1), 3)); setSub(0);
      })
      .catch(() => {});
  }, [resumeToken]);
  useEffect(() => {
    if (crmMode || isSubmitted || step < 2 || !/^\S+@\S+\.\S+$/.test(formData.email || "")) return;
    const timer = setTimeout(() => {
      fetch(`${import.meta.env.VITE_API_URL}/booking-drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: draftToken.current || undefined, step, form: formData }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.token) {
            draftToken.current = d.token;
            sessionStorage.setItem("ciq_booking_draft_token", d.token);
          }
        })
        .catch(() => {});
    }, 2000);
    return () => clearTimeout(timer);
  }, [formData, step, crmMode, isSubmitted]);
  const draftBooked = () => {
    const token = draftToken.current;
    draftToken.current = "";
    sessionStorage.removeItem("ciq_booking_draft_token");
    if (token) fetch(`${import.meta.env.VITE_API_URL}/booking-drafts/${token}/done`, { method: "POST" }).catch(() => {});
  };

  useEffect(() => {
    if (!customer) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFormData((prev) => {
      const updates = {};
      if (!prev.firstName && customer.firstName)
        updates.firstName = customer.firstName;
      if (!prev.lastName && customer.lastName)
        updates.lastName = customer.lastName;
      if (!prev.email && customer.email) updates.email = customer.email;
      if (!prev.phone && customer.phone) updates.phone = customer.phone;
      if (Object.keys(updates).length === 0) return prev;
      return { ...prev, ...updates };
    });
  }, [customer]);

  const [totalPrice, setTotalPrice] = useState(0);
  // Regular cleans: one-off set-up fee added to the first payment (admin → Regular Cleans).
  const [baseSetupFee, setSetupFee] = useState({ enabled: false, amount: 0, per: "hour", label: "Sign-up fee" });
  useEffect(() => {
    fetch(`${import.meta.env.VITE_API_URL}/subscriptions/setup-fee`)
      .then((r) => r.json())
      .then((f) => { if (f && typeof f.amount === "number") setSetupFee(f); })
      .catch(() => {});
  }, []);
  // Regular cleans: price of each later visit (before any first-clean coupon) and the
  // customer's agreement to have later visits charged to their saved card.
  const [visitPrice, setVisitPrice] = useState(0);
  // Tax (e.g. VAT) set by admin in Settings → Tax, added on top of the price.
  const [tax, setTax] = useState({ enabled: false, rate: 0, label: "VAT" });
  const [taxAmount, setTaxAmount] = useState(0);
  useEffect(() => {
    fetch(`${import.meta.env.VITE_API_URL}/settings/tax`)
      .then((r) => r.json())
      .then((t) => t && setTax({ enabled: !!t.enabled, rate: Number(t.rate) || 0, label: t.label || "VAT" }))
      .catch(() => {});
  }, []);
  const [regularConsent, setRegularConsent] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [couponApplied, setCouponApplied] = useState(null); // { code, discountPercent }
  const [couponError, setCouponError] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGuest, setIsGuest] = useState(false);
  const [dynamicRates, setDynamicRates] = useState({});
  // Weekly/fortnightly hourly prices set in admin → Services, keyed like dynamicRates.
  const [regularRates, setRegularRates] = useState({});
  const [servicesList, setServicesList] = useState([]);
  const [loadingRates, setLoadingRates] = useState(true);

  const dynamicServiceOptions = React.useMemo(() => {
    const bases = servicesList.filter((s) => s.category === "Base");
    // The owner's order: Standard Regular Cleaning, Deep Clean, Airbnb Clean, Office Clean.
    const keys = ["residential", "move", "airbnb", "commercial", "general", "carpet", "oven", "tenancy", "postconstruction"];

    const optionAssets = {
      residential: {
        tag: "Reliable domestic cleaners",
        bullets: [
          "Dusting of all surfaces.",
          "Vacuuming & Mopping.",
          "Kitchen degreasing.",
          "Bathroom sanitization.",
          "Bed making & tidying.",
          "Trash removal.",
        ],
        icon: <Heart />,
        defaultId: "Residential Cleaning",
        defaultTitle: "Residential Cleaning",
      },
      commercial: {
        tag: "Expert office cleaning",
        bullets: [
          "Workstation sanitization.",
          "Communal area cleaning.",
          "Restroom maintenance.",
          "Window cleaning.",
          "Disinfection services.",
        ],
        icon: <Briefcase />,
        defaultId: "Office Cleaning",
        defaultTitle: "Office Cleaning",
      },
      move: {
        tag: "Deep cleaning",
        bullets: [
          "Inside cabinets & drawers.",
          "Baseboard scrubbing.",
          "Door frame cleaning.",
          "Wall spot cleaning.",
          "Appliance deep clean.",
        ],
        icon: <Zap />,
        defaultId: "Deep Clean",
        defaultTitle: "Deep Clean",
      },
      airbnb: {
        tag: "Short-let specialist",
        bullets: [
          "Linen & towel change.",
          "Guest amenity restock.",
          "Photo-verified check.",
          "Damage reporting.",
          "Inventory monitoring.",
          "5-star turnover prep.",
        ],
        icon: <Star />,
        defaultId: "Airbnb Cleaning",
        defaultTitle: "Airbnb Cleaning",
      },
      tenancy: {
        tag: "Moving out/in clean",
        bullets: [
          "Full property deep clean.",
          "Inside all appliances.",
          "Window & frame cleaning.",
          "Carpet steam cleaning.",
          "Deposit back guarantee.",
          "Move-in ready finish.",
        ],
        icon: <Truck />,
        defaultId: "End of Tenancy",
        defaultTitle: "End of Tenancy Cleaning",
      },
      general: {
        tag: "Regular home cleaning",
        bullets: [
          "Full room clean — kitchen, bathrooms, bedrooms.",
          "Vacuuming & mopping all floors.",
          "Surface dusting & sanitizing.",
          "Trash removal & tidying.",
          "Weekly, fortnightly, or one-off.",
          "Eco-friendly products.",
        ],
        icon: <HomeIcon />,
        defaultId: "General Cleaning",
        defaultTitle: "General Cleaning",
      },
      carpet: {
        tag: "Specialist carpet care",
        bullets: [
          "Hot water extraction (steam cleaning).",
          "Stain & odour treatment.",
          "Drying optimisation.",
          "All carpet types covered.",
          "Flat-rate pricing.",
          "Pet hair removal.",
        ],
        icon: <Wind />,
        defaultId: "Carpet Cleaning",
        defaultTitle: "Carpet Cleaning",
      },
      oven: {
        tag: "Specialist oven cleaning",
        bullets: [
          "Full oven interior deep clean.",
          "Hob, grill & extractor cleaning.",
          "Eco-friendly dip-tank treatment.",
          "Racks, shelves & door glass.",
          "Flat-rate pricing — no hourly charge.",
          "Leaves no chemical residue.",
        ],
        icon: <Flame />,
        defaultId: "Oven Cleaning",
        defaultTitle: "Oven Cleaning",
      },
      postconstruction: {
        tag: "Post-build specialists",
        bullets: [
          "HEPA vacuuming of fine dust.",
          "Paint spot & adhesive removal.",
          "Window & frame cleaning.",
          "Debris clearance.",
          "Ready-to-live handover clean.",
          "Flexible scheduling.",
        ],
        icon: <Zap />,
        defaultId: "Post-Construction Cleaning",
        defaultTitle: "Post-Construction Cleaning",
      },
    };

    const getLayoutKey = (name) => {
      const cleanName = (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (
        cleanName.includes("residential") ||
        cleanName.includes("domestic") ||
        cleanName.includes("home") ||
        cleanName.includes("house")
      )
        return "residential";
      if (
        cleanName.includes("office") ||
        cleanName.includes("commercial") ||
        cleanName.includes("workspace") ||
        cleanName.includes("business")
      )
        return "commercial";
      if (cleanName.includes("carpet") || cleanName.includes("rug"))
        return "carpet";
      if (cleanName.includes("oven") || cleanName.includes("cooker"))
        return "oven";
      if (cleanName.includes("construct") || cleanName.includes("builder") || cleanName.includes("postconstruct"))
        return "postconstruction";
      if (cleanName.includes("general") || cleanName.includes("regular") && !cleanName.includes("residential"))
        return "general";
      if (cleanName.includes("deep") || cleanName.includes("thorough"))
        return "move";
      if (
        cleanName.includes("airbnb") ||
        cleanName.includes("short") ||
        cleanName.includes("holiday")
      )
        return "airbnb";
      if (
        cleanName.includes("tenancy") ||
        cleanName.includes("moveout") ||
        cleanName.includes("movein") ||
        cleanName.includes("moving")
      )
        return "tenancy";
      return "residential";
    };

    const mapped = bases.map((s) => {
      const key = getLayoutKey(s.name);
      const assets = optionAssets[key];
      // Use live bullets from DB if saved, otherwise fallback to hardcoded defaults
      // The "What's included" specification from admin first, then saved bullets, then the defaults.
      const specTitles = Array.isArray(s.spec) ? s.spec.map((r) => r && r.title).filter(Boolean) : [];
      const liveBullets = specTitles.length
        ? specTitles
        : Array.isArray(s.bullets) && s.bullets.length > 0
          ? s.bullets
          : assets.bullets;
      const isOneOffOption = cleanKey(s.name).includes("oneoff");
      return {
        id: s.name,
        serviceName: s.name,
        title: s.name,
        tag: assets.tag,
        bullets: liveBullets,
        icon: assets.icon,
        layoutId: key,
        isOneOffOption,
        isRegularOption: !isOneOffOption && /standard|regular/i.test(s.name),
        spec: Array.isArray(s.spec) ? s.spec.filter((r) => r && (r.title || r.text)) : [],
        low: Math.min(...[s.rate, s.weeklyRate, s.fortnightlyRate, s.monthlyRate, s.quarterlyRate].map(Number).filter((n) => n > 0), Infinity),
      };
    });

    // One-off house cleaning uses the same live base service and rate as standard cleaning,
    // but give it its own choice so customers can see and select the one-off price directly.
    const regularHouse = mapped.find((s) => s.isRegularOption);
    if (regularHouse && !mapped.some((s) => s.isOneOffOption)) {
      mapped.push({
        ...regularHouse,
        id: `${regularHouse.serviceName}__one-off`,
        title: "Standard One-off Cleaning",
        tag: "Single clean · no contract",
        icon: <Star />,
        isOneOffOption: true,
        isRegularOption: false,
      });
    }

    // Only services that exist in admin → Services: a deleted service never comes back here.
    return mapped.sort(
      // Always: Standard Regular Cleaning, Deep Cleaning, Airbnb Cleaning, Office Cleaning.
      (a, b) => serviceRank(a.id || a.title) - serviceRank(b.id || b.title) || a.low - b.low || keys.indexOf(a.layoutId) - keys.indexOf(b.layoutId),
    );
  }, [servicesList]);
  const [notification, setNotification] = useState(null);
  const [guestCheckoutInModal, setGuestCheckoutInModal] = useState(false);
  const showAuthModal =
    step === 3 && !customer && !guestCheckoutInModal && !isSubmitted;

  useEffect(() => {
    if (step === 3) {
      // debug: log booking modal state
      console.log(
        "[Booking] step=",
        step,
        "customer=",
        !!customer,
        "guestCheckoutInModal=",
        guestCheckoutInModal,
        "isSubmitted=",
        isSubmitted,
      );
    }
  }, [step, customer, guestCheckoutInModal, isSubmitted]);

  const showNotification = (message, type = "error") => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  // Fetch Dynamic Rates from VPS
  useEffect(() => {
    const fetchExistingBookings = async () => {
      try {
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/bookings`,
        );
        const data = await response.json();

        // Group booking slots by date - includes both standard slots and flexible times
        const slotsMap = {};
        const bookingsByDate = {};
        data.forEach((b) => {
          if (b.schedule?.date) {
            const d = new Date(b.schedule.date);
            const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

            if (!slotsMap[dateStr]) {
              slotsMap[dateStr] = [];
            }
            if (!bookingsByDate[dateStr]) {
              bookingsByDate[dateStr] = [];
            }
            bookingsByDate[dateStr].push(b);

            // Add standard time slot if present
            if (b.schedule?.timeSlot && b.schedule.timeSlot !== "Flexible") {
              if (!slotsMap[dateStr].includes(b.schedule.timeSlot)) {
                slotsMap[dateStr].push(b.schedule.timeSlot);
              }
            }

            // Add flexible time slot if present
            if (
              b.schedule?.timeSlot === "Flexible" &&
              b.schedule?.preferredTime
            ) {
              if (!slotsMap[dateStr].includes(b.schedule.preferredTime)) {
                slotsMap[dateStr].push(b.schedule.preferredTime);
              }
            }
          }
        });

        // Build the full occupied [start, end) window for each Flexible
        // booking on each date, using its own duration - not just its exact
        // start time - so overlapping start times within an already-booked
        // job's window get blocked too (a cleaner can't be in two places).
        const rangesMap = {};
        Object.keys(bookingsByDate).forEach((dateStr) => {
          rangesMap[dateStr] = buildBookedRanges(bookingsByDate[dateStr]);
        });
        setFlexibleRangesByDate(rangesMap);

        // A date is fully booked ONLY if all three standard slots are taken
        const fullyBookedDates = Object.keys(slotsMap).filter((dateStr) => {
          const slots = slotsMap[dateStr];
          return (
            slots.includes("Morning (8am-12pm)") &&
            slots.includes("Afternoon (12pm-4pm)") &&
            slots.includes("Evening (4pm-8pm)")
          );
        });

        console.log("[AVAILABILITY] Booked Slots Map Loaded:", slotsMap);
        console.log(
          "[AVAILABILITY] Fully Booked Dates (Disabled in Calendar):",
          fullyBookedDates,
        );

        setBookedDates(fullyBookedDates);
      } catch (err) {
        console.error("[AVAILABILITY] Error fetching booked dates:", err);
      }
    };

    const fetchRates = async () => {
      try {
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/services?region=${region.id}&booking=1&shown=1&t=${Date.now()}`,
        );
        const data = await response.json();

        setServicesList(data);
        // A chosen service that no longer exists (an old link or a saved draft) is cleared, so it must be picked again.
        const baseNames = new Set(data.filter((x) => x.category === "Base").map((x) => x.name));
        if (baseNames.size) setFormData((f) => (f.serviceType && !baseNames.has(f.serviceType) ? { ...f, serviceType: "" } : f));
        const ratesObj = {};
        const regularObj = {};
        const regularFor = (service) => ({
          Weekly: Number(service.weeklyRate) || 0,
          Fortnightly: Number(service.fortnightlyRate) || 0,
          Monthly: Number(service.monthlyRate) || 0,
          Quarterly: Number(service.quarterlyRate) || 0,
        });
        // Exact-match lookup first
        data.forEach((service) => {
          ratesObj[cleanKey(service.name)] = service.rate;
          regularObj[cleanKey(service.name)] = regularFor(service);
        });

        // Fuzzy alias: cover renamed services so booking prices don't fall back to £0
        const knownDisplayNames = [
          "Residential Cleaning",
          "Office Cleaning",
          "Deep Clean",
          "Airbnb Cleaning",
          "End of Tenancy",
        ];
        knownDisplayNames.forEach((displayName) => {
          const dk = cleanKey(displayName);
          if (ratesObj[dk] !== undefined) return;
          const match = data.find((s) => {
            const sk = cleanKey(s.name);
            return sk.includes(dk) || dk.includes(sk);
          });
          if (match) {
            ratesObj[dk] = match.rate;
            regularObj[dk] = regularFor(match);
          }
        });

        // setDynamicRates(ratesObj); // old: supplies price from admin
        setDynamicRates({ ...ratesObj, [cleanKey(SUPPLIES_EXTRA_NAME)]: SUPPLIES_PER_HOUR });
        setRegularRates(regularObj);
      } catch (error) {
        console.error("Error fetching rates:", error);
      } finally {
        setLoadingRates(false);
      }
    };

    fetchExistingBookings();
    fetchRates();
  }, [region.id]);

  // Keep the "Cleaning Supply" extra in sync with who's providing supplies —
  // charged when Cleaniq brings everything, skipped when the customer does.
  // Supplies are charged per hour of the clean (admin → Services → "Cleaning Supply", e.g. £2.50/hr).
  useEffect(() => {
    setFormData((prev) => {
      const want = prev.suppliesProvidedBy === "Cleaniq" ? Math.max(1, Number(prev.duration) || 1) : 0;
      const current = prev.extras[SUPPLIES_EXTRA_NAME] || 0;
      if (want === current) return prev;
      const extras = { ...prev.extras };
      if (want) extras[SUPPLIES_EXTRA_NAME] = want;
      else delete extras[SUPPLIES_EXTRA_NAME];
      return { ...prev, extras };
    });
  }, [formData.suppliesProvidedBy, formData.duration]);

  // Pricing Logic - Comprehensive Engine
  useEffect(() => {
    if (!formData.serviceType) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTotalPrice(0);
      setVisitPrice(0);
      return;
    }

    let total = 0;

    // Base Service Rate (Multiplied by Duration for all regions - Price/Hr)
    // Weekly/fortnightly cleans use their own price when admin has set one.
    const rawBaseRate =
      regularRates[cleanKey(formData.serviceType)]?.[formData.frequency] ||
      dynamicRates[cleanKey(formData.serviceType)] ||
      20;
    const baseRate = parseFloat(rawBaseRate) || 20;
    total += baseRate * formData.duration;

    // Room Rates - Removed as per user request (rooms are informational only)
    /*
    const roomMap = { bedrooms: 'Bedroom', bathrooms: 'Bathroom', cloakrooms: 'Cloakroom', kitchens: 'Kitchen', utilityRooms: 'Utility Room', receptionRooms: 'Reception Room', conservatories: 'Conservatory' };
    Object.entries(formData.property).forEach(([key, qty]) => {
      const roomName = roomMap[key];
      total += (dynamicRates[cleanKey(roomName)] || rates[roomName.trim()] || 0) * qty;
    });
    */

    // Extra Rates
    Object.entries(formData.extras).forEach(([name, qty]) => {
      const svc = servicesList.find((x) => x.category === "Extras" && x.name === name);
      const level = levelsOf(svc).find((l) => l.name === formData.extraLevels?.[name]);
      total += (level ? Number(level.price) : dynamicRates[cleanKey(name)] || 0) * qty;
    });

    // if (formData.frequency === "Weekly") total *= 0.9;
    // if (formData.frequency === "Fortnightly") total *= 0.95;

    const discount = couponApplied ? (total * couponApplied.discountPercent) / 100 : 0;
    const net = Math.round((total - discount) * 100) / 100;
    const rate = tax.enabled ? tax.rate : 0;
    const addTax = (n) => Math.round(n * (100 + rate)) / 100;
    setTaxAmount(Math.round(net * rate) / 100);
    setTotalPrice(addTax(net));
    setVisitPrice(addTax(Math.round(total * 100) / 100));
  }, [formData, region, dynamicRates, regularRates, couponApplied, tax, servicesList]);

  // auth modal is derived from step/customer/isSubmitted

  const validateCoupon = async (codeArg) => {
    const code = (typeof codeArg === "string" ? codeArg : couponCode).trim();
    if (!code) return;
    setCouponLoading(true);
    setCouponError("");
    try {
      const res = await fetch(`${import.meta.env.VITE_API_URL}/coupons/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Email: creator-code discounts can be for a customer's first booking only.
        body: JSON.stringify({ code, email: formData.email || customer?.email || "", source: "website" }),
      });
      const data = await res.json();
      if (data.valid) {
        setCouponApplied({ code: code.toUpperCase(), discountPercent: data.discountPercent, message: data.message });
        setCouponError("");
      } else {
        setCouponError(data.message || "Invalid coupon");
        setCouponApplied(null);
      }
    } catch {
      setCouponError("Could not validate coupon. Try again.");
    } finally {
      setCouponLoading(false);
    }
  };

  // Came from a creator's link, or signed up with a referral code: the creator's code is
  // filled in and applied (any discount follows the admin's Commission settings).
  useEffect(() => {
    if (couponApplied || couponCode) return;
    const apply = (code) => { setCouponCode(code); validateCoupon(code); };
    const ref = getCreatorRef();
    if (ref) return apply(ref);
    const token = localStorage.getItem("ciq_customer_token");
    if (!token) return;
    fetch(`${import.meta.env.VITE_API_URL}/creators/my-referral`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => { if (d?.code) apply(d.code); })
      .catch(() => {});
  }, [customer]); // eslint-disable-line react-hooks/exhaustive-deps

  const removeCoupon = () => {
    setCouponApplied(null);
    setCouponCode("");
    setCouponError("");
  };

  const updateRoom = (name, delta) => {
    setFormData((prev) => {
      const current = prev.property[name] || 0;
      const next = Math.max(0, current + delta);
      const property = { ...prev.property, [name]: next };
      const rec = recommendedFor({ ...prev, property });
      return { ...prev, property, ...(!hoursTouched && rec ? { duration: rec } : {}) };
    });
  };

  const updateExtra = (name, delta) => {
    setFormData((prev) => {
      const current = prev.extras[name] || 0;
      let next = Math.max(0, current + delta);
      // Some extras have a minimum (e.g. the per-carpet price needs at least 2 carpets):
      // adding one goes straight to the minimum, and going below it removes the extra.
      const min = minQuantity(name);
      if (min > 1 && next > 0 && next < min) next = delta > 0 ? min : 0;
      const updated = { ...prev, extras: { ...prev.extras, [name]: next } };
      const rec = recommendedFor(updated);
      return { ...updated, ...(!hoursTouched && rec ? { duration: rec } : {}) };
    });
  };

  const nextStep = () => {
    if (step === 1) {
      if (!formData.serviceType) {
        showNotification("Please choose a type of cleaning.");
        return;
      }
      const totalRooms = Object.values(formData.property).reduce((x, y) => x + y, 0);
      if (totalRooms === 0) {
        showNotification("Please add at least one room.");
        return;
      }
      if (!formData.hasPet) {
        showNotification("Please tell us if you have a pet.");
        return;
      }
      if (!formData.suppliesProvidedBy && !crmMode) {
        showNotification("Please choose who provides the cleaning products.");
        return;
      }
      const missingLevel = Object.entries(formData.extras).find(([n, q]) => q > 0 && levelsOf(extraService(n)).length && !chosenLevel(formData, n));
      if (missingLevel) {
        showNotification(`Please choose how dirty it is for ${missingLevel[0]}.`);
        return;
      }
    }
    if (step === 2) {
      if (!formData.date || !formData.timeSlot) {
        showNotification("Please choose a date and time.");
        return;
      }
      if (!formData.address || !formData.postcode) {
        showNotification("Please enter your address and postcode.");
        return;
      }
      if (!formData.parking || !formData.keyAccess) {
        showNotification("Please tell us about parking and how we get in.");
        return;
      }
      if (!formData.firstName || !formData.lastName || !formData.phone) {
        showNotification("Please enter your name and phone number.");
        return;
      }
      if (!/^\S+@\S+\.\S+$/.test(formData.email || "")) {
        showNotification("Please enter a valid email address.");
        return;
      }
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
    setStep((s) => Math.min(s + 1, 3));
  };

  // The lowest hourly price of a service: one-off or any priced repeat (e.g. weekly), shown as "From".
  const lowestRate = (name) => {
    const all = [dynamicRates[cleanKey(name)], ...Object.values(regularRates[cleanKey(name)] || {})].map(Number).filter((n) => n > 0);
    return all.length ? Math.min(...all).toFixed(2) : "";
  };
  // Only the frequencies admin has priced for this service are offered; one-off always is.
  const pricedFrequencies = REGULAR_FREQUENCIES.filter((f) => regularRates[cleanKey(formData.serviceType)]?.[f] > 0);
  // Cheapest first (e.g. Weekly £18.50 before One-off £20.50); equal prices keep their usual order.
  const frequencyRate = (f) => Number(regularRates[cleanKey(formData.serviceType)]?.[f]) || Number(dynamicRates[cleanKey(formData.serviceType)]) || 0;
  const offeredFrequencies = [
    "Once",
    ...REGULAR_FREQUENCIES.filter((f) => pricedFrequencies.includes(f) || defaultFrequencies(formData.serviceType).includes(f)),
  ].sort((a, b) => frequencyRate(a) - frequencyRate(b));
  const isRegular = formData.frequency !== "Once" && offeredFrequencies.includes(formData.frequency);
  // The chosen service's own set-up fee (admin → Services), or the main one.
  const setupFee = feeForService(baseSetupFee, findService(servicesList, formData.serviceType));
  // £ per hour of the first clean (or a flat amount), same as the server.
  const feeToday = isRegular && setupFee.enabled
    ? Math.round((setupFee.per === "clean" ? setupFee.amount : setupFee.amount * (Number(formData.duration) || 1)) * 100) / 100
    : 0;
  // What the customer pays now: the clean, plus the set-up fee for a new regular clean.
  const amountToday = Math.round((Number(totalPrice || 0) + feeToday) * 100) / 100;
  const regularEvery = REGULAR_EVERY[formData.frequency] || "";
  // Switching to a service that isn't offered at the chosen frequency goes back to one-off.
  const frequencyOffered = offeredFrequencies.includes(formData.frequency);
  useEffect(() => {
    if (!frequencyOffered && Object.keys(regularRates).length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFormData((f) => ({ ...f, frequency: "Once" }));
    }
  }, [frequencyOffered, regularRates]);

  const steps = [
    { id: 1, title: "Your clean" },
    { id: 2, title: "When & where" },
    { id: 3, title: "Pay" },
  ];
  // ── One question per screen, like the customer app ──
  const pagesFor = (st) =>
    st === 1
      ? ["service", "home", "hours", "extras"]
      : st === 2 ? ["where", "when", "details"] : ["pay"];
  // Questions that share a screen (fewer screens): the first one on each is its big heading.
  const SCREEN_OF = { service: "service", often: "service", home: "home", pets: "home", hours: "hours", supplies: "extras", extras: "extras", address: "where", access: "where", when: "when", details: "details" };
  const pageList = pagesFor(step);
  const pageAt = Math.min(sub, pageList.length - 1);
  const pageId = pageList[pageAt];
  const at = (id) => pageId === (SCREEN_OF[id] || id);
  const allPages = [1, 2, 3].flatMap((st) => pagesFor(st).map((id) => `${st}-${id}`));
  const progress = Math.round(((allPages.indexOf(`${step}-${pageId}`) + 1) / allPages.length) * 100);
  // What's still missing on this screen (the same checks as before, one screen at a time).
  const pageError = (screen) => {
    for (const id of Object.keys(SCREEN_OF).filter((k) => SCREEN_OF[k] === screen)) {
      const err = questionError(id);
      if (err) return err;
    }
    return "";
  };
  const questionError = (id) => {
    if (id === "service" && !formData.serviceType) return "Please choose a type of cleaning.";
    if (id === "home" && Object.values(formData.property).reduce((x, y) => x + y, 0) === 0) return "Please add at least one room.";
    if (id === "pets" && !formData.hasPet) return "Please tell us if you have a pet.";
    if (id === "supplies" && !formData.suppliesProvidedBy && !crmMode) return "Please choose who provides the cleaning products.";
    if (id === "extras") {
      const missingLevel = Object.entries(formData.extras).find(([n, q]) => q > 0 && levelsOf(extraService(n)).length && !chosenLevel(formData, n));
      if (missingLevel) return `Please choose how dirty it is for ${missingLevel[0]}.`;
    }
    if (id === "address" && (!formData.address || !formData.postcode)) return "Please enter your address and postcode.";
    if (id === "when" && (!formData.date || !formData.timeSlot)) return "Please choose a date and time.";
    if (id === "access" && (!formData.parking || !formData.keyAccess)) return "Please tell us about parking and how we get in.";
    if (id === "details") {
      if (!formData.firstName || !formData.lastName || !formData.phone) return "Please enter your name and phone number.";
      if (!/^\S+@\S+\.\S+$/.test(formData.email || "")) return "Please enter a valid email address.";
    }
    return "";
  };
  const goNext = () => {
    const err = pageError(pageId);
    if (err) { showNotification(err); return; }
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (pageAt < pageList.length - 1) { setSub(pageAt + 1); return; }
    nextStep();
    setSub(0);
  };
  const goBack = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (pageAt > 0) { setSub(pageAt - 1); return; }
    if (step > 1) { setStep(step - 1); setSub(pagesFor(step - 1).length - 1); return; }
    if (window.history.length > 1) navigate(-1); else navigate("/");
  };
  // Standard Regular Cleaning booked once is its own choice, "Standard One-off Cleaning": no "How often?" for it,
  // and Standard's "How often?" shows only the regular options. Deep Cleaning keeps One-off there.
  const isStandardService = /standard|regular/i.test(formData.serviceType || "");
  // Other services (e.g. Deep Cleaning): One-off first, then the regular options.
  const howOftenChoices = isStandardService
    ? offeredFrequencies.filter((f) => f !== "Once")
    : ["Once", ...offeredFrequencies.filter((f) => f !== "Once")].filter((f) => offeredFrequencies.includes(f));
  // Rooms for "About your home" come from admin → Services → Rooms (e.g. Stairs and Landing,
  // Conservatory), in a sensible order. Rooms are for planning only; they're not charged.
  const ROOM_ORDER = ["bedroom", "bathroom", "kitchen", "reception", "living", "toilet", "utility", "conservatory", "stairs"];
  const roomRank = (n) => { const i = ROOM_ORDER.findIndex((k) => n.toLowerCase().includes(k)); return i === -1 ? 99 : i; };
  const roomIcon = (n) => {
    const k = n.toLowerCase();
    if (k.includes("bed")) return <HomeIcon size={18} />;
    if (k.includes("bath") || k.includes("toilet") || k.includes("wc")) return <Waves size={18} />;
    if (k.includes("kitchen")) return <Coffee size={18} />;
    return <Layout size={18} />;
  };
  const adminRooms = servicesList.filter((x) => x.category === "Rooms" && x.name);
  const roomOptions = (adminRooms.length ? adminRooms.map((x) => x.name.trim()) : ["Bedroom", "Bathroom", "Kitchen", "Living Room"])
    .filter((n, i, a) => a.indexOf(n) === i)
    .sort((a, b) => roomRank(a) - roomRank(b) || a.localeCompare(b))
    .map((name) => ({ name, icon: roomIcon(name) }));
  // Extras with dirt levels: the chosen level's price and minutes.
  const extraService = (name) => servicesList.find((x) => x.category === "Extras" && x.name === name);
  const chosenLevel = (fd, name) => levelsOf(extraService(name)).find((l) => l.name === fd.extraLevels?.[name]);
  const extraMinutesFor = (fd) =>
    Object.entries(fd.extras || {}).reduce((sum, [n, q]) => sum + (q > 0 ? (Number(chosenLevel(fd, n)?.minutes) || 0) * q : 0), 0);
  const recommendedFor = (fd) => recommendedHours(fd.property, fd.serviceType, extraMinutesFor(fd));
  // Standard Regular Cleaning booked once is shown to customers as "Standard One-off Cleaning".
  const serviceDisplayName =
    /standard|regular/i.test(formData.serviceType || "") && formData.frequency === "Once"
      ? "Standard One-off Cleaning"
      : formData.serviceType;

  const handlePaymentSuccess = async (paymentIntent) => {
    if (!formData.serviceType) {
      console.error("Submission Blocked: Service type is missing.");
      showNotification(
        "Please select a service type before completing your booking.",
      );
      return;
    }

    const bookingPayload = {
      bookingId: `BK-${Math.floor(1000 + Math.random() * 9000)}`,
      customer: {
        firstName: formData.firstName || "Customer",
        lastName: formData.lastName || "User",
        email: formData.email || "pending@cleaniq.com",
        phone: formData.phone || "000",
      },
      service: formData.serviceType,
      details: {
        address: `${formData.address}${formData.addressLine2 ? ", " + formData.addressLine2 : ""}${formData.postcode ? ", " + formData.postcode : ""}`,
        frequency: formData.frequency,
        duration: formData.duration,
        extras: [
          ...Object.entries(formData.extras)
            .filter((entry) => entry[1] > 0)
            .map(([n, q]) => `${n} (x${q}${formData.extraLevels?.[n] ? `, ${formData.extraLevels[n]}` : ""})`),
          ...Object.entries(formData.property)
            .filter((entry) => entry[1] > 0)
            .map(([n, q]) => `${n} (x${q})`),
          `Parking: ${formData.parking}`,
          `Entry: ${formData.keyAccess}`,
          `Pet on premises: ${formData.hasPet || "Not specified"}`,
          `Instructions: ${formData.specialInstructions || "None"}`,
        ],
      },
      schedule: {
        date: formData.date,
        timeSlot: formData.timeSlot,
        preferredTime: formData.preferredTime,
      },
      leadSource: formData.leadSource || "Organic",
      suppliesProvidedBy: formData.suppliesProvidedBy || "Cleaniq",
      // Regular clean: the first clean has been charged and the card saved; the server
      // checks the payment with Stripe and books the following visits.
      ...(isRegular ? { subscribe: true, subscription: { visitPrice, ...(feeToday ? { setupFee: feeToday } : {}) } } : {}),
      payment: {
        amount: amountToday,
        ...(tax.enabled ? { taxRate: tax.rate, taxAmount, taxLabel: tax.label } : {}),
        currency: "GBP",
        method: "Stripe",
        transactionId: paymentIntent.id,
        // Card was only authorized (capture_method: "manual"), not charged
        // yet — the actual capture happens when the job is marked
        // Completed, via the existing capture-on-complete logic.
        stripePaymentIntentId: paymentIntent.id,
        status: isRegular ? "Completed" : "Authorized",
        authorizedAt: new Date().toISOString(),
      },
      region: region.id,
    };
    setIsSubmitting(true);
    try {
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/customer-bookings`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bookingPayload),
        },
      );
      if (response.ok) {
        const bookingData = await response.json();
        // Mark coupon as used
        if (couponApplied) {
          try {
            await fetch(`${import.meta.env.VITE_API_URL}/coupons/apply`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                code: couponApplied.code,
                customerEmail: formData.email,
                bookingId: bookingData._id || bookingData.bookingId || "",
              }),
            });
          } catch { /* non-blocking */ }
        }
        localStorage.removeItem("ciq_booking_draft");
        draftBooked(); // no "Finish your booking" email
        // Google Analytics 4 purchase (via Tag Manager).
        trackPurchase({
          transactionId: bookingData.bookingId || bookingData._id || paymentIntent.id,
          value: amountToday,
          tax: tax.enabled ? taxAmount : 0,
          currency: "GBP",
          service: formData.serviceType,
          frequency: formData.frequency,
        });
        setSubmittedBooking(bookingData);
        setIsSubmitted(true);
      }
    } catch (error) {
      console.error("Error saving booking:", error);
    } finally {
      setIsSubmitting(false);
    }
  };


  // The server also verifies this token on POST /bookings/dev-test.
  const [devNotifyCleaners, setDevNotifyCleaners] = useState(false);
  const handleDevModeSubmit = async () => {
    if (!formData.serviceType) {
      showNotification("Please select a service type before completing your booking.");
      return;
    }
    const token = localStorage.getItem("adminToken") || "";
    if (!token) {
      showNotification("No admin login was found for this website in this browser. Sign in at /admin, then reload this booking page.");
      return;
    }
    try {
      const payload = token.split(".")[1];
      if (!payload) throw new Error("Invalid token");
      const encoded = payload.replace(/-/g, "+").replace(/_/g, "/");
      const claims = JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length / 4) * 4, "=")));
      if (claims.exp && claims.exp * 1000 <= Date.now()) {
        showNotification("Your admin login has expired. Sign in again at /admin, then reload this booking page.");
        return;
      }
    } catch {
      showNotification("The saved admin login could not be read. Sign in again at /admin, then reload this booking page.");
      return;
    }
    const bookingPayload = {
      customer: {
        firstName: formData.firstName || "Test",
        lastName: formData.lastName || "Customer",
        email: formData.email || "test@cleaniqservices.com",
        phone: formData.phone || "",
      },
      service: formData.serviceType,
      details: {
        address: `${formData.address}${formData.addressLine2 ? ", " + formData.addressLine2 : ""}${formData.postcode ? ", " + formData.postcode : ""}`,
        postcode: formData.postcode || "",
        frequency: formData.frequency,
        duration: formData.duration,
        extras: [
          ...Object.entries(formData.extras).filter((e) => e[1] > 0).map(([n, q]) => `${n} (x${q}${formData.extraLevels?.[n] ? `, ${formData.extraLevels[n]}` : ""})`),
          ...Object.entries(formData.property).filter((e) => e[1] > 0).map(([n, q]) => `${n} (x${q})`),
          `Parking: ${formData.parking}`,
          `Entry: ${formData.keyAccess}`,
          `Pet on premises: ${formData.hasPet || "Not specified"}`,
          `Instructions: ${formData.specialInstructions || "None"}`,
        ],
      },
      schedule: { date: formData.date, timeSlot: formData.timeSlot, preferredTime: formData.preferredTime },
      suppliesProvidedBy: formData.suppliesProvidedBy || "Cleaniq",
      payment: { amount: totalPrice },
      region: region.id,
      notifyCleaners: devNotifyCleaners,
    };
    setIsSubmitting(true);
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL}/bookings/dev-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(bookingPayload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const detail = data.message || `Request failed with status ${response.status}`;
        if (response.status === 401) {
          throw new Error(`The backend rejected the admin login (${detail}). Sign in at /admin on this same website, reload this page and try again.`);
        }
        throw new Error(detail);
      }
      localStorage.removeItem("ciq_booking_draft");
      showNotification(`Test booking ${data.bookingId} created — no payment taken.`, "success");
      setSubmittedBooking(data);
      setIsSubmitted(true);
    } catch (error) {
      showNotification(error.message || "Error submitting test booking.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (authLoading) {
    return <LoadingOverlay message="Loading account..." />;
  }

  if (isSubmitted) {
    const booking = submittedBooking || {};
    const bookingDate = booking.schedule?.date || formData.date;
    const formattedDate = bookingDate
      ? new Date(bookingDate).toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "Europe/London",
        })
      : "";
    const appointmentTime = booking.schedule?.preferredTime || formData.preferredTime || booking.schedule?.timeSlot || formData.timeSlot;
    const bookingReference = booking.bookingId || booking._id;
    const displayedAmount = Number(booking.payment?.amount ?? amountToday);

    return (
      <div className="relative min-h-screen overflow-hidden bg-slate-50 px-4 py-16 sm:px-6 sm:py-24">
        <Helmet>
          <title>Booking Confirmed — Cleaniq Services</title>
        </Helmet>
        <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-br from-[#06291E] via-[#08734F] to-emerald-500" />
        <div className="pointer-events-none absolute -right-20 top-20 h-72 w-72 rounded-full bg-emerald-300/20 blur-3xl" />
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="relative mx-auto max-w-2xl"
        >
          <div className="overflow-hidden rounded-[32px] bg-white shadow-2xl shadow-slate-900/10">
            <div className="px-6 pb-8 pt-10 text-center text-white sm:px-12 sm:pt-12">
              <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/25">
                <CheckCircle2 size={36} strokeWidth={2.2} />
              </div>
              <p className="text-xs font-black uppercase tracking-[0.2em] text-emerald-100">
                Booking complete
              </p>
              <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">
                Thank you, {booking.customer?.firstName || formData.firstName || "there"}!
              </h1>
              <p className="mx-auto mt-3 max-w-md text-sm font-medium leading-relaxed text-white/80 sm:text-base">
                {isRegular
                  ? `Your recurring clean is set up ${regularEvery}. Check your email for your booking and payment details.`
                  : "Your booking is confirmed. We’ve sent the details to your email address."}
              </p>
            </div>

            <div className="px-6 pb-8 sm:px-10">
              {bookingReference && (
                <div className="-mt-1 flex items-center justify-between gap-4 rounded-2xl border border-emerald-100 bg-emerald-50 px-4 py-4 sm:px-5">
                  <span className="text-xs font-black uppercase tracking-wider text-emerald-800">
                    Booking reference
                  </span>
                  <span className="font-mono text-lg font-black tracking-wide text-emerald-950">
                    {bookingReference}
                  </span>
                </div>
              )}

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-4">
                  <CalendarDays size={19} className="mt-0.5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Appointment</p>
                    <p className="mt-1 text-sm font-bold text-slate-800">{formattedDate || "Date to be confirmed"}</p>
                    {appointmentTime && <p className="mt-0.5 text-xs font-semibold text-slate-500">{appointmentTime}</p>}
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-4">
                  <MapPin size={19} className="mt-0.5 shrink-0 text-emerald-600" />
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Service</p>
                    <p className="mt-1 text-sm font-bold text-slate-800">{booking.service || formData.serviceType}</p>
                    <p className="mt-0.5 text-xs font-semibold text-slate-500">
                      {booking.details?.duration || formData.duration} hours · {booking.details?.frequency || formData.frequency}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3 rounded-2xl bg-slate-50 p-4">
                  <Mail size={19} className="mt-0.5 shrink-0 text-emerald-600" />
                  <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Confirmation sent to</p>
                    <p className="mt-1 break-all text-sm font-bold text-slate-800">{booking.customer?.email || formData.email}</p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-50 p-4">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total</p>
                    <p className="mt-1 text-xs font-semibold text-slate-500">
                      {tax.enabled ? `Includes ${tax.label || "tax"}` : "Payment details in your email"}
                    </p>
                  </div>
                  <p className="text-xl font-black text-slate-900">£{displayedAmount.toFixed(2)}</p>
                </div>
              </div>

              <div className="mt-5 rounded-2xl border border-slate-200 px-4 py-4">
                <p className="text-sm font-extrabold text-slate-800">What happens next?</p>
                <p className="mt-1 text-xs font-medium leading-relaxed text-slate-500">
                  {isRegular
                    ? "Your first clean is paid. Future visits will be charged to your saved card 24 hours before each appointment."
                    : "Check your inbox for your booking confirmation and payment details. Your card payment is securely authorised and will be captured after the clean."}
                </p>
              </div>

              {/* Our app */}
              <div className="mt-5 rounded-2xl bg-gradient-to-br from-[#064E3B] to-[#065F46] p-5 text-white">
                <p className="text-sm font-extrabold">Track your cleaner in the Cleaniq app</p>
                <p className="mt-1 text-xs text-white/80">See when your cleaner is on the way, message them, and book again, reschedule or pause in seconds.</p>
                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <a href={CUSTOMER_IOS} target="_blank" rel="noopener noreferrer" className="inline-flex flex-1 items-center justify-center rounded-xl bg-white px-4 py-3 text-xs font-bold text-slate-900 hover:bg-emerald-50">Download on the App Store</a>
                  <a href={CUSTOMER_PLAY} target="_blank" rel="noopener noreferrer" className="inline-flex flex-1 items-center justify-center rounded-xl bg-white px-4 py-3 text-xs font-bold text-slate-900 hover:bg-emerald-50">Get it on Google Play</a>
                </div>
              </div>

              <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                <Link to="/" className="btn-primary inline-flex flex-1 items-center justify-center rounded-2xl px-6 py-4 text-sm">
                  Return Home
                </Link>
                <Link to="/account/dashboard" className="inline-flex flex-1 items-center justify-center rounded-2xl border border-slate-200 px-6 py-4 text-sm font-black text-slate-700 transition hover:border-emerald-300 hover:text-emerald-700">
                  View My Bookings
                </Link>
              </div>
            </div>
          </div>
          <p className="mt-5 text-center text-xs font-medium text-slate-400">
            Thank you for choosing Cleaniq Services.
          </p>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white pb-40 text-[#10201A]" style={{ fontFamily: "Figtree, system-ui, sans-serif" }}>
      <Helmet>
        <title>Book Cleaning — Cleaniq Services</title>
        <meta
          name="description"
          content="Book a cleaner in Manchester in 60 seconds: standard house cleaning (weekly, every 2 weeks or monthly), one-off cleaning or deep cleaning. See the price before you pay."
        />
        <link rel="canonical" href="https://www.cleaniqservices.com/booking" />
        <meta
          property="og:title"
          content={"Book Cleaning — Cleaniq Services"}
        />
      </Helmet>

      {isSubmitting && <LoadingOverlay message="Confirming..." />}

      {/* Top: Back, logo, sign in, and how far through the booking you are */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center px-3 md:px-6">
          <div className="flex flex-1">
            <button type="button" onClick={goBack} className="flex min-h-11 items-center gap-0.5 pr-3 text-base font-bold text-[#10201A] hover:text-[#0F6B4C]">
              <ChevronLeft size={23} strokeWidth={2.6} /> Back
            </button>
          </div>
          <Link to="/" aria-label="Cleaniq Services home"><img src={siteLogo} alt="Cleaniq Services" className="h-10 w-auto" /></Link>
          <div className="flex flex-1 justify-end">
            {customer ? (
              <Link to="/account/dashboard" className="rounded-full border-[1.5px] border-[#10201A] px-4 py-2 text-[15px] font-bold text-[#10201A] hover:bg-[#F2F4F3]">My account</Link>
            ) : (
              <Link to="/account/login?returnTo=/booking" className="rounded-full border-[1.5px] border-[#10201A] px-4 py-2 text-[15px] font-bold text-[#10201A] hover:bg-[#F2F4F3]">Sign in</Link>
            )}
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-5 md:px-6">
          <div className="h-1 overflow-hidden rounded bg-[#F2F4F3]" role="progressbar" aria-label={`Step ${step} of 3: ${steps[step - 1].title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div className="h-1 rounded bg-[#0F6B4C] transition-all duration-300" style={{ width: `${progress}%` }} />
          </div>
        </div>
      </header>

      <div className="mx-auto mt-8 grid max-w-5xl items-start gap-10 px-5 md:mt-12 md:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 max-w-[640px]">
            <AnimatePresence mode="wait">
              <motion.div
                key={`${step}-${pageId}`}
                initial={{ opacity: 0, x: 18 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 }}
                transition={{ duration: 0.18 }}
              >
                <div>
                  {step === 1 && (
                    <div className="space-y-10">

                      {/* Service: already chosen on a service page, so only show the choice if needed */}
                      {at("service") && (<section>
                        {!pickService && formData.serviceType ? (
                          <div className="flex items-center gap-4 rounded-2xl border-2 border-[#0F6B4C] bg-white p-4 md:p-5">
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#0F6B4C] text-white">
                              {(dynamicServiceOptions.find((o) => o.serviceName === formData.serviceType && !o.isOneOffOption) || {}).icon || <Sparkles />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-[11px] font-black uppercase tracking-widest text-[#0F6B4C]">Your service</span>
                              <span className="block font-extrabold text-slate-900 text-lg leading-tight">{serviceDisplayName}</span>
                            </span>
                            <button type="button" onClick={() => setPickService(true)} className="shrink-0 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 hover:border-[#0F6B4C] hover:text-[#0F6B4C]">
                              Change
                            </button>
                          </div>
                        ) : (
                          <>
                            <StepHeading title="What type of cleaning?" />
                            {(() => {
                              const opts = dynamicServiceOptions.filter((o) => !isHiddenService(o.serviceName || o.id) || o.serviceName === formData.serviceType);
                              const isOn = (o) =>
                                formData.serviceType === o.serviceName &&
                                (o.isRegularOption ? formData.frequency !== "Once" : o.isOneOffOption ? formData.frequency === "Once" : true);
                              // Deep Cleaning (and any service that isn't Standard) shows its one-off price,
                              // like the Services page; Standard shows "from" its cheapest regular price.
                              const priceText = (o) => {
                                const oneOff = o.isOneOffOption || !o.isRegularOption;
                                const r = oneOff ? dynamicRates[cleanKey(o.serviceName)] : lowestRate(o.serviceName) || dynamicRates[cleanKey(o.serviceName)];
                                return r ? `${oneOff ? "" : "from "}${region.symbol}${Number(r).toFixed(2)}/hr${oneOff ? " one-off" : ""}` : "";
                              };
                              const choose = (o) => {
                                if (!o) return;
                                const nextFrequency = o.isOneOffOption
                                  ? "Once"
                                  : o.isRegularOption && formData.frequency === "Once"
                                    ? defaultFrequencies(o.serviceName)[0] || "Once"
                                    : formData.frequency;
                                setFormData({ ...formData, serviceType: o.serviceName, frequency: nextFrequency });
                              };
                              if (!opts.length) {
                                return <p className="text-sm text-slate-500">{loadingRates ? "Loading services…" : "Services couldn't be loaded. Please refresh the page."}</p>;
                              }
                              return (
                                <div className="grid gap-3" role="radiogroup" aria-label="Type of cleaning">
                                  {opts.map((o) => {
                                    const on = isOn(o);
                                    const art = artFor(o.isOneOffOption ? { oneOff: true, name: o.serviceName } : o.serviceName);
                                    return (
                                      <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => choose(o)}
                                        className={`relative rounded-2xl border-2 p-4 text-left transition ${on ? "border-[#0F6B4C] bg-white shadow-[0_6px_18px_rgba(15,107,76,0.10)]" : "border-[#F2F4F3] bg-[#F2F4F3] hover:border-[#DFE6E2]"}`}>
                                        {o.isRegularOption && <span className="absolute right-3 top-3 rounded-md bg-[#FFD24A] px-2 py-0.5 text-[12.5px] font-extrabold text-[#3C2C00]">Popular</span>}
                                        <span className="flex items-center gap-4">
                                          <ServiceArt art={art.art} bg={art.bg} size={76} className="shrink-0 rounded-[14px]" />
                                          <span className="min-w-0 flex-1 pr-14">
                                            <span className="block text-[17px] font-extrabold leading-snug text-[#10201A]">{o.title}</span>
                                            {priceText(o) && <span className={`mt-0.5 block text-[14.5px] font-bold ${on ? "text-[#0F6B4C]" : "text-[#5B6A63]"}`}>{priceText(o)}</span>}
                                          </span>
                                        </span>
                                        {/* Picked: short points like the app, and "See what's included" (admin → Services) */}
                                        {on && (
                                          <span className="mt-4 block">
                                            <span className="block space-y-2">
                                              {pointsFor(o).map((t) => (
                                                <span key={t} className="flex gap-3 text-[15.5px] font-medium leading-snug text-[#10201A]"><Check className="mt-0.5 h-5 w-5 shrink-0 text-[#0F6B4C]" strokeWidth={2.5} />{t}</span>
                                              ))}
                                            </span>
                                            {(o.spec || []).length > 0 && (
                                              <span role="button" tabIndex={0} className="mt-4 inline-block text-[15.5px] font-extrabold text-[#0F6B4C] hover:underline"
                                                onClick={(e) => { e.stopPropagation(); setShowSpec((v) => !v); }}
                                                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setShowSpec((v) => !v); } }}>
                                                {showSpec ? "Hide what's included" : "See what's included"}
                                              </span>
                                            )}
                                            {showSpec && (o.spec || []).length > 0 && (
                                              <span className="mt-3 block space-y-2.5 rounded-xl bg-[#F2F4F3] p-4">
                                                {o.spec.map((r, i) => (
                                                  <span key={i} className="block text-[14px] leading-snug text-[#5B6A63]">
                                                    {r.title && <span className="block font-extrabold text-[#10201A]">{r.title}</span>}
                                                    {r.text}
                                                  </span>
                                                ))}
                                              </span>
                                            )}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              );
                            })()}
                          </>
                        )}
                                                {(() => {
                          const chosen = dynamicServiceOptions.find((o) => o.serviceName === formData.serviceType);
                          if (pickService || !chosen?.spec?.length) return null; // the picked card lists it
                          return (
                            <div className="mt-4 rounded-2xl border border-primary/15 bg-primary/[0.04] p-4 md:p-5"><div>
                              <p className="text-xs font-black uppercase tracking-widest text-primary">What's included</p>
                              <h2 className="text-lg md:text-xl font-extrabold text-black mt-1">{chosen.title}</h2>
                              <div className="mt-4 grid gap-3 md:grid-cols-2">
                                {chosen.spec.map((r, i) => (
                                  <div key={i} className="flex gap-3 rounded-2xl bg-white p-4 border border-slate-100">
                                    <CheckCircle2 className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                                    <div>
                                      {r.title && <p className="font-extrabold text-slate-900 text-sm">{r.title}</p>}
                                      {r.text && <p className="text-slate-600 text-sm mt-0.5 leading-relaxed">{r.text}</p>}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div></div>
                          );
                        })()}
                      </section>)}

                      {at("often") && formData.serviceType && !isOneOffStandardFor(formData) && (
                        <section>
                          <StepHeading title="How often?" small text="Regular cleans cost less per hour." />
                          <div className={`grid gap-3 ${howOftenChoices.length >= 4 ? "grid-cols-2 md:grid-cols-4" : howOftenChoices.length === 3 ? "grid-cols-3" : "grid-cols-2"}`} role="radiogroup" aria-label="How often">
                            {howOftenChoices.map((value) => {
                              const on = formData.frequency === value;
                              const key = cleanKey(formData.serviceType);
                              const r = regularRates[key]?.[value] || dynamicRates[key];
                              return (
                                <button
                                  key={value}
                                  type="button"
                                  role="radio"
                                  aria-checked={on}
                                  onClick={() => setFormData({ ...formData, frequency: value })}
                                  className={`relative rounded-2xl border-2 px-3 py-4 text-center transition-all ${on ? "border-[#0F6B4C] bg-white" : "border-[#F2F4F3] bg-[#F2F4F3] hover:border-[#DFE6E2]"}`}
                                >
                                  {value === "Weekly" && (
                                    <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-300 px-2 py-0.5 text-[9px] font-black uppercase text-amber-900">Popular</span>
                                  )}
                                  <span className="block font-extrabold text-slate-900">{FREQUENCY_LABEL[value]}</span>
                                  {r ? <span className={`block mt-1 text-sm font-bold ${on ? "text-[#0F6B4C]" : "text-slate-500"}`}>{region.symbol}{Number(r).toFixed(2)}/hr</span> : null}
                                </button>
                              );
                            })}
                          </div>
                                                    {isRegular && (
                            <div className="mt-3 rounded-2xl bg-[#0F6B4C]/10 border border-[#0F6B4C]/20 p-4 text-xs text-slate-600 font-semibold leading-relaxed">
                              <p className="font-black text-[#0F6B4C] mb-1">{formData.serviceType}, {regularEvery}</p>
                              <ul className="list-disc pl-4 space-y-0.5">
                                <li>
                                  {["Weekly", "Fortnightly"].includes(formData.frequency) ? "Same day and time" : "Same date and time"}{" "}
                                  {regularEvery}
                                </li>
                                <li>Pay for your first clean today{feeToday > 0 ? ` (plus a one-off ${setupFee.label.toLowerCase()} of £${feeToday.toFixed(2)})` : ""}</li>
                                <li>Each following clean is charged 24 hours before the clean</li>
                                <li>Pause or cancel free with 24 hours&apos; notice</li>
                                <li>DBS-checked, fully insured cleaners</li>
                                </ul>
                            </div>
                          )}
                        </section>
                      )}

                      {at("home") && (<section>
                        <StepHeading title="About your home" text="Tell us which rooms need cleaning." />
                                                  <div className="grid gap-3 sm:grid-cols-2">
                            {roomOptions.map((room) => (
                              <div
                                key={room.name}
                                className="flex items-center justify-between p-3 px-5 rounded-2xl bg-[#F2F4F3]"
                              >
                                <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 rounded-xl bg-white flex items-center justify-center text-primary shadow-sm">
                                    {room.icon}
                                  </div>
                                  <span className="font-bold text-sm text-slate-900">
                                    {room.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-4">
                                  <button
                                    onClick={() => updateRoom(room.name, -1)}
                                    className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-primary shadow-sm hover:bg-slate-50"
                                  >
                                    <Minus size={14} />
                                  </button>
                                  <span className="text-base font-black text-primary-dark w-4 text-center">
                                    {formData.property[room.name] || 0}
                                  </span>
                                  <button
                                    onClick={() => updateRoom(room.name, 1)}
                                    className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-primary shadow-sm hover:bg-slate-50"
                                  >
                                    <Plus size={14} />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                                                  </section>)}
                      {at("pets") && (<section>
                          <StepHeading title="Do you have a pet at home?" small text="Your cleaner will know before they arrive." />
                          <div>
                            <div className="grid grid-cols-2 gap-3">
                              {["Yes", "No"].map((opt) => (
                                <button
                                  key={opt}
                                  onClick={() =>
                                    setFormData({ ...formData, hasPet: opt })
                                  }
                                  className={`py-4 rounded-2xl border-2 font-black text-sm transition-all ${
                                    formData.hasPet === opt
                                      ? "border-[#0F6B4C] bg-white text-[#10201A]"
                                      : "border-[#F2F4F3] bg-[#F2F4F3] hover:border-[#DFE6E2] text-[#10201A]"
                                  }`}
                                >
                                  {opt === "Yes"
                                    ? "🐶 Yes, I have a pet"
                                    : "🚫 No pets"}
                                </button>
                              ))}
                            </div>
                          </div>
                      </section>)}

                      {at("hours") && (<section>
                        <StepHeading title="How many hours?" text="Minimum 2 hours. You can choose half hours." />
                        {(() => {
                          const rec = recommendedFor(formData);
                          const dur = Number(formData.duration) || 2;
                          const setDur = (h) => { setHoursTouched(true); setFormData({ ...formData, duration: Math.min(50, Math.max(2, h)) }); };
                          return (
                            <>
                              {rec ? (
                                <div className={`mb-3 flex items-center gap-3 rounded-2xl border p-4 ${dur === rec ? "border-[#0F6B4C]/30 bg-[#0F6B4C]/10" : "border-amber-200 bg-amber-50"}`}>
                                  <Sparkles size={20} className={dur === rec ? "text-[#0F6B4C] shrink-0" : "text-amber-600 shrink-0"} />
                                  <p className="flex-1 text-sm font-semibold text-slate-700">
                                    We recommend <span className="font-black text-slate-900">{fmtHours(rec)}</span> for your home.
                                    {dur < rec && <span className="block text-xs text-amber-700 mt-0.5">With fewer hours your cleaner may not finish everything.</span>}
                                  </p>
                                  {dur !== rec && (
                                    <button type="button" onClick={() => setDur(rec)} className="shrink-0 rounded-full bg-[#0F6B4C] px-4 py-2 text-xs font-bold text-white hover:bg-[#0A4A35]">Use {fmtHours(rec)}</button>
                                  )}
                                </div>
                              ) : (
                                <p className="mb-3 text-sm text-slate-500">Add your rooms above and we&apos;ll recommend how long you need.</p>
                              )}
                              <div className="flex items-center justify-between rounded-2xl bg-[#F2F4F3] p-3">
                                <button type="button" aria-label="30 minutes less" onClick={() => setDur(dur - 0.5)} disabled={dur <= 2} className="flex h-12 w-12 items-center justify-center rounded-xl bg-white border border-slate-200 text-[#0F6B4C] shadow-sm hover:border-[#0F6B4C] disabled:opacity-40">
                                  <Minus size={20} />
                                </button>
                                <p className="text-center text-2xl md:text-3xl font-black text-slate-900 tabular-nums">{fmtHours(dur)}</p>
                                <button type="button" aria-label="30 minutes more" onClick={() => setDur(dur + 0.5)} disabled={dur >= 50} className="flex h-12 w-12 items-center justify-center rounded-xl bg-white border border-slate-200 text-[#0F6B4C] shadow-sm hover:border-[#0F6B4C] disabled:opacity-40">
                                  <Plus size={20} />
                                </button>
                              </div>
                              <div className="mt-3 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                                {HOUR_CHOICES.map((h) => (
                                  <button key={h} type="button" onClick={() => setDur(h)} className={`relative rounded-xl border px-2 py-2.5 text-xs sm:text-sm font-bold transition-all ${dur === h ? "border-[#0F6B4C] bg-[#0F6B4C] text-white" : "border-slate-200 bg-white text-slate-600 hover:border-[#0F6B4C]/50"}`}>
                                    {fmtHours(h)}
                                    {h === rec && <span className="absolute -top-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-amber-300 px-1.5 py-0.5 text-[8px] font-black uppercase text-amber-900">Best fit</span>}
                                  </button>
                                ))}
                              </div>
                            </>
                          );
                        })()}
                        {isRegular && /standard|regular|house/i.test(formData.serviceType || "") && (
                          <p className={`mt-3 rounded-xl px-4 py-3 text-sm font-semibold ${Number(formData.duration) >= 10 ? "bg-[#0F6B4C]/10 text-[#0F6B4C]" : "bg-amber-50 text-amber-800"}`}>
                            {Number(formData.duration) >= 10
                              ? "You'll have the same cleaner every time (10 hours or more)."
                              : "Want the same cleaner every time? Book 10 hours or more. Shorter cleans may have a different cleaner."}
                          </p>
                        )}
                      </section>)}

                      {at("supplies") && (<section>
                        <StepHeading title="Cleaning supplies" text="Please have a vacuum cleaner and mop ready. We don't provide equipment." />
                        <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Cleaning supplies">
                          {[
                            { value: "Customer", title: "I'll use my own", text: "No extra charge" },
                            { value: "Cleaniq", title: "Bring cleaning products", text: `+${region.symbol}${Number(dynamicRates[cleanKey(SUPPLIES_EXTRA_NAME)] || 0).toFixed(2)} per hour` },
                          ].map((o) => {
                            const on = formData.suppliesProvidedBy === o.value;
                            return (
                              <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => setFormData({ ...formData, suppliesProvidedBy: o.value })} className={`flex items-center gap-3 rounded-2xl border-2 p-4 text-left transition-all ${on ? "border-[#0F6B4C] bg-white" : "border-[#F2F4F3] bg-[#F2F4F3] hover:border-[#DFE6E2]"}`}>
                                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-[#0F6B4C] bg-[#0F6B4C] text-white" : "border-slate-300"}`}>{on && <CheckCircle2 size={14} />}</span>
                                <span>
                                  <span className="block font-extrabold text-slate-900">{o.title}</span>
                                  <span className="block text-sm text-slate-500">{o.text}</span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </section>)}

                      {at("extras") && (<section>
                        <StepHeading title="Extras (optional)" small text="Add anything extra you'd like done." />
                          <div>
                                                      <div className="grid gap-3">
                            {(servicesList || [])
                              .filter((s) => {
                                // Room-category services are for internal pricing only
                                if (s.category === "Rooms") return false;
                                const baseServices = [
                                  ...dynamicServiceOptions.map((o) => o.id),
                                  "Bedroom",
                                  "Bathroom",
                                  "Kitchen",
                                  "Living Room",
                                  "Cloakroom",
                                  "Utility Room",
                                  "Reception Room",
                                  "Conservatory",
                                ];
                                const clean = (str) =>
                                  str
                                    .toLowerCase()
                                    .replace(/[^a-z0-9]/g, "")
                                    .trim();
                                // Cleaning Supply is controlled by the "Who
                                // provides supplies?" question below, not a
                                // manual toggle here.
                                if (
                                  clean(s.name) === clean(SUPPLIES_EXTRA_NAME)
                                )
                                  return false;
                                return !baseServices.some(
                                  (base) => clean(base) === clean(s.name),
                                );
                              })
                              .map((extra) => {
                                const iconMap = {
                                  "american fridge freeze": <Refrigerator />,
                                  "carpet(s) cleaning": <Star />,
                                  "double oven cleaning": <Zap />,
                                  "fridge and freezer": <Refrigerator />,
                                  "range oven cleaning": <Zap />,
                                  "single fridge": <Refrigerator />,
                                  "single oven cleaning": <Zap />,
                                  "venetian blinds": <Wind />,
                                };
                                const cleanName = extra.name
                                  .toLowerCase()
                                  .replace(/[^a-z0-9\s]/g, "")
                                  .trim();
                                const levels = levelsOf(extra);
                                const qty = formData.extras[extra.name] || 0;
                                const pickedLevel = levels.find((l) => l.name === formData.extraLevels?.[extra.name]);
                                return (
                                  <div key={extra._id} className={`rounded-2xl border-2 ${qty > 0 ? "border-[#0F6B4C] bg-white" : "border-[#F2F4F3] bg-[#F2F4F3]"}`}>
                                  <div
                                    className="flex items-center justify-between p-3 px-5"
                                  >
                                    <div className="flex items-center gap-3">
                                      <div className="w-8 h-8 rounded-xl bg-white flex items-center justify-center text-[#0F6B4C] shadow-sm">
                                        {iconMap[cleanName] || (
                                          <Star size={18} />
                                        )}
                                      </div>
                                      <div>
                                        <p className="text-sm font-bold text-slate-900">
                                          {extra.name}
                                        </p>
                                        <p className="text-sm font-semibold text-slate-500">
                                          {levels.length
                                            ? pickedLevel
                                              ? `${region.symbol}${Number(pickedLevel.price).toFixed(2)} · ${pickedLevel.name}`
                                              : `From ${region.symbol}${Math.min(...levels.map((l) => Number(l.price))).toFixed(2)}`
                                            : `${region.symbol}${extra.rate}`}
                                        </p>
                                        {priceNote(extra.name) && (
                                          <p className="text-xs font-bold text-[#0F6B4C]">{priceNote(extra.name)}</p>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-4">
                                      <button
                                        onClick={() =>
                                          updateExtra(extra.name, -1)
                                        }
                                        className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-primary shadow-sm hover:bg-slate-50"
                                      >
                                        <Minus size={14} />
                                      </button>
                                      <span className="text-base font-black text-black w-4 text-center">
                                        {formData.extras[extra.name] || 0}
                                      </span>
                                      <button
                                        onClick={() =>
                                          updateExtra(extra.name, 1)
                                        }
                                        className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-primary shadow-sm hover:bg-slate-50"
                                      >
                                        <Plus size={14} />
                                      </button>
                                    </div>
                                  </div>
                                  {qty > 0 && levels.length > 0 && (
                                    <div className="border-t border-[#0F6B4C]/20 px-4 pb-4 pt-3">
                                      <p className="mb-2 text-sm font-bold text-slate-700">How dirty is it? <span className="text-rose-500">*</span></p>
                                      <div className={`grid gap-2 ${levels.length >= 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"}`} role="radiogroup" aria-label={`How dirty: ${extra.name}`}>
                                        {levels.map((l) => {
                                          const on = pickedLevel?.name === l.name;
                                          return (
                                            <button
                                              key={l.name}
                                              type="button"
                                              role="radio"
                                              aria-checked={on}
                                              onClick={() =>
                                                setFormData((prev) => {
                                                  const updated = { ...prev, extraLevels: { ...prev.extraLevels, [extra.name]: l.name } };
                                                  const rec = recommendedFor(updated);
                                                  return { ...updated, ...(!hoursTouched && rec ? { duration: rec } : {}) };
                                                })
                                              }
                                              className={`rounded-xl border-2 px-3 py-2.5 text-left transition-all ${on ? "border-[#0F6B4C] bg-white" : "border-[#DFE6E2] bg-white hover:border-[#0F6B4C]/40"}`}
                                            >
                                              <span className="block text-sm font-extrabold text-slate-900">{l.name}</span>
                                              <span className="block text-xs font-bold text-slate-500">
                                                {region.symbol}{Number(l.price).toFixed(2)}
                                              </span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                  </div>
                                );
                              })}
                          </div>
                          </div>
                      </section>)}
                    </div>
                  )}

                  {step === 2 && (
                    <div className="space-y-10">

                      {at("address") && (<section>
                        <StepHeading title="Where will your clean take place?" text="Your full address and postcode." />
                                                <div className="space-y-4">
                          <div className="relative group">
                            <MapPin
                              className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-[#0F6B4C] transition-colors"
                              size={20}
                            />
                            <input
                              className="w-full p-4 pl-14 rounded-2xl bg-[#F2F4F3] border-2 border-[#F2F4F3] focus:border-[#0F6B4C] focus:bg-white outline-none font-semibold text-base transition-all text-[#10201A]"
                              placeholder="Enter full address"
                              value={formData.address}
                              onChange={(e) => {
                                setFormData({
                                  ...formData,
                                  address: e.target.value,
                                });
                              }}
                            />
                          </div>
                          <div className="grid md:grid-cols-2 gap-4">
                            <input
                              className="w-full p-4 rounded-2xl bg-[#F2F4F3] border-2 border-[#F2F4F3] focus:border-[#0F6B4C] focus:bg-white outline-none font-semibold text-base transition-all text-[#10201A]"
                              placeholder="Address Line 2 (optional)"
                              value={formData.addressLine2}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  addressLine2: e.target.value,
                                })
                              }
                            />
                            <input
                              className="w-full p-4 rounded-2xl bg-[#F2F4F3] border-2 border-[#F2F4F3] focus:border-[#0F6B4C] focus:bg-white outline-none font-semibold text-base transition-all text-[#10201A]"
                              placeholder="Postcode"
                              value={formData.postcode}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  postcode: e.target.value,
                                })
                              }
                            />
                          </div>
                        </div>
                      </section>)}

                      {at("when") && (<section className="space-y-6">
                        <StepHeading title="When should we come?" text="Book at least 3 hours ahead." />
                                                  <CustomCalendar
                            selectedDate={formData.date}
                            onDateSelect={(d) =>
                              setFormData({
                                ...formData,
                                date: d,
                                timeSlot: "",
                                preferredTime: "",
                              })
                            }
                            bookedDates={bookedDates}
                            repeatEveryDays={isRegular ? { Weekly: 7, Fortnightly: 14 }[formData.frequency] || 0 : 0}
                            repeatEveryMonths={isRegular ? { Monthly: 1, Quarterly: 3 }[formData.frequency] || 0 : 0}
                          />
                          {isRegular && formData.date && (() => {
                            const [y, m, d] = formData.date.split("-").map(Number);
                            const first = new Date(y, m - 1, d);
                            const weekday = first.toLocaleDateString("en-GB", { weekday: "long" });
                            return (
                              <p className="text-center text-sm font-semibold text-slate-600 -mt-2">
                                First clean on{" "}
                                <span className="font-black text-black">
                                  {first.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}
                                </span>
                                , then{" "}
                                <span className="font-black text-black">
                                  {{
                                    Weekly: `every ${weekday}`,
                                    Fortnightly: `every other ${weekday}`,
                                    Monthly: `on the ${d}${["th", "st", "nd", "rd"][(d % 100 > 10 && d % 100 < 14) || d % 10 > 3 ? 0 : d % 10]} of every month`,
                                    Quarterly: "every 3 months",
                                  }[formData.frequency]}
                                </span>
                                .
                                <br />
                                <span className="text-xs text-slate-400">You can change a date later from your account.</span>
                              </p>
                            );
                          })()}
                          {formData.date && (
                            <div className="space-y-4">
                              <div className="bg-slate-50 p-6 rounded-2xl border border-slate-200 space-y-4">
                                <div>
                                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
                                    <Clock
                                      size={16}
                                      className="text-[#0F6B4C]"
                                    />
                                    Choose Your Flexible Time
                                  </p>
                                  <p className="text-[9px] text-slate-400 mb-4">
                                    Available: 8:00 AM - 8:00 PM
                                  </p>
                                </div>

                                {/* Quick Select Buttons */}
                                <div className="grid grid-cols-4 gap-2 mb-4">
                                  {(() => {
                                    // Filter quick times if today is selected
                                    const isToday = (() => {
                                      if (!formData.date) return false;
                                      const sel = new Date(formData.date);
                                      const now = new Date();
                                      return (
                                        sel.getDate() === now.getDate() &&
                                        sel.getMonth() === now.getMonth() &&
                                        sel.getFullYear() === now.getFullYear()
                                      );
                                    })();

                                    const now = new Date();
                                    // 3-hour notice, so a cleaner has time to get there.
                                    const cutoffMinutes =
                                      now.getHours() * 60 +
                                      now.getMinutes() +
                                      180;

                                    const allQuickTimes = [
                                      "08:00",
                                      "08:30",
                                      "09:00",
                                      "09:30",
                                      "10:00",
                                      "10:30",
                                      "11:00",
                                      "11:30",
                                      "12:00",
                                      "12:30",
                                      "13:00",
                                      "13:30",
                                      "14:00",
                                      "14:30",
                                      "15:00",
                                      "15:30",
                                      "16:00",
                                      "16:30",
                                      "17:00",
                                      "17:30",
                                      "18:00",
                                      "18:30",
                                      "19:00",
                                      "19:30",
                                      "20:00",
                                    ];

                                    const quickTimes = isToday
                                      ? allQuickTimes.filter((time) => {
                                          const [h, m] = time
                                            .split(":")
                                            .map(Number);
                                          return h * 60 + m > cutoffMinutes;
                                        })
                                      : allQuickTimes;

                                    return quickTimes.map((time) => {
                                      const isBooked = overlapsExistingRange(
                                        time,
                                        formData.duration,
                                        flexibleRangesByDate[formData.date] ||
                                          [],
                                      );
                                      return (
                                        <button
                                          key={time}
                                          disabled={isBooked}
                                          onClick={() => {
                                            setFormData({
                                              ...formData,
                                              preferredTime: time,
                                              timeSlot: "Flexible",
                                            });
                                            console.log(
                                              `[DEV] Quick selected time: ${time}`,
                                            );
                                          }}
                                          className={`py-3 px-2 rounded-xl border-2 text-[10px] font-bold transition-all transform hover:scale-105 ${
                                            formData.preferredTime === time &&
                                            formData.timeSlot === "Flexible"
                                              ? "border-[#0F6B4C] bg-[#0F6B4C] text-white shadow-lg scale-110"
                                              : isBooked
                                                ? "border-rose-200 bg-rose-50 text-rose-500 cursor-not-allowed opacity-50"
                                                : "border-slate-200 bg-white text-slate-600 hover:border-[#0F6B4C]/50"
                                          }`}
                                        >
                                          {time}
                                        </button>
                                      );
                                    });
                                  })()}
                                </div>

                                {/* Custom Time Input */}
                                {/* <div className="border-t border-slate-200 pt-4 space-y-3">
                                  <div className="flex items-center justify-between">
                                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                      ⏰ Custom Time
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const testDate = new Date();
                                        testDate.setDate(
                                          testDate.getDate() + 1,
                                        );
                                        const dateStr = `${testDate.getFullYear()}-${String(testDate.getMonth() + 1).padStart(2, "0")}-${String(testDate.getDate()).padStart(2, "0")}`;
                                        setFormData({
                                          ...formData,
                                          date: dateStr,
                                          timeSlot: "Flexible",
                                          preferredTime: "14:00",
                                          serviceType:
                                            formData.serviceType ||
                                            servicesList[0]?.name ||
                                            "",
                                          duration: 3,
                                          firstName: "Test",
                                          lastName: "User",
                                          email: "test@example.com",
                                          phone: "07700000000",
                                          address: "Test Address",
                                          postcode: "SW1A",
                                        });
                                        console.log(
                                          "[DEV TEST] Form populated with test data - NO PAYMENT REQUIRED",
                                        );
                                      }}
                                      className="text-[8px] font-bold text-blue-600 hover:text-blue-700 uppercase tracking-wider px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 transition"
                                    >
                                      🧪 Dev Test Fill
                                    </button>
                                  </div>
                                  <div className="flex gap-2 items-center">
                                    <input
                                      type="time"
                                      value={
                                        formData.preferredTime &&
                                        formData.timeSlot === "Flexible"
                                          ? formData.preferredTime.includes(":")
                                            ? formData.preferredTime
                                            : "12:30"
                                          : ""
                                      }
                                      onChange={(e) => {
                                        if (e.target.value) {
                                          setFormData({
                                            ...formData,
                                            preferredTime: e.target.value,
                                            timeSlot: "Flexible",
                                          });
                                          console.log(
                                            `[DEV] Custom time entered: ${e.target.value}`,
                                          );
                                        } else {
                                          console.log(
                                            "[DEV MODE] No time entered - using default: 12:30",
                                          );
                                          setFormData({
                                            ...formData,
                                            preferredTime: "12:30",
                                            timeSlot: "Flexible",
                                          });
                                        }
                                      }}
                                      onBlur={() => {
                                        // If empty on blur, set to 12:30
                                        if (!formData.preferredTime) {
                                          console.log(
                                            "[DEV] Blur event - setting default to 12:30",
                                          );
                                          setFormData({
                                            ...formData,
                                            preferredTime: "12:30",
                                            timeSlot: "Flexible",
                                          });
                                        }
                                      }}
                                      className="flex-1 p-4 rounded-xl bg-white border border-slate-200 focus:border-[#0F6B4C] focus:bg-white shadow-sm outline-none font-bold text-sm text-black"
                                      min="08:00"
                                      max="20:00"
                                    />
                                    <span className="text-[9px] font-bold text-slate-400 text-center">
                                      {formData.preferredTime &&
                                      formData.timeSlot === "Flexible"
                                        ? "✓ Selected"
                                        : "Click to set"}
                                    </span>
                                  </div>
                                  <p className="text-[8px] text-slate-400">
                                    💡 If left empty, we'll default to 12:30 PM
                                  </p>
                                </div> */}
                              </div>
                            </div>
                          )}
                          {formData.timeSlot &&
                            formData.timeSlot !== "Flexible" && (
                              <div className="animate-in slide-in-from-bottom-2 space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                                  <Clock size={14} className="text-[#0F6B4C]" />{" "}
                                  Alternative: Specify exact time?
                                </p>
                                <input
                                  type="text"
                                  placeholder="e.g. 9:30 AM (optional)"
                                  className="w-full p-4 rounded-xl bg-white border border-slate-200 focus:border-[#0F6B4C] shadow-sm outline-none font-bold text-sm text-black"
                                  value={formData.preferredTime}
                                  onChange={(e) =>
                                    setFormData({
                                      ...formData,
                                      preferredTime: e.target.value,
                                    })
                                  }
                                />
                              </div>
                            )}
                      </section>)}


                      {at("access") && (<section>
                        <StepHeading title="Getting in" small text="Helps your cleaner arrive on time." />
                        <div className="grid gap-4 md:grid-cols-2">
                          <label className="block">
                            <span className="mb-1.5 block text-sm font-bold text-slate-700">Parking</span>
                            <span className="relative block">
                              <Car size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#0F6B4C]" />
                              <select value={formData.parking} onChange={(e) => setFormData({ ...formData, parking: e.target.value })} className="w-full appearance-none rounded-2xl border-2 border-[#F2F4F3] bg-[#F2F4F3] py-4 pl-11 pr-10 text-sm font-bold text-slate-900 outline-none focus:border-[#0F6B4C]">
                                {["Available on-site", "Public Parking", "Paid Parking", "No Parking"].map((o) => <option key={o} value={o}>{o === "Available on-site" ? "Free parking at the property" : o === "Public Parking" ? "Free street / public parking nearby" : o === "Paid Parking" ? "Paid parking only" : "No parking nearby"}</option>)}
                              </select>
                              <ChevronDown size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
                            </span>
                          </label>
                          <label className="block">
                            <span className="mb-1.5 block text-sm font-bold text-slate-700">How we get in</span>
                            <span className="relative block">
                              <Key size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#0F6B4C]" />
                              <select value={formData.keyAccess} onChange={(e) => setFormData({ ...formData, keyAccess: e.target.value })} className="w-full appearance-none rounded-2xl border-2 border-[#F2F4F3] bg-[#F2F4F3] py-4 pl-11 pr-10 text-sm font-bold text-slate-900 outline-none focus:border-[#0F6B4C]">
                                {["I will be home", "Key under mat", "Concierge/Reception", "Lockbox/Code"].map((o) => <option key={o} value={o}>{o === "I will be home" ? "I'll be home to let them in" : o === "Key under mat" ? "Key left under the mat" : o === "Concierge/Reception" ? "Key with concierge / reception" : "Key safe / lockbox code"}</option>)}
                              </select>
                              <ChevronDown size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400" />
                            </span>
                          </label>
                        </div>
                        <label className="mt-4 block">
                          <span className="mb-1.5 block text-sm font-bold text-slate-700">Anything else we should know? <span className="font-semibold text-slate-400">(optional)</span></span>
                          <textarea
                                className="w-full p-4 rounded-2xl bg-slate-50 border border-slate-200 focus:border-[#0F6B4C] shadow-sm outline-none font-medium text-sm resize-none text-black"
                                rows={3}
                                placeholder="Example: Gate code is 1234, focus on kitchen..."
                                value={formData.specialInstructions}
                                onChange={(e) =>
                                  setFormData({
                                    ...formData,
                                    specialInstructions: e.target.value,
                                  })
                                }
                              />
                        </label>
                      </section>)}

                      {at("details") && (<section>
                        <StepHeading title="Your details" text="We'll send your confirmation here." />
                                                  <div className="grid md:grid-cols-2 gap-4">
                            <input
                              className="p-4 rounded-2xl bg-[#F2F4F3] border-2 border-[#F2F4F3] focus:border-[#0F6B4C] focus:bg-white outline-none font-semibold text-base text-[#10201A] placeholder-[#7A8781]"
                              autoComplete="given-name" placeholder="First name"
                              value={formData.firstName}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  firstName: e.target.value,
                                })
                              }
                            />
                            <input
                              className="p-4 rounded-2xl bg-[#F2F4F3] border-2 border-[#F2F4F3] focus:border-[#0F6B4C] focus:bg-white outline-none font-semibold text-base text-[#10201A] placeholder-[#7A8781]"
                              autoComplete="family-name" placeholder="Last name"
                              value={formData.lastName}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  lastName: e.target.value,
                                })
                              }
                            />
                            <input
                              className="p-4 rounded-2xl bg-[#F2F4F3] border-2 border-[#F2F4F3] focus:border-[#0F6B4C] focus:bg-white outline-none font-semibold text-base text-[#10201A] placeholder-[#7A8781] md:col-span-2"
                              type="email" autoComplete="email" placeholder="Email address"
                              value={formData.email}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  email: e.target.value,
                                })
                              }
                            />
                            <input
                              className="p-4 rounded-2xl bg-[#F2F4F3] border-2 border-[#F2F4F3] focus:border-[#0F6B4C] focus:bg-white outline-none font-semibold text-base text-[#10201A] placeholder-[#7A8781] md:col-span-2"
                              type="tel" autoComplete="tel" placeholder="Phone number"
                              value={formData.phone}
                              onChange={(e) =>
                                setFormData({
                                  ...formData,
                                  phone: e.target.value,
                                })
                              }
                            />
                          </div>
                          <p className="mt-3 text-xs font-medium text-slate-500">If you don't finish booking, we'll email you once with a link to pick up where you left off.</p>
                      </section>)}
                    </div>
                  )}

                  {step === 3 && (
                    <div className="space-y-8 animate-in fade-in">
                      <div>
                        <h1 className="text-2xl md:text-3xl font-extrabold text-slate-900 tracking-tight">Check and pay</h1>
                        <p className="mt-1 text-slate-500">Check your booking, then pay securely by card.</p>
                      </div>

                      <div className="rounded-3xl border border-slate-200 divide-y divide-slate-100">
                        {[
                          { label: "Service", value: `${serviceDisplayName} · ${FREQUENCY_LABEL[formData.frequency] || formData.frequency}`, edit: 1 },
                          { label: "Hours", value: `${fmtHours(formData.duration)}${formData.suppliesProvidedBy === "Cleaniq" ? " · we bring cleaning products" : ""}`, edit: 1 },
                          { label: "Date & time", value: formData.date ? `${new Date(formData.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })}${formData.preferredTime ? ` at ${formData.preferredTime}` : ""}` : "", edit: 2 },
                          { label: "Address", value: [formData.address, formData.addressLine2, formData.postcode].filter(Boolean).join(", "), edit: 2 },
                          { label: "Contact", value: [`${formData.firstName} ${formData.lastName}`.trim(), formData.email, formData.phone].filter(Boolean).join(" · "), edit: 2 },
                        ].map((row) => (
                          <div key={row.label} className="flex items-start gap-4 p-4 md:p-5">
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] font-black uppercase tracking-widest text-slate-400">{row.label}</p>
                              <p className="mt-0.5 font-bold text-slate-900 break-words">{row.value || "—"}</p>
                            </div>
                            <button type="button" onClick={() => { window.scrollTo({ top: 0, behavior: "smooth" }); setStep(row.edit); setSub(0); }} className="shrink-0 text-sm font-bold text-[#0F6B4C] hover:underline">
                              Edit
                            </button>
                          </div>
                        ))}
                      </div>

                                                <>
                          <div className="mb-4 bg-slate-50 border border-slate-200 rounded-[24px] p-5">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Referral or discount code</p>
                            {couponApplied ? (
                              <div className="flex items-center justify-between bg-[#0F6B4C]/10 border border-[#0F6B4C]/30 rounded-2xl px-4 py-3">
                                <div>
                                  <p className="font-black text-[#0F6B4C] text-sm">{couponApplied.message || `${couponApplied.code} — ${couponApplied.discountPercent}% off applied!`}</p>
                                </div>
                                <button onClick={removeCoupon} className="text-xs font-bold text-slate-400 hover:text-rose-500 transition-colors ml-4">Remove</button>
                              </div>
                            ) : (
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  value={couponCode}
                                  onChange={e => { setCouponCode(e.target.value.toUpperCase()); setCouponError(""); }}
                                  onKeyDown={e => e.key === "Enter" && validateCoupon()}
                                  placeholder="e.g. AMAKA24"
                                  className="flex-1 bg-white border border-slate-200 rounded-xl px-4 py-2.5 text-black font-bold text-sm placeholder:text-slate-300 focus:outline-none focus:border-[#0F6B4C]"
                                />
                                <button onClick={validateCoupon} disabled={couponLoading || !couponCode.trim()}
                                  className="px-4 py-2.5 bg-[#0F6B4C] hover:bg-[#0A4A35] disabled:opacity-50 text-white font-black text-sm rounded-xl transition-all whitespace-nowrap">
                                  {couponLoading ? "..." : "Apply"}
                                </button>
                              </div>
                            )}
                            {couponError && <p className="text-rose-500 text-xs font-bold mt-2">{couponError}</p>}
                          </div>

                          <div className="bg-[#0F6B4C]/10 p-6 rounded-[32px] border border-[#0F6B4C]/20">
                            <div className="flex items-center gap-3 text-[10px] font-black text-[#0F6B4C] uppercase tracking-widest mb-4">
                              <ShieldCheck size={18} />
                              Securely processed by Stripe
                            </div>
                            {!customer && !guestCheckoutInModal ? (
                              <div className="p-6 bg-slate-50 rounded-2xl border border-slate-200 text-center">
                                <p className="font-extrabold text-black mb-2">
                                  Account required to pay
                                </p>
                                <p className="text-sm text-slate-500 mb-4">
                                  Please log in or create a free account to
                                  complete payment and secure your booking.
                                </p>
                                <div className="flex flex-col gap-3">
                                  <div className="flex gap-3 justify-center">
                                    <Link
                                      to="/account/login?returnTo=/booking"
                                      className="btn-primary py-3 px-6 font-black"
                                    >
                                      Log in
                                    </Link>
                                    <Link
                                      to="/account/signup?returnTo=/booking"
                                      className="py-3 px-6 bg-white rounded-2xl font-black text-[#0F6B4C] border border-slate-200"
                                    >
                                      Sign up
                                    </Link>
                                  </div>
                                  <button
                                    onClick={() =>
                                      setGuestCheckoutInModal(true)
                                    }
                                    className="mt-2 text-xs font-bold text-slate-400 hover:text-slate-600 underline"
                                  >
                                    Continue as Guest
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="space-y-4">
                                {isRegular && (
                                  <div className="rounded-2xl bg-white border border-[#0F6B4C]/25 p-5 space-y-3">
                                    <p className="text-[10px] font-black text-[#0F6B4C] uppercase tracking-widest">
                                      Your recurring clean · {FREQUENCY_LABEL[formData.frequency]}
                                    </p>
                                    <div className="flex justify-between text-sm font-bold text-slate-700">
                                      <span>First clean</span>
                                      <span className="tabular-nums">£{totalPrice.toFixed(2)}</span>
                                    </div>
                                    {feeToday > 0 && (
                                      <div className="flex justify-between text-sm font-bold text-slate-700">
                                        <span>{setupFee.label} <span className="font-semibold text-slate-400">({setupFee.per === "clean" ? "first clean only" : `£${setupFee.amount.toFixed(2)}/hour × ${formData.duration}h, first clean only`})</span></span>
                                        <span className="tabular-nums">£{feeToday.toFixed(2)}</span>
                                      </div>
                                    )}
                                    {feeToday > 0 && (
                                      <div className="flex justify-between border-t border-slate-100 pt-2 text-sm font-black text-slate-900">
                                        <span>Paid today</span>
                                        <span className="tabular-nums">£{amountToday.toFixed(2)}</span>
                                      </div>
                                    )}
                                    <div className="flex justify-between text-sm font-bold text-slate-700">
                                      <span>Each following clean</span>
                                      <span className="tabular-nums">£{visitPrice.toFixed(2)}</span>
                                    </div>
                                    {tax.enabled && (
                                      <p className="text-[11px] text-slate-500 font-semibold">Prices include {tax.label} at {tax.rate}%.</p>
                                    )}
                                    <p className="text-[11px] text-slate-500 font-semibold leading-relaxed">
                                      Following cleans are charged to this card 24 hours before each clean.
                                      Pause or cancel any time from your account: free with 24 hours&apos; notice, otherwise
                                      the late-notice charges in our{" "}
                                      <Link to="/terms" target="_blank" className="underline">
                                        Terms
                                      </Link>{" "}
                                      apply.
                                    </p>
                                    <label className="flex items-start gap-3 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={regularConsent}
                                        onChange={(e) => setRegularConsent(e.target.checked)}
                                        className="mt-0.5 w-4 h-4 accent-[#0F6B4C] shrink-0"
                                      />
                                      <span className="text-xs font-bold text-slate-700 leading-relaxed">
                                        I agree that Cleaniq Services can save my card and charge £{visitPrice.toFixed(2)} for each
                                        following clean 24 hours before the clean, until I pause or cancel.
                                      </span>
                                    </label>
                                  </div>
                                )}
                                {isRegular && !regularConsent ? (
                                  <p className="text-xs font-bold text-slate-400 text-center py-4">
                                    Tick the box above to continue to payment.
                                  </p>
                                ) : (
                                  <Elements stripe={stripePromise}>
                                    <StripePayment
                                      key={isRegular ? "regular" : "one-off"}
                                      amount={amountToday}
                                      currency="GBP"
                                      customerInfo={formData}
                                      onPaymentSuccess={handlePaymentSuccess}
                                      deferCapture={!isRegular}
                                      saveCard={isRegular}
                                    />
                                  </Elements>
                                )}

                                {/* Test booking is disabled; coupon codes are the supported discount flow.
                                <div className="mt-4 p-4 bg-blue-50 border-2 border-blue-200 rounded-2xl">
                                  <div className="flex items-center justify-between gap-3">
                                    <div>
                                      <p className="text-[11px] font-black text-blue-700 uppercase tracking-wider">🧪 Admin test booking</p>
                                      <p className="text-[11px] text-blue-700 mt-1">Creates a real booking marked TEST, with no payment. Requires an active admin login.</p>
                                    </div>
                                    <button type="button" onClick={handleDevModeSubmit} disabled={isSubmitting}
                                      className="shrink-0 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white font-black text-xs px-4 py-2.5 rounded-xl whitespace-nowrap transition-all">
                                      {isSubmitting ? "Submitting…" : "Book without paying"}
                                    </button>
                                  </div>
                                  <label className="mt-3 flex items-center gap-2 text-[11px] font-bold text-blue-700">
                                    <input type="checkbox" checked={devNotifyCleaners} onChange={(e) => setDevNotifyCleaners(e.target.checked)} />
                                    Also send it to cleaners as a real job offer (to test the worker app)
                                  </label>
                                </div>
                                */}
                               

                              </div>
                            )}
                          </div>
                          </>
                    </div>
                  )}
                </div>

              </motion.div>
            </AnimatePresence>
          </div>

          <div className={`${step === 3 ? "" : "hidden lg:block"} lg:sticky lg:top-24 space-y-6 min-w-0`}>
            <div className="bg-[#F2F4F3] rounded-3xl p-6 md:p-7">
              <p className="text-xs font-black uppercase tracking-widest text-[#0F6B4C]">Your booking</p>
              <h3 className="mt-1 text-xl font-extrabold text-slate-900 leading-tight">{serviceDisplayName || "Choose a service"}</h3>
              {(() => {
                const key = cleanKey(formData.serviceType);
                const rate = Number(regularRates[key]?.[formData.frequency] || dynamicRates[key]) || 0;
                const when = formData.date
                  ? `${new Date(formData.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}${formData.preferredTime ? `, ${formData.preferredTime}` : ""}`
                  : "";
                const rows = [
                  ["How often", formData.serviceType ? FREQUENCY_LABEL[formData.frequency] || formData.frequency : ""],
                  ["Hours", fmtHours(formData.duration)],
                  ["Price", rate ? `${region.symbol}${rate.toFixed(2)}/hr` : ""],
                  ["When", when],
                  ["Where", [formData.address, formData.postcode].filter(Boolean).join(", ")],
                ];
                return (
                  <>
                    <dl className="mt-4 divide-y divide-slate-100 rounded-2xl border border-slate-100 bg-slate-50/60">
                      {rows.map(([k, v]) => (
                        <div key={k} className="flex items-start justify-between gap-4 px-4 py-2.5 text-sm">
                          <dt className="text-slate-500 shrink-0">{k}</dt>
                          <dd className={`text-right font-bold ${v ? "text-slate-900" : "text-slate-400 font-semibold"}`}>{v || (k === "When" || k === "Where" ? "Next step" : "—")}</dd>
                        </div>
                      ))}
                    </dl>
                    <div className="mt-4 space-y-2 text-sm">
                      {formData.serviceType && rate > 0 && (
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-600">{serviceDisplayName} · {fmtHours(formData.duration)}</span>
                          <span className="font-bold text-slate-900 tabular-nums">{region.symbol}{(rate * (Number(formData.duration) || 0)).toFixed(2)}</span>
                        </div>
                      )}
                      {Object.entries(formData.extras).map(([name, qty]) =>
                        qty > 0 ? (
                          <div
                            key={name}
                            className="flex justify-between gap-3"
                          >
                            <span className="text-slate-600">
                              {name === SUPPLIES_EXTRA_NAME ? `Cleaning products · ${fmtHours(qty)}` : `${name}${chosenLevel(formData, name) ? ` (${chosenLevel(formData, name).name})` : ""} × ${qty}`}
                            </span>
                            <span className="font-bold text-slate-900 tabular-nums">
                              {region.symbol}
                              {((chosenLevel(formData, name) ? Number(chosenLevel(formData, name).price) : dynamicRates[cleanKey(name)] || 0) * qty).toFixed(2)}
                            </span>
                          </div>
                        ) : null,
                      )}
                    </div>
                  </>
                );
              })()}
              <div className="mt-5 pt-5 border-t border-slate-200">
                <div className="flex items-end justify-between gap-3">
                  <p className="text-sm font-bold text-slate-500">{isRegular ? "Pay today" : "Total"}</p>
                  <p className="text-3xl font-black text-slate-900 tabular-nums">{region.symbol}{Number(amountToday || 0).toFixed(2)}</p>
                </div>
                  {couponApplied?.discountPercent > 0 && (
                    <p className="text-sm text-[#0F6B4C] font-black">
                      {couponApplied.discountPercent}% discount applied
                    </p>
                  )}
                  {feeToday > 0 && (
                    <p className="text-[11px] font-bold text-slate-500">
                      Includes {setupFee.label.toLowerCase()} {region.symbol}{feeToday.toFixed(2)} (first clean only)
                    </p>
                  )}
                  {tax.enabled && taxAmount > 0 && (
                    <p className="text-[11px] font-bold text-slate-500">
                      Includes {tax.label} ({tax.rate}%) {region.symbol}{taxAmount.toFixed(2)}
                    </p>
                  )}
                {isRegular && visitPrice > 0 && (
                  <p className="mt-1 text-[11px] font-bold text-slate-500">Then {region.symbol}{Number(visitPrice).toFixed(2)} for each following clean</p>
                )}
                {!isRegular && Number(amountToday) > 0 && (
                  <p className="mt-1 text-[11px] font-bold text-slate-500">Held on your card when you book, taken after the clean.</p>
                )}
              </div>
            </div>
            {/* What happens next */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6">
              <p className="text-xs font-black uppercase tracking-widest text-[#0F6B4C]">What happens next</p>
              <ol className="mt-4 space-y-3">
                {[
                  ["You get a confirmation", "By email straight after you book."],
                  ["We match a local cleaner", "Vetted, DBS checked and insured."],
                  ["Your cleaner arrives", "You'll get updates when they're on the way."],
                ].map(([title, text], i) => (
                  <li key={title} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0F6B4C]/10 text-[#0F6B4C] text-xs font-black">{i + 1}</span>
                    <span>
                      <span className="block text-sm font-bold text-slate-900">{title}</span>
                      <span className="block text-xs text-slate-500">{text}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-500">
                Not happy with something? Tell us within 48 hours and we'll re-clean it for free.
              </p>
            </div>

            {/* Our app */}
            <div className="rounded-3xl bg-gradient-to-br from-[#064E3B] to-[#065F46] p-6 text-white overflow-hidden relative">
              <div className="absolute -right-10 -top-10 h-36 w-36 rounded-full bg-white/5" />
              <p className="text-xs font-black uppercase tracking-widest text-emerald-300">Get the Cleaniq app</p>
              <p className="mt-2 text-xl font-extrabold leading-snug">Manage every clean from your phone.</p>
              <ul className="mt-4 space-y-2 text-sm text-white/85">
                {["See when your cleaner is on the way", "Message your cleaner", "Book again, reschedule or pause in seconds"].map((t) => (
                  <li key={t} className="flex items-start gap-2"><CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-300" /> {t}</li>
                ))}
              </ul>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <a href={CUSTOMER_IOS} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-white text-slate-900 px-3 py-2.5 text-xs font-bold hover:bg-emerald-50">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11z" /></svg>
                  App Store
                </a>
                <a href={CUSTOMER_PLAY} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-white text-slate-900 px-3 py-2.5 text-xs font-bold hover:bg-emerald-50">
                  <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path fill="#34A853" d="M3.6 1.8 13.3 12l-9.7 10.2c-.4-.2-.6-.7-.6-1.2V3c0-.5.2-1 .6-1.2z" /><path fill="#FBBC05" d="m16.6 15.3-3.3-3.3 3.3-3.3 3.8 2.2c1.1.6 1.1 1.6 0 2.2z" /><path fill="#EA4335" d="M16.6 15.3 13.3 12l-9.7 10.2c.4.2.9.2 1.4-.1z" /><path fill="#4285F4" d="M16.6 8.7 5 1.9c-.5-.3-1-.3-1.4-.1L13.3 12z" /></svg>
                  Google Play
                </a>
              </div>
              <Link to="/app" className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-emerald-300 hover:text-white">More about the app <ArrowRight size={12} /></Link>
            </div>
          </div>
      </div>

      {/* Bottom bar: the price and Next (like the app) */}
      {step < 3 && (
        <div className="fixed inset-x-0 bottom-0 z-40 rounded-t-[22px] bg-white px-5 pb-4 pt-4 shadow-[0_-5px_14px_rgba(16,32,26,0.10)]">
          <div className="mx-auto flex max-w-5xl items-center gap-4 md:px-1">
            {Number(amountToday) > 0 ? (
              <div className="min-w-0 flex-1 leading-tight">
                <p className="text-xl font-black tabular-nums text-[#10201A]">{region.symbol}{Number(amountToday).toFixed(2)}</p>
                <p className="text-[13px] font-semibold text-[#5B6A63]">{isRegular ? "Pay today" : "Total"} · {fmtHours(formData.duration)}</p>
              </div>
            ) : <div className="flex-1" />}
            <button
              type="button"
              onClick={goNext}
              className={`h-[54px] min-w-[150px] rounded-full px-8 text-[17px] font-extrabold text-white transition ${pageError(pageId) ? "bg-[#7F968B]" : "bg-[#0F6B4C] hover:bg-[#0A4A35]"}`}
            >
              {step === 2 && pageAt === pageList.length - 1 ? "Continue to payment" : "Next"}
            </button>
          </div>
        </div>
      )}

      {/* Auth modal shown when user reaches payment but isn't logged in */}
      <AnimatePresence>
        {showAuthModal && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50"
              onClick={() => { setStep(2); setSub(0); }}
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-60 w-[95%] max-w-md bg-white rounded-3xl shadow-2xl p-8 border border-slate-200"
            >
              <div className="text-center mb-8">
                <div className="w-16 h-16 bg-[#0F6B4C]/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
                  <Lock size={32} className="text-[#0F6B4C]" />
                </div>
                <h2 className="text-3xl font-black text-black mb-2">
                  Secure Checkout
                </h2>
                <p className="text-slate-500 text-sm">
                  Please log in, sign up, or continue as a guest
                </p>
              </div>

              <div className="space-y-3">
                <button
                  onClick={() => setGuestCheckoutInModal(true)}
                  className="w-full py-4 px-6 bg-[#0F6B4C] text-white rounded-2xl font-black text-lg hover:bg-[#0A4A35] transition-all duration-200 shadow-lg hover:shadow-xl"
                >
                  Continue as Guest
                </button>

                <div className="relative my-4">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200"></div>
                  </div>
                  <div className="relative flex justify-center text-xs">
                    <span className="px-3 bg-white text-slate-400 font-semibold">
                      OR
                    </span>
                  </div>
                </div>

                <Link
                  to="/account/login?returnTo=/booking&step=3"
                  className="block w-full py-4 px-6 bg-slate-50 text-[#0F6B4C] rounded-2xl font-black text-lg hover:bg-slate-100 transition-all duration-200 text-center border border-slate-200"
                >
                  Log In
                </Link>

                <Link
                  to="/account/signup?returnTo=/booking&step=3"
                  className="block w-full py-4 px-6 bg-white text-[#0F6B4C] rounded-2xl font-black text-lg hover:bg-slate-100 transition-all duration-200 border border-[#0F6B4C]/30 text-center"
                >
                  Sign Up
                </Link>
              </div>

              <button
                onClick={() => { setStep(2); setSub(0); }}
                className="mt-6 text-sm text-slate-400 hover:text-slate-600 transition-colors w-full text-center"
              >
                ← Back
              </button>
            </motion.div>
          </>
        )}

        {notification && (
          <motion.div
            initial={{ opacity: 0, y: -100 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -100 }}
            className="fixed top-10 left-1/2 -translate-x-1/2 z-100 w-[90%] max-w-md"
          >
            <div
              className={`p-6 rounded-[32px] border shadow-2xl flex items-center gap-4 bg-white ${notification.type === "error" ? "border-rose-200 text-rose-500" : "border-[#0F6B4C]/25 text-[#0F6B4C]"}`}
            >
              <div
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${notification.type === "error" ? "bg-rose-50" : "bg-[#0F6B4C]/10"}`}
              >
                {notification.type === "error" ? (
                  <AlertCircle size={24} />
                ) : (
                  <CheckCircle2 size={24} />
                )}
              </div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] opacity-50">
                  {notification.type}
                </p>
                <p className="font-bold text-sm leading-tight">
                  {notification.message}
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Booking;
