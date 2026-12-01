// Tabs across the top of joined admin pages (e.g. Leads | Pipeline). Shown by AdminLayout.
import { Link, useLocation } from "react-router-dom";
import { isItemOpen, isPageOpen } from "./menuUtils";

export default function AdminTabs({ menuGroups }) {
  const { pathname } = useLocation();
  const item = menuGroups.flatMap((g) => g.items).find((i) => i.tabs && isItemOpen(i, pathname));
  if (!item || item.tabs.length < 2) return null;
  return (
    <nav aria-label={`${item.name} pages`} className="adm-tabs print:hidden">
      {item.tabs.map((t) => {
        const on = isPageOpen(t, pathname);
        return <Link key={t.path} to={t.path} aria-current={on ? "page" : undefined} className={`adm-tab ${on ? "on" : ""}`}>{t.name}</Link>;
      })}
    </nav>
  );
}
