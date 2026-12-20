// The pieces of the one-question-per-screen design: header, choices, notes and the price bar.
/* global require */
import { View, Text, Image, TouchableOpacity, StyleSheet, Modal, Pressable, ActivityIndicator, ScrollView } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChevronLeft, Info } from "lucide-react-native";
import { tc, themed, isDark } from "../../theme/dark";
import { ff } from "../../theme/fonts";

export const P = { green: "#0F6B4C", mint: "#E3F3EA", ink: "#10201A", sub: "#5B6A63", card: "#F2F4F3", line: "#DFE6E2", sun: "#FFD24A" };

export function Logo({ height = 36 }) {
  const src = isDark() ? require("../../../assets/logo-light.png") : require("../../../assets/logo-dark.png");
  return <Image source={src} style={{ height, width: height * LOGO_RATIO }} resizeMode="contain" accessibilityLabel="Cleaniq Services" />;
}
const LOGO_RATIO = 480 / 178;

export function SignIn({ onPress }) {
  return (
    <TouchableOpacity style={f.sign} onPress={onPress} activeOpacity={0.8} accessibilityRole="button">
      <Text style={f.signTxt}>Sign in</Text>
    </TouchableOpacity>
  );
}

export function FlowHeader({ onBack, onSignIn, at, of }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ paddingTop: insets.top }}>
      <View style={f.head}>
        <View style={{ flex: 1, alignItems: "flex-start" }}>
          <TouchableOpacity style={f.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back">
            <ChevronLeft size={23} color={tc(P.ink)} strokeWidth={2.6} /><Text style={f.backTxt}>Back</Text>
          </TouchableOpacity>
        </View>
        <Logo />
        <View style={{ flex: 1, alignItems: "flex-end" }}>{onSignIn ? <SignIn onPress={onSignIn} /> : null}</View>
      </View>
      <View style={f.prog} accessibilityRole="progressbar" accessibilityLabel={`Question ${at} of ${of}`} accessibilityValue={{ min: 0, max: of, now: at }}>
        <View style={[f.progOn, { width: `${(at / of) * 100}%` }]} />
      </View>
    </View>
  );
}

export const H1 = ({ children, style }) => <Text style={[f.h1, style]} accessibilityRole="header">{children}</Text>;
export const H2 = ({ children, style }) => <Text style={[f.h2, style]} accessibilityRole="header">{children}</Text>;
export const Lead = ({ children }) => <Text style={f.lead}>{children}</Text>;
export const Strong = ({ children }) => <Text style={f.strong}>{children}</Text>;

/** Anything that can be chosen: grey, then white with a green edge. */
export function Opt({ on, onPress, style, children, label, role = "radio", disabled }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.85} style={[f.opt, on && f.optOn, disabled && { opacity: 0.4 }, style]}
      accessibilityRole={role} accessibilityLabel={label} accessibilityState={role === "checkbox" ? { checked: !!on, disabled: !!disabled } : { selected: !!on, disabled: !!disabled }}>
      {children}
    </TouchableOpacity>
  );
}
export function Pill({ Icon, title, note, tag, ...rest }) {
  return (
    <Opt {...rest} style={f.pill} label={[title, note, tag].filter(Boolean).join(", ")}>
      {Icon ? <Icon size={22} color={tc(P.ink)} strokeWidth={2} /> : null}
      <Text style={f.pillTxt}>{title}</Text>
      {note ? <Text style={f.pillNote}>{note}</Text> : null}
      {tag ? <Tag>{tag}</Tag> : null}
    </Opt>
  );
}
export function Cell({ title, note, tag, width, ...rest }) {
  return (
    <Opt {...rest} style={[f.cell, { width }]} label={[title, note, tag].filter(Boolean).join(", ")}>
      {tag ? <View style={f.cellTag}><Tag>{tag}</Tag></View> : null}
      <Text style={f.cellTxt}>{title}</Text>
      {note ? <Text style={f.cellNote}>{note}</Text> : null}
    </Opt>
  );
}
export const Tag = ({ children }) => <View style={f.tag}><Text style={f.tagTxt}>{children}</Text></View>;
export const Note = ({ children, onPress }) => (
  <TouchableOpacity style={f.note} disabled={!onPress} onPress={onPress} activeOpacity={0.8}>
    <Info size={20} color={tc(P.green)} strokeWidth={2.1} /><Text style={f.noteTxt}>{children}</Text>
  </TouchableOpacity>
);

export function Go({ title, onPress, soft, busy, full }) {
  return (
    <TouchableOpacity onPress={onPress} disabled={busy} activeOpacity={0.88} style={[f.go, full && { flex: 1 }, soft && f.goSoft]} accessibilityRole="button">
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={f.goTxt} numberOfLines={1}>{title}</Text>}
    </TouchableOpacity>
  );
}

/** Bottom bar: the price on the left (tap for details) and the button. */
export function PriceBar({ price, note, onPrice, error, children }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[f.bar, { paddingBottom: Math.max(insets.bottom, 16) }]}>
      {error ? <Text style={f.error} accessibilityRole="alert">{error}</Text> : null}
      <View style={f.barRow}>
        {price ? (
          <TouchableOpacity style={{ flex: 1 }} onPress={onPrice} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={`${price}. ${note}`}>
            <Text style={f.price}>{price}</Text><Text style={f.priceNote}>{note}</Text>
          </TouchableOpacity>
        ) : null}
        {children}
      </View>
    </View>
  );
}

