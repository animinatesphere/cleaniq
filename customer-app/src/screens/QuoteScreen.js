// Get a Quote: the same three steps and look as booking (Your clean, When & where, Your details).
// On send, the server prices it from the price list and emails the quote straight away
// (routes/contact.js → utils/instantQuote.js). The customer accepts it from the email, confirms
// the date and time, and gets a payment link. Quotes are for one clean; regular cleans are booked.
import React, { useContext, useEffect, useRef, useState } from "react";
import {
  View, Text, StyleSheet, SafeAreaView, ScrollView, TextInput, TouchableOpacity,
  ActivityIndicator, Platform, ImageBackground, Image,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LinearGradient } from "expo-linear-gradient";
import {
  ChevronLeft, ChevronRight, CheckCircle2, Check, Minus, Plus, Send, MapPin, House, PawPrint, User, Mail, Phone, Repeat,
} from "lucide-react-native";
import { API_URL, AuthContext } from "../context/AuthContext";
import KeyboardSafeView from "../components/KeyboardSafeView";
import { C, cardShadow } from "../theme/flat";
import { U, PHOTOS, photoFor, useLayout } from "../theme/ui";
import { byLowestPrice, lowestPrice } from "../utils/serviceOrder";
import { TIME_SLOTS } from "../utils/slots";
import * as bookingData from "../utils/bookingData";
import { tc, tcs, themed, ts } from "../theme/dark";
import {
  bookingStyles as b, StepBar, SectionLabel, OptionPill, RoomStepper, extraIcon, recommendedHours, fmtHours,
  buildCalendar, dateStr, fmtDate, PARKING_OPTIONS, ACCESS_OPTIONS, SUPPLY_OPTIONS, SUPPLIES_PER_HOUR, MONTH_NAMES, DAY_LABELS,
} from "./BookingScreen";

const STEPS = ["Your clean", "When & where", "Your details"];
const MAX_HOURS = 12; // the most a quote can be for (server)
const HOUR_CHOICES = Array.from({ length: 21 }, (_, i) => 2 + i * 0.5);
// Keep these in step with QUOTE_OPTIONS in server/routes/contact.js.
const PROPERTY_TYPES = ["Studio", "Flat", "House", "Townhouse", "Bungalow"];
const OVEN_TYPES = ["Single oven", "Double oven", "Range oven"];
const ROOMS = [
  ["bedrooms", "Bedrooms", 8],
  ["bathrooms", "Bathrooms", 8],
  ["kitchens", "Kitchens", 4],
  ["livingRooms", "Living Room", 6],
  ["stairs", "Stairs and Landing", 6],
  ["cloakrooms", "Toilet / WC", 4],
  ["utilityRooms", "Utility rooms", 4],
  ["conservatories", "Conservatories", 4],
];
// Carpet and oven cleaning as a service of their own are fixed-price jobs: no hours.
const flatKindOf = (service) => {
  const n = String(service || "").toLowerCase();
  if (n.includes("carpet")) return "carpet";
  if (n.includes("oven")) return "oven";
  return null;
};
const gbp = (n) => `£${Number(n).toFixed(2)}`;
const round2 = (n) => Math.round(n * 100) / 100;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

const blankForm = (me) => ({
  service: "", oneOff: false, hours: 2, address: me?.address || "", postcode: me?.postcode || "", supplies: "",
  property: "", rooms: {}, hasPet: "", carpets: 0, ovenType: "",
  addons: {}, // { "Oven Cleaning": "Very dirty" }: the dirt level, or "" when it has none / isn't chosen yet
  parking: "", access: "", date: null, time: "",
  name: [me?.firstName, me?.lastName].filter(Boolean).join(" "), email: me?.email || "", phone: me?.phone || "",
  notes: "", consent: false, ref: "",
});

function Field({ Icon, label, ...props }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.input, props.multiline && { alignItems: "flex-start", minHeight: 96 }]}>
        {Icon ? <Icon size={16} color={tc(C.textMuted)} strokeWidth={2} style={{ marginRight: 10, marginTop: props.multiline ? 2 : 0 }} /> : null}
        <TextInput placeholderTextColor={tc(C.textMuted)} style={[styles.inputTxt, props.multiline && { minHeight: 80, textAlignVertical: "top" }]} {...props} />
      </View>
    </View>
  );
}

