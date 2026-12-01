// Building blocks for side pages: a titled card, label/value rows, and the strip of key facts.
export function Card({ title, icon: Icon, action, children }) {
  return (
    <section className="rounded-2xl bg-[#0B2D22] border border-white/10">
      <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-white/10">
        <h3 className="flex items-center gap-2.5 text-sm font-bold text-white">
          {Icon && <span className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center shrink-0"><Icon size={15} /></span>}
          {title}
        </h3>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

/** rows: [label, value]. With `showEmpty`, blank ones say so instead of being left out. */
export function Rows({ rows, showEmpty = "" }) {
  const blank = (v) => v === null || v === undefined || v === "";
  return (
    <dl className="divide-y divide-white/10 -my-2.5">
      {rows.filter(([, v]) => showEmpty || !blank(v)).map(([k, v]) => (
        <div key={k} className="grid grid-cols-[minmax(110px,38%)_1fr] gap-4 py-2.5 text-sm">
          <dt className="text-white/40">{k}</dt>
          <dd className={`min-w-0 break-words whitespace-pre-wrap ${blank(v) ? "text-white/40" : "text-white/90"}`}>{blank(v) ? showEmpty : v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** facts: { icon, label, value, good, warn } — up to four, side by side. */
export function Facts({ facts }) {
  return (
    <div className="grid grid-cols-2 @2xl:grid-cols-4 rounded-2xl bg-[#0B2D22] border border-white/10 overflow-hidden">
      {facts.map((f) => (
        <div key={f.label} className="px-5 py-4 border-white/10 [&:nth-child(even)]:border-l @2xl:[&:not(:first-child)]:border-l [&:nth-child(n+3)]:border-t @2xl:[&:nth-child(n+3)]:border-t-0">
          <p className="flex items-center gap-1.5 text-xs text-white/40">{f.icon && <f.icon size={13} />} {f.label}</p>
          <p className={`mt-1 text-[15px] leading-snug font-bold break-words ${f.good ? "text-emerald-400" : f.warn ? "text-amber-400" : "text-white"}`}>{f.value}</p>
        </div>
      ))}
    </div>
  );
}

/** Call / WhatsApp / Email buttons. */
export function ContactButtons({ phone, email, icons: { Phone, MessageCircle, Mail } }) {
  const digits = String(phone || "").replace(/[^\d+]/g, "");
  const wa = digits.replace(/^\+/, "").replace(/^0/, "44");
  const items = [
    { label: "Call", icon: Phone, href: digits && `tel:${digits}` },
    { label: "WhatsApp", icon: MessageCircle, href: wa.length >= 10 && `https://wa.me/${wa}`, out: true },
    { label: "Email", icon: Mail, href: email && `mailto:${email}` },
  ].filter((x) => x.href);
  if (!items.length) return null;
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map((x) => (
        <a key={x.label} href={x.href} {...(x.out ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="flex flex-col items-center gap-1 py-2.5 rounded-lg bg-white/5 border border-white/10 hover:bg-emerald-500/15 text-xs font-bold text-white/80">
          <x.icon size={16} className="text-emerald-400" /> {x.label}
        </a>
      ))}
    </div>
  );
}
