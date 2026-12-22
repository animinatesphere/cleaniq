// Messages tab: a chat with Cleaniq Services (goes to admin → Chat), then every chat with your cleaners, newest first.
import { useState, useCallback, useContext, useRef } from "react";
import {
  View, Text, StyleSheet, SafeAreaView, FlatList, TouchableOpacity,
  ActivityIndicator, Platform, RefreshControl,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { MessageCircle, ChevronRight, LifeBuoy } from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AuthContext, API_URL } from "../context/AuthContext";
import { C } from "../theme/flat";
import { ff } from "../theme/fonts";
import { P } from "../components/flow/ui";
import { tc, themed, ts } from "../theme/dark";

const initialsOf = (name = "") =>
  name.split(" ").filter(Boolean).map((n) => n[0]).join("").toUpperCase().slice(0, 2) || "C";

const timeLabel = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};

const AuthGate = ({ navigation }) => (
  <SafeAreaView style={[styles.root, { alignItems: "center", justifyContent: "center", padding: 32 }]}>
    <MessageCircle size={48} color={tc(C.textMuted)} strokeWidth={1.2} />
    <Text style={styles.gateTitle}>Your messages</Text>
    <Text style={styles.gateSub}>Log in to chat with your cleaner and see your message history.</Text>
    <TouchableOpacity style={styles.gateBtn} onPress={() => navigation.navigate("Login")} activeOpacity={0.85}>
      <Text style={styles.gateBtnTxt}>Log In</Text>
    </TouchableOpacity>
  </SafeAreaView>
);

