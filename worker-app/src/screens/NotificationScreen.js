import React, { useState, useEffect, useContext } from "react";
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  SafeAreaView,
  RefreshControl,
  Alert,
} from "react-native";
import { AuthContext, API_URL } from "../context/AuthContext";
import { NotificationContext } from "../context/NotificationContext";
import {
  Bell,
  Check,
  Info,
  AlertTriangle,
  CheckCircle,
  Briefcase,
  ChevronLeft,
  Volume2,
} from "lucide-react-native";
import axios from "axios";
import notificationService from "../utils/notificationService";
import {
  NEU_BG,
  neuRaisedSm,
  neuCircle,
} from "../theme/neumorphic";
import { tc, tcs, themed, ts } from "../theme/dark";
import { U } from "../theme/ui";

// ── Design tokens ──────────────────────────────────────────
const C = {
  bg: "#F4F6F8",
  surface: "#FFFFFF",
  surfaceUnread: "#E8F5EE",
  surfaceMuted: "#F4F6F8",

  border: "#EEF1F4",
  borderUnread: "#0F6B4C",

  green: "#0F6B4C",
  greenDark: "#0A5C43",
  greenDeep: "#074936",
  greenDim: "#CFE8DC",
  greenPale: "#E8F5EE",

  indigo: "#4F46E5",
  indigoDim: "#EEF2FF",
  amber: "#F59E0B",
  amberDim: "#FFFBEB",
  blue: "#3B82F6",
  blueDim: "#EFF6FF",
  red: "#EF4444",

  text: "#111827",
  textSub: "#6B7280",
  textMute: "#9CA3AF",
  textGreen: "#0A5C43",
};

