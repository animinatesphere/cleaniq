// The website homepage's sections on the app's home screen: free time, how it works, why us, our
// work (moves by itself), areas, questions and a last "Book" band. Words live in utils/homeContent.js.
import { useEffect, useState } from "react";
import { View, Text, Image, TouchableOpacity, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { ArrowRight, ChevronDown, ChevronUp, Heart, MapPin, MousePointerClick, SprayCan, Star } from "lucide-react-native";
import AutoScroller from "./AutoScroller";
import { API_URL } from "../context/AuthContext";
import { fetchWithTimeout } from "../utils/bookingData";
import { FREE_TIME, STEPS, TRUST, WORK, AREAS, FAQS, HERO_PHOTOS, GOOGLE_REVIEWS } from "../utils/homeContent";

const ICONS = [Heart, SprayCan, MousePointerClick];

function BookButton({ onPress }) {
  return (
    <TouchableOpacity style={S.btn} onPress={onPress} accessibilityRole="button">
      <Text style={S.btnTxt}>Book in 60 seconds</Text><ArrowRight size={18} color="#fff" strokeWidth={2.6} />
    </TouchableOpacity>
  );
}

export default function HomeWebsiteSections({ L, gutter, onBook }) {
  const [open, setOpen] = useState(-1);
  // The latest reviews from our Google profile, word for word (the saved ones until they load).
  const [reviews, setReviews] = useState(GOOGLE_REVIEWS);
  useEffect(() => {
    let alive = true;
    fetchWithTimeout(`${API_URL}/reviews/google`).then((x) => (x.status === 200 ? x.json() : null))
      .then((d) => {
        const latest = (d?.reviews || []).filter((x) => x.text).slice(0, 6);
        if (alive && latest.length) setReviews(latest);
      }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const pad = [L.frame, { paddingHorizontal: gutter }];
  return (
    <>
      <View style={pad}>
        <View style={[S.photoCard, { marginTop: 34 }]}>
          <Image source={FREE_TIME.photo} style={S.freePhoto} resizeMode="cover" />
          <View style={{ padding: 20 }}>
            <Text style={S.h2in}>{FREE_TIME.title}</Text>
            <Text style={S.p}>{FREE_TIME.text}</Text>
          </View>
        </View>

        <Text style={S.h2}>Book a cleaner in 3 steps</Text>
        {STEPS.map(([t, d], i) => (
          <View key={t} style={S.step}>
            <View style={{ alignItems: "center" }}>
              <View style={S.num}><Text style={S.numTxt}>{i + 1}</Text></View>
              {i < STEPS.length - 1 && <View style={S.line} />}
            </View>
            <View style={{ flex: 1, paddingBottom: i < STEPS.length - 1 ? 22 : 0 }}>
              <Text style={S.h3}>{t}</Text><Text style={S.p}>{d}</Text>
            </View>
          </View>
        ))}

        <Text style={S.h2}>Cleaners you can trust to get the job done right!</Text>
        <View style={S.box}>
          {TRUST.map(([t, d], i) => {
            const Icon = ICONS[i];
            return (
              <View key={t} style={[S.trust, i > 0 && S.divider]}>
                <View style={S.icon}><Icon size={19} color="#6EE7B7" /></View>
                <View style={{ flex: 1 }}><Text style={S.h3}>{t}</Text><Text style={S.p}>{d}</Text></View>
              </View>
            );
          })}
        </View>

        <Text style={[S.h2, { marginBottom: 4 }]}>Our work</Text>
        <Text style={[S.p, { marginTop: 0, marginBottom: 14 }]}>Real photos from homes our cleaners have cleaned in Manchester.</Text>
      </View>
      <AutoScroller items={WORK} itemWidth={260} gutter={gutter} keyOf={(w) => w.label} label="Our work"
        renderItem={(w) => (
          <View style={S.work}>
            <Image source={w.image} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} resizeMode="cover" accessibilityLabel={`${w.label} after a clean by Cleaniq Services`} />
            <LinearGradient colors={["rgba(4,19,14,0)", "rgba(4,19,14,0.8)"]} locations={[0.5, 1]} style={StyleSheet.absoluteFill} />
            <Text style={S.workTxt}>{w.label}</Text>
          </View>
        )} />

      {reviews.length > 0 && (
        <>
          <View style={pad}><Text style={S.h2}>What our customers say</Text></View>
          <AutoScroller key={reviews.length} items={reviews} itemWidth={280} gutter={gutter} keyOf={(x) => x.name} label="Google reviews"
            renderItem={(x) => (
              <View style={S.review}>
                <View style={{ flexDirection: "row", gap: 3 }} accessibilityLabel={`${x.rating} out of 5 stars`}>{Array.from({ length: Math.round(x.rating || 0) }, (_, i) => <Star key={i} size={15} color="#6EE7B7" fill="#6EE7B7" />)}</View>
                <Text style={[S.p, { flex: 1, marginTop: 10 }]} numberOfLines={6}>{x.text}</Text>
                <Text style={S.h3} numberOfLines={1}>{x.name}</Text>
                <Text style={S.small}>Google review{x.when ? ` · ${x.when}` : ""}</Text>
              </View>
            )} />
        </>
      )}

      <View style={pad}>
        <Text style={S.h2}>Areas we cover</Text>
        <View style={S.areas}>
          {AREAS.map((a) => <View key={a} style={S.area}><MapPin size={13} color="#6EE7B7" /><Text style={S.areaTxt}>{a}</Text></View>)}
        </View>

        <Text style={S.h2}>Common questions</Text>
        <View style={S.box}>
          {FAQS.map(([q, a], i) => {
            const on = open === i;
            const Icon = on ? ChevronUp : ChevronDown;
            return (
              <View key={q} style={i > 0 && S.divider}>
                <TouchableOpacity style={S.q} onPress={() => setOpen(on ? -1 : i)} accessibilityRole="button" accessibilityState={{ expanded: on }}>
                  <Text style={S.qTxt}>{q}</Text><Icon size={18} color="#6EE7B7" />
                </TouchableOpacity>
                {on && <Text style={[S.p, { marginTop: 0, paddingBottom: 16 }]}>{a}</Text>}
              </View>
            );
          })}
        </View>

        <View style={S.band}>
          <Image source={HERO_PHOTOS[2]} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} resizeMode="cover" />
          <LinearGradient colors={["rgba(4,19,14,0.45)", "rgba(4,19,14,0.92)"]} style={StyleSheet.absoluteFill} />
          <Text style={S.bandTitle}>Ready for a clean home?</Text>
          <Text style={[S.p, { color: "#E2E8F0" }]}>Book a vetted local cleaner in 60 seconds.</Text>
          <BookButton onPress={onBook} />
        </View>
      </View>
    </>
  );
}

const S = StyleSheet.create({
  h2: { color: "#fff", fontSize: 22, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4, marginTop: 36, marginBottom: 16 },
  h2in: { color: "#fff", fontSize: 22, lineHeight: 27, fontWeight: "800", letterSpacing: -0.4 },
  h3: { color: "#fff", fontSize: 16, fontWeight: "800" },
  p: { color: "#CBD5E1", fontSize: 14, lineHeight: 21, marginTop: 5 },
  photoCard: { borderRadius: 24, overflow: "hidden", backgroundColor: "#0B2219" },
  freePhoto: { width: "100%", height: 210 },
  step: { flexDirection: "row", gap: 14 },
  num: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#10B981", alignItems: "center", justifyContent: "center" },
  numTxt: { color: "#04130E", fontSize: 16, fontWeight: "800" },
  line: { flex: 1, width: 2, backgroundColor: "rgba(110,231,183,0.3)" },
  box: { borderRadius: 22, paddingHorizontal: 18, backgroundColor: "#0B2219" },
  trust: { flexDirection: "row", gap: 14, paddingVertical: 18 },
  divider: { borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.09)" },
  icon: { width: 40, height: 40, borderRadius: 14, backgroundColor: "rgba(110,231,183,0.12)", alignItems: "center", justifyContent: "center" },
  work: { height: 195, borderRadius: 22, overflow: "hidden", backgroundColor: "#0B2219" },
  workTxt: { position: "absolute", left: 16, bottom: 14, color: "#fff", fontSize: 17, fontWeight: "800" },
  review: { height: 226, borderRadius: 22, padding: 18, backgroundColor: "#0B2219" },
  small: { color: "#94A3B8", fontSize: 12, marginTop: 2 },
  areas: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  area: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 99, backgroundColor: "#0B2219" },
  areaTxt: { color: "#E2E8F0", fontSize: 13, fontWeight: "600" },
  q: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 14 },
  qTxt: { flex: 1, color: "#fff", fontSize: 15, fontWeight: "700" },
  band: { marginTop: 36, borderRadius: 24, overflow: "hidden", padding: 22, paddingTop: 90, backgroundColor: "#0B2219" },
  bandTitle: { color: "#fff", fontSize: 26, lineHeight: 30, fontWeight: "800", letterSpacing: -0.6 },
  btn: { marginTop: 16, height: 52, borderRadius: 26, backgroundColor: "#047857", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  btnTxt: { color: "#fff", fontSize: 16, fontWeight: "800" },
});
