// Everything about the customer, beside their booking: contact details, totals and their other
// bookings (click one to open it). Worked out from the bookings already loaded, matched by email.
import { Mail, Phone, MapPin, MessageCircle } from "lucide-react";
import { ContactButtons } from "./sideParts";

const money = (n) => `£${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "No date");
const PAID = ["Completed", "Paid", "Confirmed", "Authorized"];

export default function BookingCustomer({ booking, bookings, address, statusClass, onOpen }) {
  const c = booking.customer || {};
  const email = String(c.email || "").toLowerCase();
  const theirs = (email ? bookings.filter((b) => b.status !== "Blackout" && String(b.customer?.email || "").toLowerCase() === email) : [booking])
    .sort((a, b) => new Date(b.schedule?.date || 0) - new Date(a.schedule?.date || 0));
  const live = theirs.filter((b) => b.status !== "Cancelled");
  const paid = live.filter((b) => b.payment?.currency !== "NGN" && PAID.includes(b.payment?.status)).reduce((n, b) => n + Number(b.payment?.amount || 0), 0);
  const first = theirs[theirs.length - 1];
  const name = `${c.firstName || ""} ${c.lastName || ""}`.trim() || "Customer";
  const digits = String(c.phone || "").replace(/[^\d+]/g, "");
  const others = theirs.filter((b) => b._id !== booking._id);
  const initials = `${c.firstName?.[0] || ""}${c.lastName?.[0] || ""}`.toUpperCase() || "?";

  return (
    <section aria-label="Customer" className="rounded-2xl bg-[#0B2D22] border border-white/10 overflow-hidden">
      <div className="p-5 border-b border-white/10">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center text-sm font-bold shrink-0">{initials}</span>
          <div className="min-w-0">
            <p className="text-base font-bold text-white truncate">{name}</p>
            <p className="text-xs text-white/40">{theirs.length > 1 ? `Customer since ${day(first?.createdAt || first?.schedule?.date)}` : "First booking"}</p>
          </div>
        </div>
        <div className="mt-4"><ContactButtons phone={c.phone} email={c.email} icons={{ Phone, MessageCircle, Mail }} /></div>
        <div className="mt-4 space-y-2.5 text-sm">
          {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-2.5 text-white/80 hover:text-emerald-400 break-all"><Mail size={15} className="text-white/40 shrink-0" /> {c.email}</a>}
          {c.phone && <a href={`tel:${digits}`} className="flex items-center gap-2.5 text-white/80 hover:text-emerald-400"><Phone size={15} className="text-white/40 shrink-0" /> {c.phone}</a>}
          {address && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer" className="flex items-start gap-2.5 text-white/80 hover:text-emerald-400"><MapPin size={15} className="text-white/40 shrink-0 mt-0.5" /> {address}</a>}
        </div>
      </div>

      <dl className="grid grid-cols-3 divide-x divide-white/10 border-b border-white/10 text-center">
        {[["Bookings", live.length], ["Completed", live.filter((b) => /^Completed/.test(b.status)).length], ["Paid", money(paid)]].map(([k, v]) => (
          <div key={k} className="py-3 px-1">
            <dd className="text-base font-bold text-white tabular-nums">{v}</dd>
            <dt className="text-xs text-white/40">{k}</dt>
          </div>
        ))}
      </dl>

      <div className="p-5">
        <p className="text-sm font-bold text-white mb-2">Other bookings</p>
        {others.length === 0 ? <p className="text-sm text-white/40">None.</p> : (
          <ul className="space-y-1 max-h-72 overflow-y-auto -mx-2">
            {others.map((b) => (
              <li key={b._id}>
                <button onClick={() => onOpen(b)} className="w-full text-left px-2 py-2 rounded-lg hover:bg-white/5 flex items-center gap-2">
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-white/80 truncate">{b.service || "Cleaning"}</span>
                    <span className="block text-xs text-white/40">{day(b.schedule?.date)} · {b.bookingId}</span>
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${statusClass(b.status)}`}>{b.status}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
