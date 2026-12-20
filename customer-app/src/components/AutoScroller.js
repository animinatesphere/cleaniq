// A row of cards that moves on by itself, one card at a time, and goes round in a circle.
// It waits while someone is touching it, stops when the screen isn't showing, and stays still
// when Reduce Motion is on (swiping and the arrows always work).
import { useCallback, useEffect, useRef, useState } from "react";
import { View, ScrollView, TouchableOpacity, StyleSheet, AccessibilityInfo, useWindowDimensions } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";

const EVERY = 3500; // ms between moves
const PAUSE = 7000; // ms to wait after a touch

export default function AutoScroller({ items, itemWidth, gap = 14, gutter = 20, renderItem, keyOf, label }) {
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  const ref = useRef(null);
  const x = useRef(0);
  const heldUntil = useRef(0);
  const [active, setActive] = useState(0);
  const [reduce, setReduce] = useState(false);
  const n = items.length;
  const step = itemWidth + gap;
  const loops = n > 1;
  // Enough copies that the end is never seen before it goes round again.
  const copies = loops ? 2 + Math.ceil(width / (n * step)) : 1;

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => { if (alive) setReduce(r); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => { alive = false; sub?.remove?.(); };
  }, []);

  // The copies look the same, so jumping back one full round can't be seen.
  const move = useCallback((dir) => {
    let i = Math.round(x.current / step);
    const back = i >= n ? i % n : dir < 0 && i === 0 ? n : i;
    if (back !== i) { ref.current?.scrollTo({ x: back * step, animated: false }); x.current = back * step; i = back; }
    requestAnimationFrame(() => ref.current?.scrollTo({ x: (i + dir) * step, animated: true }));
  }, [n, step]);

  useEffect(() => {
    if (!loops || !focused || reduce) return undefined;
    const t = setInterval(() => { if (Date.now() > heldUntil.current) move(1); }, EVERY);
    return () => clearInterval(t);
  }, [loops, focused, reduce, move]);

  const hold = () => { heldUntil.current = Date.now() + PAUSE; };
  const press = (dir) => { hold(); move(dir); };

  return (
    <View accessibilityLabel={label}>
      <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} snapToInterval={step} decelerationRate="fast" scrollEventThrottle={32}
        onScroll={(e) => { x.current = e.nativeEvent.contentOffset.x; const i = Math.round(x.current / step) % n; if (i >= 0 && i !== active) setActive(i); }}
        onTouchStart={hold} onTouchEnd={hold} onScrollBeginDrag={hold}
        contentContainerStyle={{ gap, paddingHorizontal: gutter }}>
        {Array.from({ length: copies }).flatMap((_, c) => items.map((item, i) => (
          <View key={`${c}-${keyOf ? keyOf(item) : i}`} style={{ width: itemWidth }} accessibilityElementsHidden={c > 0} importantForAccessibility={c > 0 ? "no-hide-descendants" : "auto"}>
            {renderItem(item, i, `${c}-${i}`)}
          </View>
        )))}
      </ScrollView>
      {loops && (
        <View style={[S.bar, { paddingHorizontal: gutter }]}>
          <View style={S.dots}>{items.map((_, i) => <View key={i} style={[S.dot, i === active && S.dotOn]} />)}</View>
          <TouchableOpacity style={S.btn} onPress={() => press(-1)} accessibilityRole="button" accessibilityLabel="Previous"><ChevronLeft size={20} color="#04130E" /></TouchableOpacity>
          <TouchableOpacity style={S.btn} onPress={() => press(1)} accessibilityRole="button" accessibilityLabel="Next"><ChevronRight size={20} color="#04130E" /></TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const S = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14 },
  dots: { flex: 1, flexDirection: "row", gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.25)" },
  dotOn: { width: 22, backgroundColor: "#6EE7B7" },
  btn: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#D1FAE5", alignItems: "center", justifyContent: "center" },
});
