// Admin sign-in. Same look as the rest of admin (light or dark, whichever was last used); the
// sign-in itself is unchanged: POST /auth/login, then the token and role are kept in this browser.
import { useState } from "react";
import { AlertCircle, ArrowRight, CalendarCheck, Eye, EyeOff, Loader2, Lock, MapPin, Mic, ShieldCheck, User } from "lucide-react";
import logo from "../assets/logo DP2.jpg";

const FEATURES = [
  { icon: CalendarCheck, title: "Today at a glance", text: "Every job, its cleaner and what needs attention." },
  { icon: MapPin, title: "Live map", text: "See cleaners on the way and on the job." },
  { icon: Mic, title: "AI interviews", text: "Applicants interviewed, recorded and summarised for you." },
];

const Login = ({ onLogin }) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const theme = (() => { try { return localStorage.getItem("adminTheme") || "light"; } catch { return "light"; } })();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${import.meta.env.VITE_API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await response.json();
      if (response.ok) {
        localStorage.setItem("adminToken", data.token);
        localStorage.setItem("adminUser", data.username);
        localStorage.setItem("adminRole", data.role || "superadmin");
        localStorage.setItem("adminPermissions", JSON.stringify(data.permissions || []));
        onLogin(data.token);
      } else {
        setError(data.message || "Invalid login credentials");
      }
    } catch {
      setError("Couldn't reach the server. Check your internet connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const capsCheck = (e) => setCaps(Boolean(e.getModifierState?.("CapsLock")));
  const field = "w-full h-12 pl-11 pr-4 rounded-[10px] text-[15px] outline-none transition-shadow bg-[var(--a-card)] text-[var(--a-1)] border border-[var(--a-line2)] placeholder:text-[var(--a-4)] focus:border-[var(--a-accent)] focus:shadow-[0_0_0_3px_var(--a-accent-bg)]";

  return (
    <div className="min-h-screen flex" style={{ fontFamily: "inherit" }}>
      {/* Brand side: same green as the admin menu */}
      <aside className="hidden lg:flex w-[44%] max-w-[620px] relative overflow-hidden flex-col justify-between p-12 xl:p-14 text-[#fff]" style={{ background: "#0c231b" }}>
        <div aria-hidden="true" className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)", backgroundSize: "22px 22px" }} />
        <div aria-hidden="true" className="absolute -right-40 -bottom-40 w-[520px] h-[520px] rounded-full" style={{ background: "radial-gradient(circle, rgba(52,211,153,0.18), transparent 65%)" }} />

        <div className="relative flex items-center gap-3">
          <img src={logo} alt="" className="w-10 h-10 rounded-[10px] object-cover" />
          <div>
            <p className="text-[15px] font-semibold leading-tight">Cleaniq Services</p>
            <p className="text-[12px]" style={{ color: "#a3bbb0" }}>Admin</p>
          </div>
        </div>

        <div className="relative">
          <h1 className="text-[40px] xl:text-[46px] leading-[1.08] font-semibold tracking-[-0.02em]">Run the whole<br />business from<br />one place.</h1>
          <p className="mt-4 text-[16px] max-w-sm" style={{ color: "#a3bbb0" }}>Bookings, cleaners, customers, payments and hiring, for the Cleaniq team.</p>
          <ul className="mt-10 space-y-5">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0" style={{ background: "rgba(52,211,153,0.12)", color: "#6ee7b7" }}><Icon size={19} /></span>
                <span>
                  <span className="block text-[15px] font-semibold">{title}</span>
                  <span className="block text-[14px]" style={{ color: "#a3bbb0" }}>{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-[12px]" style={{ color: "#6f8a7e" }}>© {new Date().getFullYear()} Cleaniq Services · Manchester</p>
      </aside>

      {/* Sign-in form */}
      {/* Only this side follows the admin light/dark theme (the theme darkens white text). */}
      <main data-admin-theme={theme} className="flex-1 flex items-center justify-center px-5 py-12 bg-[var(--a-page)] text-[var(--a-1)]">
        <div className="w-full max-w-[400px]">
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <img src={logo} alt="" className="w-10 h-10 rounded-[10px] object-cover" />
            <div>
              <p className="text-[15px] font-semibold leading-tight">Cleaniq Services</p>
              <p className="text-[12px] text-[var(--a-3)]">Admin</p>
            </div>
          </div>

          <h2 className="text-[28px] font-semibold tracking-[-0.02em]">Sign in</h2>
          <p className="mt-1.5 text-[15px] text-[var(--a-3)]">Use the username and password the team gave you.</p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5" noValidate={false}>
            {error && (
              <div role="alert" className="flex items-start gap-2.5 p-3.5 rounded-[10px] text-[14px] font-medium" style={{ background: "rgba(225,29,72,0.08)", color: "#e11d48", border: "1px solid rgba(225,29,72,0.25)" }}>
                <AlertCircle size={17} className="shrink-0 mt-px" />
                {error}
              </div>
            )}

            <div>
              <label htmlFor="admin-username" className="block text-[14px] font-medium text-[var(--a-2)] mb-1.5">Username</label>
              <div className="relative">
                <User size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--a-4)] pointer-events-none" />
                <input id="admin-username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus
                  value={username} onChange={(e) => setUsername(e.target.value)} className={field} required />
              </div>
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-[14px] font-medium text-[var(--a-2)] mb-1.5">Password</label>
              <div className="relative">
                <Lock size={17} className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--a-4)] pointer-events-none" />
                <input id="admin-password" type={show ? "text" : "password"} autoComplete="current-password"
                  value={password} onChange={(e) => setPassword(e.target.value)} onKeyUp={capsCheck} onKeyDown={capsCheck}
                  className={`${field} pr-12`} required />
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-[8px] flex items-center justify-center text-[var(--a-3)] hover:bg-[var(--a-w4)]">
                  {show ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
              {caps && <p className="mt-1.5 text-[13px] font-medium" style={{ color: "#d97706" }}>Caps Lock is on.</p>}
            </div>

            <button type="submit" disabled={loading || !username || !password}
              className="w-full h-12 rounded-[10px] text-[15px] font-semibold flex items-center justify-center gap-2 transition-[filter,opacity] hover:brightness-110 disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: "#047857", color: "#fff" }}>
              {loading ? <><Loader2 size={17} className="animate-spin" /> Signing in…</> : <>Sign in <ArrowRight size={17} /></>}
            </button>
          </form>

          <div className="mt-10 pt-6 border-t border-[var(--a-line)] text-[13px] text-[var(--a-3)] space-y-2">
            <p className="flex items-center gap-2"><ShieldCheck size={15} className="text-[var(--a-accent)] shrink-0" /> For Cleaniq staff only. After 5 wrong passwords, the account is locked for 15 minutes.</p>
            <p>Forgotten your password? Ask the business owner.</p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Login;
