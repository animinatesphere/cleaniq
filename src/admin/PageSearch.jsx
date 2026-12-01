// "Go to a page": type part of a page's name and press Enter. Ctrl+K (or Cmd+K) opens it anywhere.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, ExternalLink } from "lucide-react";
import { pagesOf } from "./menuUtils";

export default function PageSearch({ menuGroups }) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef(null);
  const input = useRef(null);

  useEffect(() => {
    const key = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); }
    };
    const outside = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("mousedown", outside);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("mousedown", outside); };
  }, []);

  const pages = menuGroups.flatMap((g) => g.items.flatMap((i) => pagesOf(i).map((p) => ({ ...p, icon: i.icon, newTab: i.newTab, group: i.tabs ? `${g.label} · ${i.name}` : g.label }))));
  const found = pages.filter((p) => `${p.name} ${p.group}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8);
  const go = (p) => {
    if (!p) return;
    if (p.newTab) window.open(p.path, "_blank", "noopener"); else navigate(p.path);
    setOpen(false); setQ(""); input.current?.blur();
  };

  return (
    <div ref={box} className="relative w-full max-w-sm">
      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: "var(--a-4)" }} />
      <input
        ref={input} value={q} aria-label="Go to a page" placeholder="Go to a page…" role="combobox" aria-expanded={open} aria-controls="adm-page-list"
        onFocus={() => { setOpen(true); setAt(0); }}
        onChange={(e) => { setQ(e.target.value); setOpen(true); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((n) => Math.min(n + 1, found.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setAt((n) => Math.max(n - 1, 0)); }
          if (e.key === "Enter") go(found[at]);
          if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
        }}
        className="w-full h-9 pl-9 pr-14 rounded-lg text-[13.5px] outline-none focus:border-emerald-600"
        style={{ background: "var(--a-inset)", border: "1px solid var(--a-line)" }}
      />
      <kbd className="hidden sm:block absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] pointer-events-none" style={{ color: "var(--a-4)" }}>Ctrl K</kbd>
      {open && (
        <div id="adm-page-list" role="listbox" className="adm-pop absolute left-0 right-0 top-full mt-2 z-50 py-1">
          {found.length ? found.map((p, i) => (
            <button key={p.path + p.name} role="option" aria-selected={i === at} className={`adm-row ${i === at ? "on" : ""}`} onMouseEnter={() => setAt(i)} onClick={() => go(p)}>
              <span className="flex-1 min-w-0 truncate">{p.name}</span>
              <span className="text-[12px] shrink-0" style={{ color: "var(--a-4)" }}>{p.group}</span>
              {p.newTab && <ExternalLink size={12} />}
            </button>
          )) : <p className="px-4 py-3 text-[13.5px]" style={{ color: "var(--a-3)" }}>No page with that name.</p>}
        </div>
      )}
    </div>
  );
}
