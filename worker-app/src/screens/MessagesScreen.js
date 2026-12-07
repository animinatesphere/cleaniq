import React, { useState, useEffect, useContext } from "react";
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
} from "react-native";
import { AuthContext, API_URL } from "../context/AuthContext";
import { MessageSquare, Search, ChevronRight, Settings, BadgeCheck } from "lucide-react-native";
import { useFocusEffect } from "@react-navigation/native";
import axios from "axios";
import { tc, tcs, themed } from "../theme/dark";
import { U } from "../theme/ui";

const MessagesScreen = ({ navigation }) => {
  const { workerInfo } = useContext(AuthContext);
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const fetchConversations = async () => {
    try {
      if (!workerInfo?.id) return;
      const response = await axios.get(
        `${API_URL}/workers/${workerInfo.id}/conversations`,
      );
      setConversations(response.data || []);
    } catch (error) {
      console.error("Error fetching conversations:", error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchConversations();
  }, [workerInfo?.id]);
  useFocusEffect(
    React.useCallback(() => {
      fetchConversations();
      const iv = setInterval(fetchConversations, 15000);
      return () => clearInterval(iv);
    }, [workerInfo?.id]), // eslint-disable-line react-hooks/exhaustive-deps
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchConversations();
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={tc(U.green)} />
      </View>
    );
  }

  const filteredConversations = conversations
    .filter((conv) => conv.customerName?.toLowerCase().includes(searchQuery.toLowerCase()))
    .sort((a, b) => (b.hasMessages === a.hasMessages ? new Date(b.lastMessageTime) - new Date(a.lastMessageTime) : b.hasMessages ? 1 : -1));

  const unreadTotal = conversations.filter((c) => c.unreadCount > 0).length;
  const when = (d) => {
    if (!d) return "New";
    const t = new Date(d);
    return t.toDateString() === new Date().toDateString()
      ? t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
      : t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Messages</Text>
          <Text style={styles.headSub}>{unreadTotal ? `${unreadTotal} unread` : "All caught up"}</Text>
        </View>
        <TouchableOpacity onPress={() => navigation.navigate("AutoMessages")} style={styles.iconBtn} accessibilityLabel="Message settings">
          <Settings size={20} color={tc(U.ink)} />
        </TouchableOpacity>
      </View>

      <View style={styles.searchBar}>
        <Search size={17} color={tc(U.faint)} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search customers"
          placeholderTextColor={tc(U.faint)}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
      </View>

      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={tcs([U.green], "bg")} tintColor={tc(U.green)} />}
      >
        {/* Cleaniq team (support chat with admin) — always at the top */}
        <TouchableOpacity style={[styles.card, styles.row, { marginTop: 4 }]} onPress={() => navigation.navigate("Chat")} activeOpacity={0.75}>
          <View style={[styles.avatar, styles.avatarBrand]}><Text style={styles.avatarBrandTxt}>C</Text></View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={styles.name}>Cleaniq team</Text>
              <BadgeCheck size={16} color={tc(U.green)} />
            </View>
            <Text style={styles.last} numberOfLines={1}>Questions about jobs, pay or the app</Text>
          </View>
          <ChevronRight size={18} color={tc(U.faint)} />
        </TouchableOpacity>

        <Text style={styles.sec}>Customers</Text>
        {filteredConversations.length === 0 ? (
          <View style={[styles.card, styles.empty]}>
            <View style={styles.emptyIcon}><MessageSquare size={26} color={tc(U.green)} /></View>
            <Text style={styles.emptyTitle}>{searchQuery ? "No one by that name" : "No messages yet"}</Text>
            <Text style={styles.emptySub}>{searchQuery ? "Try another name." : "When you take a job, your chat with the customer shows here."}</Text>
          </View>
        ) : (
          <View style={styles.card}>
            {filteredConversations.map((conversation, i) => {
              const name = conversation.customerName || "Customer";
              const initials = name.split(" ").map((w) => w[0]).join("").slice(0, 2).toUpperCase();
              const hasUnread = conversation.unreadCount > 0;
              return (
                <TouchableOpacity
                  key={String(conversation._id || conversation.bookingId)}
                  style={[styles.row, i < filteredConversations.length - 1 && styles.rowLine]}
                  onPress={() => navigation.navigate("ChatWithCustomer", { bookingId: conversation.bookingId, customerName: conversation.customerName })}
                  activeOpacity={0.75}
                >
                  <View style={[styles.avatar, hasUnread && styles.avatarOn]}>
                    <Text style={[styles.avatarTxt, hasUnread && { color: "#fff" }]}>{initials}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.topRow}>
                      <Text style={[styles.name, !hasUnread && { fontWeight: "700" }]} numberOfLines={1}>{name}</Text>
                      <Text style={[styles.time, hasUnread && styles.timeOn]}>{when(conversation.lastMessageAt)}</Text>
                    </View>
                    <View style={styles.topRow}>
                      <Text style={[styles.last, hasUnread && styles.lastOn]} numberOfLines={1}>
                        {conversation.lastMessage || "Say hello about the job"}
                      </Text>
                      {hasUnread && <View style={styles.badge}><Text style={styles.badgeTxt}>{conversation.unreadCount}</Text></View>}
                    </View>
                    <Text style={styles.svc} numberOfLines={1}>{conversation.service || "Booking"}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = themed(StyleSheet.create({
  container: { flex: 1, backgroundColor: U.bg },
  loadingContainer: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: U.bg },
  head: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingTop: 8 },
  title: { fontSize: 27, fontWeight: "800", color: U.ink, letterSpacing: -0.5 },
  headSub: { fontSize: 15, fontWeight: "500", color: U.sub, marginTop: 2 },
  iconBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  searchBar: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 20, marginTop: 16, marginBottom: 12, paddingHorizontal: 14, height: 46, borderRadius: 14, backgroundColor: U.card, borderWidth: 1, borderColor: U.line },
  searchInput: { flex: 1, fontSize: 15, color: U.ink, fontWeight: "500" },
  sec: { fontSize: 19, fontWeight: "800", color: U.ink, marginHorizontal: 20, marginTop: 22, marginBottom: 10 },
  card: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line, marginHorizontal: 20, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: U.line },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: U.mint, alignItems: "center", justifyContent: "center" },
  avatarOn: { backgroundColor: U.green },
  avatarTxt: { fontSize: 16, fontWeight: "800", color: U.green },
  avatarBrand: { backgroundColor: U.green },
  avatarBrandTxt: { color: "#fff", fontWeight: "900", fontSize: 18 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  name: { flexShrink: 1, fontSize: 16, fontWeight: "800", color: U.ink },
  time: { fontSize: 12, fontWeight: "600", color: U.faint },
  timeOn: { color: U.green, fontWeight: "800" },
  last: { flex: 1, fontSize: 14, fontWeight: "500", color: U.sub, marginTop: 2 },
  lastOn: { color: U.ink, fontWeight: "700" },
  badge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: U.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  badgeTxt: { color: "#fff", fontSize: 12, fontWeight: "800" },
  svc: { fontSize: 12, fontWeight: "600", color: U.faint, marginTop: 4 },
  empty: { alignItems: "center", paddingVertical: 32, paddingHorizontal: 24 },
  emptyIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: U.mint, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  emptyTitle: { fontSize: 17, fontWeight: "800", color: U.ink },
  emptySub: { fontSize: 14, fontWeight: "500", color: U.sub, textAlign: "center", marginTop: 4, lineHeight: 20 },
}));

export default MessagesScreen;