const NotificationScreen = ({ navigation }) => {
  const { workerInfo } = useContext(AuthContext);
  const { notificationUpdate, triggerNotificationUpdate } =
    useContext(NotificationContext);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchNotifications = async () => {
    try {
      const res = await axios.get(`${API_URL}/notifications/${workerInfo.id}`);
      setNotifications(res.data);
    } catch (err) {
      console.error("Error fetching notifications", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, [workerInfo?.id]);

  useEffect(() => {
    if (notificationUpdate > 0) {
      console.log("📲 Notification update detected, refreshing list...");
      setRefreshing(true);
      fetchNotifications();
    }
  }, [notificationUpdate]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchNotifications();
    triggerNotificationUpdate();
  };

  const markAsRead = async (id) => {
    try {
      await axios.put(`${API_URL}/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)),
      );
      triggerNotificationUpdate();
    } catch (err) {
      console.error("Error marking as read", err);
    }
  };

  const markAllAsRead = async () => {
    try {
      await axios.put(`${API_URL}/notifications/${workerInfo.id}/read-all`);
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      triggerNotificationUpdate();
    } catch (err) {
      console.error("Error marking all as read", err);
    }
  };

  const handleTestNotification = async () => {
    try {
      Alert.alert("🧪 Testing", "Sending test notification with sound...");
      await notificationService.testNotification();
      Alert.alert(
        "✅ Success",
        "Test notification sent! Check your phone for sound.",
      );
    } catch (err) {
      console.error("Error sending test notification:", err);
      Alert.alert("❌ Error", "Failed to send test notification");
    }
  };

  const getIconConfig = (type) => {
    switch (type) {
      case "success":
        return {
          icon: <CheckCircle size={20} color={tc(C.green)} />,
          bg: C.greenPale,
        };
      case "warning":
        return {
          icon: <AlertTriangle size={20} color={tc(C.amber)} />,
          bg: C.amberDim,
        };
      case "job":
        return {
          icon: <Briefcase size={20} color={tc(C.indigo)} />,
          bg: C.indigoDim,
        };
      default:
        return { icon: <Info size={20} color={tc(C.blue)} />, bg: C.blueDim };
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  // Group into "Today" / "Earlier" like Wecasa; tapping a job notification opens that offer.
  const ago = (d) => {
    const mins = Math.max(1, Math.round((Date.now() - new Date(d)) / 60000));
    if (mins < 60) return `${mins}m`;
    if (mins < 60 * 24) return `${Math.round(mins / 60)}h`;
    return `${Math.round(mins / 1440)}d`;
  };
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const grouped = [];
  const todayItems = notifications.filter((n) => new Date(n.createdAt) >= startOfToday);
  const earlierItems = notifications.filter((n) => new Date(n.createdAt) < startOfToday);
  if (todayItems.length) grouped.push({ _id: "hdr-today", header: "Today" }, ...todayItems);
  if (earlierItems.length) grouped.push({ _id: "hdr-earlier", header: "Earlier" }, ...earlierItems);

  const openNotification = (item) => {
    markAsRead(item._id);
    if (item.type === "job" && item.bookingId) {
      navigation.navigate("OfferDetail", { offerId: item.bookingId });
    }
  };

  const renderItem = ({ item }) => {
    if (item.header) return <Text style={styles.groupHeader}>{item.header}</Text>;
    const { icon, bg } = getIconConfig(item.type);
    return (
      <TouchableOpacity
        style={[styles.card, !item.isRead && styles.cardUnread]}
        onPress={() => openNotification(item)}
        activeOpacity={0.75}
      >
        {/* Left accent bar for unread */}
        {!item.isRead && <View style={styles.accentBar} />}

        <View style={[styles.iconWrap, ts({ backgroundColor: bg })]}>{icon}</View>

        <View style={styles.cardContent}>
          <View style={styles.cardTitleRow}>
            <Text
              style={[styles.cardTitle, !item.isRead && styles.cardTitleUnread]}
              numberOfLines={1}
            >
              {item.title}
            </Text>
            {!item.isRead && <View style={styles.unreadDot} />}
          </View>
          <Text style={styles.cardMessage} numberOfLines={2}>
            {item.message}
          </Text>
          <Text style={styles.cardTime}>
            {ago(item.createdAt)} ago · {new Date(item.createdAt).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}
            {item.type === "job" && item.bookingId ? "  ·  Tap to view offer" : ""}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  const renderHeader = () =>
    unreadCount > 0 ? (
      <View style={styles.unreadBanner}>
        <View style={styles.unreadBannerDot} />
        <Text style={styles.unreadBannerText}>
          {unreadCount} unread notification{unreadCount > 1 ? "s" : ""}
        </Text>
      </View>
    ) : (
      <View style={styles.allReadBanner}>
        <CheckCircle size={14} color={tc(C.green)} />
        <Text style={styles.allReadText}>All caught up</Text>
      </View>
    );

  return (
    <SafeAreaView style={styles.container}>
      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} accessibilityLabel="Back">
          <ChevronLeft size={22} color={tc(U.ink)} />
        </TouchableOpacity>
        <View style={styles.headerRight}>
          <TouchableOpacity style={styles.testBtn} onPress={handleTestNotification} accessibilityLabel="Play a test notification">
            <Volume2 size={18} color={tc(U.ink)} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.titleRow}>
        <Text style={styles.headerTitle}>Notifications</Text>
        {notifications.some((n) => !n.isRead) && (
          <TouchableOpacity onPress={markAllAsRead} hitSlop={10}>
            <Text style={styles.markAllText}>Mark all read</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ── Content ── */}
      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={tc(C.green)} />
        </View>
      ) : notifications.length === 0 ? (
        <View style={styles.emptyContainer}>
          <View style={styles.emptyIconWrap}>
            <Bell size={36} color={tc(C.green)} />
          </View>
          <Text style={styles.emptyTitle}>No notifications yet</Text>
          <Text style={styles.emptySub}>
            We'll let you know when something important happens.
          </Text>
        </View>
      ) : (
        <FlatList
          data={grouped}
          keyExtractor={(item) => item._id}
          renderItem={renderItem}
          ListHeaderComponent={renderHeader}
          contentContainerStyle={styles.listContainer}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={tcs([C.green], "bg")}
              tintColor={tc(C.green)}
            />
          }
        />
      )}
    </SafeAreaView>
  );
};

// ─────────────────────────────────────────────────────────────
// STYLES
// ─────────────────────────────────────────────────────────────
const styles = themed(StyleSheet.create({
  container: { flex: 1, backgroundColor: U.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 6 },
  backBtn: { width: 42, height: 42, borderRadius: 13, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  testBtn: { width: 42, height: 42, borderRadius: 13, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  titleRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4 },
  headerTitle: { fontSize: 27, fontWeight: "800", color: U.ink, letterSpacing: -0.5 },
  markAllText: { fontSize: 15, fontWeight: "700", color: U.green, marginBottom: 4 },
  unreadBanner: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 6 },
  unreadBannerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: U.green },
  unreadBannerText: { fontSize: 14, color: U.sub, fontWeight: "600" },
  allReadBanner: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 6 },
  allReadText: { fontSize: 14, color: U.sub, fontWeight: "600" },
  listContainer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 32, gap: 10 },
  card: { flexDirection: "row", alignItems: "flex-start", gap: 12, backgroundColor: U.card, borderRadius: 18, borderWidth: 1, borderColor: U.line, padding: 14, overflow: "hidden" },
  cardUnread: { borderColor: "#BFDCCD" },
  accentBar: { position: "absolute", left: 0, top: 0, bottom: 0, width: 4, backgroundColor: U.green },
  iconWrap: { width: 42, height: 42, borderRadius: 13, justifyContent: "center", alignItems: "center", flexShrink: 0 },
  cardContent: { flex: 1 },
  cardTitleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 2 },
  cardTitle: { fontSize: 15, fontWeight: "700", color: U.sub, flex: 1, marginRight: 6 },
  cardTitleUnread: { fontWeight: "800", color: U.ink },
  unreadDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: U.green, flexShrink: 0 },
  cardMessage: { fontSize: 14, color: U.sub, lineHeight: 20, marginBottom: 6 },
  cardTime: { fontSize: 12, color: U.faint, fontWeight: "600" },
  centered: { flex: 1, justifyContent: "center", alignItems: "center" },
  emptyContainer: { flex: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 40 },
  emptyIconWrap: { width: 64, height: 64, borderRadius: 20, backgroundColor: U.mint, justifyContent: "center", alignItems: "center", marginBottom: 16 },
  emptyTitle: { fontSize: 18, fontWeight: "800", color: U.ink, marginBottom: 6 },
  emptySub: { fontSize: 14, color: U.sub, textAlign: "center", lineHeight: 20 },
  groupHeader: { fontSize: 19, fontWeight: "800", color: U.ink, marginTop: 14, marginBottom: 2 },
}));

export default NotificationScreen;
