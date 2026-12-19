import React, { useState, useEffect, useMemo } from "react";
import { feeForService, findService } from "../utils/setupFee";
import { useNavigate, useLocation } from "react-router-dom";
import { ArrowLeft, MapPin, Home as HomeIcon, Zap, CheckCircle2, ChevronLeft, ChevronRight, Plus, Minus, Briefcase, Star, Truck, User, Search, Calendar, AlertCircle, RefreshCw, Clock, Repeat, Layers, HardHat, Flame, PartyPopper, Shield, Building2, Wrench, CalendarCheck } from "lucide-react";
import { LEAD_SOURCES } from "./Bookings";
import { buildBookedRanges, overlapsExistingRange } from "../utils/timeOverlap";

/* ── Design tokens ──────────────────────────────────────────────────────── */
const Z = {
  bg: "#03110C",
  card: "#0B2D22",
  border: "#10B981",
  text: "#FFFFFF",
  muted: "#D1D5DB",
  subtle: "#1F4E3F",
  ring: "#10B981",
  primary: "#10B981",
  green: "#10B981",
  red: "#F87171",
  amber: "#FBBF24",
};

/* ── Mini primitives ─────────────────────────────────────────────────────── */
const Label = ({ children, required }) => (
  <p className="text-xs font-semibold text-white/70 mb-1.5">
    {children}
    {required && <span className="text-rose-400 ml-0.5">*</span>}
  </p>
);

const FieldError = ({ msg }) =>
  msg ? (
    <p className="text-xs text-rose-400 mt-1 flex items-center gap-1">
      <AlertCircle size={11} />
      {msg}
    </p>
  ) : null;

const Field = ({ label, required, error, children }) => (
  <div>
    {label && <Label required={required}>{label}</Label>}
    {children}
    <FieldError msg={error} />
  </div>
);

const inputCls = (error) =>
  `w-full h-9 px-3 text-sm border rounded-xl bg-[#071D16] text-white placeholder:text-white/20 focus:outline-none focus:border-emerald-500/50 transition ${
    error
      ? "border-rose-400/50 focus:border-rose-400"
      : "border-white/10"
  }`;

