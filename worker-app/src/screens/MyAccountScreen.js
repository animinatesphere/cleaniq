import React, { useState, useContext, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  Modal,
} from "react-native";
import { AuthContext, API_URL } from "../context/AuthContext";
import {
  User,
  Mail,
  Phone,
  MapPin,
  LogOut,
  Edit2,
  Save,
  X,
  ChevronRight,
  Briefcase,
  TrendingUp,
  CreditCard,
  ShieldCheck,
  Wallet,
  DollarSign,
  ArrowUpRight,
  AlertCircle,
  Check,
  Trash2,
  Clock,
  PawPrint,
  CalendarDays,
  Inbox,
  PlayCircle,
  Users,
  MessageCircle,
  Star,
  Moon,
  FileText,
  Bell,
} from "lucide-react-native";
import { MenuRow, SectionLabel } from "./settings/common";
import useWorkerStats, { ratingLabel } from "../hooks/useWorkerStats";
import axios from "axios";
import {
  NEU_BG,
  neuRaised,
  neuRaisedSm,
  neuInset,
  neuCircle,
  neuGreenRaised,
} from "../theme/neumorphic";
import { tc, themed, ts } from "../theme/dark";
import { U } from "../theme/ui";

const MyAccountScreen = ({ navigation }) => {
  const { workerInfo, logout, updateWorkerInfo } = useContext(AuthContext);
  const { stats: workerStats } = useWorkerStats();
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [wallet, setWallet] = useState({
    totalEarned: 0,
    balance: 0,
    onHold: 0,
    withdrawn: 0,
  });
  const [walletLoading, setWalletLoading] = useState(true);
  const [withdrawalHistory, setWithdrawalHistory] = useState([]);
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawLoading, setWithdrawLoading] = useState(false);

  const [formData, setFormData] = useState({
    firstName: workerInfo?.firstName || "",
    lastName: workerInfo?.lastName || "",
    email: workerInfo?.email || "",
    phone: workerInfo?.phone || "",
    address: workerInfo?.address || "",
    postcode: workerInfo?.postcode || "",
    bankName: workerInfo?.bankDetails?.bankName || "",
    accountName: workerInfo?.bankDetails?.accountName || "",
    accountNumber: workerInfo?.bankDetails?.accountNumber || "",
    sortCode: workerInfo?.bankDetails?.sortCode || "",
  });

  useEffect(() => {
    fetchWalletData();
  }, [workerInfo?.id]);

  const fetchWalletData = async () => {
    if (!workerInfo?.id) {
      console.warn("Worker ID not available");
      setWalletLoading(false);
      return;
    }

    setWalletLoading(true);

    const timeoutPromise = new Promise((resolve) => {
      setTimeout(() => {
        console.warn("Wallet fetch timeout - using default values");
        resolve("timeout");
      }, 5000);
    });

    try {
      try {
        const walletRes = await Promise.race([
          axios.get(`${API_URL}/payments/wallet/${workerInfo.id}`),
          timeoutPromise.then(() => {
            throw new Error("Wallet fetch timeout");
          }),
        ]);
        setWallet(walletRes.data || {});
      } catch (walletError) {
        console.error("Error fetching wallet:", walletError.message);
        setWallet({ totalEarned: 0, balance: 0, onHold: 0, withdrawn: 0 });
      }

      try {
        const historyRes = await axios.get(
          `${API_URL}/payments/withdrawals/${workerInfo.id}`,
        );
        setWithdrawalHistory(historyRes.data || []);
      } catch (historyError) {
        console.error(
          "Error fetching withdrawal history:",
          historyError.message,
        );
        setWithdrawalHistory([]);
      }
    } catch (error) {
      console.error("Unexpected error in fetchWalletData:", error);
      setWallet({ totalEarned: 0, balance: 0, onHold: 0, withdrawn: 0 });
      setWithdrawalHistory([]);
    } finally {
      setWalletLoading(false);
    }
  };

  const handleRequestWithdrawal = async () => {
    const amount = parseFloat(withdrawAmount);

    if (!amount || amount <= 0) {
      Alert.alert("Invalid", "Please enter a valid amount");
      return;
    }

    if (!workerInfo?.bankDetails?.accountName) {
      Alert.alert(
        "Bank Details Required",
        "Please add your bank details before withdrawing",
      );
      setShowWithdrawModal(false);
      setIsEditing(true);
      return;
    }

    setWithdrawLoading(true);
    try {
      const response = await axios.post(
        `${API_URL}/payments/withdraw/${workerInfo.id}`,
        { amount },
      );
      Alert.alert("Success", response.data.message, [
        {
          text: "OK",
          onPress: () => {
            setWithdrawAmount("");
            setShowWithdrawModal(false);
            fetchWalletData();
          },
        },
      ]);
    } catch (error) {
      Alert.alert(
        "Error",
        error.response?.data?.error || "Failed to request withdrawal",
      );
    } finally {
      setWithdrawLoading(false);
    }
  };

  const handleEditChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSaveProfile = async () => {
    setLoading(true);
    try {
      const payload = {
        firstName: formData.firstName,
        lastName: formData.lastName,
        email: formData.email,
        phone: formData.phone,
        address: formData.address,
        postcode: formData.postcode,
        bankDetails: {
          bankName: formData.bankName,
          accountName: formData.accountName,
          accountNumber: formData.accountNumber,
          sortCode: formData.sortCode,
        },
      };

      await axios.put(`${API_URL}/workers/${workerInfo.id}/profile`, payload);

      await updateWorkerInfo({
        firstName: formData.firstName,
        lastName: formData.lastName,
        email: formData.email,
        phone: formData.phone,
        address: formData.address,
        postcode: formData.postcode,
        bankDetails: {
          bankName: formData.bankName,
          accountName: formData.accountName,
          accountNumber: formData.accountNumber,
          sortCode: formData.sortCode,
        },
      });

      Alert.alert("Success", "Profile updated successfully!");
      setIsEditing(false);
    } catch (error) {
      Alert.alert(
        "Error",
        error.response?.data?.error || "Failed to update profile",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    Alert.alert("Log Out", "Are you sure you want to log out?", [
      { text: "Cancel", style: "cancel" },
      { text: "Log Out", style: "destructive", onPress: logout },
    ]);
  };

  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleDeleteAccount = () => {
    Alert.alert(
      "Delete Account",
      "This will permanently delete your account and all your personal data. This cannot be undone.\n\nYour completed job records will be anonymised.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete My Account",
          style: "destructive",
          onPress: async () => {
            setDeletingAccount(true);
            try {
              const response = await axios.delete(
                `${API_URL}/workers/${workerInfo.id}/delete-account`,
              );
              Alert.alert("Account Deleted", "Your account has been permanently deleted.", [
                { text: "OK", onPress: logout },
              ]);
            } catch (error) {
              Alert.alert(
                "Error",
                error.response?.data?.error || "Could not delete account. Please try again.",
              );
            } finally {
              setDeletingAccount(false);
            }
          },
        },
      ],
    );
  };

  const bank = workerInfo?.bankDetails || {};
  const group = (title, rows) => (
    <>
      <Text style={styles.mxSec}>{title}</Text>
      <View style={styles.mxCard}>
        {rows.map(([Icon, label, sub, to], i) => (
          <TouchableOpacity key={label} style={[styles.mxRow, i < rows.length - 1 && styles.mxRowLine]} onPress={() => navigation.navigate(to)} activeOpacity={0.7}>
            <View style={styles.mxIcon}><Icon size={18} color={tc(U.green)} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.mxLabel}>{label}</Text>
              {!!sub && <Text style={styles.mxSub} numberOfLines={1}>{sub}</Text>}
            </View>
            <ChevronRight size={18} color={tc(U.faint)} />
          </TouchableOpacity>
        ))}
      </View>
    </>
  );

  return (
    <SafeAreaView style={styles.mxRoot}>
      <View style={styles.mxHead}>
        <Text style={styles.mxTitle}>{isEditing ? "Edit details" : "My account"}</Text>
        <TouchableOpacity onPress={() => setIsEditing(!isEditing)} style={styles.mxIconBtn} accessibilityLabel={isEditing ? "Cancel" : "Edit details"}>
          {isEditing ? <X size={20} color={tc(U.ink)} /> : <Edit2 size={18} color={tc(U.ink)} />}
        </TouchableOpacity>
      </View>

      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {/* Who you are */}
        <View style={[styles.mxCard, styles.mxProfile]}>
          <View style={styles.mxAvatar}>
            <Text style={styles.mxAvatarTxt}>{workerInfo?.firstName?.charAt(0)}{workerInfo?.lastName?.charAt(0)}</Text>
            <View style={styles.mxVerified}><ShieldCheck size={12} color="#fff" /></View>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.mxName} numberOfLines={1}>{workerInfo?.firstName} {workerInfo?.lastName}</Text>
            <Text style={styles.mxEmail} numberOfLines={1}>{workerInfo?.email}</Text>
            <View style={styles.mxStats}>
              <Text style={styles.mxStat}><Text style={styles.mxStatBold}>{workerStats.jobsDone}</Text> jobs done</Text>
              <Text style={styles.mxDot}>·</Text>
              <Star size={13} color={tc("#D97706")} fill={tc("#D97706")} />
              <Text style={styles.mxStat}>
                <Text style={styles.mxStatBold}>{ratingLabel(workerStats)}</Text>
                {workerStats.ratingCount ? ` (${workerStats.ratingCount})` : ""}
              </Text>
            </View>
          </View>
        </View>

        {isEditing ? (
          <View style={{ marginHorizontal: 20 }}>
            <Text style={[styles.mxSec, { marginHorizontal: 0 }]}>About you</Text>
            {[["firstName", "First name"], ["lastName", "Last name"], ["phone", "Phone", { keyboardType: "phone-pad" }]].map(([k, label, extra]) => (
              <View key={k} style={styles.mxField}>
                <Text style={styles.mxFieldLbl}>{label}</Text>
                <TextInput style={styles.mxInput} value={formData[k]} onChangeText={(t) => handleEditChange(k, t)} placeholderTextColor={tc(U.faint)} {...(extra || {})} />
              </View>
            ))}
            <Text style={[styles.mxSec, { marginHorizontal: 0 }]}>Bank details</Text>
            <Text style={styles.mxHint}>Your pay goes to this account.</Text>
            {[["bankName", "Bank", { placeholder: "e.g. Barclays" }], ["accountName", "Name on the account", { placeholder: "Your name" }], ["accountNumber", "Account number", { keyboardType: "number-pad", placeholder: "8 digits", maxLength: 8 }], ["sortCode", "Sort code", { keyboardType: "number-pad", placeholder: "00-00-00" }]].map(([k, label, extra]) => (
              <View key={k} style={styles.mxField}>
                <Text style={styles.mxFieldLbl}>{label}</Text>
                <TextInput style={styles.mxInput} value={formData[k]} onChangeText={(t) => handleEditChange(k, t)} placeholderTextColor={tc(U.faint)} {...extra} />
              </View>
            ))}
            <TouchableOpacity style={styles.mxSave} onPress={handleSaveProfile} disabled={loading} activeOpacity={0.85}>
              {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.mxSaveTxt}>Save</Text>}
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {group("Money", [[Wallet, "Earnings", "What you're owed, payouts and weekly totals", "Earnings"]])}
            <View style={[styles.mxCard, styles.mxBank]}>
              <CreditCard size={18} color={tc(U.green)} />
              <View style={{ flex: 1 }}>
                <Text style={styles.mxLabel}>{bank.bankName || "No bank added"}</Text>
                <Text style={styles.mxSub}>
                  {bank.accountNumber ? `${bank.accountName ? bank.accountName + " · " : ""}••••${String(bank.accountNumber).slice(-4)}${bank.sortCode ? " · " + bank.sortCode : ""}` : "Add your bank so you can be paid"}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIsEditing(true)} hitSlop={10}>
                <Text style={styles.mxLink}>{bank.accountNumber ? "Change" : "Add"}</Text>
              </TouchableOpacity>
            </View>
            {group("Work settings", [
              [Briefcase, "Services", "The cleaning you take on", "ServicesSettings"],
              [Clock, "Working hours", "When you'd like offers", "WorkingHours"],
              [MapPin, "Travel area", "Where and how far you'll travel", "TravelArea"],
              [PawPrint, "Personal preferences", "For example, homes with pets", "PersonalPreferences"],
            ])}
            {group("My jobs", [
              [CalendarDays, "My appointments", "", "MyAppointments"],
              [Inbox, "My offers", "", "MyOffers"],
            ])}
            {group("Profile", [
              [User, "Personal information", "Name, contact details and address", "PersonalInfo"],
              [FileText, "My documents", "ID, right to work, DBS and CV", "Documents"],
            ])}
            {group("App", [
              [Bell, "Notifications", "", "Notifications"],
              [Moon, "Appearance", "Light or dark", "Appearance"],
            ])}
            {group("More", [
              [PlayCircle, "Tips and advice", "", "Tips"],
              [Users, "Sponsor a cleaner", "", "Sponsor"],
              [MessageCircle, "Contact us and help", "", "Help"],
            ])}

            <TouchableOpacity style={styles.mxLogout} onPress={handleLogout} activeOpacity={0.8}>
              <LogOut size={18} color={tc(U.red)} />
              <Text style={styles.mxLogoutTxt}>Log out</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.mxDelete} onPress={handleDeleteAccount} disabled={deletingAccount}>
              {deletingAccount ? <ActivityIndicator size="small" color={tc(U.faint)} /> : (
                <>
                  <Trash2 size={15} color={tc(U.faint)} />
                  <Text style={styles.mxDeleteTxt}>Delete account</Text>
                </>
              )}
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {/* Withdrawal Modal */}
      <Modal
        visible={showWithdrawModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowWithdrawModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Request Withdrawal</Text>
              <TouchableOpacity onPress={() => setShowWithdrawModal(false)}>
                <X size={24} color={tc("#10201A")} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalBody}
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.modalSection}>
                <Text style={styles.modalLabel}>Available Balance</Text>
                <Text style={styles.modalBalance}>
                  £{wallet?.balance?.toFixed(2) || "0.00"}
                </Text>
              </View>

              <View style={styles.modalSection}>
                <Text style={styles.modalLabel}>Withdrawal Amount</Text>
                <View style={styles.withdrawInputContainer}>
                  <DollarSign size={20} color={tc("#0F6B4C")} />
                  <TextInput
                    style={styles.withdrawInput}
                    placeholder="Enter amount"
                    value={withdrawAmount}
                    onChangeText={setWithdrawAmount}
                    keyboardType="decimal-pad"
                    placeholderTextColor={tc("#9CA3AF")}
                  />
                </View>
                <Text style={styles.modalHint}>
                  Minimum: £20 | Maximum: £1000
                </Text>
              </View>

              <View style={styles.modalSection}>
                <Text style={styles.modalLabel}>Bank Account</Text>
                <View style={styles.bankDetailsBox}>
                  <Text style={styles.bankDetailText}>
                    {workerInfo?.bankDetails?.bankName || "No bank details"}
                  </Text>
                  <Text style={styles.bankDetailText}>
                    {workerInfo?.bankDetails?.accountName || ""}
                  </Text>
                  <Text style={styles.bankDetailText}>
                    {workerInfo?.bankDetails?.accountNumber
                      ? `••••${workerInfo.bankDetails.accountNumber.slice(-4)}`
                      : "Not set"}
                  </Text>
                </View>
              </View>

              <View style={styles.modalInfoBox}>
                <AlertCircle size={16} color={tc("#F59E0B")} />
                <Text style={styles.modalInfoText}>
                  The amount will be deducted from your wallet and sent to your
                  bank account. Admin approval may take 24-48 hours.
                </Text>
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setShowWithdrawModal(false)}
                disabled={withdrawLoading}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalConfirmButton}
                onPress={handleRequestWithdrawal}
                disabled={withdrawLoading || !withdrawAmount}
              >
                {withdrawLoading ? (
                  <ActivityIndicator color={tc("#FFFFFF")} size="small" />
                ) : (
                  <Text style={styles.modalConfirmText}>
                    Confirm Withdrawal
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = themed(StyleSheet.create({
  mxRoot: { flex: 1, backgroundColor: U.bg },
  mxHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 8, paddingBottom: 6 },
  mxTitle: { fontSize: 27, fontWeight: "800", color: U.ink, letterSpacing: -0.5 },
  mxIconBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: U.card, borderWidth: 1, borderColor: U.line, alignItems: "center", justifyContent: "center" },
  mxCard: { backgroundColor: U.card, borderRadius: 20, borderWidth: 1, borderColor: U.line, marginHorizontal: 20, overflow: "hidden" },
  mxProfile: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, marginTop: 10 },
  mxAvatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: U.green, alignItems: "center", justifyContent: "center" },
  mxAvatarTxt: { color: "#fff", fontSize: 22, fontWeight: "800" },
  mxVerified: { position: "absolute", right: -2, bottom: -2, width: 22, height: 22, borderRadius: 11, backgroundColor: "#D97706", borderWidth: 2, borderColor: U.card, alignItems: "center", justifyContent: "center" },
  mxName: { fontSize: 19, fontWeight: "800", color: U.ink },
  mxEmail: { fontSize: 14, fontWeight: "500", color: U.sub, marginTop: 1 },
  mxStats: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 8 },
  mxStat: { fontSize: 13, fontWeight: "500", color: U.sub },
  mxStatBold: { fontWeight: "800", color: U.ink },
  mxDot: { color: U.faint, marginHorizontal: 2 },
  mxSec: { fontSize: 19, fontWeight: "800", color: U.ink, marginHorizontal: 20, marginTop: 24, marginBottom: 10 },
  mxRow: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 13, paddingHorizontal: 16 },
  mxRowLine: { borderBottomWidth: 1, borderBottomColor: U.line },
  mxIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: U.mint, alignItems: "center", justifyContent: "center" },
  mxLabel: { fontSize: 16, fontWeight: "700", color: U.ink },
  mxSub: { fontSize: 13, fontWeight: "500", color: U.sub, marginTop: 1 },
  mxLink: { fontSize: 15, fontWeight: "700", color: U.green },
  mxBank: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, marginTop: 10 },
  mxLogout: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginHorizontal: 20, marginTop: 28, height: 52, borderRadius: 16, backgroundColor: U.card, borderWidth: 1, borderColor: U.line },
  mxLogoutTxt: { fontSize: 16, fontWeight: "800", color: U.red },
  mxDelete: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 14, paddingVertical: 8 },
  mxDeleteTxt: { fontSize: 14, fontWeight: "600", color: U.faint },
  mxField: { marginBottom: 12 },
  mxFieldLbl: { fontSize: 13, fontWeight: "700", color: U.sub, marginBottom: 6 },
  mxInput: { height: 50, borderRadius: 14, borderWidth: 1, borderColor: U.line, backgroundColor: U.card, paddingHorizontal: 14, fontSize: 16, color: U.ink },
  mxHint: { fontSize: 14, fontWeight: "500", color: U.sub, marginTop: -4, marginBottom: 12 },
  mxSave: { height: 54, borderRadius: 16, backgroundColor: U.green, alignItems: "center", justifyContent: "center", marginTop: 8 },
  mxSaveTxt: { color: "#fff", fontSize: 17, fontWeight: "800" },
  container: { flex: 1, backgroundColor: NEU_BG },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: NEU_BG,
    borderBottomWidth: 0.5,
    borderBottomColor: "#CDEBDB",
  },
  headerTitle: { fontSize: 18, fontWeight: "800", color: "#10201A" },
  editButton: { padding: 8, borderRadius: 12, backgroundColor: "#E3F3EA" },
  content: { flex: 1 },
  profileHeader: { alignItems: "center", paddingVertical: 24 },
  avatarLarge: {
    ...neuCircle,
    width: 90,
    height: 90,
    backgroundColor: "#0F6B4C",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 16,
    position: "relative",
  },
  avatarText: { fontSize: 32, fontWeight: "800", color: "#FFFFFF" },
  verifiedBadge: {
    position: "absolute",
    bottom: 0,
    right: 0,
    backgroundColor: "#F59E0B",
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 3,
    borderColor: NEU_BG,
  },
  profileName: {
    fontSize: 24,
    fontWeight: "800",
    color: "#10201A",
    marginBottom: 4,
  },
  profileEmail: { fontSize: 14, color: "#5B6A63", fontWeight: "500" },
  statsContainer: {
    ...neuRaised,
    flexDirection: "row",
    marginHorizontal: 16,
    borderRadius: 20,
    paddingVertical: 16,
    marginBottom: 24,
  },
  statBox: { flex: 1, alignItems: "center" },
  statIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  statValue: { fontSize: 20, fontWeight: "800", color: "#10201A" },
  statLabel: {
    fontSize: 12,
    color: "#5B6A63",
    fontWeight: "600",
    marginTop: 2,
  },
  statDivider: { width: 1, backgroundColor: "#CDEBDB" },
  sectionsWrapper: { paddingHorizontal: 16, gap: 24 },
  section: { gap: 0 },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#5B6A63",
    textTransform: "uppercase",
    marginBottom: 12,
    letterSpacing: 0.5,
    marginLeft: 4,
  },
  infoCard: {
    ...neuRaisedSm,
    borderRadius: 20,
    paddingHorizontal: 16,
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 16,
    gap: 16,
  },
  infoTextContainer: { flex: 1 },
  infoLabel: {
    fontSize: 12,
    color: "#8C9BC4",
    fontWeight: "600",
    marginBottom: 4,
  },
  infoValue: { fontSize: 15, fontWeight: "600", color: "#10201A" },
  infoDivider: { height: 1, backgroundColor: "#E3F3EA", marginLeft: 34 },
  settingItem: {
    ...neuRaisedSm,
    borderRadius: 20,
    padding: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  settingTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#10201A",
    marginBottom: 2,
  },
  settingSubtitle: { fontSize: 12, color: "#8C9BC4" },
  logoutButton: {
    ...neuInset,
    marginHorizontal: 16,
    marginTop: 32,
    paddingVertical: 16,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  logoutButtonText: { fontSize: 15, fontWeight: "700", color: "#EF4444" },
  deleteAccountButton: {
    marginHorizontal: 16,
    marginTop: 12,
    paddingVertical: 14,
    borderRadius: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  deleteAccountText: { fontSize: 14, fontWeight: "600", color: "#9CA3AF" },
  editForm: { paddingHorizontal: 16 },
  sectionHeader: {
    fontSize: 18,
    fontWeight: "800",
    color: "#10201A",
    marginTop: 16,
    marginBottom: 16,
  },
  hintText: {
    fontSize: 13,
    color: "#5B6A63",
    marginBottom: 16,
    marginTop: -12,
  },
  inputGroup: { marginBottom: 16 },
  label: {
    fontSize: 13,
    fontWeight: "600",
    color: "#5B6A63",
    marginBottom: 8,
    marginLeft: 4,
  },
  input: {
    ...neuInset,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    color: "#10201A",
    fontWeight: "500",
  },
  saveButton: {
    ...neuGreenRaised,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: "center",
    marginTop: 24,
    marginBottom: 40,
  },
  saveButtonText: { fontSize: 16, fontWeight: "700", color: "#FFFFFF" },
  walletCard: {
    ...neuRaisedSm,
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    borderLeftWidth: 4,
    borderLeftColor: "#0F6B4C",
  },
  walletHeader: { flexDirection: "row", alignItems: "center", gap: 16 },
  walletIconBox: {
    width: 50,
    height: 50,
    borderRadius: 12,
    backgroundColor: "#E3F3EA",
    justifyContent: "center",
    alignItems: "center",
  },
  walletLabel: { fontSize: 12, color: "#5B6A63", fontWeight: "600" },
  walletAmount: {
    fontSize: 28,
    fontWeight: "800",
    color: "#0F6B4C",
    marginTop: 4,
  },
  walletStatsRow: {
    flexDirection: "row",
    backgroundColor: "#F4F6F8",
    borderRadius: 16,
    padding: 12,
    marginBottom: 16,
  },
  walletStatBox: { flex: 1, alignItems: "center" },
  walletStatLabel: { fontSize: 11, color: "#5B6A63", fontWeight: "600" },
  walletStatValue: {
    fontSize: 16,
    fontWeight: "700",
    color: "#10201A",
    marginTop: 4,
  },
  walletStatDivider: { width: 1, backgroundColor: "#CDEBDB" },
  withdrawButton: {
    ...neuGreenRaised,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
    paddingVertical: 16,
    borderRadius: 16,
    marginBottom: 20,
  },
  withdrawButtonText: { fontSize: 15, fontWeight: "700", color: "#FFFFFF" },
  upcomingPaymentsSection: {
    ...neuRaisedSm,
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    borderLeftWidth: 5,
    borderLeftColor: "#F59E0B",
  },
  upcomingTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: "#10201A",
    marginBottom: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E3F3EA",
  },
  upcomingPaymentCard: {
    backgroundColor: "#FFFBEB",
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderLeftWidth: 5,
    borderLeftColor: "#F59E0B",
  },
  paymentCardLeft: { flex: 1, paddingRight: 12 },
  paymentAmount: {
    fontSize: 20,
    fontWeight: "900",
    color: "#D97706",
    marginBottom: 6,
  },
  paymentDate: {
    fontSize: 12,
    color: "#6B7280",
    fontWeight: "600",
    marginBottom: 4,
  },
  paymentJobsCount: {
    fontSize: 11,
    color: "#F59E0B",
    fontWeight: "700",
    marginTop: 2,
  },
  paymentStatusBadge: {
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#F59E0B",
    justifyContent: "center",
    alignItems: "center",
  },
  paymentStatus: { fontSize: 11, fontWeight: "800", color: "#D97706" },
  emptyPaymentsBox: {
    backgroundColor: "#E3F3EA",
    borderRadius: 12,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#A8E0C4",
    borderStyle: "dashed",
  },
  emptyPaymentsText: {
    fontSize: 13,
    color: "#5B6A63",
    textAlign: "center",
    fontWeight: "600",
    lineHeight: 20,
  },
  walletNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#E3F3EA",
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 0.5,
    borderColor: "#A8E0C4",
  },
  walletNoteText: {
    flex: 1,
    fontSize: 13,
    color: "#0F6B4C",
    fontWeight: "500",
  },
  historySection: { marginTop: 12 },
  historyTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: "#10201A",
    marginBottom: 12,
  },
  historyItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#E3F3EA",
  },
  historyItemLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  historyStatusBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  historyAmount: { fontSize: 14, fontWeight: "700", color: "#10201A" },
  historyDate: { fontSize: 12, color: "#8C9BC4", marginTop: 2 },
  historyStatus: { fontSize: 12, fontWeight: "600" },
  loadingBox: {
    paddingVertical: 40,
    justifyContent: "center",
    alignItems: "center",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    justifyContent: "flex-end",
  },
  modalContent: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: "90%",
    paddingTop: 20,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  modalTitle: { fontSize: 20, fontWeight: "800", color: "#10201A" },
  modalBody: { paddingHorizontal: 20, maxHeight: "70%" },
  modalSection: { marginBottom: 24 },
  modalLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: "#5B6A63",
    marginBottom: 8,
  },
  modalBalance: { fontSize: 28, fontWeight: "800", color: "#0F6B4C" },
  withdrawInputContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#F4F6F8",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 0.5,
    borderColor: "#CDEBDB",
  },
  withdrawInput: { flex: 1, fontSize: 16, color: "#10201A", fontWeight: "600" },
  modalHint: { fontSize: 12, color: "#5B6A63", marginTop: 8 },
  bankDetailsBox: {
    backgroundColor: "#F4F6F8",
    borderRadius: 12,
    padding: 12,
    borderLeftWidth: 4,
    borderLeftColor: "#0F6B4C",
  },
  bankDetailText: {
    fontSize: 13,
    color: "#10201A",
    fontWeight: "600",
    marginVertical: 4,
  },
  modalInfoBox: {
    flexDirection: "row",
    gap: 12,
    backgroundColor: "#FEF3C7",
    borderRadius: 12,
    padding: 12,
    marginBottom: 24,
  },
  modalInfoText: { flex: 1, fontSize: 12, color: "#92400E", fontWeight: "500" },
  modalFooter: {
    flexDirection: "row",
    gap: 12,
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  modalCancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: "#CDEBDB",
  },
  modalCancelText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#5B6A63",
    textAlign: "center",
  },
  modalConfirmButton: {
    ...neuGreenRaised,
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  modalConfirmText: { fontSize: 15, fontWeight: "700", color: "#FFFFFF" },
  wcMenus: { marginHorizontal: 20, marginTop: 8, marginBottom: 10, backgroundColor: "#FFFFFF", borderRadius: 20, paddingHorizontal: 16, paddingBottom: 6 },
}));

export default MyAccountScreen;
