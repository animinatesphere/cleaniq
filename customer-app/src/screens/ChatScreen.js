import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  View, Text, StyleSheet, SafeAreaView, FlatList,
  TextInput, TouchableOpacity, ActivityIndicator,
  KeyboardAvoidingView, Platform,
} from "react-native";
import { ChevronLeft, Send, MessageCircle, CheckCheck, Check, ShieldCheck, Phone } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Linking } from "react-native";
import { API_URL } from "../context/AuthContext";
import { C } from "../theme/flat";
import KeyboardSafeView from "../components/KeyboardSafeView";
import { tc, themed } from "../theme/dark";

// Customer ↔ cleaner chat for one booking. Messages refresh every 3 seconds; the other side
// gets a push notification (with sound) for each message.
const QUICK_REPLIES = [
  "Hi! See you soon 👋",
  "The key is in the key safe",
  "Please ring the doorbell",
  "I'm running a few minutes late",
  "Thank you so much!",
];

const fmtTime = (d) =>
  d ? new Date(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";

const dayLabel = (d) => {
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
};

const ChatScreen = ({ route, navigation }) => {
  // support: true = chat with Cleaniq Services (admin → Chat); otherwise with the booking's cleaner.
  const { bookingId, workerName: cleanerName, bookingRef, service, date, support } = route.params || {};
  const workerName = support ? "Cleaniq Services" : cleanerName;
  const url = support ? `${API_URL}/customer-chat/support` : `${API_URL}/customer-chat/worker-messages/${bookingId}`;
  const [messages, setMessages] = useState([]);
  const [text,     setText]     = useState("");
  const [loading,  setLoading]  = useState(true);
  const [sending,  setSending]  = useState(false);
  const [error,    setError]    = useState("");
  const listRef  = useRef(null);
  const tokenRef = useRef(null);
  const firstName = (workerName || "Your cleaner").split(" ")[0];

  const initials = (workerName || "C")
    .split(" ").map((n) => n[0]).join("").toUpperCase().slice(0, 2);

  const headers = () =>
    tokenRef.current ? { Authorization: `Bearer ${tokenRef.current}` } : {};

  const fetchMessages = async () => {
    try {
      if (!tokenRef.current) tokenRef.current = await AsyncStorage.getItem("customerToken");
      const res = await fetch(url, { headers: headers() });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data)) {
        setError(data?.message || "Chat isn't available for this booking yet.");
        return;
      }
      setError("");
      setMessages((prev) => (prev.length === data.length && prev[prev.length - 1]?._id === data[data.length - 1]?._id
        && prev[prev.length - 1]?.isRead === data[data.length - 1]?.isRead ? prev : data));
    } catch {
      setError("Can't reach Cleaniq. Check your connection.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMessages();
    const iv = setInterval(fetchMessages, 3000);
    return () => clearInterval(iv);
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (raw) => {
    const msg = String(raw ?? text).trim();
    if (!msg || sending) return;
    setText("");
    setSending(true);
    const temp = { _id: `temp-${Date.now()}`, senderType: "Customer", text: msg, createdAt: new Date().toISOString(), pending: true };
    setMessages((prev) => [...prev, temp]);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers() },
        body: JSON.stringify({ text: msg }),
      });
      const saved = await res.json();
      if (!res.ok) throw new Error(saved?.message || "Not sent");
      setMessages((prev) => prev.map((m) => (m._id === temp._id ? saved : m)));
    } catch {
      setMessages((prev) => prev.map((m) => (m._id === temp._id ? { ...m, pending: false, failed: true } : m)));
    } finally {
      setSending(false);
    }
  };

  // Messages with "Today"/"Yesterday" dividers, newest at the bottom.
  const rows = useMemo(() => {
    const out = [];
    let lastDay = "";
    messages.forEach((m, i) => {
      const day = dayLabel(m.createdAt);
      if (day !== lastDay) { out.push({ _id: `day-${day}-${i}`, divider: day }); lastDay = day; }
      const next = messages[i + 1];
      out.push({ ...m, lastInGroup: !next || next.senderType !== m.senderType });
    });
    return out;
  }, [messages]);
  const lastMine = [...messages].reverse().find((m) => m.senderType === "Customer");

  const renderItem = ({ item }) => {
    if (item.divider) {
      return <View style={styles.dividerWrap}><Text style={styles.divider}>{item.divider}</Text></View>;
    }
    const mine = item.senderType === "Customer";
    return (
      <View style={[styles.row, mine ? styles.rowMine : styles.rowTheirs, !item.lastInGroup && { marginBottom: 3 }]}>
        {!mine && (
          item.lastInGroup
            ? <View style={styles.avatar}><Text style={styles.avatarTxt}>{initials}</Text></View>
            : <View style={styles.avatarSpacer} />
        )}
        <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs,
          item.lastInGroup && (mine ? styles.tailMine : styles.tailTheirs), item.failed && styles.bubbleFailed]}>
          <Text style={[styles.msg, mine ? styles.msgMine : styles.msgTheirs]}>{item.text}</Text>
          <View style={styles.meta}>
            <Text style={[styles.time, mine ? styles.timeMine : styles.timeTheirs]}>
              {item.failed ? "Not sent · tap to retry" : item.pending ? "Sending…" : fmtTime(item.createdAt)}
            </Text>
            {mine && !item.pending && !item.failed && (
              item.isRead ? <CheckCheck size={13} color={tc("#A7F3D0")} /> : <Check size={13} color={tc("#A7F3D0")} />
            )}
          </View>
          {item.failed && (
            <TouchableOpacity style={StyleSheet.absoluteFill} onPress={() => {
              setMessages((prev) => prev.filter((m) => m._id !== item._id));
              send(item.text);
            }} />
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()}>
          <ChevronLeft size={20} color={tc("#10201A")} />
        </TouchableOpacity>
        <View style={styles.headerAvatar}>
          <Text style={styles.headerAvatarTxt}>{initials}</Text>
          <View style={styles.onlineDot} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerName} numberOfLines={1}>{workerName || "Your Cleaner"}</Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {support ? "Messages go straight to our team" : [service, date ? new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : null, `#${String(bookingRef || bookingId || "").slice(-6)}`]
              .filter(Boolean).join(" · ")}
          </Text>
        </View>
        <TouchableOpacity style={styles.callBtn} onPress={() => Linking.openURL("tel:+447846726428")}>
          <Phone size={16} color={tc("#0F6B4C")} />
        </TouchableOpacity>
      </View>

      <KeyboardSafeView style={{ flex: 1 }} onKeyboardShow={() => listRef.current?.scrollToEnd({ animated: true })}>
        {loading ? (
          <View style={styles.center}><ActivityIndicator size="large" color={tc(C.primary)} /></View>
        ) : (
          <FlatList
            ref={listRef}
            data={rows}
            keyExtractor={(item) => String(item._id)}
            renderItem={renderItem}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
            ListHeaderComponent={
              <View style={styles.safety}>
                <ShieldCheck size={14} color={tc(C.primary)} />
                <Text style={styles.safetyTxt}>
                  {support
                    ? "Ask us anything about a booking, payment or our cleans. Our team replies here, and you'll get a notification."
                    : `Chat with ${firstName} about this clean. Payments and changes to your booking go through Cleaniq Services. Cleaniq Services can read this chat to keep everyone safe.`}
                </Text>
              </View>
            }
            ListEmptyComponent={
              <View style={styles.empty}>
                <View style={styles.emptyIcon}><MessageCircle size={30} color={tc(C.primary)} strokeWidth={1.6} /></View>
                <Text style={styles.emptyTitle}>{support ? "How can we help?" : `Say hello to ${firstName}`}</Text>
                <Text style={styles.emptySub}>{support ? "Type your message below." : `Share access details, parking or anything ${firstName} should know.`}</Text>
              </View>
            }
          />
        )}

        {!!error && <Text style={styles.error}>{error}</Text>}
        {lastMine?.isRead && <Text style={styles.seen}>Seen by {firstName}</Text>}

        {!support && messages.length < 3 && !error && (
          <FlatList
            horizontal
            data={QUICK_REPLIES}
            keyExtractor={(q) => q}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.quickRow}
            renderItem={({ item }) => (
              <TouchableOpacity style={styles.quick} onPress={() => send(item)} activeOpacity={0.8}>
                <Text style={styles.quickTxt}>{item}</Text>
              </TouchableOpacity>
            )}
          />
        )}

        <View style={styles.composer}>
          <TextInput
            style={styles.input}
            placeholder={`Message ${firstName}…`}
            placeholderTextColor={tc(C.textMuted)}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={500}
            editable={!error}
          />
          <TouchableOpacity
            style={[styles.sendBtn, (!text.trim() || !!error) && styles.sendBtnOff]}
            onPress={() => send()}
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={!text.trim() || sending || !!error}
            activeOpacity={0.85}
          >
            {sending ? <ActivityIndicator size="small" color={tc("#fff")} /> : <Send size={18} color={tc("#fff")} />}
          </TouchableOpacity>
        </View>
      </KeyboardSafeView>
    </SafeAreaView>
  );
};

