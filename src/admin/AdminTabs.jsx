// Tabs across the top of joined admin pages (e.g. Leads | Pipeline). Shown by AdminLayout.
import { Link, useLocation } from "react-router-dom";
import { isItemOpen, isPageOpen } from "./menuUtils";

export default function AdminTabs({ menuGroups }) {
  const { pathname } = useLocation();
  const item = menuGroups.flatMap((g) => g.items).find((i) => i.tabs && isItemOpen(i, pathname));
  if (!item || item.tabs.length < 2) return null;
  return (
    <nav aria-label={`${item.name} pages`} className="print:hidden flex gap-1 mb-5 p-1 rounded-xl bg-white/[0.04] border border-white/[0.07] w-fit max-w-full overflow-x-auto">
      {item.tabs.map((t) => {
        const on = isPageOpen(t, pathname);
        return (
          <Link
            key={t.path}
            to={t.path}
            aria-current={on ? "page" : undefined}
            className={`px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap transition-colors ${on ? "bg-emerald-500/20 text-emerald-300" : "text-white/50 hover:text-white/80 hover:bg-white/[0.05]"}`}
          >
            {t.name}
          </Link>
        );
      })}
    </nav>
  );
}
