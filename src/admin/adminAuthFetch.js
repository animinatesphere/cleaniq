// Admin pages call the API with fetch() and axios. Many admin-only API routes need the admin
// login, and pages that forgot to send it showed "Failed to load data". Once the admin area loads,
// every request to our own API gets the admin login added automatically (unless the page already
// sent its own Authorization header). Requests to other websites are never touched.
import axios from "axios";

const API = String(import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
const API_ORIGIN = (() => {
  try { return API ? new URL(API).origin : ""; } catch { return ""; }
})();
const token = () => {
  try { return localStorage.getItem("adminToken") || ""; } catch { return ""; }
};
const isOurApi = (url) => {
  const u = String(url || "");
  return Boolean(API) && (u.startsWith(API) || (API_ORIGIN && u.startsWith(`${API_ORIGIN}/api`)));
};

let installed = false;
export function installAdminAuth() {
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return;
  installed = true;

  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
    const t = token();
    if (t && isOurApi(url)) {
      const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${t}`);
      return original(input, { ...(init || {}), headers });
    }
    return original(input, init);
  };

  axios.interceptors.request.use((config) => {
    const t = token();
    const url = config.baseURL && !/^https?:/i.test(config.url || "") ? `${config.baseURL}${config.url || ""}` : config.url;
    if (t && isOurApi(url)) {
      const has = config.headers?.Authorization || config.headers?.authorization || config.headers?.get?.("Authorization");
      if (!has) {
        if (typeof config.headers?.set === "function") config.headers.set("Authorization", `Bearer ${t}`);
        else config.headers = { ...(config.headers || {}), Authorization: `Bearer ${t}` };
      }
    }
    return config;
  });
}

installAdminAuth();
