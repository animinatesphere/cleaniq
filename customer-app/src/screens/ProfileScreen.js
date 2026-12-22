// Account: in the new white and green design (like Home and Book). Your details, saved address,
// password, payments (transaction history), regular cleans, appearance, log out, delete account.
import { useState, useContext, useEffect } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Alert, Platform, KeyboardAvoidingView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  User, MapPin, Lock, LogOut, Trash2, ChevronRight, ChevronDown, Receipt, Repeat, MessageCircle, Palette, Eye, EyeOff, CalendarDays,
} from "lucide-react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AuthContext, API_URL } from "../context/AuthContext";
import { tc, themed } from "../theme/dark";
import { ff } from "../theme/fonts";
import { P, H1, Go } from "../components/flow/ui";
import AppearancePicker from "../components/AppearancePicker";

const ADDRESS_STORE_KEY = "@cleaniq_saved_address";
// Older versions let people type a card number here and kept it on the phone. Payments are made
// with Stripe, so that copy was never used: it is removed from the phone.
const OLD_CARD_STORE_KEY = "@cleaniq_saved_card";

function Field({ label, value, onChangeText, editable = true, keyboardType, autoCapitalize = "words", secure, onToggleSecure, placeholder }) {
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={[s.inputRow, !editable && { opacity: 0.6 }]}>
        <TextInput
          style={s.input}
          value={value}
          onChangeText={onChangeText}
          editable={editable}
          keyboardType={keyboardType || "default"}
          autoCapitalize={autoCapitalize}
          secureTextEntry={!!secure}
          placeholder={placeholder || ""}
          placeholderTextColor={tc("#8A9690")}
          autoCorrect={false}
          accessibilityLabel={label}
        />
        {onToggleSecure ? (
          <TouchableOpacity onPress={onToggleSecure} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={secure ? "Show password" : "Hide password"}>
            {secure ? <Eye size={19} color={tc(P.sub)} /> : <EyeOff size={19} color={tc(P.sub)} />}
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

/** A row in a group: icon tile, title, note, and either a chevron (opens a screen) or opens below. */
function Row({ Icon, title, note, onPress, open, expands, last, danger }) {
  return (
    <TouchableOpacity style={[s.row, !last && s.rowLine]} onPress={onPress} activeOpacity={0.75} accessibilityRole="button" accessibilityState={expands ? { expanded: !!open } : undefined}>
      <View style={[s.rowIcon, danger && { backgroundColor: "#FDECEA" }]}>
        <Icon size={20} color={tc(danger ? "#B42318" : P.green)} strokeWidth={2.2} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[s.rowTitle, danger && { color: "#B42318" }]}>{title}</Text>
        {note ? <Text style={s.rowNote} numberOfLines={2}>{note}</Text> : null}
      </View>
      {expands
        ? <ChevronDown size={20} color={tc(P.sub)} style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }} />
        : <ChevronRight size={20} color={tc(P.sub)} />}
    </TouchableOpacity>
  );
}

const Group = ({ title, children }) => (
  <View style={{ marginTop: 26 }}>
    <Text style={s.groupTitle}>{title}</Text>
    <View style={s.group}>{children}</View>
  </View>
);

const Panel = ({ children }) => <View style={s.panel}>{children}</View>;

function Buttons({ onCancel, onSave, busy, saveLabel = "Save" }) {
  return (
    <View style={s.btnRow}>
      <TouchableOpacity style={s.cancel} onPress={onCancel} activeOpacity={0.8} accessibilityRole="button"><Text style={s.cancelTxt}>Cancel</Text></TouchableOpacity>
      <View style={{ flex: 1 }}><Go full title={saveLabel} onPress={onSave} busy={busy} /></View>
    </View>
  );
}

const ProfileScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const { customerInfo, userToken, updateProfile, logout } = useContext(AuthContext);
  const [open, setOpen] = useState(""); // which row is open: details | address | password | look

  const [firstName, setFirstName] = useState(customerInfo?.firstName || "");
  const [lastName, setLastName] = useState(customerInfo?.lastName || "");
  const [phone, setPhone] = useState(customerInfo?.phone || "");
  const [savingInfo, setSavingInfo] = useState(false);

  const [address, setAddress] = useState("");
  const [postcode, setPostcode] = useState("");
  const [savedAddr, setSavedAddr] = useState(null);
  const [savingAddr, setSavingAddr] = useState(false);

  const [currentPwd, setCurrentPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [hidePwd, setHidePwd] = useState(true);
  const [changingPwd, setChangingPwd] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(ADDRESS_STORE_KEY);
        if (raw) {
          const { address: a, postcode: p } = JSON.parse(raw);
          setAddress(a || ""); setPostcode(p || "");
          if (a && p) setSavedAddr({ address: a, postcode: p });
        }
        await AsyncStorage.removeItem(OLD_CARD_STORE_KEY);
      } catch {
        // nothing saved on this phone
      }
    })();
  }, []);

  if (!userToken) {
    return (
      <View style={[s.root, s.center, { paddingTop: insets.top + 20 }]}>
        <View style={[s.avatar, { width: 84, height: 84, borderRadius: 42 }]}><User size={38} color={tc(P.green)} /></View>
        <Text style={[s.signTitle]}>Sign in to see your account</Text>
        <Text style={s.signSub}>Log in or create a free account to see your bookings, payments and details.</Text>
        <View style={{ marginTop: 26, flexDirection: "row" }}><Go title="Log in or sign up" onPress={() => navigation.navigate("Login")} /></View>
      </View>
    );
  }

  const toggle = (key) => setOpen((o) => (o === key ? "" : key));
  const initials = [customerInfo?.firstName?.[0], customerInfo?.lastName?.[0]].filter(Boolean).join("").toUpperCase() || "U";
  const fullName = [customerInfo?.firstName, customerInfo?.lastName].filter(Boolean).join(" ");

  const savePersonalInfo = async () => {
    if (!firstName.trim() || !lastName.trim()) return Alert.alert("Required", "First and last name cannot be empty.");
    setSavingInfo(true);
    const res = await updateProfile({ firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim() });
    setSavingInfo(false);
    if (res.success) { setOpen(""); Alert.alert("Saved", "Your details have been updated."); }
    else Alert.alert("Error", res.message);
  };

  const saveAddress = async () => {
    if (!address.trim()) return Alert.alert("Required", "Please enter your address.");
    if (!postcode.trim()) return Alert.alert("Required", "Please enter your postcode.");
    setSavingAddr(true);
    const value = { address: address.trim(), postcode: postcode.trim().toUpperCase() };
    await AsyncStorage.setItem(ADDRESS_STORE_KEY, JSON.stringify(value));
    setSavedAddr(value);
    setSavingAddr(false);
    setOpen("");
    Alert.alert("Saved", "Your address will fill in by itself on your next booking.");
  };

  const changePassword = async () => {
    if (!currentPwd || !newPwd) return Alert.alert("Required", "Please fill in all password fields.");
    if (newPwd.length < 6) return Alert.alert("Too short", "Your new password must be at least 6 characters.");
    if (newPwd !== confirmPwd) return Alert.alert("Not the same", "The new passwords don't match.");
    setChangingPwd(true);
    try {
      const token = await AsyncStorage.getItem("customerToken");
      const res = await fetch(`${API_URL}/customer-auth/change-password`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ currentPassword: currentPwd, newPassword: newPwd }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || "Couldn't change your password.");
      setOpen(""); setCurrentPwd(""); setNewPwd(""); setConfirmPwd("");
      Alert.alert("Password changed", "Use your new password next time you log in.");
    } catch (err) {
      Alert.alert("Not changed", err.message || "Couldn't change your password. Please try again.");
    } finally {
      setChangingPwd(false);
    }
  };

  const confirmLogout = () => Alert.alert("Log out?", "You will need to sign in again to see your account.", [
    { text: "Cancel", style: "cancel" },
    { text: "Log out", style: "destructive", onPress: logout },
  ]);

  const deleteAccount = () => {
    Alert.alert(
      "Delete account",
      "This will permanently delete your account and all your personal data. This cannot be undone.\n\nYour booking history will be anonymised.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete my account",
          style: "destructive",
          onPress: async () => {
            setDeletingAccount(true);
            try {
              const token = await AsyncStorage.getItem("customerToken");
              const res = await fetch(`${API_URL}/customer-auth/account`, {
                method: "DELETE",
                headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) throw new Error(data?.message || "Failed to delete account");
              Alert.alert("Account deleted", "Your account has been permanently deleted.", [{ text: "OK", onPress: logout }]);
            } catch (err) {
              Alert.alert("Error", err.message || "Could not delete account. Please try again.");
            } finally {
              setDeletingAccount(false);
            }
          },
        },
      ],
    );
  };

  const goTab = (name) => navigation.navigate("Main", { screen: name });

  return (
    <View style={s.root}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={[s.content, { paddingTop: insets.top + 14 }]} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <H1>Account</H1>

          <View style={s.me}>
            <View style={s.avatar}><Text style={s.avatarTxt}>{initials}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={s.meName} numberOfLines={1}>{fullName || "Your account"}</Text>
              <Text style={s.meEmail} numberOfLines={1}>{customerInfo?.email}</Text>
            </View>
          </View>

          <Group title="Your cleans">
            <Row Icon={Receipt} title="Payments" note="Everything you've paid, card holds and refunds" onPress={() => navigation.navigate("Payments")} />
            <Row Icon={CalendarDays} title="My bookings" note="Upcoming and past cleans" onPress={() => goTab("Bookings")} />
            <Row Icon={Repeat} title="Regular cleans" note="Pause, restart or cancel" onPress={() => navigation.navigate("RegularCleans")} last />
          </Group>

          <Group title="Your details">
            <Row Icon={User} title="Name and phone" note={[fullName, customerInfo?.phone].filter(Boolean).join(" · ")} expands open={open === "details"} onPress={() => toggle("details")} />
            {open === "details" && (
              <Panel>
                <Field label="First name" value={firstName} onChangeText={setFirstName} />
                <Field label="Last name" value={lastName} onChangeText={setLastName} />
                <Field label="Email address" value={customerInfo?.email || ""} editable={false} autoCapitalize="none" />
                <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoCapitalize="none" placeholder="e.g. 07700 900123" />
                <Buttons busy={savingInfo} onSave={savePersonalInfo} onCancel={() => { setOpen(""); setFirstName(customerInfo?.firstName || ""); setLastName(customerInfo?.lastName || ""); setPhone(customerInfo?.phone || ""); }} />
              </Panel>
            )}
            <Row Icon={MapPin} title="Saved address" note={savedAddr ? `${savedAddr.address}, ${savedAddr.postcode}` : "Fills in by itself when you book"} expands open={open === "address"} onPress={() => toggle("address")} />
            {open === "address" && (
              <Panel>
                <Field label="Street address" value={address} onChangeText={setAddress} placeholder="e.g. 14 Brook Street, Manchester" />
                <Field label="Postcode" value={postcode} onChangeText={(v) => setPostcode(v.toUpperCase())} autoCapitalize="characters" placeholder="e.g. M1 1AA" />
                <Buttons busy={savingAddr} onSave={saveAddress} saveLabel="Save address" onCancel={() => { setOpen(""); setAddress(savedAddr?.address || ""); setPostcode(savedAddr?.postcode || ""); }} />
              </Panel>
            )}
            <Row Icon={Lock} title="Password" note="Change your password" expands open={open === "password"} onPress={() => toggle("password")} last={open !== "password"} />
            {open === "password" && (
              <Panel>
                <Field label="Current password" value={currentPwd} onChangeText={setCurrentPwd} secure={hidePwd} onToggleSecure={() => setHidePwd((v) => !v)} autoCapitalize="none" />
                <Field label="New password" value={newPwd} onChangeText={setNewPwd} secure={hidePwd} autoCapitalize="none" placeholder="At least 6 characters" />
                <Field label="New password again" value={confirmPwd} onChangeText={setConfirmPwd} secure={hidePwd} autoCapitalize="none" />
                <Buttons busy={changingPwd} onSave={changePassword} saveLabel="Change password" onCancel={() => { setOpen(""); setCurrentPwd(""); setNewPwd(""); setConfirmPwd(""); }} />
              </Panel>
            )}
          </Group>

          <Group title="Help and settings">
            <Row Icon={MessageCircle} title="Message Cleaniq Services" note="Questions about a booking or payment" onPress={() => goTab("Messages")} />
            <Row Icon={Palette} title="Appearance" note="Light, dark or your phone's setting" expands open={open === "look"} onPress={() => toggle("look")} last={open !== "look"} />
            {open === "look" && <Panel><AppearancePicker /></Panel>}
          </Group>

          <View style={[s.group, { marginTop: 26 }]}>
            <Row Icon={LogOut} title="Log out" onPress={confirmLogout} danger last />
          </View>

          <TouchableOpacity style={s.delete} onPress={deleteAccount} disabled={deletingAccount} activeOpacity={0.8} accessibilityRole="button">
            {deletingAccount ? <ActivityIndicator size="small" color={tc(P.sub)} /> : <><Trash2 size={16} color={tc(P.sub)} /><Text style={s.deleteTxt}>Delete account</Text></>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const s = themed(StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  center: { alignItems: "center", justifyContent: "center", padding: 32 },
  content: { paddingHorizontal: 20, paddingBottom: 48, width: "100%", maxWidth: 680, alignSelf: "center" },
  me: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 18, backgroundColor: P.card, borderRadius: 20, padding: 16 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: P.mint, alignItems: "center", justifyContent: "center" },
  avatarTxt: { ...ff(900), fontSize: 21, color: P.green },
  meName: { ...ff(800), fontSize: 19, color: P.ink },
  meEmail: { ...ff(500), fontSize: 14.5, color: P.sub, marginTop: 2 },
  groupTitle: { ...ff(800), fontSize: 15, color: P.sub, marginBottom: 8, marginLeft: 4 },
  group: { backgroundColor: P.card, borderRadius: 20, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, paddingHorizontal: 16, minHeight: 64 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: P.line },
  rowIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  rowTitle: { ...ff(700), fontSize: 16.5, color: P.ink },
  rowNote: { ...ff(500), fontSize: 13.5, color: P.sub, marginTop: 2 },
  panel: { paddingHorizontal: 16, paddingBottom: 18, paddingTop: 2, borderBottomWidth: 1, borderBottomColor: P.line },
  field: { marginTop: 12 },
  fieldLabel: { ...ff(700), fontSize: 13.5, color: P.sub, marginBottom: 6 },
  inputRow: { flexDirection: "row", alignItems: "center", backgroundColor: "#FFFFFF", borderRadius: 14, borderWidth: 1.5, borderColor: P.line, paddingHorizontal: 14, minHeight: 52 },
  input: { ...ff(600), flex: 1, fontSize: 16, color: P.ink, paddingVertical: 12 },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 18, alignItems: "center" },
  cancel: { height: 54, paddingHorizontal: 20, borderRadius: 99, borderWidth: 1.5, borderColor: P.line, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center" },
  cancelTxt: { ...ff(800), fontSize: 16, color: P.ink },
  delete: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 22, paddingVertical: 12 },
  deleteTxt: { ...ff(700), fontSize: 14.5, color: P.sub },
  signTitle: { ...ff(900), fontSize: 24, color: P.ink, marginTop: 18, textAlign: "center" },
  signSub: { ...ff(500), fontSize: 15.5, lineHeight: 22, color: P.sub, marginTop: 8, textAlign: "center" },
}));

export default ProfileScreen;