// ── Screen ───────────────────────────────────────────────────────────────────────────────
const QuoteScreen = ({ navigation }) => {
  const L = useLayout();
  const { customerInfo } = useContext(AuthContext);
  const [form, setForm] = useState(() => blankForm(customerInfo));
  const [services, setServices] = useState([]);
  const [servicesState, setServicesState] = useState("loading"); // loading | ready | error
  const [addons, setAddons] = useState([]); // [{ name, price, discountPercent, levels }]
  const [tax, setTax] = useState(null);
  const [step, setStep] = useState(0);
  const [hoursTouched, setHoursTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null); // { instant, email }
  const scrollRef = useRef(null);
  const now = new Date();
  const [cal, setCal] = useState({ y: now.getFullYear(), m: now.getMonth() });

  const loadServices = () => {
    setServicesState((st) => (st === "ready" ? st : "loading"));
    bookingData.load("services", (data) => {
      const bases = (Array.isArray(data) ? data : []).filter((s) => s.category === "Base").sort(byLowestPrice);
      setServices(bases);
      setServicesState(bases.length ? "ready" : "error");
    }).catch(() => setServicesState("error"));
  };
  useEffect(() => {
    loadServices();
    bookingData.load("tax", setTax).catch(() => {});
    // Extras with today's prices, dirt levels and % off (admin → Services).
    bookingData.load("quoteAddons", (list) => setAddons(Array.isArray(list) ? list : [])).catch(() => {});
    AsyncStorage.getItem("@cleaniq_saved_address").then((raw) => {
      if (!raw) return;
      const saved = JSON.parse(raw);
      setForm((f) => ({ ...f, address: f.address || saved.address || "", postcode: f.postcode || saved.postcode || "" }));
    }).catch(() => {});
  }, []);

  const set = (k, v) => { setError(""); setForm((f) => ({ ...f, [k]: v })); };
  const service = services.find((s) => s.name === form.service);
  const flat = flatKindOf(form.service);
  // "One-off Cleaning", like booking: Standard House Cleaning booked once (not a service of its own in admin).
  const standard = services.find((s) => /standard|regular/i.test(s.name) && !/one.?off/i.test(s.name));
  const hasRealOneOff = services.some((s) => /one.?off/i.test(s.name));
  const cards = services.flatMap((s) => (s === standard && !hasRealOneOff
    ? [s, { ...s, label: "One-off Cleaning", description: "A single clean, no contract", oneOff: true }] : [s]));
  const serviceLabel = form.oneOff ? "One-off Cleaning" : form.service;

  // Chosen extras, with the price after their % off.
  const chosen = flat ? [] : addons.filter((a) => form.addons[a.name] !== undefined).map((a) => {
    const level = a.levels.find((l) => l.name === form.addons[a.name]);
    return { ...a, level, needsLevel: a.levels.length > 0 && !level, now: round2((level ? level.price : a.price) * (1 - a.discountPercent / 100)) };
  });
  const extraMinutes = chosen.reduce((sum, a) => sum + (a.level?.minutes || 0), 0);

  // Same Best fit as booking, up to the most a quote can be for.
  const bestFit = Math.min(MAX_HOURS, recommendedHours(
    Object.fromEntries(ROOMS.map(([key, label]) => [label, form.rooms[key] || 0])), form.service, extraMinutes,
  ));
  useEffect(() => {
    if (!hoursTouched && bestFit) setForm((f) => (f.hours === bestFit ? f : { ...f, hours: bestFit }));
  }, [bestFit, hoursTouched]);
  const setHours = (h) => { setHoursTouched(true); set("hours", Math.min(MAX_HOURS, Math.max(2, h))); };

  const rate = Number(service?.rate) || 0;
  const suppliesCost = form.supplies === "Cleaniq" ? SUPPLIES_PER_HOUR * form.hours : 0;
  const net = round2(rate * form.hours + suppliesCost + chosen.reduce((sum, a) => sum + a.now, 0));
  const taxAmount = tax?.enabled ? round2((net * (Number(tax.rate) || 0)) / 100) : 0;
  const estimate = flat || !rate ? 0 : round2(net + taxAmount);
  const regularFrom = service && !flat && !form.oneOff && lowestPrice(service) < rate ? lowestPrice(service) : 0;

  const check = (n) => {
    const fail = (m) => { setError(m); return false; };
    if (n === 0) {
      if (!form.service) return fail("Please choose a service.");
      if (flat === "carpet" && !(form.carpets > 0)) return fail("Please tell us how many carpets / rooms to clean.");
      if (flat === "oven" && !form.ovenType) return fail("Please choose the type of oven.");
      if (!flat) {
        if (!Object.values(form.rooms).some((q) => q > 0)) return fail("Please add at least one room.");
        if (!form.hasPet) return fail("Please let us know if there are pets.");
        if (!form.supplies) return fail("Please choose who provides the cleaning supplies.");
        const missing = chosen.find((a) => a.needsLevel);
        if (missing) return fail(`Please choose how dirty it is for ${missing.name}.`);
      }
    }
    if (n === 1) {
      if (form.address.trim().length < 5) return fail("Please enter the full address of the property.");
      if (!POSTCODE_RE.test(form.postcode.trim())) return fail("Please enter a valid UK postcode, e.g. M1 1AA.");
    }
    if (n === 2) {
      if (form.name.trim().length < 2) return fail("Please enter your full name.");
      if (!EMAIL_RE.test(form.email.trim())) return fail("Please enter a valid email address.");
      if (!form.consent) return fail("Please tick the box so we can store your details and reply.");
    }
    setError("");
    return true;
  };

  const goTo = (n) => { setStep(n); scrollRef.current?.scrollTo({ y: 0, animated: false }); };
  const back = () => { setError(""); if (step > 0) goTo(step - 1); else navigation.goBack(); };
  const next = () => { if (check(step)) goTo(step + 1); };

  const submit = async () => {
    for (const n of [0, 1, 2]) if (!check(n)) { if (n !== step) goTo(n); return; }
    setSending(true);
    try {
      const res = await fetch(`${API_URL}/contact/quote-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service: form.service,
          hours: flat ? "" : form.hours,
          supplies: flat ? "" : form.supplies,
          property: form.property,
          ...(flat ? {} : form.rooms),
          hasPet: form.hasPet,
          carpets: flat === "carpet" ? form.carpets : null,
          extras: flat === "oven" ? { oven: true, ovenType: form.ovenType } : {},
          addons: chosen.map((a) => ({ name: a.name, level: a.level?.name || "" })),
          address: form.address, postcode: form.postcode,
          date: dateStr(form.date), time: form.time,
          name: form.name, email: form.email, phone: form.phone, ref: form.ref, consent: form.consent, website: "",
          notes: [form.oneOff && "One-off Cleaning", form.notes.trim(), form.parking && `Parking: ${form.parking}`, form.access && `Access: ${form.access}`].filter(Boolean).join("\n"),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.message || "Something went wrong. Please try again."); return; }
      setDone({ instant: Boolean(data.instantQuote), email: form.email.trim() });
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  // ── Done ──
  if (done) {
    const steps = done.instant
      ? ["Open the email and check your quote.", "Tap “Accept This Quote” and choose the date and time for your cleaner.", "We email you a secure payment link — your clean is confirmed once it's paid."]
      : ["Our team reviews your property details.", "We email your personalised quote — usually within a few hours.", "Happy with it? Accept it and pick your date and time."];
    return (
      <SafeAreaView style={styles.root}>
        <LinearGradient colors={tcs(["#0F6B4C", "#083d2b"], "bg")} style={styles.successHeader}>
          <View style={styles.successCircle}><CheckCircle2 size={52} color={tc("#fff")} strokeWidth={1.5} /></View>
          <Text style={styles.successTitle}>{done.instant ? "Your quote is in your inbox!" : "Quote request sent!"}</Text>
          <Text style={styles.successSub}>{done.instant ? "We've emailed your quote to" : "We've sent a confirmation to"} {done.email}</Text>
        </LinearGradient>
        <View style={styles.successBody}>
          <View style={[styles.card, cardShadow]}>
            <Text style={styles.cardTitle}>What happens next?</Text>
            {steps.map((t, i) => (
              <View key={t} style={styles.successStep}>
                <View style={styles.successNum}><Text style={styles.successNumTxt}>{i + 1}</Text></View>
                <Text style={styles.successStepTxt}>{t}</Text>
              </View>
            ))}
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={() => navigation.goBack()} activeOpacity={0.85}>
            <Text style={styles.primaryBtnTxt}>Back to Home</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const todayStr = dateStr(now);
  const moveMonth = (by) => setCal(({ y, m }) => { const d = new Date(y, m + by, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const firstMonth = cal.y === now.getFullYear() && cal.m === now.getMonth();
  const roomsLine = ROOMS.filter(([k]) => form.rooms[k] > 0).map(([k, label]) => `${form.rooms[k]} ${label.toLowerCase()}`).join(", ");
  const whenLine = form.date ? `${fmtDate(form.date)}${form.time ? `, ${form.time}` : ""}` : form.time ? `Any day, ${form.time}` : "Any date and time";

  return (
    <SafeAreaView style={b.root}>
      <ImageBackground source={form.service ? photoFor(form.service) : PHOTOS.hero} style={b.nHero} resizeMode="cover">
        <LinearGradient colors={["rgba(6,40,29,0.88)", "rgba(6,40,29,0.55)"]} style={b.nHeroShade}>
          <View style={[b.nHeroRow, L.frame]}>
            <TouchableOpacity onPress={back} style={[b.nBack, styles.heroBack]} accessibilityLabel="Back">
              <ChevronLeft size={21} color="#FFFFFF" />
            </TouchableOpacity>
            <View style={{ flex: 1, marginHorizontal: 12 }}>
              <Text style={b.nHeroTitle} numberOfLines={1}>Get a free quote</Text>
              <Text style={b.nHeroSub}>Step {step + 1} of {STEPS.length} · {STEPS[step]}</Text>
            </View>
          </View>
        </LinearGradient>
      </ImageBackground>
      <View style={[L.frame, { paddingHorizontal: L.gutter }]}><StepBar current={step} steps={STEPS} /></View>

      <KeyboardSafeView style={{ flex: 1 }}>
        <ScrollView ref={scrollRef} style={b.scroll} contentContainerStyle={[b.scrollContent, L.frame, { paddingHorizontal: L.gutter }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

          {/* ══ STEP 1: Your clean ══ */}
          {step === 0 && (
            <View style={b.stepBody}>
              <SectionLabel title="What type of cleaning?" sub="Select the service you need. Quote prices are for one clean." />
              {servicesState === "loading" && !services.length && (
                <View style={b.svcState}><ActivityIndicator color={tc(C.primary)} /><Text style={b.svcStateTxt}>Loading services…</Text></View>
              )}
              {servicesState === "error" && !services.length && (
                <View style={b.svcState}>
                  <Text style={b.svcStateTxt}>We couldn't load our services. Check your connection and try again.</Text>
                  <TouchableOpacity style={b.svcRetry} onPress={loadServices} activeOpacity={0.85}><Text style={b.svcRetryTxt}>Try again</Text></TouchableOpacity>
                </View>
              )}
              {cards.map((s) => {
                const on = form.service === s.name && form.oneOff === !!s.oneOff;
                return (
                  <TouchableOpacity key={s.label || s.name} style={[b.svcRow, on && b.svcRowOn, on && ts({ borderColor: U.green })]} onPress={() => { setError(""); setForm((f) => ({ ...f, service: s.name, oneOff: !!s.oneOff })); }} activeOpacity={0.85} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                    <Image source={photoFor(s.name)} style={b.nSvcPhoto} resizeMode="cover" />
                    <View style={b.svcMid}>
                      <Text style={[b.svcName, on && ts({ color: U.green })]}>{s.label || s.name}</Text>
                      {!!s.description && <Text style={b.svcSub}>{s.description}</Text>}
                    </View>
                    <View style={b.svcRight}>
                      {Number(s.rate) > 0 && <Text style={[b.svcRate, on && ts({ color: U.green })]}>{gbp(s.rate)}{flatKindOf(s.name) ? "" : "/hr"}</Text>}
                      {on ? <View style={[b.svcCheckBox, ts({ backgroundColor: U.green })]}><Check size={11} color={tc("#fff")} strokeWidth={3} /></View> : <View style={b.svcCheckEmpty} />}
                    </View>
                  </TouchableOpacity>
                );
              })}
              {regularFrom > 0 && (
                <TouchableOpacity style={styles.regular} onPress={() => navigation.navigate("Booking", { service: form.service })} activeOpacity={0.85} accessibilityRole="button">
                  <Repeat size={18} color={tc(U.green)} strokeWidth={2.2} />
                  <Text style={styles.regularTxt}>Want it regularly? From {gbp(regularFrom)}/hr when you book repeat cleans.</Text>
                  <ChevronRight size={17} color={tc(U.green)} />
                </TouchableOpacity>
              )}

              {(Array.isArray(service?.spec) ? service.spec : []).some((r) => r?.title || r?.text) && (
                <View style={b.specBox}>
                  <Text style={b.specKicker}>WHAT'S INCLUDED</Text>
                  {service.spec.filter((r) => r?.title || r?.text).map((r, i) => (
                    <View key={i} style={b.specRow}>
                      <View style={b.specTick}><Check size={11} color={tc("#fff")} strokeWidth={3} /></View>
                      <Text style={b.specTxt}>{!!r.title && <Text style={b.specTitle}>{r.title}{r.text ? ": " : ""}</Text>}{r.text}</Text>
                    </View>
                  ))}
                </View>
              )}

              {flat === "carpet" && (
                <>
                  <SectionLabel title="How many carpets / rooms?" sub="Fixed price per carpet or room, no hourly charge" />
                  <View style={[b.roomsCard, cardShadow]}><RoomStepper label="Carpets / rooms" value={form.carpets} max={20} onChange={(v) => set("carpets", v)} /></View>
                </>
              )}
              {flat === "oven" && (
                <>
                  <SectionLabel title="Which oven?" sub="Fixed price for your type of oven, no hourly charge" />
                  <View style={b.pillWrap}>{OVEN_TYPES.map((t) => <OptionPill key={t} label={t} selected={form.ovenType === t} onPress={() => set("ovenType", t)} />)}</View>
                </>
              )}

              {!flat && (
                <>
                  <SectionLabel title="Your home" sub="So we can suggest the right time" />
                  <View style={b.pillWrap}>
                    {PROPERTY_TYPES.map((t) => <OptionPill key={t} label={t} selected={form.property === t} onPress={() => set("property", form.property === t ? "" : t)} />)}
                  </View>
                  <View style={[b.roomsCard, cardShadow]}>
                    {ROOMS.map(([key, label, max], i) => (
                      <React.Fragment key={key}>
                        {i > 0 && <View style={b.roomDivider} />}
                        <RoomStepper label={label} value={form.rooms[key] || 0} max={max} onChange={(v) => set("rooms", { ...form.rooms, [key]: v })} />
                      </React.Fragment>
                    ))}
                  </View>

                  <SectionLabel title="Any pets at home?" />
                  <View style={b.petRow}>
                    {["Yes", "No"].map((v) => {
                      const on = form.hasPet === v;
                      return (
                        <TouchableOpacity key={v} style={[b.petCard, on && b.petCardOn]} onPress={() => set("hasPet", v)} activeOpacity={0.85} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                          <PawPrint size={22} color={tc(on ? C.primary : C.textMuted)} strokeWidth={1.8} />
                          <Text style={[b.petLabel, on && ts({ color: C.primary })]}>{v}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <SectionLabel title="How many hours?" sub={bestFit ? `Best fit for your home: ${fmtHours(bestFit)}. You can change it.` : "Minimum 2 hours"} />
                  <View style={[b.durationCard, cardShadow]}>
                    <TouchableOpacity style={[b.durationBtn, form.hours <= 2 && b.durationBtnOff]} onPress={() => setHours(form.hours - 0.5)} disabled={form.hours <= 2} accessibilityLabel="Less time">
                      <Minus size={20} color={tc(form.hours <= 2 ? C.textMuted : C.primary)} strokeWidth={2.5} />
                    </TouchableOpacity>
                    <View style={b.durationCenter}>
                      <Text style={b.durationNum}>{fmtHours(form.hours)}</Text>
                      {form.hours === bestFit && <View style={b.bestFit}><Text style={b.bestFitTxt}>BEST FIT</Text></View>}
                      {rate > 0 && <Text style={b.durationEst}>Est. <Text style={ts({ color: C.primary, fontWeight: "800" })}>{gbp(rate * form.hours)}</Text></Text>}
                    </View>
                    <TouchableOpacity style={[b.durationBtn, form.hours >= MAX_HOURS && b.durationBtnOff]} onPress={() => setHours(form.hours + 0.5)} disabled={form.hours >= MAX_HOURS} accessibilityLabel="More time">
                      <Plus size={20} color={tc(form.hours >= MAX_HOURS ? C.textMuted : C.primary)} strokeWidth={2.5} />
                    </TouchableOpacity>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={b.hourChips}>
                    {HOUR_CHOICES.map((h) => {
                      const on = form.hours === h;
                      return (
                        <TouchableOpacity key={h} style={[b.hourChip, on && b.hourChipOn]} onPress={() => setHours(h)} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={`${fmtHours(h)}${h === bestFit ? ", best fit" : ""}`}>
                          {h === bestFit && <View style={b.hourChipBadge}><Text style={b.hourChipBadgeTxt}>BEST FIT</Text></View>}
                          <Text style={[b.hourChipTxt, on && b.hourChipTxtOn]}>{fmtHours(h).replace(" hrs", "h").replace(" hr", "h").replace(" mins", "m")}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>

                  <SectionLabel title="Cleaning supplies?" sub="We don't provide cleaning equipment (such as a vacuum cleaner and mop), so please have it ready at the property." />
                  {SUPPLY_OPTIONS.map((o) => {
                    const on = form.supplies === o.id;
                    return (
                      <TouchableOpacity key={o.id} style={[b.supplyCard, on && b.supplyCardOn, cardShadow]} onPress={() => set("supplies", o.id)} activeOpacity={0.85} accessibilityRole="radio" accessibilityState={{ selected: on }}>
                        <View style={[b.supplyIcon, on && b.supplyIconOn]}><o.Icon size={20} color={tc(on ? C.primary : C.textMuted)} /></View>
                        <View style={{ flex: 1, marginLeft: 14 }}>
                          <Text style={[b.supplyLabel, on && ts({ color: C.primary })]}>{o.label}</Text>
                          <Text style={b.supplySub}>{o.id === "Cleaniq" ? `+ ${gbp(SUPPLIES_PER_HOUR)} per hour of your clean` : o.sub}</Text>
                        </View>
                        <View style={[b.supplyCheck, on && b.supplyCheckOn]}>{on && <Check size={12} color={tc(C.primary)} strokeWidth={3} />}</View>
                      </TouchableOpacity>
                    );
                  })}

                  {addons.length > 0 && (
                    <>
                      <SectionLabel title="Add extras" sub="Cheaper when you add them to your clean" />
                      <View style={[b.extrasCard, cardShadow]}>
                        {addons.map((a, i) => {
                          const on = form.addons[a.name] !== undefined;
                          const Icon = extraIcon(a.name);
                          const off = (p) => gbp(p * (1 - a.discountPercent / 100));
                          const from = a.levels.length ? Math.min(...a.levels.map((l) => l.price)) : a.price;
                          const toggle = () => {
                            const nextAddons = { ...form.addons };
                            if (on) delete nextAddons[a.name]; else nextAddons[a.name] = "";
                            set("addons", nextAddons);
                          };
                          return (
                            <React.Fragment key={a.name}>
                              {i > 0 && <View style={b.extraDivider} />}
                              <TouchableOpacity style={b.extraRow} onPress={toggle} activeOpacity={0.85} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${a.name}, ${a.discountPercent}% off with your clean`}>
                                <View style={[b.extraIconBox, on && b.extraIconBoxOn]}><Icon size={16} color={tc(on ? C.primary : C.textMuted)} strokeWidth={1.8} /></View>
                                <View style={b.extraMid}>
                                  <Text style={[b.extraName, on && ts({ color: C.primary })]}>{a.name}</Text>
                                  <Text style={b.extraPrice}>{a.levels.length ? "from " : ""}<Text style={styles.was}>{gbp(from)}</Text> {off(from)}</Text>
                                  {a.discountPercent > 0 && <Text style={styles.save}>{a.discountPercent}% off with your clean</Text>}
                                </View>
                                <View style={[styles.checkbox, on && styles.checkboxOn]}>{on && <Check size={14} color={tc("#fff")} strokeWidth={3.5} />}</View>
                              </TouchableOpacity>
                              {on && a.levels.length > 0 && (
                                <View style={b.levelWrap}>
                                  <Text style={b.levelAsk}>How dirty is it?</Text>
                                  <View style={b.levelRow}>
                                    {a.levels.map((l) => {
                                      const picked = form.addons[a.name] === l.name;
                                      return (
                                        <TouchableOpacity key={l.name} style={[b.levelChip, picked && b.levelChipOn]} onPress={() => set("addons", { ...form.addons, [a.name]: l.name })} accessibilityRole="radio" accessibilityState={{ selected: picked }}>
                                          <Text style={[b.levelTxt, picked && b.levelTxtOn]}>{l.name}</Text>
                                          <Text style={[b.levelPrice, picked && b.levelTxtOn]}>{off(l.price)}</Text>
                                        </TouchableOpacity>
                                      );
                                    })}
                                  </View>
                                </View>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </View>
                    </>
                  )}
                </>
              )}
            </View>
          )}

          {/* ══ STEP 2: When & where ══ */}
          {step === 1 && (
            <View style={b.stepBody}>
              <SectionLabel title="Where are we cleaning?" sub="Enter the full property address" />
              <View style={[b.inputCard, cardShadow]}>
                <View style={b.inputRow}>
                  <House size={16} color={tc(C.primary)} />
                  <TextInput style={b.inputField} placeholder="Full address" placeholderTextColor={tc(C.textMuted)} value={form.address} onChangeText={(v) => set("address", v)} autoCapitalize="words" textContentType="fullStreetAddress" />
                </View>
                <View style={b.inputDivider} />
                <View style={b.inputRow}>
                  <MapPin size={16} color={tc(C.textMuted)} />
                  <TextInput style={b.inputField} placeholder="Postcode" placeholderTextColor={tc(C.textMuted)} value={form.postcode} onChangeText={(v) => set("postcode", v.toUpperCase())} autoCapitalize="characters" textContentType="postalCode" />
                </View>
              </View>

              <SectionLabel title="Parking available?" sub="Optional" />
              <View style={b.pillWrap}>{PARKING_OPTIONS.map((p) => <OptionPill key={p} label={p} selected={form.parking === p} onPress={() => set("parking", form.parking === p ? "" : p)} />)}</View>

              <SectionLabel title="How will we access?" sub="Optional" />
              <View style={b.pillWrap}>{ACCESS_OPTIONS.map((a) => <OptionPill key={a} label={a} selected={form.access === a} onPress={() => set("access", form.access === a ? "" : a)} />)}</View>

              <SectionLabel title="Pick a date" sub="Optional. You confirm the exact date and time when you accept your quote." />
              <View style={[b.calCard, cardShadow]}>
                <View style={b.calNav}>
                  <TouchableOpacity style={[b.calNavBtn, firstMonth && { opacity: 0.4 }]} onPress={() => moveMonth(-1)} disabled={firstMonth} accessibilityLabel="Previous month"><ChevronLeft size={18} color={tc(C.textMed)} /></TouchableOpacity>
                  <Text style={b.calMonth}>{MONTH_NAMES[cal.m]} {cal.y}</Text>
                  <TouchableOpacity style={b.calNavBtn} onPress={() => moveMonth(1)} accessibilityLabel="Next month"><ChevronRight size={18} color={tc(C.textMed)} /></TouchableOpacity>
                </View>
                <View style={b.calDaysHeader}>{DAY_LABELS.map((d) => <Text key={d} style={b.calDayLbl}>{d}</Text>)}</View>
                <View style={b.calGrid}>
                  {buildCalendar(cal.y, cal.m).map((d, i) => {
                    if (!d) return <View key={`e-${i}`} style={b.calCell} />;
                    const key = dateStr(d);
                    const off = key <= todayStr; // quotes start from tomorrow
                    const on = key === dateStr(form.date);
                    return (
                      <TouchableOpacity key={key} style={[b.calCell, on && b.calCellSel]} onPress={() => set("date", on ? null : d)} disabled={off} activeOpacity={0.75}>
                        <Text style={[b.calCellTxt, on && b.calCellTxtSel, off && b.calCellTxtPast]}>{d.getDate()}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <SectionLabel title="Start time" sub="Optional" />
              <View style={b.timeGrid}>
                {["", ...TIME_SLOTS].map((t) => {
                  const on = form.time === t;
                  return (
                    <TouchableOpacity key={t || "any"} style={[b.timeChip, on && b.timeChipOn]} onPress={() => set("time", t)} activeOpacity={0.8}>
                      <Text style={[b.timeChipTxt, on && b.timeChipTxtOn]}>{t || "Any time"}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <SectionLabel title="Special instructions" sub="Anything specific we should know?" />
              <TextInput style={b.textarea} placeholder="e.g. Focus on kitchen, skip spare room..." placeholderTextColor={tc(C.textMuted)} value={form.notes} onChangeText={(v) => set("notes", v)} multiline numberOfLines={4} maxLength={1800} textAlignVertical="top" />
            </View>
          )}

          {/* ══ STEP 3: Your details ══ */}
          {step === 2 && (
            <View style={b.stepBody}>
              <SectionLabel title="Check your quote" />
              <View style={[b.reviewCard, cardShadow]}>
                {[
                  ["Your clean", 0, [
                    serviceLabel,
                    flat === "carpet" ? `${form.carpets} carpets / rooms` : flat === "oven" ? form.ovenType : fmtHours(form.hours),
                    !flat && [form.property, roomsLine].filter(Boolean).join(": "),
                    !flat && (form.supplies === "Cleaniq" ? "Cleaniq Services brings supplies" : "You provide supplies"),
                    chosen.map((a) => `${a.name}${a.level ? ` (${a.level.name.toLowerCase()})` : ""}`).join(", "),
                  ]],
                  ["When & where", 1, [whenLine, [form.address.trim(), form.postcode.trim()].filter(Boolean).join(", ")]],
                ].map(([title, to, lines]) => (
                  <View key={title} style={b.reviewBlock}>
                    <View style={b.reviewHead}>
                      <Text style={b.reviewTitle}>{title}</Text>
                      <TouchableOpacity onPress={() => { setError(""); goTo(to); }} accessibilityRole="button" accessibilityLabel={`Edit ${title}`}><Text style={b.reviewEdit}>Edit</Text></TouchableOpacity>
                    </View>
                    {lines.filter(Boolean).map((l) => <Text key={l} style={b.reviewLine}>{l}</Text>)}
                  </View>
                ))}
              </View>

              {estimate > 0 && (
                <View style={[b.summaryCard, cardShadow]}>
                  <View style={b.summaryBody}>
                    {[
                      [`${fmtHours(form.hours)} x ${gbp(rate)}/hr`, rate * form.hours],
                      ...chosen.map((a) => [`${a.name} (${a.discountPercent}% off)`, a.now]),
                      ...(suppliesCost ? [["Cleaning supplies", suppliesCost]] : []),
                      ...(taxAmount ? [[`${tax.label || "VAT"} (${tax.rate}%)`, taxAmount]] : []),
                    ].map(([k, v]) => (
                      <View key={k} style={b.summaryLine}><Text style={b.summaryKey}>{k}</Text><Text style={b.summaryVal}>{gbp(v)}</Text></View>
                    ))}
                  </View>
                  <View style={b.summaryFooter}><Text style={b.summaryTotalLbl}>Estimated total</Text><Text style={b.summaryTotalAmt}>{gbp(estimate)}</Text></View>
                </View>
              )}

              <SectionLabel title="Where should we send your quote?" sub="Free and no obligation. Your emailed quote has the final price." />
              <View>
                <Field Icon={User} label="Full name *" value={form.name} onChangeText={(v) => set("name", v)} placeholder="John Smith" autoCapitalize="words" textContentType="name" />
                <Field Icon={Mail} label="Email address *" value={form.email} onChangeText={(v) => set("email", v)} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" />
                <Field Icon={Phone} label="Phone number" value={form.phone} onChangeText={(v) => set("phone", v)} placeholder="07700 900000" keyboardType="phone-pad" textContentType="telephoneNumber" />
                <Field label="Referral code" value={form.ref} onChangeText={(v) => set("ref", v.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="Optional" autoCapitalize="characters" autoCorrect={false} />
                <TouchableOpacity style={styles.consent} onPress={() => set("consent", !form.consent)} activeOpacity={0.85} accessibilityRole="checkbox" accessibilityState={{ checked: form.consent }}>
                  <View style={[styles.checkbox, form.consent && styles.checkboxOn]}>{form.consent && <Check size={14} color={tc("#fff")} strokeWidth={3.5} />}</View>
                  <Text style={styles.consentTxt}>I agree that Cleaniq Services can store my details so they can reply to my enquiry.</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
          <View style={{ height: 24 }} />
        </ScrollView>

        <View style={styles.footer}>
          <View style={L.frame}>
            {error ? <View style={styles.errorBox} accessibilityRole="alert"><Text style={styles.errorTxt}>{error}</Text></View> : null}
            {estimate > 0 && (
              <View style={b.nTotalRow}><Text style={b.nTotalLbl} numberOfLines={1}>{fmtHours(form.hours)} · estimate</Text><Text style={b.nTotal}>{gbp(estimate)}</Text></View>
            )}
            <TouchableOpacity onPress={step < 2 ? next : submit} disabled={sending} style={[styles.primaryBtn, { marginTop: 6 }, sending && { opacity: 0.65 }]} activeOpacity={0.85}>
              {sending ? <ActivityIndicator size="small" color={tc("#fff")} /> : (
                <View style={styles.btnRow}>
                  {step === 2 && <Send size={17} color={tc("#fff")} strokeWidth={2.4} />}
                  <Text style={styles.primaryBtnTxt}>{step < 2 ? "Continue" : "Get my quote"}</Text>
                  {step < 2 && <ChevronRight size={18} color={tc("#fff")} />}
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardSafeView>
    </SafeAreaView>
  );
};

const styles = themed(StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.surfaceAlt },
  label:  { fontSize: 11, fontWeight: "800", color: C.textMuted, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 7 },
  input:    { flexDirection: "row", alignItems: "center", backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, borderRadius: 14, paddingHorizontal: 14, minHeight: 52 },
  inputTxt: { flex: 1, fontSize: 16, color: C.textDark, fontWeight: "600", paddingVertical: 12 },
  checkbox:   { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: C.borderDark, alignItems: "center", justifyContent: "center" },
  checkboxOn: { backgroundColor: C.primary, borderColor: C.primary },
  consent:    { flexDirection: "row", gap: 12, alignItems: "flex-start", backgroundColor: C.surface, borderRadius: 14, padding: 14, marginTop: 4 },
  consentTxt: { flex: 1, fontSize: 13, color: C.textMed, lineHeight: 19 },
  errorTxt: { color: C.error, fontSize: 13, fontWeight: "700", textAlign: "center" },
  primaryBtn: { backgroundColor: C.primary, borderRadius: 999, height: 52, alignItems: "center", justifyContent: "center", paddingHorizontal: 18 },
  primaryBtnTxt: { color: "#fff", fontSize: 15, fontWeight: "800" },
  btnRow:     { flexDirection: "row", alignItems: "center", gap: 8 },
  card:      { backgroundColor: C.surface, borderRadius: 20, padding: 20, marginBottom: 20 },
  cardTitle: { fontSize: 15, fontWeight: "800", color: C.textDark, marginBottom: 16 },
  successHeader: { alignItems: "center", paddingTop: Platform.OS === "android" ? 60 : 70, paddingBottom: 44, paddingHorizontal: 28 },
  successCircle: { width: 88, height: 88, borderRadius: 44, backgroundColor: "rgba(255,255,255,0.15)", alignItems: "center", justifyContent: "center", marginBottom: 18 },
  successTitle:  { fontSize: 22, fontWeight: "900", color: "#fff", marginBottom: 8, textAlign: "center" },
  successSub:    { fontSize: 13, color: "rgba(255,255,255,0.8)", textAlign: "center", lineHeight: 20 },
  successBody:   { flex: 1, padding: 20 },
  successStep:   { flexDirection: "row", alignItems: "center", marginBottom: 14 },
  successNum:    { width: 26, height: 26, borderRadius: 13, backgroundColor: C.primaryLight, alignItems: "center", justifyContent: "center", marginRight: 12 },
  successNumTxt: { fontSize: 12, fontWeight: "800", color: C.primary },
  successStepTxt: { fontSize: 14, color: C.textMed, fontWeight: "500", flex: 1, lineHeight: 20 },
  errorBox: { backgroundColor: C.errorBg, borderRadius: 12, padding: 12, marginBottom: 10 },
  footer: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: Platform.OS === "ios" ? 8 : 14, backgroundColor: C.surface, borderTopWidth: 1, borderTopColor: C.border },
  heroBack: { backgroundColor: "rgba(255,255,255,0.18)", borderWidth: 1, borderColor: "rgba(255,255,255,0.28)" },
  regular: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: U.mint, borderRadius: 14, padding: 14 },
  regularTxt: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: "700", color: U.green },
  was: { textDecorationLine: "line-through" },
  save: { fontSize: 12, fontWeight: "700", color: C.success, marginTop: 2 },
}));

export default QuoteScreen;
