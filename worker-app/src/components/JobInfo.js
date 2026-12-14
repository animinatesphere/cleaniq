// New-design pieces shared by the job page and the offer page: section titles, the address card
// (map, Directions, Message), "The home" (rooms, extras, parking, getting in, pets, the customer's
// note) and the pay card. Light-mode colours; themed()/tc() turn them into dark-mode ones.
import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { Navigation, MessageSquare, Car, Key, PawPrint, Home, Sparkles, StickyNote, Radio, Check } from "lucide-react-native";
import HouseMap from "./HouseMap";
import { U } from "../theme/ui";
import { tc, themed } from "../theme/dark";

/** "Bedroom (x3)" → "3 bedrooms" */
export function roomText(r) {
  const m = String(r).match(/^(.*?)\s*\(x(\d+)\)$/);
  if (!m) return String(r);
  const n = Number(m[2]);
  const name = m[1].trim().toLowerCase();
  return `${n} ${name}${n > 1 && !name.endsWith("s") ? "s" : ""}`;
}

export function SectionTitle({ children, right }) {
  return (
    <View style={s.secHead}>
      <Text style={s.sec}>{children}</Text>
      {right}
    </View>
  );
}

export function AddressCard({ point, address, onDirections, onMessage, sharing, showMap = true }) {
  return (
    <View style={s.card}>
      {showMap && point && (
        <View style={s.mapWrap}>
          <HouseMap point={point} address={address} label={!onDirections} />
        </View>
      )}
      <View style={s.pad}>
        <Text style={s.addr}>{address || "Address to follow"}</Text>
        {!!sharing && (
          <View style={s.shareRow}>
            <Radio size={14} color={tc(sharing.on ? U.green : U.faint)} />
            <Text style={[s.shareTxt, sharing.on && s.shareOn]}>{sharing.text}</Text>
          </View>
        )}
        {(onDirections || onMessage) && (
          <View style={s.btnRow}>
            {onDirections && (
              <TouchableOpacity style={s.btn} onPress={onDirections} activeOpacity={0.8}>
                <Navigation size={17} color={tc(U.green)} />
                <Text style={s.btnTxt}>Directions</Text>
              </TouchableOpacity>
            )}
            {onMessage && (
              <TouchableOpacity style={s.btn} onPress={onMessage} activeOpacity={0.8}>
                <MessageSquare size={17} color={tc(U.green)} />
                <Text style={s.btnTxt}>Message</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    </View>
  );
}

function Row({ Icon, label, value, last }) {
  return (
    <View style={[s.row, !last && s.rowLine]}>
      <View style={s.rowIcon}><Icon size={17} color={tc(U.green)} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowLbl}>{label}</Text>
        <Text style={s.rowVal}>{value}</Text>
      </View>
    </View>
  );
}

const yesNo = (v) => (/^(yes|true)$/i.test(String(v)) ? "Yes, there's a pet" : /^(no|false|none)$/i.test(String(v)) ? "No pets" : String(v));

/** Rooms, extras, parking, getting in, pets and the customer's note. Renders nothing if there's nothing to show. */
export function HomeCard({ rooms = [], services = [], parking, entry, pet, instructions, customerName }) {
  const note = instructions && instructions !== "None" ? instructions : "";
  const rows = [
    rooms.length && { Icon: Home, label: "Rooms", value: rooms.map(roomText).join(" · ") },
    services.length && { Icon: Sparkles, label: "Extras", value: services.join(" · ") },
    parking && { Icon: Car, label: "Parking", value: parking },
    entry && { Icon: Key, label: "Getting in", value: entry },
    pet && { Icon: PawPrint, label: "Pets", value: yesNo(pet) },
  ].filter(Boolean);
  if (!rows.length && !note) return null;
  return (
    <View style={s.card}>
      {rows.length > 0 && (
        <View style={s.padRows}>
          {rows.map((r, i) => <Row key={r.label} {...r} last={i === rows.length - 1} />)}
        </View>
      )}
      {!!note && (
        <View style={[s.note, rows.length > 0 && s.noteGap]}>
          <View style={s.noteHead}>
            <StickyNote size={15} color={tc(U.amber)} />
            <Text style={s.noteLbl}>{customerName ? `Note from ${customerName}` : "Note from the customer"}</Text>
          </View>
          <Text style={s.noteTxt}>{note}</Text>
        </View>
      )}
    </View>
  );
}

/** "What's included": the cleaning specification the customer was shown when they booked. */
export function SpecCard({ spec = [], service }) {
  const rows = (Array.isArray(spec) ? spec : []).filter((r) => r && (r.title || r.text));
  if (!rows.length) return null;
  return (
    <View style={[s.card, s.pad, { gap: 10 }]}>
      <Text style={s.specIntro}>The customer was shown this list for {service || "this clean"}. Please cover every point.</Text>
      {rows.map((r, i) => (
        <View key={i} style={s.specRow}>
          <View style={s.specTick}><Check size={11} color="#fff" strokeWidth={3} /></View>
          <Text style={s.specTxt}>
            {!!r.title && <Text style={s.specTitle}>{r.title}{r.text ? ": " : ""}</Text>}
            {r.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Big pay, and how it's made up underneath. */
export function PayCard({ total, rate, hours, children }) {
  return (
    <View style={[s.card, s.pad]}>
      <View style={s.payTop}>
        <Text style={s.payLbl}>You'll earn</Text>
        <Text style={s.payBig}>{total != null && total > 0 ? `£${Number(total).toFixed(2)}` : "To be confirmed"}</Text>
      </View>
      {rate > 0 && hours > 0 && <Text style={s.paySub}>£{Number(rate).toFixed(2)} an hour × {hours} hours</Text>}
      {children}
    </View>
  );
}

const s = themed(StyleSheet.create({
  secHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginHorizontal: 20, marginTop: 24, marginBottom: 10 },
  sec: { fontSize: 19, fontWeight: "800", color: U.ink },
  card: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line, marginHorizontal: 20, overflow: "hidden" },
  pad: { padding: 16 },
  specIntro: { fontSize: 13, color: U.sub, lineHeight: 18 },
  specRow: { flexDirection: "row", gap: 9, alignItems: "flex-start" },
  specTick: { width: 18, height: 18, borderRadius: 9, backgroundColor: U.green, alignItems: "center", justifyContent: "center", marginTop: 1 },
  specTxt: { flex: 1, fontSize: 14, lineHeight: 20, color: U.ink },
  specTitle: { fontWeight: "800" },
  padRows: { paddingHorizontal: 16, paddingVertical: 4 },
  mapWrap: { margin: 8, marginBottom: 0, borderRadius: 14, overflow: "hidden" },
  addr: { fontSize: 16, fontWeight: "700", color: U.ink, lineHeight: 22 },
  shareRow: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 8 },
  shareTxt: { flex: 1, fontSize: 13, fontWeight: "500", color: U.sub },
  shareOn: { color: U.green, fontWeight: "700" },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  btn: { flex: 1, height: 46, borderRadius: 13, backgroundColor: U.mint, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  btnTxt: { fontSize: 15, fontWeight: "700", color: U.green },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: U.line },
  rowIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: U.mint, alignItems: "center", justifyContent: "center" },
  rowLbl: { fontSize: 13, fontWeight: "600", color: U.sub },
  rowVal: { fontSize: 15, fontWeight: "700", color: U.ink, marginTop: 1 },
  note: { margin: 8, padding: 14, borderRadius: 14, backgroundColor: "#FFF8E6" },
  noteGap: { marginTop: 4 },
  noteHead: { flexDirection: "row", alignItems: "center", gap: 7 },
  noteLbl: { fontSize: 13, fontWeight: "800", color: U.amber },
  noteTxt: { fontSize: 15, fontWeight: "500", color: U.ink, lineHeight: 21, marginTop: 6 },
  payTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  payLbl: { fontSize: 15, fontWeight: "600", color: U.sub },
  payBig: { fontSize: 26, fontWeight: "800", color: U.green, letterSpacing: -0.5 },
  paySub: { fontSize: 13, fontWeight: "500", color: U.sub, marginTop: 4 },
}));