const MessagesScreen = ({ navigation }) => {
  const { userToken } = useContext(AuthContext);
  const [chats, setChats] = useState(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const timer = useRef(null);

  const load = async () => {
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const res = await fetch(`${API_URL}/customer-chat/my/conversations`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data)) throw new Error(data?.message);
      setChats(data);
      setError("");
    } catch {
      setError("Couldn't load your messages. Pull down to try again.");
      setChats((c) => c || []);
    } finally {
      setRefreshing(false);
    }
  };

  // Refresh when the tab opens and every 15 seconds while it's open.
  useFocusEffect(useCallback(() => {
    if (!userToken) return undefined;
    load();
    timer.current = setInterval(load, 15000);
    return () => clearInterval(timer.current);
  }, [userToken])); // eslint-disable-line react-hooks/exhaustive-deps

  if (!userToken) return <AuthGate navigation={navigation} />;

  const openChat = (c) => navigation.navigate("Chat", {
    bookingId: c.bookingId,
    bookingRef: c.bookingId,
    workerName: c.workerName,
    service: c.service,
    date: c.date,
  });

  const unreadTotal = (chats || []).reduce((n, c) => n + (c.unreadCount || 0), 0);

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Messages</Text>
        {unreadTotal > 0 && (
          <View style={styles.headerBadge}><Text style={styles.headerBadgeTxt}>{unreadTotal} new</Text></View>
        )}
      </View>

      {chats === null ? (
        <View style={styles.center}><ActivityIndicator size="large" color={tc(C.primary)} /></View>
      ) : (
        <FlatList
          data={chats}
          keyExtractor={(c) => c.bookingId}
          contentContainerStyle={{ padding: 16, paddingBottom: 120 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={tc(C.primary)} />}
          ListHeaderComponent={
            <>
              {!!error && <Text style={styles.error}>{error}</Text>}
              <TouchableOpacity style={styles.support} onPress={() => navigation.navigate("Chat", { support: true })} activeOpacity={0.8}>
                <View style={styles.supportIcon}><LifeBuoy size={20} color={tc(C.primary)} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.supportTitle}>Message Cleaniq Services</Text>
                  <Text style={styles.supportSub}>Questions about a booking or payment? Send us a message here.</Text>
                </View>
                <ChevronRight size={18} color={tc(C.textMuted)} />
              </TouchableOpacity>
              {chats.length > 0 && <Text style={styles.section}>Your cleaners</Text>}
            </>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: tc(P.mint), alignItems: "center", justifyContent: "center" }}><MessageCircle size={34} color={tc(P.green)} strokeWidth={1.8} /></View>
              <Text style={styles.emptyTitle}>No messages yet</Text>
              <Text style={styles.emptySub}>Once a cleaner is assigned to your booking, you can chat with them here.</Text>
            </View>
          }
          renderItem={({ item: c }) => {
            const unread = c.unreadCount > 0;
            const preview = c.hasMessages
              ? `${c.lastSender === "Customer" ? "You: " : ""}${c.lastMessage}`
              : `Say hello to ${c.workerName.split(" ")[0]}`;
            const when = c.date ? new Date(c.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "";
            return (
              <TouchableOpacity style={[styles.row, unread && styles.rowUnread]} onPress={() => openChat(c)} activeOpacity={0.8}>
                <View style={styles.avatar}><Text style={styles.avatarTxt}>{initialsOf(c.workerName)}</Text></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.rowTop}>
                    <Text style={styles.name} numberOfLines={1}>{c.workerName}</Text>
                    <Text style={[styles.time, unread && ts({ color: P.green, fontFamily: "Figtree-800" })]}>
                      {timeLabel(c.lastMessageTime)}
                    </Text>
                  </View>
                  <Text style={styles.meta} numberOfLines={1}>{[c.service, when].filter(Boolean).join(" · ")}</Text>
                  <View style={styles.rowBottom}>
                    <Text style={[styles.preview, unread && styles.previewUnread, !c.hasMessages && styles.previewHint]} numberOfLines={1}>
                      {preview}
                    </Text>
                    {unread && <View style={styles.badge}><Text style={styles.badgeTxt}>{c.unreadCount}</Text></View>}
                  </View>
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
};

export default MessagesScreen;

const styles = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 20, paddingTop: Platform.OS === "android" ? 24 : 12, paddingBottom: 6,
  },
  headerTitle: { ...ff(900), fontSize: 29, lineHeight: 33, letterSpacing: -0.6, color: P.ink },
  headerBadge: { backgroundColor: P.green, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 },
  headerBadgeTxt: { ...ff(800), color: "#fff", fontSize: 13 },
  error: { ...ff(700), color: "#B42318", fontSize: 14, marginBottom: 10 },
  support: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: P.mint, borderRadius: 20, padding: 16 },
  supportIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  supportTitle: { ...ff(800), fontSize: 16.5, color: P.ink },
  supportSub: { ...ff(500), fontSize: 14, color: "#0A4A35", marginTop: 2, lineHeight: 19 },
  section: { ...ff(800), fontSize: 15, color: P.sub, marginTop: 24, marginBottom: 10, marginLeft: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: P.card, borderRadius: 20, padding: 14, marginBottom: 10, borderWidth: 2, borderColor: P.card },
  rowUnread: { borderColor: P.green, backgroundColor: "#FFFFFF" },
  avatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: P.mint, alignItems: "center", justifyContent: "center" },
  avatarTxt: { ...ff(900), color: P.green, fontSize: 17 },
  rowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  name: { ...ff(800), flex: 1, fontSize: 16.5, color: P.ink },
  time: { ...ff(600), fontSize: 12.5, color: P.sub },
  meta: { ...ff(500), fontSize: 13, color: P.sub, marginTop: 1 },
  rowBottom: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  preview: { ...ff(500), flex: 1, fontSize: 14.5, color: P.sub },
  previewUnread: { ...ff(800), color: P.ink },
  previewHint: { ...ff(700), color: P.green },
  badge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: P.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  badgeTxt: { ...ff(900), color: "#fff", fontSize: 12 },
  empty: { alignItems: "center", paddingTop: 50, paddingHorizontal: 30 },
  emptyTitle: { ...ff(900), fontSize: 21, color: P.ink, marginTop: 14 },
  emptySub: { ...ff(500), fontSize: 15, color: P.sub, textAlign: "center", marginTop: 6, lineHeight: 21 },
  gateTitle: { ...ff(900), fontSize: 26, color: P.ink, marginTop: 16, textAlign: "center" },
  gateSub: { ...ff(500), fontSize: 15.5, color: P.sub, marginTop: 8, textAlign: "center", lineHeight: 22 },
  gateBtn: { marginTop: 24, backgroundColor: P.green, borderRadius: 999, height: 54, paddingHorizontal: 48, justifyContent: "center" },
  gateBtnTxt: { ...ff(800), color: "#fff", fontSize: 17 },
}));
