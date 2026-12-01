import { Link, useLocation } from "react-router-dom";
import { ChevronsLeft, ChevronsRight, ChevronDown, X, LogOut, ExternalLink } from "lucide-react";
import { isItemOpen } from "./menuUtils";
import logo from "../assets/logo DP2.jpg";

const newTabProps = (item) => (item.newTab ? { target: "_blank", rel: "noopener" } : {});

const AdminSidebar = ({
  isCollapsed, isSidebarOpen, setSidebarOpen, toggleCollapsed, openGroups, toggleGroup, menuGroups, handleLogout, isBookingAgent,
}) => {
  const { pathname } = useLocation();
  const adminName = localStorage.getItem("adminUser") || "Admin";
  // On phones the menu is always full width; "collapsed" only applies on larger screens.
  const full = isCollapsed ? "lg:hidden" : "";

  return (
    <aside
      className={`adm-side print:hidden fixed inset-y-0 left-0 z-50 flex flex-col w-64 transition-[width,transform] duration-200 lg:relative lg:translate-x-0 ${isCollapsed ? "lg:w-16" : ""} ${isSidebarOpen ? "translate-x-0" : "-translate-x-full"}`}
    >
      <div className={`shrink-0 h-16 flex items-center gap-3 px-4 adm-side-line border-b ${isCollapsed ? "lg:justify-center lg:px-0" : ""}`}>
        <img src={logo} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0" />
        <div className={`flex-1 min-w-0 ${full}`}>
          <p className="text-[14px] font-semibold leading-tight truncate" style={{ color: "#fff" }}>Cleaniq Services</p>
          <p className="text-[12px] leading-tight" style={{ color: "#93aea2" }}>Admin</p>
        </div>
        <button onClick={() => setSidebarOpen(false)} aria-label="Close menu" className="adm-side-btn lg:hidden"><X size={18} /></button>
      </div>

      <nav aria-label="Admin" className="flex-1 overflow-y-auto min-h-0 px-2.5 py-2 sidebar-scrollbar">
        {isCollapsed && (
          <div className="hidden lg:flex flex-col gap-0.5">
            {menuGroups.flatMap((g) => g.items).map((item) => (
              <Link
                key={item.path} to={item.path} {...newTabProps(item)} onClick={() => setSidebarOpen(false)}
                title={item.newTab ? `${item.name} (opens in a new tab)` : item.name} aria-label={item.name}
                className={`adm-side-link justify-center ${isItemOpen(item, pathname) ? "on" : ""}`}
              >
                {item.icon}
              </Link>
            ))}
          </div>
        )}

        <div className={full}>
          {menuGroups.map((group) => {
            const isOpen = openGroups.has(group.label);
            const hasActive = group.items.some((item) => isItemOpen(item, pathname));
            return (
              <div key={group.label}>
                <button onClick={() => toggleGroup(group.label)} aria-expanded={isOpen} className={`adm-side-group ${hasActive ? "on" : ""}`}>
                  <span className="flex items-center gap-2">{group.groupIcon} {group.label}</span>
                  <ChevronDown size={14} className={`transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                </button>
                {isOpen && (
                  <div className="space-y-px pb-1">
                    {group.items.map((item) => {
                      const on = isItemOpen(item, pathname);
                      return (
                        <Link
                          key={item.path} to={item.path} {...newTabProps(item)} title={item.newTab ? "Opens in a new tab" : undefined}
                          aria-current={on ? "page" : undefined} onClick={() => setSidebarOpen(false)} className={`adm-side-link ${on ? "on" : ""}`}
                        >
                          {item.icon}
                          <span className="truncate flex-1">{item.name}</span>
                          {item.newTab && <ExternalLink size={12} style={{ width: 12, height: 12 }} />}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </nav>

      <div className="shrink-0 px-2.5 py-2.5 adm-side-line border-t space-y-0.5">
        <button onClick={toggleCollapsed} aria-label={isCollapsed ? "Expand menu" : "Collapse menu"} className={`adm-side-btn hidden lg:flex w-full ${isCollapsed ? "justify-center" : ""}`}>
          {isCollapsed ? <ChevronsRight size={16} /> : <><ChevronsLeft size={16} /> Collapse menu</>}
        </button>
        <div className={`flex items-center gap-2.5 px-2.5 py-1.5 ${full}`}>
          <span className="w-8 h-8 rounded-full flex items-center justify-center text-[13px] font-semibold shrink-0" style={{ background: "#17523d", color: "#d1fae5" }}>{adminName.charAt(0).toUpperCase()}</span>
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] font-semibold truncate" style={{ color: "#fff" }}>{adminName}</span>
            <span className="block text-[12px]" style={{ color: "#93aea2" }}>{isBookingAgent ? "Booking agent" : "Manager"}</span>
          </span>
          <button onClick={handleLogout} title="Log out" aria-label="Log out" className="adm-side-btn"><LogOut size={15} /></button>
        </div>
        {isCollapsed && (
          <button onClick={handleLogout} title="Log out" aria-label="Log out" className="adm-side-btn hidden lg:flex w-full justify-center"><LogOut size={16} /></button>
        )}
      </div>
    </aside>
  );
};

export default AdminSidebar;