export function Rows({ rows, total, totalLabel }) {
  return (
    <View>
      {rows.map(([k, v]) => <View key={k} style={f.row}><Text style={f.rowKey}>{k}</Text><Text style={f.rowVal}>{v}</Text></View>)}
      {total ? <View style={[f.row, f.rowTotal]}><Text style={f.totalTxt}>{totalLabel}</Text><Text style={f.totalTxt}>{total}</Text></View> : null}
    </View>
  );
}

export function Sheet({ open, onClose, title, children }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={f.shade} onPress={onClose} accessibilityLabel="Close" />
      <View style={[f.sheet, { paddingBottom: insets.bottom + 18 }]}>
        <Text style={f.h2}>{title}</Text>
        <ScrollView style={{ flexGrow: 0, marginVertical: 12 }}>{children}</ScrollView>
        <View style={{ flexDirection: "row" }}><Go full title="Close" onPress={onClose} /></View>
      </View>
    </Modal>
  );
}

export const f = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 8 },
  back: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 44, paddingRight: 10 },
  backTxt: { ...ff(700), fontSize: 16, color: P.ink },
  sign: { borderWidth: 1.5, borderColor: P.ink, borderRadius: 99, height: 40, paddingHorizontal: 15, justifyContent: "center" },
  signTxt: { ...ff(700), fontSize: 15, color: P.ink },
  prog: { height: 4, borderRadius: 4, backgroundColor: P.card, marginHorizontal: 20, overflow: "hidden" },
  progOn: { height: 4, borderRadius: 4, backgroundColor: P.green },
  h1: { ...ff(900), fontSize: 29, lineHeight: 33, letterSpacing: -0.6, color: P.ink },
  h2: { ...ff(900), fontSize: 21, lineHeight: 26, letterSpacing: -0.3, color: P.ink },
  lead: { ...ff(500), fontSize: 16, lineHeight: 23, color: P.sub, marginTop: 10 },
  strong: { ...ff(800), color: P.ink },
  opt: { borderWidth: 2, borderColor: P.card, backgroundColor: P.card, borderRadius: 15 },
  optOn: { borderColor: P.green, backgroundColor: "#FFFFFF" },
  pill: { alignSelf: "flex-start", maxWidth: "100%", flexDirection: "row", alignItems: "center", alignContent: "center", flexWrap: "wrap", gap: 11, minHeight: 62, paddingVertical: 10, paddingHorizontal: 18 },
  pillTxt: { ...ff(600), fontSize: 16.5, color: P.ink, flexShrink: 1 },
  pillNote: { ...ff(600), fontSize: 14.5, color: P.sub },
  cell: { minHeight: 58, alignItems: "center", justifyContent: "center", padding: 6 },
  cellTxt: { ...ff(700), fontSize: 15.5, color: P.ink, textAlign: "center" },
  cellNote: { ...ff(600), fontSize: 13.5, color: P.sub },
  cellTag: { position: "absolute", top: -12, left: 0, right: 0, alignItems: "center" },
  tag: { backgroundColor: P.sun, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, alignSelf: "flex-start" },
  tagTxt: { ...ff(800), fontSize: 12.5, color: "#3C2C00" },
  note: { flexDirection: "row", gap: 11, backgroundColor: P.mint, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, marginTop: 20 },
  noteTxt: { ...ff(500), flex: 1, fontSize: 15, lineHeight: 21, color: "#0A4A35" },
  go: { backgroundColor: P.green, borderRadius: 99, height: 54, minWidth: 118, paddingHorizontal: 28, alignItems: "center", justifyContent: "center" },
  goSoft: { backgroundColor: "#7F968B" },
  goTxt: { ...ff(800), fontSize: 17, color: "#FFFFFF" },
  bar: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 16, paddingHorizontal: 20, shadowColor: P.ink, shadowOpacity: 0.1, shadowRadius: 14, shadowOffset: { width: 0, height: -5 }, elevation: 16 },
  barRow: { flexDirection: "row", alignItems: "center", gap: 14, width: "100%", maxWidth: 680, alignSelf: "center" },
  price: { ...ff(900), fontSize: 20, color: P.ink },
  priceNote: { ...ff(600), fontSize: 13, color: P.sub, marginTop: 1 },
  error: { ...ff(700), fontSize: 14.5, color: "#B42318", textAlign: "center", marginBottom: 12 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 14, paddingVertical: 6 },
  rowKey: { ...ff(500), flex: 1, fontSize: 15.5, color: P.ink },
  rowVal: { ...ff(700), fontSize: 15.5, color: P.ink },
  rowTotal: { borderTopWidth: 1.5, borderTopColor: P.line, marginTop: 8, paddingTop: 12 },
  totalTxt: { ...ff(900), fontSize: 19, color: P.ink },
  shade: { flex: 1, backgroundColor: "rgba(7,35,26,0.55)" },
  sheet: { backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingTop: 24, maxHeight: "80%" },
}));
