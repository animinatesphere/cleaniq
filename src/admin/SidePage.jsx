// A full side page for one record (staff, applicant, customer…): the list on the left on wide
// screens, the record in the middle, and an optional summary column on the right.
import { ChevronLeft, ChevronRight, Search } from "lucide-react";

export default function SidePage({ title, meta, status, backLabel, items, idOf = (x) => x._id, openId, onOpen, onClose, renderItem, search, onSearch, searchLabel, actions, aside, footer, children }) {
  const at = items.findIndex((x) => String(idOf(x)) === String(openId));
  const step = (label, Icon, x) => (
    <button onClick={() => onOpen(x)} disabled={!x} aria-label={label} title={label} className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-white/60 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed">
      <Icon size={17} />
    </button>
  );
  return (
    <div className="flex gap-5 items-start">
      <aside aria-label={backLabel} className="hidden 2xl:flex flex-col w-72 shrink-0 sticky top-0 h-[calc(100vh-7rem)] bg-[#0B2D22] border border-white/10 rounded-2xl overflow-hidden">
        {onSearch && (
          <div className="p-3 border-b border-white/10">
            <div className="flex items-center gap-2 px-3 py-2 bg-white/5 rounded-lg border border-white/10">
              <Search size={15} className="text-white/40 shrink-0" />
              <input aria-label={searchLabel} placeholder={`${searchLabel}…`} value={search} onChange={(e) => onSearch(e.target.value)} className="bg-transparent outline-none text-sm w-full" />
            </div>
          </div>
        )}
        <ul className="flex-1 overflow-y-auto divide-y divide-white/10">
          {items.slice(0, 200).map((x) => {
            const on = String(idOf(x)) === String(openId);
            return (
              <li key={idOf(x)}>
                <button onClick={() => onOpen(x)} aria-current={on ? "true" : undefined} className={`w-full text-left px-4 py-3 ${on ? "bg-emerald-500/15" : "hover:bg-white/5"}`}>{renderItem(x)}</button>
              </li>
            );
          })}
          {items.length === 0 && <li className="p-4 text-sm text-white/40">Nothing matches.</li>}
        </ul>
      </aside>

      <div className="flex-1 min-w-0 bg-[#071E16] rounded-2xl overflow-hidden border border-white/10 flex flex-col lg:sticky lg:top-0 lg:h-[calc(100vh-7rem)]">
        <div className="px-4 md:px-6 py-4 border-b border-white/10 flex flex-wrap justify-between items-center gap-3 bg-[#0B2D22] shrink-0">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <button onClick={onClose} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm font-bold text-white/70 hover:bg-white/10 shrink-0">
              <ChevronLeft size={16} /> <span className="hidden sm:inline">{backLabel}</span><span className="sm:hidden">Back</span>
            </button>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-white tracking-tight truncate">{title}</h2>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap text-sm text-white/60">{meta}{status}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {step("Previous", ChevronLeft, at > 0 ? items[at - 1] : null)}
            {step("Next", ChevronRight, at >= 0 ? items[at + 1] : null)}
            {actions}
          </div>
        </div>
        <div className="p-4 md:p-6 overflow-y-auto custom-scrollbar flex-1">
          <div className={aside ? "grid xl:grid-cols-[minmax(0,1fr)_310px] gap-5 items-start" : ""}>
            <div className="@container min-w-0 space-y-5">{children}</div>
            {aside && <div className="xl:sticky xl:top-0 min-w-0 space-y-5">{aside}</div>}
          </div>
        </div>
        {footer && <div className="px-4 md:px-6 py-4 border-t border-white/10 bg-[#0B2D22] flex flex-wrap items-center gap-2 shrink-0">{footer}</div>}
      </div>
    </div>
  );
}
