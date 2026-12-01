import { useState, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Bell, ChevronRight, Menu, CheckCircle2, Users, Clock, Sun, Moon, Settings as SettingsIcon } from "lucide-react";
import PageSearch from "./PageSearch";
import { isItemOpen } from "./menuUtils";

const AdminHeader = ({ setSidebarOpen, isBookingAgent, adminTheme, toggleTheme, menuGroups }) => {
  const navigate = useNavigate();
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const notifRef = useRef(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setIsNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Fetch notifications
  useEffect(() => {
    if (isBookingAgent) return;
    const fetchNotifications = async () => {
      try {
        const [bookingsRes, applicantsRes] = await Promise.all([
          fetch(`${import.meta.env.VITE_API_URL}/bookings`),
          fetch(`${import.meta.env.VITE_API_URL}/recruitment`, { headers: { Authorization: `Bearer ${localStorage.getItem("adminToken") || ""}` } }),
        ]);
        const bookings = await bookingsRes.json();
        const applicants = await applicantsRes.json();
        const combined = [
          ...bookings.slice(0, 5).map((b) => ({
            id: b._id,
            type: "booking",
            title: "New Booking Received",
            desc: `${b.customer.firstName} booked ${b.service}`,
            time: new Date(b.createdAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
            path: "/admin/bookings",
          })),
          ...applicants.slice(0, 3).map((a) => ({
            id: a._id,
            type: "applicant",
            title: "New Job Application",
            desc: `${a.fullName} applied as cleaner`,
            time: "Recently",
            path: "/admin/applicants",
          })),
        ].slice(0, 8);
        setNotifications(combined);
      } catch (err) {
        console.error(err);
      }
    };
    fetchNotifications();
  }, [isBookingAgent]);

  // Where you are: group, then page (e.g. Bookings / Regular Cleans).
  const { pathname } = useLocation();
  const group = menuGroups.find((g) => g.items.some((it) => isItemOpen(it, pathname)));
  const here = group?.items.find((it) => isItemOpen(it, pathname));

  return (
    <header className="adm-top print:hidden sticky top-0 z-30 h-16 shrink-0 px-4 lg:px-6 flex items-center gap-3">
      <button onClick={() => setSidebarOpen(true)} aria-label="Open menu" className="adm-icon lg:hidden shrink-0"><Menu size={19} /></button>

      <nav aria-label="Where you are" className="hidden md:flex items-center gap-1.5 text-[13.5px] min-w-0 flex-1">
        {group && group.label !== here?.name && <><span style={{ color: "var(--a-3)" }}>{group.label}</span><ChevronRight size={14} style={{ color: "var(--a-4)" }} /></>}
        <span className="font-semibold truncate" style={{ color: "var(--a-1)" }}>{here?.name || "Admin"}</span>
      </nav>

      <PageSearch menuGroups={menuGroups} />

      <div className="flex items-center gap-2 relative shrink-0" ref={notifRef}>
        <button onClick={toggleTheme} aria-label={adminTheme === "light" ? "Switch to dark mode" : "Switch to light mode"} title={adminTheme === "light" ? "Dark mode" : "Light mode"} className="adm-icon">
          {adminTheme === "light" ? <Moon size={17} /> : <Sun size={17} />}
        </button>
        <button onClick={() => setIsNotifOpen(!isNotifOpen)} aria-label="Notifications" aria-expanded={isNotifOpen} className="adm-icon relative">
          <Bell size={17} />
          {notifications.length > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-rose-500 rounded-full" />}
        </button>

        {/* Notification dropdown */}
        {isNotifOpen && (
          <div className="adm-pop absolute top-full right-0 mt-2 w-[85vw] sm:w-80">
            <div className="p-5 border-b border-white/[0.08] flex justify-between items-center">
              <h3 className="font-black text-white text-sm">Notifications</h3>
              <span className="text-[10px] font-black text-emerald-400 uppercase bg-emerald-500/20 px-2 py-0.5 rounded-full">
                {notifications.length} New
              </span>
            </div>
            <div className="max-h-100 overflow-y-auto">
              {notifications.map((n, i) => (
                <div
                  key={i}
                  onClick={() => {
                    navigate(n.path);
                    setIsNotifOpen(false);
                  }}
                  className="p-4 border-b border-white/[0.05] hover:bg-white/[0.05] transition-colors cursor-pointer group"
                >
                  <div className="flex gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        n.type === "booking"
                          ? "bg-emerald-500/20 text-emerald-400"
                          : "bg-blue-500/20 text-blue-400"
                      }`}
                    >
                      {n.type === "booking" ? (
                        <CheckCircle2 size={18} />
                      ) : (
                        <Users size={18} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-black text-white/80 truncate">
                        {n.title}
                      </p>
                      <p className="text-[11px] text-white/40 font-medium line-clamp-2">
                        {n.desc}
                      </p>
                      <div className="flex items-center gap-1 mt-1 text-[10px] text-white/30 font-bold uppercase tracking-wider">
                        <Clock size={10} /> {n.time}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={() => navigate("/admin/bookings")}
              className="w-full py-4 text-[10px] font-black text-emerald-400 uppercase tracking-widest hover:bg-white/[0.05] transition-all border-t border-white/[0.08]"
            >
              View All Activities
            </button>
          </div>
        )}

        {!isBookingAgent && (
          <button onClick={() => navigate("/admin/settings")} aria-label="Settings" title="Settings" className="adm-icon"><SettingsIcon size={17} /></button>
        )}
      </div>
    </header>
  );
};

export default AdminHeader;
