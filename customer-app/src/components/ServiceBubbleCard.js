// A bright service card: the photo shows through a cluster of soap bubbles, with the name, a short
// line and the live price underneath.
import { View, Text, TouchableOpacity, StyleSheet } from "react-native";
import Svg, { Defs, ClipPath, Circle, Image as SvgImage } from "react-native-svg";
import { ArrowUpRight } from "lucide-react-native";

const W = 260, H = 190;
const BUBBLES = [[158, 74, 100], [44, 128, 30], [38, 54, 19], [88, 172, 13], [240, 168, 20]];

export default function ServiceBubbleCard({ id, title, text, price, image, colour, onPress }) {
  const clip = `bubbles-${id}`;
  return (
    <TouchableOpacity activeOpacity={0.88} style={[S.card, { backgroundColor: colour }]} onPress={onPress} accessibilityRole="button" accessibilityLabel={`Book ${title}${price ? `, ${price}` : ""}`}>
      <View style={S.photo}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMin slice">
          <Defs><ClipPath id={clip}>{BUBBLES.map(([cx, cy, r], i) => <Circle key={i} cx={cx} cy={cy} r={r} />)}</ClipPath></Defs>
          <SvgImage href={image} x="0" y="-26" width={W} height={H + 26} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`} />
          {BUBBLES.map(([cx, cy, r], i) => <Circle key={i} cx={cx} cy={cy} r={r - 1} fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={2} />)}
        </Svg>
      </View>
      <View style={S.body}>
        <Text style={S.title} numberOfLines={2}>{title}</Text>
        <Text style={S.text} numberOfLines={3}>{text}</Text>
        <View style={S.foot}>
          <Text style={S.price} numberOfLines={1}>{price}</Text>
          <View style={S.go}><ArrowUpRight size={19} color="#04130E" strokeWidth={2.6} /></View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const S = StyleSheet.create({
  card: { height: 362, borderRadius: 24, overflow: "hidden" },
  photo: { height: 186 },
  body: { flex: 1, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 16 },
  title: { color: "#fff", fontSize: 20, lineHeight: 24, fontWeight: "800", letterSpacing: -0.3 },
  text: { color: "rgba(255,255,255,0.92)", fontSize: 13, lineHeight: 18, marginTop: 5 },
  foot: { flexDirection: "row", alignItems: "center", marginTop: "auto", gap: 10 },
  price: { flex: 1, color: "#fff", fontSize: 16, fontWeight: "800" },
  go: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
});