/* ── Calendar ────────────────────────────────────────────────────────────── */
const BookingCalendar = ({ selectedDate, onDateSelect, bookedDates = [] }) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [month, setMonth] = useState(() => {
    const m = new Date();
    m.setDate(1);
    m.setHours(0, 0, 0, 0);
    return m;
  });

  const y = month.getFullYear(), m = month.getMonth();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const startDow = new Date(y, m, 1).getDay();
  const days = [];
  for (let i = 0; i < startDow; i++) days.push(null);
  for (let d = 1; d <= daysInMonth; d++) days.push(new Date(y, m, d));

  const pad = (n) => String(n).padStart(2, "0");
  const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  const isSelected = (d) => d && selectedDate && toKey(d) === selectedDate;
  const isBooked   = (d) => d && bookedDates.includes(toKey(d));
  const isToday    = (d) => d && toKey(d) === toKey(today);
  const isPast     = (d) => d && d < today;

  const atMinMonth = y === today.getFullYear() && m === today.getMonth();

  return (
    <div className="select-none">
      {/* Month nav */}
      <div className="flex items-center justify-between mb-4">
        <button
          type="button"
          onClick={() => setMonth(new Date(y, m - 1))}
          disabled={atMinMonth}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:bg-white/10 disabled:opacity-20 disabled:cursor-not-allowed transition-all"
        >
          <ChevronLeft size={15} />
        </button>
        <span className="text-sm font-bold text-white tracking-wide">
          {month.toLocaleString("default", { month: "long" })} {y}
        </span>
        <button
          type="button"
          onClick={() => setMonth(new Date(y, m + 1))}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-white/40 hover:bg-white/10 transition-all"
        >
          <ChevronRight size={15} />
        </button>
      </div>

      {/* Day-of-week headers */}
      <div className="grid grid-cols-7 mb-2">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <div key={d} className="text-[10px] font-bold text-white/30 text-center py-1 uppercase tracking-widest">
            {d}
          </div>
        ))}
      </div>

      {/* Days */}
      <div className="grid grid-cols-7 gap-1">
        {days.map((d, i) => {
          if (!d) return <div key={i} />;
          const past     = isPast(d);
          const booked   = isBooked(d);
          const selected = isSelected(d);
          const blocked  = past || booked;
          return (
            <button
              key={i}
              type="button"
              disabled={blocked}
              onClick={() => onDateSelect(toKey(d))}
              title={past ? "Past date — cannot book" : booked ? "Already booked" : undefined}
              className={`relative aspect-square rounded-lg text-xs font-semibold flex items-center justify-center transition-all
                ${selected
                  ? "bg-[#10B981] text-white shadow-lg shadow-[#10B981]/30 ring-2 ring-[#10B981]/40"
                  : past
                    ? "text-white/15 cursor-not-allowed line-through"
                    : booked
                      ? "bg-rose-500/10 text-rose-400/50 cursor-not-allowed"
                      : isToday(d)
                        ? "ring-2 ring-[#10B981]/60 text-[#10B981] font-black hover:bg-[#10B981]/15"
                        : "text-white/70 hover:bg-white/10 hover:text-white"
                }`}
            >
              {d.getDate()}
              {booked && !past && (
                <span className="absolute top-0.5 right-0.5 w-1 h-1 rounded-full bg-rose-400" />
              )}
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex items-center gap-4 mt-4 pt-3 border-t border-white/8">
        <span className="flex items-center gap-1.5 text-[10px] text-white/40">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" /> Selected
        </span>
        <span className="flex items-center gap-1.5 text-[10px] text-white/40">
          <span className="w-2.5 h-2.5 rounded-sm ring-2 ring-[#10B981]/60" /> Today
        </span>
        <span className="flex items-center gap-1.5 text-[10px] text-white/40">
          <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/20" /> Booked
        </span>
        <span className="flex items-center gap-1.5 text-[10px] text-white/40">
          <span className="w-2.5 h-2.5 rounded-sm bg-white/5 line-through text-white/15 text-[8px] flex items-center justify-center">9</span> Past
        </span>
      </div>
    </div>
  );
};

/* ── Room counter ─────────────────────────────────────────────────────── */
const RoomCounter = ({ label, value, onChange }) => (
  <div className="flex items-center justify-between p-3 bg-white/5 border border-white/10 rounded-lg">
    <span className="text-sm font-medium text-white/70">{label}</span>
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => onChange(Math.max(0, (value || 0) - 1))}
        className="w-7 h-7 rounded-md border border-white/10 bg-white/5 flex items-center justify-center text-white/50 hover:text-white hover:border-white/20 transition-all cursor-pointer"
      >
        <Minus size={13} />
      </button>
      <span className="w-6 text-center font-bold text-white text-sm tabular-nums">
        {value || 0}
      </span>
      <button
        type="button"
        onClick={() => onChange((value || 0) + 1)}
        className="w-7 h-7 rounded-md border border-white/10 bg-white/5 flex items-center justify-center text-white/50 hover:text-white hover:border-white/20 transition-all cursor-pointer"
      >
        <Plus size={13} />
      </button>
    </div>
  </div>
);

/* ═══════════════════════════════════════════════════════════════════════════
   Main component
═══════════════════════════════════════════════════════════════════════════ */
// Same frequency rules as the website and customer app: a service offers the regular options
// admin has priced for it; until any are priced, Regular → weekly/fortnightly and Deep →
// monthly/every 3 months at the one-off price. Everything else is one-off only.
const REGULAR_FREQUENCIES = ["Weekly", "Fortnightly", "Monthly", "Quarterly"];
const FREQUENCY_LABEL = { Once: "One-off", Weekly: "Weekly", Fortnightly: "Fortnightly", Monthly: "Monthly", Quarterly: "Every 3 months" };
const FREQUENCY_FIELD = { Weekly: "weeklyRate", Fortnightly: "fortnightlyRate", Monthly: "monthlyRate", Quarterly: "quarterlyRate" };
const defaultFrequencies = (name = "") => {
  const n = String(name).toLowerCase();
  if (n.includes("regular")) return ["Weekly", "Fortnightly", "Monthly"];
  if (n.includes("deep")) return ["Monthly", "Quarterly"];
  return [];
};
const offeredFrequenciesFor = (svc, name) => {
  const priced = REGULAR_FREQUENCIES.filter((f) => Number(svc?.[FREQUENCY_FIELD[f]]) > 0);
  const defaults = defaultFrequencies(name);
  return ["Once", ...REGULAR_FREQUENCIES.filter((f) => priced.includes(f) || defaults.includes(f))];
};

const NewBookingPage = () => {
  const navigate = useNavigate();
  const location = useLocation();

  /* ── State ─────────────────────────────────────────────────────────── */
  const [step, setStep] = useState(1);
  const [servicesList, setServicesList] = useState([]);
  const [dynamicRates, setDynamicRates] = useState({});
  const [bookedDates, setBookedDates] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [createTotal, setCreateTotal] = useState(0);
  // Regular cleans with a payment link: one-off set-up fee on the first payment (Admin → Regular Cleans).
  const [baseSetupFee, setSetupFee] = useState({ enabled: false, amount: 0, per: "hour", label: "Sign-up fee" });
  useEffect(() => {
    fetch(`${import.meta.env.VITE_API_URL}/subscriptions/setup-fee`).then((r) => r.json())
      .then((f) => { if (f && typeof f.amount === "number") setSetupFee(f); }).catch(() => {});
  }, []);
  // Tax (e.g. VAT) from Settings → Tax. On by default when switched on there; can be
  // turned off for a booking.
  const [tax, setTax] = useState({ enabled: false, rate: 0, label: "VAT" });
  const [applyTax, setApplyTax] = useState(false);
  const [taxAmount, setTaxAmount] = useState(0);
  useEffect(() => {
    fetch(`${import.meta.env.VITE_API_URL}/settings/tax`)
      .then((r) => r.json())
      .then((t) => {
        if (!t) return;
        setTax({ enabled: !!t.enabled, rate: Number(t.rate) || 0, label: t.label || "VAT" });
        setApplyTax(!!t.enabled);
      })
      .catch(() => {});
  }, []);
  const [flatAmount, setFlatAmount] = useState("");
  const [noPaymentRequired, setNoPaymentRequired] = useState(
    () => !!location.state?.noPaymentRequired,
  );
  const [skipEmail, setSkipEmail] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [couponApplied, setCouponApplied] = useState(null); // { code, discountPercent }
  const [couponError, setCouponError] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [success, setSuccess] = useState(null);

  // Customer search/autocomplete
  const [customerQuery, setCustomerQuery] = useState("");
  const [customerResults, setCustomerResults] = useState([]);
  const [showCustomerDrop, setShowCustomerDrop] = useState(false);
  const [customerSearching, setCustomerSearching] = useState(false);

  const [data, setData] = useState({
    customer: { firstName: "", lastName: "", email: "", phone: "" },
    service: "",
    details: {
      address: "",
      postcode: "",
      frequency: "Once",
      duration: 2,
      extras: [],
      Bedroom: 0,
      Bathroom: 0,
      Kitchen: 0,
      "Living Room": 0,
      "Utility Room": 0,
      "Reception Room": 0,
      Conservatory: 0,
      Cloakroom: 0,
      hasPet: "No",
    },
    schedule: { date: "", timeSlot: "", preferredTime: "" },
    payment: {
      amount: 0,
      currency: "GBP",
      status: "Pending",
      billingType: "hourly",
    },
    status: "Pending",
    leadSource: "Organic",
    suppliesProvidedBy: "Cleaniq",
    notes: "",
  });

  /* ── Data fetches ───────────────────────────────────────────────────── */
  useEffect(() => {
    const _tok = localStorage.getItem("adminToken") || "";
    fetch(`${import.meta.env.VITE_API_URL}/services?region=UK`, {
      headers: _tok ? { Authorization: `Bearer ${_tok}` } : {},
    })
      .then((r) => r.json())
      .then((d) => {
        setServicesList(d || []);
        const rates = {};
        (d || []).forEach((s) => {
          rates[clean(s.name)] = s.rate;
        });
        setDynamicRates(rates);
      })
      .catch(() => {});

    fetch(`${import.meta.env.VITE_API_URL}/bookings`)
      .then((r) => r.json())
      .then((d) => {
        setBookings(Array.isArray(d) ? d : []);
        const fullyBooked = [];
        const slots = {};
        (Array.isArray(d) ? d : []).forEach((b) => {
          if (b.schedule?.date) {
            const dd = new Date(b.schedule.date);
            const key = `${dd.getFullYear()}-${pad(dd.getMonth() + 1)}-${pad(dd.getDate())}`;
            slots[key] = slots[key] || [];
            if (b.schedule.timeSlot) slots[key].push(b.schedule.timeSlot);
          }
        });
        Object.entries(slots).forEach(([k, v]) => {
          if (["Morning", "Afternoon", "Evening"].every((s) => v.includes(s)))
            fullyBooked.push(k);
        });
        setBookedDates(fullyBooked);
      })
      .catch(() => {});
  }, []);

  /* ── Customer search ────────────────────────────────────────────────── */
  useEffect(() => {
    if (customerQuery.trim().length < 2) {
      setCustomerResults([]);
      return;
    }
    const t = setTimeout(async () => {
      setCustomerSearching(true);
      try {
        const r = await fetch(
          `${import.meta.env.VITE_API_URL}/customers?search=${encodeURIComponent(customerQuery)}&limit=8`,
        );
        const d = await r.json();
        setCustomerResults(
          Array.isArray(d) ? d : Array.isArray(d?.customers) ? d.customers : [],
        );
        setShowCustomerDrop(true);
      } catch {
        setCustomerResults([]);
      } finally {
        setCustomerSearching(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [customerQuery]);

  const pickCustomer = (c) => {
    setData((prev) => ({
      ...prev,
      customer: {
        firstName: c.firstName || "",
        lastName: c.lastName || "",
        email: c.email || "",
        phone: c.phone || c.phoneNumber || "",
      },
    }));
    setCustomerQuery(`${c.firstName || ""} ${c.lastName || ""}`.trim());
    setShowCustomerDrop(false);
    setCustomerResults([]);
  };

  /* ── Helpers ────────────────────────────────────────────────────────── */
  const pad = (n) => String(n).padStart(2, "0");
  const clean = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  /* ── Service options ────────────────────────────────────────────────── */
  const serviceOptions = useMemo(() => {
    const assets = {
      residential: {
        tag: "Regular domestic",
        icon: <HomeIcon size={18} />,
        defaultId: "Regular Domestic Cleaning",
      },
      oneoff: {
        tag: "One-off / seasonal",
        icon: <CalendarCheck size={18} />,
        defaultId: "One-Off House Clean",
      },
      deep: {
        tag: "Full deep clean",
        icon: <Zap size={18} />,
        defaultId: "Deep Cleaning",
      },
      airbnb: {
        tag: "Holiday let specialist",
        icon: <Star size={18} />,
        defaultId: "Airbnb & Holiday Let Cleaning",
      },
      tenancy: {
        tag: "Move-out clean",
        icon: <Truck size={18} />,
        defaultId: "End of Tenancy Cleaning",
      },
      movein: {
        tag: "Move-in clean",
        icon: <Building2 size={18} />,
        defaultId: "Move-In Cleaning",
      },
      commercial: {
        tag: "Office & workspace",
        icon: <Briefcase size={18} />,
        defaultId: "Office Cleaning",
      },
      carpet: {
        tag: "Carpet & fabric care",
        icon: <Layers size={18} />,
        defaultId: "Carpet & Upholstery Cleaning",
      },
      builders: {
        tag: "Post-construction",
        icon: <HardHat size={18} />,
        defaultId: "After Builders / Post-Construction Clean",
      },
      kitchen: {
        tag: "Oven & kitchen specialist",
        icon: <Flame size={18} />,
        defaultId: "Oven & Appliance Deep Clean",
      },
      event: {
        tag: "Post-party & events",
        icon: <PartyPopper size={18} />,
        defaultId: "Post-Party & Event Clean",
      },
      disinfect: {
        tag: "Sanitisation & bio clean",
        icon: <Shield size={18} />,
        defaultId: "Disinfection & Sanitisation",
      },
      pressure: {
        tag: "Outdoor & driveway",
        icon: <Wrench size={18} />,
        defaultId: "Pressure Washing (Driveways & Patios)",
      },
    };
    const getKey = (name) => {
      const n = clean(name);
      if (
        n.includes("carpet") ||
        n.includes("upholstery") ||
        n.includes("sofa") ||
        n.includes("mattress") ||
        n.includes("fabric")
      )
        return "carpet";
      if (
        n.includes("builder") ||
        n.includes("construction") ||
        n.includes("postconstruction")
      )
        return "builders";
      if (
        n.includes("kitchen") ||
        n.includes("oven") ||
        n.includes("appliance")
      )
        return "kitchen";
      if (
        n.includes("party") ||
        n.includes("event") ||
        n.includes("postevent") ||
        n.includes("postparty")
      )
        return "event";
      if (
        n.includes("disinfect") ||
        n.includes("sanitisat") ||
        n.includes("biohazard")
      )
        return "disinfect";
      if (
        n.includes("pressure") ||
        n.includes("driveway") ||
        n.includes("patio") ||
        n.includes("outdoor")
      )
        return "pressure";
      if (
        n.includes("airbnb") ||
        n.includes("shortlet") ||
        n.includes("holiday") ||
        n.includes("guestchangeover")
      )
        return "airbnb";
      if (
        n.includes("tenancy") ||
        n.includes("moveout") ||
        n.includes("endoftenancy")
      )
        return "tenancy";
      if (n.includes("movein")) return "movein";
      if (
        n.includes("office") ||
        n.includes("commercial") ||
        n.includes("retail") ||
        n.includes("warehouse") ||
        n.includes("gym") ||
        n.includes("school") ||
        n.includes("medical") ||
        n.includes("restaurant") ||
        n.includes("coworking")
      )
        return "commercial";
      if (n.includes("deep") && !n.includes("kitchen")) return "deep";
      if (
        n.includes("oneoff") ||
        n.includes("seasonal") ||
        n.includes("spring")
      )
        return "oneoff";
      return "residential";
    };
    const bases = servicesList.filter((s) => s.category === "Base");
    const mapped = bases.map((s) => {
      const k = getKey(s.name);
      return { id: s.name, title: s.name, ...assets[k], key: k };
    });
    Object.entries(assets).forEach(([k, a]) => {
      if (!mapped.some((m) => m.key === k))
        mapped.push({ id: a.defaultId, title: a.defaultId, ...a, key: k });
    });
    return mapped;
  }, [servicesList]);

  const extrasList = useMemo(() => {
    const baseIds = serviceOptions.map((o) => clean(o.id));
    const roomNames = [
      "bedroom",
      "bathroom",
      "kitchen",
      "livingroom",
      "utilityroom",
      "receptionroom",
      "conservatory",
      "cloakroom",
    ];
    return servicesList.filter(
      (s) =>
        !baseIds.includes(clean(s.name)) && !roomNames.includes(clean(s.name)),
    );
  }, [servicesList, serviceOptions]);

  // The chosen service (main services first) and the frequencies it offers.
  const selectedService = useMemo(() => {
    const matches = servicesList.filter((x) => clean(x.name) === clean(data.service || ""));
    return matches.find((x) => x.category === "Base") || matches[0] || null;
  }, [servicesList, data.service]);
  const offeredFrequencies = useMemo(
    () => offeredFrequenciesFor(selectedService, data.service),
    [selectedService, data.service],
  );

  /* ── Pricing ────────────────────────────────────────────────────────── */
  useEffect(() => {
    const rate = applyTax && tax.rate > 0 ? tax.rate : 0;
    const finish = (net) => {
      const t = Math.round(net * rate) / 100;
      setTaxAmount(t);
      setCreateTotal(Math.round((net + t) * 100) / 100);
    };
    if (data.payment?.billingType === "flat") {
      const raw = Math.round((parseFloat(flatAmount) || 0) * 100) / 100;
      const disc = couponApplied ? Math.round(raw * couponApplied.discountPercent) / 100 : 0;
      finish(Math.round((raw - disc) * 100) / 100);
      return;
    }
    if (!data.service) {
      setCreateTotal(0);
      setTaxAmount(0);
      return;
    }
    let total = 0;
    // Weekly / fortnightly / monthly / every-3-months price from admin, else the one-off price.
    const freqRate = Number(selectedService?.[FREQUENCY_FIELD[data.details.frequency]]) || 0;
    const baseRate = freqRate || dynamicRates[clean(data.service)] || 20;
    total += baseRate * (data.details.duration || 1);
    (data.details.extras || []).forEach((ex) => {
      total += (dynamicRates[clean(ex.name || "")] || 0) * (ex.qty || 1);
    });
    const disc = couponApplied ? Math.round(total * couponApplied.discountPercent) / 100 : 0;
    finish(Math.round((total - disc) * 100) / 100);
  }, [data, dynamicRates, flatAmount, couponApplied, applyTax, tax, selectedService]);

  // A service that doesn't offer the chosen frequency goes back to one-off.
  useEffect(() => {
    if (data.service && servicesList.length && !offeredFrequencies.includes(data.details.frequency)) {
      setData((d) => ({ ...d, details: { ...d.details, frequency: "Once" } }));
    }
  }, [data.service, data.details.frequency, offeredFrequencies, servicesList.length]);

  /* ── Field change ───────────────────────────────────────────────────── */
  const set = (path, value) => {
    const keys = path.split(".");
    setData((prev) => {
      const next = { ...prev };
      let cur = next;
      keys.slice(0, -1).forEach((k) => {
        cur[k] = { ...cur[k] };
        cur = cur[k];
      });
      cur[keys[keys.length - 1]] = value;
      return next;
    });
    setTouched((p) => ({ ...p, [path]: true }));
    const err = validate(path, value);
    setFormErrors((p) => {
      const n = { ...p };
      err ? (n[path] = err) : delete n[path];
      return n;
    });
  };

  /* ── Validation ─────────────────────────────────────────────────────── */
  const validate = (f, v) => {
    if (f === "customer.firstName")
      return !v || v.trim().length < 2
        ? "At least 2 characters"
        : !/^[a-zA-Z\s'-]+$/.test(v)
          ? "Letters only"
          : "";
    if (f === "customer.lastName")
      return !v || v.trim().length < 2
        ? "At least 2 characters"
        : !/^[a-zA-Z\s'-]+$/.test(v)
          ? "Letters only"
          : "";
    if (f === "customer.email")
      return !v
        ? "Required"
        : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
          ? "Invalid email"
          : "";
    if (f === "customer.phone")
      return !v
        ? "Required"
        : v.replace(/\D/g, "").length < 10
          ? "Min 10 digits"
          : "";
    if (f === "service") return !v ? "Select a service" : "";
    if (f === "details.address")
      return !v || v.trim().length < 5 ? "At least 5 characters" : "";
    if (f === "details.frequency")
      return ![
        "Once",
        "Weekly",
        "Fortnightly",
        "Monthly",
        "Quarterly",
        "Yearly",
      ].includes(v)
        ? "Select one"
        : "";
    if (f === "details.duration")
      return !v || !Number.isFinite(Number(v))
        ? "Enter a valid duration"
        : Number(v) < 1
        ? "Min 1 hour"
        : Number(v) > 50
          ? "Max 50 hours"
          : !Number.isInteger(Number(v) * 2)
            ? "Use increments of 0.5 hours"
          : "";
    if (f === "schedule.date") return !v ? "Required" : "";
    if (f === "schedule.timeSlot") return !v ? "Required" : "";
    return "";
  };

  const validateStep = (s) => {
    const errs = {};
    if (s === 1) {
      ["details.address", "details.frequency", "service"].forEach((f) => {
        const v =
          f === "service"
            ? data.service
            : f.split(".").reduce((o, k) => o?.[k], data);
        const e = validate(f, v);
        if (e) errs[f] = e;
      });
      if (data.payment?.billingType !== "flat") {
        const e = validate("details.duration", data.details.duration);
        if (e) errs["details.duration"] = e;
      }
    }
    if (s === 2) {
      // rooms optional — no strict validation
    }
    if (s === 4) {
      [
        "schedule.date",
        "schedule.timeSlot",
        "customer.firstName",
        "customer.lastName",
        "customer.email",
        "customer.phone",
      ].forEach((f) => {
        const v = f.split(".").reduce((o, k) => o?.[k], data);
        const e = validate(f, v);
        if (e) errs[f] = e;
      });
    }
    return { isValid: Object.keys(errs).length === 0, errors: errs };
  };

  const nextStep = () => {
    const v = validateStep(step);
    setFormErrors(v.errors);
    if (v.isValid) {
      setStep((s) => s + 1);
      setTouched({});
    }
  };

  /* ── Coupon ─────────────────────────────────────────────────────────── */
  const API_URL = import.meta.env.VITE_API_URL || "https://api.cleaniqservices.com/api";
  const validateCoupon = async () => {
    if (!couponCode.trim()) return;
    setCouponLoading(true);
    setCouponError("");
    try {
      const res = await fetch(`${API_URL}/coupons/validate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: couponCode.trim(), email: data.customer?.email || "", source: "admin" }),
      });
      const d = await res.json();
      if (d.valid) {
        setCouponApplied({ code: couponCode.trim().toUpperCase(), discountPercent: d.discountPercent });
        setCouponError("");
      } else {
        setCouponError(d.message || "Invalid coupon");
        setCouponApplied(null);
      }
    } catch {
      setCouponError("Could not validate coupon.");
    } finally {
      setCouponLoading(false);
    }
  };
  const removeCoupon = () => { setCouponApplied(null); setCouponCode(""); setCouponError(""); };

  /* ── Submit ─────────────────────────────────────────────────────────── */
  const handleSubmit = async () => {
    const v = validateStep(4);
    setFormErrors(v.errors);
    if (!v.isValid) return;
    setSubmitting(true);
    try {
      const extrasWithRates = (data.details.extras || []).map((ex) => ({
        ...ex,
        rate: dynamicRates[clean(ex.name || "")] || 0,
      }));
      const payload = {
        ...data,
        bookingId: `BK-${Math.floor(1000 + Math.random() * 9000)}`,
        details: {
          ...data.details,
          duration: Number(data.details.duration),
          extras: extrasWithRates,
        },
        payment: {
          amount: createTotal,
          ...(applyTax && taxAmount > 0 ? { taxRate: tax.rate, taxAmount, taxLabel: tax.label } : {}),
          currency: data.payment?.currency || "GBP",
          status: "Pending",
          billingType: data.payment?.billingType || "hourly",
        },
        status: noPaymentRequired ? "Confirmed" : data.status,
        noPaymentRequired,
        skipConfirmationEmail: noPaymentRequired && skipEmail,
        createdByAdmin: localStorage.getItem("adminUser") || null,
        meta: { ...(data.meta || {}), coupon: couponApplied || null },
      };
      const res = await fetch(`${import.meta.env.VITE_API_URL}/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed");
      const booking = await res.json();
      // Mark coupon as used
      if (couponApplied) {
        try {
          await fetch(`${import.meta.env.VITE_API_URL}/coupons/apply`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: couponApplied.code, customerEmail: data.customer?.email || "", bookingId: booking._id || booking.bookingId || "" }),
          });
        } catch { /* non-blocking */ }
      }
      setSuccess(booking);
    } catch {
      setFormErrors((p) => ({
        ...p,
        _submit: "Failed to create booking. Please try again.",
      }));
    } finally {
      setSubmitting(false);
    }
  };

  /* ── Steps config ───────────────────────────────────────────────────── */
  // Weekly / fortnightly / monthly / every 3 months with a payment link → a regular clean.
  const isRegularWithLink =
    ["Weekly", "Fortnightly", "Bi-weekly", "Monthly", "Quarterly"].includes(data.details?.frequency) &&
    data.payment?.billingType !== "flat";

  const steps = [
    { n: 1, label: "Location", icon: <MapPin size={15} /> },
    { n: 2, label: "Property", icon: <HomeIcon size={15} /> },
    { n: 3, label: "Add-ons", icon: <Zap size={15} /> },
    { n: 4, label: "Schedule", icon: <Calendar size={15} /> },
  ];

  /* ── Time slots logic ───────────────────────────────────────────────── */
  const bookedSlotsByDate = useMemo(() => {
    const m = {};
    bookings.forEach((b) => {
      if (!b.schedule?.date) return;
      if (b.status === "Cancelled") return;
      const d = new Date(b.schedule.date);
      const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      m[k] = m[k] || [];
      if (b.schedule?.timeSlot && b.schedule.timeSlot !== "Flexible") {
        if (!m[k].includes(b.schedule.timeSlot)) m[k].push(b.schedule.timeSlot);
      }
      if (b.schedule?.timeSlot === "Flexible" && b.schedule?.preferredTime) {
        if (!m[k].includes(b.schedule.preferredTime))
          m[k].push(b.schedule.preferredTime);
      }
    });
    return m;
  }, [bookings]);

  /* ── JSX ────────────────────────────────────────────────────────────── */
  if (success)
    return (
      <div className="flex items-center justify-center py-12">
        <div className="bg-[#0B2D22] border border-white/[0.08] rounded-2xl shadow-xl p-8 w-full max-w-lg text-center">
          <div className="w-14 h-14 rounded-full bg-[#10B981]/20 flex items-center justify-center mx-auto mb-5">
            <CheckCircle2 size={28} className="text-[#10B981]" />
          </div>
          <h2 className="text-xl font-bold text-white mb-1">Booking Created</h2>
          <p className="text-sm text-white/60 mb-2">
            {success.bookingId} —{" "}
            {noPaymentRequired && skipEmail
              ? "No email sent"
              : noPaymentRequired
                ? "Confirmation emailed (no payment link)"
                : "Payment link emailed to customer"}
          </p>
          {success.meta?.recurringGroup && (
            <p className="text-xs text-[#10B981] font-semibold mb-4 flex items-center justify-center gap-1">
              <Repeat size={12} /> Recurring series created — view all in
              Recurring Bookings
            </p>
          )}

          <div className="text-left space-y-2 mb-8">
            {[
              { label: "Ref", value: success.bookingId },
              {
                label: "Customer",
                value: `${success.customer?.firstName} ${success.customer?.lastName}`,
              },
              { label: "Email", value: success.customer?.email },
              { label: "Service", value: success.service },
              { label: "Date", value: success.schedule?.date },
              { label: "Time", value: success.schedule?.timeSlot },
              { label: "Total", value: `£${success.payment?.amount}` },
            ].map((r) => (
              <div
                key={r.label}
                className="flex justify-between py-2 border-b border-white/10 text-sm"
              >
                <span className="text-white/60">{r.label}</span>
                <span className="font-semibold text-white">
                  {r.value || "—"}
                </span>
              </div>
            ))}
            {success.meta?.coupon && (
              <div className="flex justify-between py-2 border-b border-emerald-500/20 text-sm bg-emerald-500/5 rounded-lg px-2">
                <span className="text-emerald-400/80">Coupon Applied</span>
                <span className="font-black text-emerald-400">
                  {success.meta.coupon.code} — {success.meta.coupon.discountPercent}% off
                </span>
              </div>
            )}
          </div>

          <div className="flex gap-3">
            <button
              onClick={() => navigate("/admin/bookings")}
              className="flex-1 h-10 bg-white/5 border border-white/10 rounded-xl text-sm font-semibold text-white/80 hover:bg-white/10 transition-all"
            >
              Back to Bookings
            </button>
            <button
              onClick={() => {
                setSuccess(null);
                setStep(1);
                setData({
                  customer: {
                    firstName: "",
                    lastName: "",
                    email: "",
                    phone: "",
                  },
                  service: "",
                  details: {
                    address: "",
                    postcode: "",
                    frequency: "Once",
                    duration: 2,
                    extras: [],
                    Bedroom: 0,
                    Bathroom: 0,
                    Kitchen: 0,
                    "Living Room": 0,
                    "Utility Room": 0,
                    "Reception Room": 0,
                    Conservatory: 0,
                    Cloakroom: 0,
                    hasPet: "No",
                  },
                  schedule: { date: "", timeSlot: "", preferredTime: "" },
                  payment: {
                    amount: 0,
                    currency: "GBP",
                    status: "Pending",
                    billingType: "hourly",
                  },
                  status: "Pending",
                  leadSource: "Organic",
                  suppliesProvidedBy: "Cleaniq",
                  notes: "",
                });
                setFlatAmount("");
                setNoPaymentRequired(false);
                setSkipEmail(false);
                setFormErrors({});
              }}
              className="flex-1 h-10 bg-emerald-500 rounded-xl text-sm font-semibold text-white hover:bg-emerald-400 transition-all"
            >
              New Booking
            </button>
          </div>
        </div>
      </div>
    );

  return (
    <div>
      {/* ── Page header (not sticky) ───────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-6">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate("/admin/bookings")}
            className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-all flex-shrink-0"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <h1 className="text-base font-bold text-white leading-tight">New Booking</h1>
            <p className="text-[11px] text-white/40 mt-0.5">
              Step {step} of {steps.length} — {steps[step - 1].label}
            </p>
          </div>
        </div>

        {/* Step chips */}
        <div className="flex items-center gap-1.5 sm:ml-auto flex-wrap">
          {steps.map((s, i) => (
            <React.Fragment key={s.n}>
              <div
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                  step === s.n
                    ? "bg-emerald-500 text-white border-emerald-500 shadow-lg shadow-emerald-500/20"
                    : step > s.n
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/25"
                    : "bg-white/[0.04] text-white/30 border-white/[0.07]"
                }`}
              >
                {step > s.n ? <CheckCircle2 size={12} /> : s.icon}
                <span className="hidden sm:inline">{s.label}</span>
              </div>
              {i < steps.length - 1 && (
                <div className={`w-4 h-px ${step > s.n ? "bg-emerald-500/40" : "bg-white/10"}`} />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Already-paid banner */}
      {noPaymentRequired && (
        <div className="mb-5 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-4 py-3 flex items-center gap-3">
          <span className="w-2 h-2 rounded-full bg-emerald-400 flex-shrink-0" />
          <p className="text-xs text-emerald-400 flex-1">
            <strong>Already Paid</strong> — no Stripe payment link will be sent.
            {skipEmail ? " No confirmation email will be sent." : " A confirmation email will still be sent unless you opt out on Step 1."}
          </p>
          <button
            type="button"
            onClick={() => setNoPaymentRequired(false)}
            className="text-[11px] text-emerald-400 hover:text-emerald-300 underline flex-shrink-0"
          >
            Remove
          </button>
        </div>
      )}

      {/* ── Two-column layout ───────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row gap-6">
          {/* ── Main form area ─────────────────────────────────────────── */}
          <div className="flex-1 min-w-0 space-y-4">
            {/* Billing type card — Step 1 only */}
            {step === 1 && (
              <div className="bg-[#0B2D22] border border-white/[0.08] rounded-2xl p-5 mb-0">
                <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em] mb-3">Billing Type</p>
                <div className="flex gap-2">
                  {[
                    { v: "hourly", l: "Hourly rate", s: "Priced by duration" },
                    { v: "flat", l: "Flat rate", s: "One fixed price" },
                  ].map((o) => (
                    <button
                      key={o.v}
                      type="button"
                      onClick={() => set("payment.billingType", o.v)}
                      className={`flex-1 flex flex-col gap-0.5 p-3 rounded-xl border-2 text-left transition-all cursor-pointer ${
                        (data.payment?.billingType || "hourly") === o.v
                          ? "border-emerald-500 bg-emerald-500/15 text-white"
                          : "border-white/[0.08] bg-white/[0.03] text-white/60 hover:border-white/20 hover:bg-white/[0.06]"
                      }`}
                    >
                      <span className="text-sm font-bold">{o.l}</span>
                      <span className={`text-[11px] ${(data.payment?.billingType || "hourly") === o.v ? "text-white/60" : "text-white/35"}`}>
                        {o.s}
                      </span>
                    </button>
                  ))}
                </div>

                {data.payment?.billingType === "flat" ? (
                  <div className="mt-3">
                    <Label required>Fixed price</Label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-white/50 text-sm font-medium">
                        £
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="0.00"
                        value={flatAmount}
                        onChange={(e) => setFlatAmount(e.target.value)}
                        className="w-full h-9 pl-7 pr-3 text-sm border border-white/10 rounded-lg bg-white/5 text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[#10B981]/30 focus:border-[#10B981]/50 transition"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="mt-4">
                    <Label required>Duration (hours)</Label>
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => set("details.duration", h)}
                          className={`w-9 h-9 rounded-xl text-sm font-bold border-2 transition-all cursor-pointer ${
                            data.details.duration === h
                              ? "bg-emerald-500 text-white border-emerald-500 shadow-md shadow-emerald-500/20"
                              : "bg-white/[0.03] text-white/60 border-white/[0.08] hover:border-white/20 hover:text-white"
                          }`}
                        >
                          {h}
                        </button>
                      ))}
                      <input
                        type="text"
                        inputMode="decimal"
                        placeholder="Custom"
                        value={data.details.duration || ""}
                        onChange={(e) => {
                          set("details.duration", e.target.value);
                        }}
                        className="w-20 h-9 px-2 text-sm border border-white/10 rounded-xl bg-[#071D16] text-white placeholder:text-white/30 focus:outline-none focus:border-emerald-500/50 transition"
                      />
                    </div>
                    <FieldError msg={formErrors["details.duration"]} />
                  </div>
                )}

                {/* Non-pay toggle */}
                <div className="mt-4 pt-4 border-t border-white/[0.06] space-y-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={noPaymentRequired}
                      onChange={(e) => setNoPaymentRequired(e.target.checked)}
                      className="rounded border-white/20 accent-emerald-500 w-4 h-4"
                    />
                    <span className="text-sm text-white/70">
                      Already paid (cash / bank transfer)
                    </span>
                  </label>
                  {noPaymentRequired && (
                    <label className="flex items-center gap-2.5 mt-1 cursor-pointer select-none ml-6">
                      <input
                        type="checkbox"
                        checked={skipEmail}
                        onChange={(e) => setSkipEmail(e.target.checked)}
                        className="rounded border-white/20 accent-emerald-500 w-4 h-4"
                      />
                      <span className="text-sm text-white/50">
                        Don't send a confirmation email
                      </span>
                    </label>
                  )}
                </div>
              </div>
            )}

            {/* STEP 1 — Location & Service */}
            {step === 1 && (
              <div className="space-y-4">
                <div className="bg-[#0B2D22] border border-white/[0.08] rounded-2xl p-5">
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em] mb-4 flex items-center gap-2">
                    <MapPin size={12} /> Location
                  </p>
                  <div className="space-y-3">
                    <Field
                      label="Full address"
                      required
                      error={formErrors["details.address"]}
                    >
                      <input
                        placeholder="e.g. 12 Baker Street, London"
                        value={data.details.address}
                        onChange={(e) => set("details.address", e.target.value)}
                        className={inputCls(formErrors["details.address"])}
                      />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Postcode">
                        <input
                          placeholder="e.g. SW1A 1AA"
                          value={data.details.postcode || ""}
                          onChange={(e) =>
                            set("details.postcode", e.target.value)
                          }
                          className={inputCls(false)}
                        />
                      </Field>
                      <Field
                        label="Frequency"
                        required
                        error={formErrors["details.frequency"]}
                      >
                        <select
                          value={data.details.frequency}
                          onChange={(e) =>
                            set("details.frequency", e.target.value)
                          }
                          className={inputCls(formErrors["details.frequency"])}
                        >
                          {offeredFrequencies.map((f) => {
                            const price = f === "Once"
                              ? Number(selectedService?.rate) || 0
                              : Number(selectedService?.[FREQUENCY_FIELD[f]]) || Number(selectedService?.rate) || 0;
                            return (
                              <option key={f} value={f}>
                                {FREQUENCY_LABEL[f]}{price ? ` — £${price.toFixed(2)}${selectedService?.type === "hourly" ? "/hr" : ""}` : ""}
                              </option>
                            );
                          })}
                        </select>
                        {data.service && offeredFrequencies.length === 1 && (
                          <p className="text-[11px] text-white/40 mt-1">{data.service} is one-off only.</p>
                        )}
                        {data.details.frequency !== "Once" && (
                          <p className="text-[11px] text-[#10B981] mt-1 flex items-center gap-1">
                            <Repeat size={10} />{" "}
                            {
                              {
                                Weekly: "12 weekly",
                                Fortnightly: "12 fortnightly",
                                Monthly: "12 monthly",
                                Quarterly: "4 every-3-months",
                                Yearly: "2 yearly",
                              }[data.details.frequency]
                            }{" "}
                            bookings will be auto-created as a series
                          </p>
                        )}
                      </Field>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Lead source">
                        <select
                          value={data.leadSource || "Organic"}
                          onChange={(e) => set("leadSource", e.target.value)}
                          className={inputCls(false)}
                        >
                          {LEAD_SOURCES.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Supplies provided by">
                        <select
                          value={data.suppliesProvidedBy || "Cleaniq"}
                          onChange={(e) =>
                            set("suppliesProvidedBy", e.target.value)
                          }
                          className={inputCls(false)}
                        >
                          <option value="Cleaniq">Cleaniq Services</option>
                          <option value="Customer">Customer</option>
                        </select>
                      </Field>
                    </div>
                  </div>
                </div>

                <div className="bg-[#0B2D22] border border-white/[0.08] rounded-2xl p-5">
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em] mb-4 flex items-center gap-2">
                    <Zap size={12} /> Service type <span className="text-rose-400">*</span>
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                    {serviceOptions.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => set("service", s.id)}
                        className={`flex items-center gap-3 p-3 rounded-xl border-2 text-left transition-all cursor-pointer ${
                          data.service === s.id
                            ? "border-emerald-500 bg-emerald-500/15"
                            : formErrors.service
                              ? "border-rose-400/30 bg-rose-500/10 hover:border-rose-300"
                              : "border-white/[0.08] bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]"
                        }`}
                      >
                        <span
                          className={`flex-shrink-0 ${data.service === s.id ? "text-emerald-400" : "text-white/30"}`}
                        >
                          {s.icon}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white leading-tight truncate">
                            {s.title}
                          </p>
                          <p className={`text-[11px] mt-0.5 ${data.service === s.id ? "text-emerald-400/60" : "text-white/35"}`}>
                            {s.tag}
                          </p>
                        </div>
                        {data.service === s.id && (
                          <CheckCircle2 size={14} className="ml-auto text-emerald-400 flex-shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                  <FieldError msg={formErrors.service} />
                </div>
              </div>
            )}

            {/* STEP 2 — Property rooms */}
            {step === 2 && (
              <div className="bg-[#0B2D22] border border-white/[0.08] rounded-2xl p-5">
                <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em] mb-1 flex items-center gap-2">
                  <HomeIcon size={12} /> Property details
                </p>
                <p className="text-xs text-white/35 mb-5">
                  Count the rooms in the property — use 0 if not applicable
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
                  {[
                    "Bedroom",
                    "Bathroom",
                    "Kitchen",
                    "Living Room",
                    "Utility Room",
                    "Reception Room",
                    "Conservatory",
                    "Cloakroom",
                  ].map((r) => (
                    <RoomCounter
                      key={r}
                      label={r}
                      value={data.details[r] || 0}
                      onChange={(v) => set(`details.${r}`, v)}
                    />
                  ))}
                </div>

                <div className="flex items-center justify-between p-3 bg-white/[0.03] border border-white/[0.08] rounded-xl">
                  <span className="text-sm font-medium text-white/70">
                    Pet on premises?
                  </span>
                  <select
                    value={data.details.hasPet || "No"}
                    onChange={(e) => set("details.hasPet", e.target.value)}
                    className="h-8 px-3 text-sm border border-white/10 rounded-lg bg-[#071D16] text-white focus:outline-none cursor-pointer"
                  >
                    <option>No</option>
                    <option>Yes</option>
                  </select>
                </div>
              </div>
            )}

            {/* STEP 3 — Add-ons */}
            {step === 3 && (
              <div className="bg-[#0B2D22] border border-white/[0.08] rounded-2xl p-5">
                <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em] mb-1 flex items-center gap-2">
                  <Zap size={12} /> Extra services
                </p>
                <p className="text-xs text-white/35 mb-5">
                  Optional add-ons — each adds to the total price
                </p>

                {extrasList.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-white/30 border border-dashed border-white/[0.08] rounded-xl">
                    <Zap size={22} strokeWidth={1.5} className="mb-2" />
                    <p className="text-sm font-medium">No add-ons configured</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {extrasList.map((ex) => {
                      const curr =
                        data.details.extras?.find((e) => e.name === ex.name)
                          ?.qty || 0;
                      const toggle = (delta) => {
                        setData((prev) => {
                          const extras = Array.isArray(prev.details.extras)
                            ? [...prev.details.extras]
                            : [];
                          const idx = extras.findIndex(
                            (e) => e.name === ex.name,
                          );
                          const newQty =
                            (idx !== -1 ? extras[idx].qty : 0) + delta;
                          if (newQty <= 0) {
                            if (idx !== -1) extras.splice(idx, 1);
                          } else if (idx !== -1) {
                            extras[idx] = { ...extras[idx], qty: newQty };
                          } else {
                            extras.push({ name: ex.name, qty: 1 });
                          }
                          return {
                            ...prev,
                            details: { ...prev.details, extras },
                          };
                        });
                      };
                      return (
                        <div
                          key={ex._id}
                          className={`flex items-center justify-between p-3.5 rounded-xl border-2 transition-all ${
                            curr > 0
                              ? "border-emerald-500/50 bg-emerald-500/10"
                              : "border-white/[0.08] bg-white/[0.03] hover:border-white/15"
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${curr > 0 ? "bg-emerald-500/20" : "bg-white/[0.06]"}`}
                            >
                              <Zap
                                size={13}
                                className={
                                  curr > 0 ? "text-emerald-400" : "text-white/35"
                                }
                              />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-white">
                                {ex.name}
                              </p>
                              <p className="text-xs text-white/40">
                                £{ex.rate} per unit
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 bg-white/[0.06] border border-white/[0.08] rounded-lg p-1">
                            <button
                              type="button"
                              onClick={() => toggle(-1)}
                              disabled={curr === 0}
                              className="w-7 h-7 rounded-md hover:bg-white/10 text-white/50 hover:text-white flex items-center justify-center transition-all disabled:opacity-30 cursor-pointer"
                            >
                              <Minus size={12} />
                            </button>
                            <span className="w-5 text-center font-bold text-white text-sm tabular-nums">
                              {curr}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggle(1)}
                              className="w-7 h-7 rounded-md hover:bg-white/10 text-white/50 hover:text-white flex items-center justify-center transition-all cursor-pointer"
                            >
                              <Plus size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* STEP 4 — Schedule & Customer */}
            {step === 4 && (
              <div className="space-y-4">
                {/* Date & time */}
                <div className="bg-[#0B2D22] border border-white/[0.08] rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
                    <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em] flex items-center gap-2">
                      <Calendar size={12} className="text-emerald-500" /> Schedule
                    </p>
                    {data.schedule.date && (
                      <span className="text-xs font-bold text-[#10B981] bg-[#10B981]/10 border border-[#10B981]/20 px-3 py-1 rounded-full">
                        {new Date(data.schedule.date + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
                        {data.schedule.timeSlot ? ` · ${data.schedule.timeSlot === "Flexible" ? data.schedule.preferredTime || "Flexible" : data.schedule.timeSlot}` : ""}
                      </span>
                    )}
                  </div>

                  <div className="p-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest mb-3">Pick a date <span className="text-rose-400">*</span></p>
                      <BookingCalendar
                        selectedDate={data.schedule.date}
                        onDateSelect={(d) => set("schedule.date", d)}
                        bookedDates={bookedDates}
                      />
                      <FieldError msg={formErrors["schedule.date"]} />
                    </div>
                    <div className="space-y-4">
                      <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">Pick a time <span className="text-rose-400">*</span></p>
                      {/* Traditional Slots */}
                      <div>
                        <p className="text-[10px] font-bold text-white/50 uppercase tracking-widest mb-2">
                          Traditional Slots
                        </p>
                        <div className="grid grid-cols-3 gap-2">
                          {(() => {
                            const slots = [
                              {
                                value: "Morning",
                                label: "Morning",
                                sub: "8am–12pm",
                                limit: 12,
                              },
                              {
                                value: "Afternoon",
                                label: "Afternoon",
                                sub: "12pm–4pm",
                                limit: 16,
                              },
                              {
                                value: "Evening",
                                label: "Evening",
                                sub: "4pm–8pm",
                                limit: 20,
                              },
                            ];
                            const selectedDateStr = data.schedule.date;
                            let visible = slots;
                            if (selectedDateStr) {
                              const sel = new Date(
                                selectedDateStr + "T12:00:00",
                              );
                              const now = new Date();
                              if (
                                sel.getDate() === now.getDate() &&
                                sel.getMonth() === now.getMonth() &&
                                sel.getFullYear() === now.getFullYear()
                              ) {
                                const effHour =
                                  now.getMinutes() >= 30
                                    ? now.getHours() + 1
                                    : now.getHours();
                                visible = slots.filter(
                                  (s) => effHour < s.limit,
                                );
                              }
                            }
                            return visible.map((slot) => {
                              const isBooked =
                                selectedDateStr &&
                                bookedSlotsByDate[selectedDateStr]?.some((s) =>
                                  s.includes(slot.value),
                                );
                              const isSelected =
                                data.schedule.timeSlot === slot.value;
                              return (
                                <button
                                  key={slot.value}
                                  type="button"
                                  disabled={isBooked}
                                  onClick={() => {
                                    set("schedule.timeSlot", slot.value);
                                    set("schedule.preferredTime", "");
                                  }}
                                  className={`py-3 px-2 rounded-xl border-2 text-[10px] font-bold uppercase tracking-wider transition-all ${
                                    isSelected
                                      ? "border-emerald-500 bg-emerald-500 text-white shadow-md shadow-emerald-500/20"
                                      : isBooked
                                        ? "border-rose-400/30 bg-rose-500/10 text-rose-400/50 cursor-not-allowed"
                                        : "border-white/[0.08] bg-white/[0.03] text-white/50 hover:border-white/20 hover:text-white cursor-pointer"
                                  }`}
                                >
                                  {slot.label}
                                  <span
                                    className={`block text-[9px] mt-0.5 font-medium ${isSelected ? "text-white/30" : isBooked ? "text-rose-400" : "text-white/40"}`}
                                  >
                                    {isBooked ? "Booked" : slot.sub}
                                  </span>
                                </button>
                              );
                            });
                          })()}
                        </div>
                      </div>

                      {/* Flexible / specific time picker */}
                      <div className="border border-white/[0.08] rounded-xl p-4 space-y-4 bg-white/[0.02]">
                        <div>
                          <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em] flex items-center gap-2">
                            <Clock size={11} /> Specific time
                          </p>
                          <p className="text-[9px] text-white/30 mt-0.5">
                            8:00 AM – 8:00 PM · selects Flexible slot with your time
                          </p>
                        </div>

                        {/* Quick time buttons */}
                        <div className="grid grid-cols-4 gap-2">
                          {(() => {
                            const allTimes = [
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
                            const selectedDateStr = data.schedule.date;
                            const now = new Date();
                            const cutoff =
                              now.getHours() * 60 + now.getMinutes() + 30;
                            const isToday = (() => {
                              if (!selectedDateStr) return false;
                              const sel = new Date(
                                selectedDateStr + "T12:00:00",
                              );
                              return (
                                sel.getDate() === now.getDate() &&
                                sel.getMonth() === now.getMonth() &&
                                sel.getFullYear() === now.getFullYear()
                              );
                            })();
                            const bookingsOnDate = bookings.filter((b) => {
                              if (!b.schedule?.date) return false;
                              const d = new Date(b.schedule.date);
                              const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
                              return k === selectedDateStr;
                            });
                            const bookedRanges =
                              buildBookedRanges(bookingsOnDate);
                            const times = isToday
                              ? allTimes.filter((t) => {
                                  const [h, m] = t.split(":").map(Number);
                                  return h * 60 + m > cutoff;
                                })
                              : allTimes;
                            return times.map((time) => {
                              const isBooked = overlapsExistingRange(
                                time,
                                data.details.duration || 1,
                                bookedRanges,
                              );
                              const isSelected =
                                data.schedule.timeSlot === "Flexible" &&
                                data.schedule.preferredTime === time;
                              return (
                                <button
                                  key={time}
                                  type="button"
                                  disabled={isBooked}
                                  onClick={() => {
                                    set("schedule.timeSlot", "Flexible");
                                    set("schedule.preferredTime", time);
                                  }}
                                  className={`py-2 rounded-lg text-[10px] font-bold transition-all ${
                                    isSelected
                                      ? "border-2 border-emerald-500 bg-emerald-500 text-white shadow-md shadow-emerald-500/20"
                                      : isBooked
                                        ? "bg-rose-500/10 text-rose-400/50 cursor-not-allowed"
                                        : "bg-white/[0.04] text-white/50 hover:bg-white/10 hover:text-white cursor-pointer"
                                  }`}
                                >
                                  {time}
                                </button>
                              );
                            });
                          })()}
                        </div>

                        {/* Custom time input */}
                        <div className="border-t border-white/[0.08] pt-3 space-y-2">
                          <p className="text-[10px] font-black text-white/30 uppercase tracking-[0.15em]">
                            Custom time
                          </p>
                          <div className="flex gap-3 items-center">
                            <input
                              type="time"
                              min="08:00"
                              max="20:00"
                              value={
                                data.schedule.preferredTime &&
                                data.schedule.timeSlot === "Flexible"
                                  ? data.schedule.preferredTime.includes(":")
                                    ? data.schedule.preferredTime
                                    : "12:30"
                                  : ""
                              }
                              onChange={(e) => {
                                if (e.target.value) {
                                  set("schedule.timeSlot", "Flexible");
                                  set("schedule.preferredTime", e.target.value);
                                } else {
                                  set("schedule.preferredTime", "12:30");
                                  set("schedule.timeSlot", "Flexible");
                                }
                              }}
                              onBlur={(e) => {
                                if (!data.schedule.preferredTime) {
                                  set("schedule.preferredTime", "12:30");
                                  set("schedule.timeSlot", "Flexible");
                                }
                              }}
                              className="flex-1 p-2.5 rounded-xl bg-[#071D16] border border-white/10 focus:border-emerald-500/50 outline-none font-semibold text-sm text-white/70 transition-all"
                            />
                            <span className="text-[10px] font-bold text-white/50 whitespace-nowrap">
                              {data.schedule.preferredTime &&
                              data.schedule.timeSlot === "Flexible"
                                ? "✓ Selected"
                                : "Click to set"}
                            </span>
                          </div>
                          <p className="text-[9px] text-white/40">
                            💡 If left empty, defaults to 12:30 PM
                          </p>
                        </div>
                      </div>

                      <FieldError msg={formErrors["schedule.timeSlot"]} />

                      {/* Preferred arrival time hint for non-flexible traditional slots */}
                      {data.schedule.timeSlot &&
                        data.schedule.timeSlot !== "Flexible" && (
                          <div>
                            <label className="text-[10px] font-black text-white/30 uppercase tracking-[0.15em] mb-2 block">
                              Preferred Arrival Time (Optional)
                            </label>
                            <input
                              placeholder="e.g. 10:00 AM"
                              value={data.schedule.preferredTime || ""}
                              onChange={(e) =>
                                set("schedule.preferredTime", e.target.value)
                              }
                              className="w-full p-2.5 rounded-xl bg-[#071D16] border border-white/10 focus:outline-none focus:border-emerald-500/50 transition-all font-medium placeholder:text-white/30 text-sm"
                            />
                          </div>
                        )}
                    </div>
                  </div>
                  </div>
                </div>

                {/* Customer info */}
                <div className="bg-[#0B2D22] border border-white/[0.08] rounded-2xl p-5">
                  <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em] mb-4 flex items-center gap-2">
                    <User size={12} /> Customer information
                  </p>

                  {/* Search existing customers */}
                  <div className="mb-4 relative">
                    <Label>Search existing client</Label>
                    <div className="relative">
                      <Search
                        size={14}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35 pointer-events-none"
                      />
                      <input
                        type="text"
                        placeholder="Type name or email to find existing client…"
                        value={customerQuery}
                        onChange={(e) => {
                          setCustomerQuery(e.target.value);
                          setShowCustomerDrop(true);
                        }}
                        onFocus={() =>
                          customerResults.length > 0 &&
                          setShowCustomerDrop(true)
                        }
                        onBlur={() =>
                          setTimeout(() => setShowCustomerDrop(false), 200)
                        }
                        className="w-full h-9 pl-9 pr-3 text-sm border border-white/10 rounded-xl bg-[#071D16] text-white placeholder:text-white/30 focus:outline-none focus:border-emerald-500/50 transition"
                      />
                      {customerSearching && (
                        <RefreshCw
                          size={13}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 animate-spin"
                        />
                      )}
                    </div>
                    {showCustomerDrop && customerResults.length > 0 && (
                      <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-[#0B2D22] border border-white/10 rounded-xl shadow-lg overflow-hidden">
                        {customerResults.map((c, i) => (
                          <button
                            key={c._id || i}
                            type="button"
                            onMouseDown={() => pickCustomer(c)}
                            className="w-full text-left px-4 py-2.5 hover:bg-white/[0.06] text-sm border-b border-white/[0.06] last:border-0 flex items-center gap-3 transition-colors cursor-pointer"
                          >
                            <div className="w-7 h-7 rounded-full bg-emerald-500/20 flex items-center justify-center text-xs font-bold text-emerald-400 shrink-0">
                              {(c.firstName?.[0] || "?").toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="font-semibold text-white truncate">
                                {c.firstName} {c.lastName}
                              </p>
                              <p className="text-xs text-white/40 truncate">
                                {c.email}
                                {c.phone ? ` · ${c.phone}` : ""}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {showCustomerDrop &&
                      customerQuery.length >= 2 &&
                      customerResults.length === 0 &&
                      !customerSearching && (
                        <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-[#0B2D22] border border-white/10 rounded-xl shadow-lg px-4 py-3 text-xs text-white/40">
                          No existing client found — fill in details below
                        </div>
                      )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field
                      label="First name"
                      required
                      error={formErrors["customer.firstName"]}
                    >
                      <input
                        placeholder="Jane"
                        value={data.customer.firstName}
                        onChange={(e) =>
                          set("customer.firstName", e.target.value)
                        }
                        className={inputCls(formErrors["customer.firstName"])}
                      />
                    </Field>
                    <Field
                      label="Last name"
                      required
                      error={formErrors["customer.lastName"]}
                    >
                      <input
                        placeholder="Smith"
                        value={data.customer.lastName}
                        onChange={(e) =>
                          set("customer.lastName", e.target.value)
                        }
                        className={inputCls(formErrors["customer.lastName"])}
                      />
                    </Field>
                    <Field
                      label="Email address"
                      required
                      error={formErrors["customer.email"]}
                    >
                      <input
                        type="email"
                        placeholder="jane@example.com"
                        value={data.customer.email}
                        onChange={(e) => set("customer.email", e.target.value)}
                        className={inputCls(formErrors["customer.email"])}
                      />
                    </Field>
                    <Field
                      label="Phone number"
                      required
                      error={formErrors["customer.phone"]}
                    >
                      <input
                        type="tel"
                        placeholder="+44 7700 000000"
                        value={data.customer.phone}
                        onChange={(e) => set("customer.phone", e.target.value)}
                        className={inputCls(formErrors["customer.phone"])}
                      />
                    </Field>
                  </div>
                  <div className="mt-3">
                    <Field label="Notes (optional)">
                      <textarea
                        placeholder="Access instructions, special requirements…"
                        value={data.notes || ""}
                        onChange={(e) => set("notes", e.target.value)}
                        rows={3}
                        className="w-full px-3 py-2.5 text-sm border border-white/10 rounded-xl bg-[#071D16] text-white placeholder:text-white/30 focus:outline-none focus:border-emerald-500/50 transition resize-none"
                      />
                    </Field>
                  </div>
                </div>

                {formErrors._submit && (
                  <div className="flex items-center gap-2 p-3 bg-rose-500/10 border border-rose-400/30 rounded-lg text-sm text-rose-400">
                    <AlertCircle size={14} />
                    {formErrors._submit}
                  </div>
                )}
              </div>
            )}

            {/* Navigation */}
            <div className="flex items-center justify-between mt-5 pt-4 border-t border-white/[0.06]">
              <div>
                {step > 1 && (
                  <button
                    onClick={() => setStep((s) => s - 1)}
                    className="flex items-center gap-1.5 h-9 px-4 bg-white/5 border border-white/10 rounded-xl text-sm font-semibold text-white/70 hover:bg-white/10 hover:text-white transition-all"
                  >
                    <ChevronLeft size={15} /> Back
                  </button>
                )}
              </div>
              <div>
                {step < 4 ? (
                  <button
                    onClick={nextStep}
                    className="flex items-center gap-1.5 h-9 px-5 bg-emerald-500 rounded-xl text-sm font-bold text-white hover:bg-emerald-400 transition-all shadow-lg shadow-emerald-500/20"
                  >
                    Continue <ChevronRight size={15} />
                  </button>
                ) : (
                  <button
                    onClick={handleSubmit}
                    disabled={submitting}
                    className="flex items-center gap-1.5 h-9 px-5 bg-emerald-500 rounded-xl text-sm font-bold text-white hover:bg-emerald-400 transition-all shadow-lg shadow-emerald-500/20 disabled:opacity-50"
                  >
                    {submitting ? (
                      <RefreshCw size={14} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={14} />
                    )}
                    Create Booking
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* ── Summary sidebar ─────────────────────────────────────────── */}
          <div className="w-full lg:w-72 xl:w-80 shrink-0">
            <div className="sticky top-6 bg-[#0B2D22] border border-white/[0.08] rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/[0.06]">
                <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.15em]">
                  Booking Summary
                </p>
              </div>
              <div className="p-4 space-y-2.5">
                {[
                  { label: "Service", value: data.service || "—" },
                  { label: "Address", value: data.details.address || "—" },
                  { label: "Postcode", value: data.details.postcode || "—" },
                  { label: "Date", value: data.schedule.date || "—" },
                  { label: "Time", value: data.schedule.timeSlot || "—" },
                  {
                    label: "Customer",
                    value: data.customer.firstName
                      ? `${data.customer.firstName} ${data.customer.lastName}`.trim()
                      : "—",
                  },
                  {
                    label: "Billing",
                    value:
                      (data.payment?.billingType || "hourly") === "flat"
                        ? "Flat rate"
                        : `${data.details.duration}h hourly`,
                  },
                  { label: "Source", value: data.leadSource || "Organic" },
                ].map((r) => (
                  <div
                    key={r.label}
                    className="flex items-start justify-between gap-3"
                  >
                    <span className="text-[11px] text-white/35 shrink-0">
                      {r.label}
                    </span>
                    <span className="text-[11px] font-semibold text-white text-right max-w-40 wrap-break-word">
                      {r.value}
                    </span>
                  </div>
                ))}

                {(data.details.extras || []).length > 0 && (
                  <div className="pt-2 border-t border-white/[0.06]">
                    <p className="text-[10px] font-black text-white/30 uppercase tracking-[0.15em] mb-1.5">
                      Add-ons
                    </p>
                    {data.details.extras.map((e) => (
                      <div
                        key={e.name}
                        className="flex justify-between text-[11px] mb-1"
                      >
                        <span className="text-white/50">
                          {e.name} ×{e.qty}
                        </span>
                        <span className="font-semibold text-white">
                          £{((dynamicRates[clean(e.name || "")] || 0) * e.qty).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Coupon */}
              <div className="px-4 py-4 border-t border-white/[0.06]">
                <p className="text-[10px] font-black text-white/40 uppercase tracking-[0.12em] mb-2">Coupon / referral code</p>
                {couponApplied ? (
                  <div className="flex items-center justify-between bg-emerald-500/10 border border-emerald-500/20 rounded-xl px-3 py-2.5">
                    <div>
                      <span className="text-emerald-400 font-black text-sm">{couponApplied.code}</span>
                      <span className="text-emerald-400/70 text-xs font-bold ml-2">— {couponApplied.discountPercent}% off</span>
                    </div>
                    <button onClick={removeCoupon} className="text-[10px] font-bold text-white/30 hover:text-rose-400 transition-colors ml-3">Remove</button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={couponCode}
                      onChange={e => { setCouponCode(e.target.value.toUpperCase()); setCouponError(""); }}
                      onKeyDown={e => e.key === "Enter" && validateCoupon()}
                      placeholder="Enter code"
                      className="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white font-bold text-sm placeholder:text-white/20 focus:outline-none focus:border-emerald-500/50"
                    />
                    <button onClick={validateCoupon} disabled={couponLoading || !couponCode.trim()}
                      className="px-3 py-2 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-white font-black text-xs rounded-xl transition-all whitespace-nowrap">
                      {couponLoading ? "..." : "Apply"}
                    </button>
                  </div>
                )}
                {couponError && <p className="text-rose-400 text-xs font-bold mt-1.5">{couponError}</p>}
              </div>

              {/* Tax */}
              {tax.rate > 0 && (
                <label className="flex items-center justify-between gap-3 px-4 py-3 border-t border-white/[0.06] cursor-pointer">
                  <span className="text-xs font-bold text-white/70">
                    Add {tax.label} ({tax.rate}%)
                    {!tax.enabled && <span className="block text-[10px] text-white/35 font-medium">Tax is off in Settings; tick to add it to this booking</span>}
                  </span>
                  <input type="checkbox" checked={applyTax} onChange={(e) => setApplyTax(e.target.checked)} className="w-4 h-4 accent-emerald-500" />
                </label>
              )}

              {/* Total */}
              <div
                className={`px-4 py-4 border-t border-white/[0.06] ${noPaymentRequired ? "bg-emerald-500/10" : "bg-emerald-500"}`}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p
                      className={`text-[10px] font-black uppercase tracking-[0.12em] ${noPaymentRequired ? "text-emerald-400" : "text-white/60"}`}
                    >
                      Estimated Total
                    </p>
                    {couponApplied && (
                      <p className={`text-[10px] font-bold mt-0.5 ${noPaymentRequired ? "text-emerald-400/70" : "text-white/70"}`}>
                        {couponApplied.discountPercent}% discount applied
                      </p>
                    )}
                    <p
                      className={`text-2xl font-black tabular-nums mt-0.5 ${noPaymentRequired ? "text-emerald-400" : "text-white"}`}
                    >
                      £{createTotal.toFixed(2)}
                    </p>
                    {applyTax && taxAmount > 0 && (
                      <p className={`text-[10px] font-bold mt-0.5 ${noPaymentRequired ? "text-emerald-400/70" : "text-white/70"}`}>
                        Includes {tax.label} ({tax.rate}%) £{taxAmount.toFixed(2)}
                      </p>
                    )}
                  </div>
                  {noPaymentRequired && (
                    <span className="text-[10px] font-black text-emerald-400 bg-emerald-500/20 border border-emerald-500/30 px-2.5 py-1 rounded-full">
                      PAID
                    </span>
                  )}
                </div>
                {!noPaymentRequired && isRegularWithLink && (
                  <div className="mt-2 space-y-0.5 text-[11px] text-white/80">
                    {(() => {
                      // The service's own set-up fee (admin → Services), or the main one.
                      const setupFee = feeForService(baseSetupFee, findService(servicesList, data.service));
                      if (!setupFee?.enabled) return null;
                      const hours = Number(data.details?.duration) || 1;
                      const fee = Math.round((setupFee.per === "clean" ? setupFee.amount : setupFee.amount * hours) * 100) / 100;
                      return (
                        <p>+ {setupFee.label} £{fee.toFixed(2)}{setupFee.per === "clean" ? "" : ` (£${setupFee.amount.toFixed(2)}/hour × ${hours}h)`}, first clean only → first payment <b>£{(createTotal + fee).toFixed(2)}</b></p>
                      );
                    })()}
                    <p>Regular clean: the first payment saves their card; each following clean (£{createTotal.toFixed(2)}) is charged 24 hours before and confirmed then.</p>
                  </div>
                )}
                {!noPaymentRequired && (
                  <p className="text-[11px] text-white/50 mt-1">
                    Payment link sent by email on creation
                  </p>
                )}
              </div>
            </div>
          </div>
      </div>
    </div>
  );
};

export default NewBookingPage;
