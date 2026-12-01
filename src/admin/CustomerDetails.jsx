// A customer's details on the Customers side page: totals, contact, account and every booking.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Banknote, CalendarDays, CheckCircle2, Clock, Mail, MessageCircle, Phone, ShoppingBag, User } from "lucide-react";
import { Card, ContactButtons, Facts, Rows } from "./sideParts";

const money = (n) => `£${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "No date");
const PAID = ["Completed", "Paid", "Confirmed", "Authorized"];
const ended = (b) => /^(Completed|Cancelled)/.test(b.status || "");
const when = (b) => new Date(b.schedule?.date || 0);

export default function CustomerDetails({ customer: c, lastLogin, lastLogout, edit }) {
  const [state, setState] = useState({ loading: true, bookings: [], error: "" });
  useEffect(() => {
    let live = true;
    fetch(`${import.meta.env.VITE_API_URL}/customers/${encodeURIComponent(c.email)}/bookings`)
      .then(async (r) => { if (!r.ok) throw new Error("Couldn't load their bookings."); return r.json(); })
      .then((list) => { if (live) setState({ loading: false, bookings: (Array.isArray(list) ? list : []).filter((b) => b.status !== "Blackout"), error: "" }); })
      .catch((e) => { if (live) setState({ loading: false, bookings: [], error: e.message }); });
    return () => { live = false; };
  }, [c.email]);

  const all = state.bookings;
  const next = all.filter((b) => !ended(b)).sort((a, b) => when(a) - when(b));
  const past = all.filter(ended).sort((a, b) => when(b) - when(a));
  const paid = all.filter((b) => b.status !== "Cancelled" && b.payment?.currency !== "NGN" && PAID.includes(b.payment?.status)).reduce((n, b) => n + Number(b.payment?.amount || 0), 0);
  const latest = [...next, ...past].find((b) => b.details?.address || b.property?.address);
  const address = latest && [latest.details?.address || latest.property?.address, latest.details?.postcode || latest.property?.postcode].filter((x, i, l) => x && !(i && String(l[0]).includes(x))).join(", ");
  const ready = !state.loading && !state.error;
  const show = (v) => (ready ? v : state.loading ? "Loading…" : "Unknown");

  const group = (title, list) => list.length > 0 && (
    <div>
      <p className="text-xs text-white/40 mb-1">{title}</p>
      <ul className="-mx-2">
        {list.map((b) => (
          <li key={b._id}>
            <Link to={`/admin/bookings?id=${b._id}`} className="flex items-center gap-3 px-2 py-2.5 rounded-lg hover:bg-white/5">
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-bold text-white/90 truncate">{b.service || "Cleaning"}</span>
                <span className="block text-xs text-white/40">{day(b.schedule?.date)}{b.schedule?.preferredTime ? ` at ${b.schedule.preferredTime}` : ""} · {b.bookingId}</span>
              </span>
              <span className="text-right shrink-0">
                <span className="block text-sm font-bold text-white tabular-nums">{b.payment?.currency === "NGN" ? `₦${Number(b.payment?.amount || 0).toLocaleString()}` : money(b.payment?.amount)}</span>
                <span className="block text-xs text-white/60">{b.status}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <>
      {edit && <Card title="Edit details" icon={User}>{edit}</Card>}
      <Facts facts={[
        { icon: ShoppingBag, label: "Bookings", value: show(String(all.filter((b) => b.status !== "Cancelled").length)) },
        { icon: CheckCircle2, label: "Completed", value: show(String(all.filter((b) => /^Completed/.test(b.status || "")).length)) },
        { icon: Banknote, label: "Paid", value: show(money(paid)) },
        { icon: Clock, label: "Next visit", value: show(next.length ? day(next[0].schedule?.date) : "None booked"), good: next.length > 0 },
      ]} />
      <div className="grid @3xl:grid-cols-[minmax(0,1fr)_330px] gap-5 items-start">
        <Card title="Bookings" icon={CalendarDays}>
          {state.loading ? <p className="text-sm text-white/40">Loading their bookings…</p>
            : state.error ? <p className="text-sm text-rose-400">{state.error}</p>
            : all.length === 0 ? <p className="text-sm text-white/40">No bookings yet.</p>
            : <div className="space-y-5">{group(`Not finished (${next.length})`, next)}{group(`Past (${past.length})`, past)}</div>}
        </Card>
        <div className="space-y-5 min-w-0">
          <Card title="Contact" icon={Phone}>
            <ContactButtons phone={c.phone} email={c.email} icons={{ Phone, MessageCircle, Mail }} />
            <div className="mt-4"><Rows showEmpty="Not set" rows={[["Email", c.email], ["Phone", c.phone], ["Latest address", show(address || "")], ["Region", c.region]]} /></div>
          </Card>
          <Card title="Account" icon={User}>
            {c.isRegistered
              ? <Rows rows={[["Last login", lastLogin], ["Last logout", lastLogout], ["Times logged in", String(c.loginCount || 0)], ["Automatic emails", c.crmEmailsEnabled === false ? "Off" : "On"]]} />
              : <p className="text-sm text-white/60">They booked as a guest and have no account.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}
