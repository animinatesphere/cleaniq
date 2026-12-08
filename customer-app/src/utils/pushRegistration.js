// This phone's push token on the server: saved after login (and again if Expo issues a new one),
// removed on logout so a logged-out phone stops getting someone's notifications.
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { API_URL } from "../context/AuthContext";

const KEY = "@push_token";

// What was last sent this session (token + login), so the same token isn't sent again and again.
let sent = "";

export async function savePushToken(pushToken) {
  if (!pushToken) return;
  const auth = await AsyncStorage.getItem("customerToken");
  if (!auth) return;
  const key = `${pushToken}|${auth}`;
  if (sent === key) return;
  sent = key;
  try {
    const res = await fetch(`${API_URL}/customer-auth/push-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` },
      body: JSON.stringify({ token: pushToken, platform: Platform.OS }),
    });
    if (res.ok) await AsyncStorage.setItem(KEY, pushToken);
    else sent = "";
  } catch {
    sent = ""; // try again next time
  }
}

// Call BEFORE the login token is cleared (the server needs it to know whose phone this is).
// authToken: pass it in when the login is being removed at the same time (logout).
export async function removePushToken(authToken) {
  try {
    const [pushToken, saved] = await Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem("customerToken")]);
    const auth = authToken || saved;
    if (pushToken && auth) {
      // Give up after 5 seconds: logging out must never hang on a slow connection.
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      await fetch(`${API_URL}/customer-auth/push-token`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` },
        body: JSON.stringify({ token: pushToken }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
    }
  } catch {}
  sent = "";
  await AsyncStorage.removeItem(KEY).catch(() => {});
}