const styles = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingTop: Platform.OS === "android" ? 36 : 10, paddingBottom: 12, backgroundColor: "#FFFFFF", borderBottomWidth: 1, borderBottomColor: "#DFE6E2" },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#F2F4F3", alignItems: "center", justifyContent: "center" },
  headerAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#E3F3EA", alignItems: "center", justifyContent: "center" },
  headerAvatarTxt: { color: "#0F6B4C", fontFamily: "Figtree-900", fontSize: 15 },
  onlineDot: { position: "absolute", right: 0, bottom: 1, width: 11, height: 11, borderRadius: 6, backgroundColor: "#4ADE80", borderWidth: 2, borderColor: "#FFFFFF" },
  headerName: { color: "#10201A", fontSize: 17, fontFamily: "Figtree-900" },
  headerSub: { color: "#5B6A63", fontFamily: "Figtree-500", fontSize: 12, marginTop: 1 },
  callBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#E3F3EA", alignItems: "center", justifyContent: "center" },

  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8, flexGrow: 1 },
  safety: { flexDirection: "row", gap: 8, alignItems: "flex-start", alignSelf: "center", maxWidth: 320, backgroundColor: "#FFFBEB", borderRadius: 12, padding: 10, marginBottom: 10 },
  safetyTxt: { flex: 1, fontFamily: "Figtree-500", fontSize: 11, color: "#78716C", lineHeight: 15 },
  dividerWrap: { alignItems: "center", marginVertical: 10 },
  divider: { fontSize: 11, fontFamily: "Figtree-700", color: "#64748B", backgroundColor: "#DDE7E2", paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, overflow: "hidden" },

  row: { flexDirection: "row", alignItems: "flex-end", marginBottom: 10 },
  rowMine: { justifyContent: "flex-end" },
  rowTheirs: { justifyContent: "flex-start" },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: "#0F6B4C", alignItems: "center", justifyContent: "center", marginRight: 6 },
  avatarSpacer: { width: 34 },
  avatarTxt: { color: "#fff", fontSize: 11, fontFamily: "Figtree-900" },
  bubble: { maxWidth: "78%", paddingHorizontal: 13, paddingTop: 9, paddingBottom: 6, borderRadius: 18 },
  bubbleMine: { backgroundColor: "#0F6B4C" },
  bubbleTheirs: { backgroundColor: "#F1F4F3", shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  tailMine: { borderBottomRightRadius: 5 },
  tailTheirs: { borderBottomLeftRadius: 5 },
  bubbleFailed: { backgroundColor: "#B91C1C" },
  msg: { fontFamily: "Figtree-500", fontSize: 15, lineHeight: 20 },
  msgMine: { color: "#fff" },
  msgTheirs: { color: "#0F172A" },
  meta: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4, marginTop: 3 },
  time: { fontFamily: "Figtree-500", fontSize: 10 },
  timeMine: { color: "rgba(255,255,255,0.7)" },
  timeTheirs: { color: "#94A3B8" },

  empty: { alignItems: "center", paddingTop: 40, paddingHorizontal: 30 },
  emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: "#DCFCE7", alignItems: "center", justifyContent: "center", marginBottom: 12 },
  emptyTitle: { fontSize: 17, fontFamily: "Figtree-800", color: "#0F172A", marginBottom: 4 },
  emptySub: { fontFamily: "Figtree-500", fontSize: 13, color: "#64748B", textAlign: "center", lineHeight: 19 },
  error: { textAlign: "center", fontFamily: "Figtree-500", fontSize: 12, color: "#B91C1C", paddingHorizontal: 16, paddingBottom: 6 },
  seen: { textAlign: "right", fontFamily: "Figtree-500", fontSize: 11, color: "#64748B", paddingHorizontal: 16, paddingBottom: 4 },

  quickRow: { paddingHorizontal: 12, paddingBottom: 8, gap: 8 },
  quick: { backgroundColor: "#fff", borderRadius: 16, borderWidth: 1, borderColor: "#CFE3D8", paddingHorizontal: 12, paddingVertical: 7 },
  quickTxt: { fontSize: 13, color: "#0F6B4C", fontFamily: "Figtree-700" },

  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: Platform.OS === "ios" ? 8 : 12, backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#E2E8F0" },
  input: { flex: 1, minHeight: 42, maxHeight: 120, backgroundColor: "#F1F5F9", borderRadius: 21, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, fontFamily: "Figtree-500", fontSize: 15, color: "#0F172A" },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#0F6B4C", alignItems: "center", justifyContent: "center" },
  sendBtnOff: { backgroundColor: "#94A3B8" },
}));

export default ChatScreen;
