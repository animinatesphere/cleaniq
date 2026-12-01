// The booking itself on the booking side page: key facts, how far along it is, the visit, the
// property, payment and cleaner. Everything shown is read from the booking; nothing is guessed.
import { Link } from "react-router-dom";
import { Calendar, Clock, User, CreditCard, Check, Phone, Mail, PawPrint, AlertTriangle, MessageSquareText, Home, Info } from "lucide-react";

const symbol = (b) => (b.payment?.currency === "NGN" ? "₦" : "£");
const money = (b, n) => `${symbol(b)}${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (d) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" }) : "");
const longDay = (d) => (d ? new Date(d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "Not set");
const SLOT = { Morning: "Morning (8am–12pm)", Afternoon: "Afternoon (12pm–4pm)", Evening: "Evening (4pm–8pm)" };
const isPaid = (s) => ["Completed", "Paid", "Confirmed"].includes(s);

function Card({ title, icon: Icon, action, children }) {
  return (
    <section className="rounded-2xl bg-[#0B2D22] border border-white/10">
      <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-white/10">
        <h3 className="flex items-center gap-2.5 text-sm font-bold text-white"><span className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-400 flex items-center justify-center"><Icon size={15} /></span>{title}</h3>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}
function Rows({ rows }) {
  return (
    <dl className="divide-y divide-white/10 -my-2.5">
      {rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (
        <div key={k} className="grid grid-cols-[minmax(110px,38%)_1fr] gap-4 py-2.5 text-sm">
          <dt className="text-white/40">{k}</dt>
          <dd className="text-white/90 min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Progress({ b }) {
  if (b.status === "Cancelled" || b.status === "Rejected") {
    return <p className="flex items-center gap-2 px-5 py-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-sm font-bold text-rose-400"><AlertTriangle size={16} /> This booking was {b.status.toLowerCase()}.</p>;
  }
  const done = /^Completed/.test(b.status);
  const reached = {
    Booked: true,
    Confirmed: !["Pending", "Awaiting Payment"].includes(b.status),
    "Cleaner assigned": Boolean(b.assignedWorker || b.assignedWorkerName) || done,
    Arrived: Boolean(b.jobArrivedTime) || ["Arrived", "In Progress"].includes(b.status) || done,
    Cleaning: Boolean(b.jobStartTime) || b.status === "In Progress" || done,
    Completed: done,
  };
  const time = { Booked: b.createdAt, "Cleaner assigned": b.jobAcceptedTime, Arrived: b.jobArrivedTime, Cleaning: b.jobStartTime, Completed: done ? b.jobEndTime : null };
  const steps = Object.keys(reached);
  const last = steps.reduce((n, s, i) => (reached[s] ? i : n), 0);
  return (
    <ol aria-label="Progress" className="grid grid-cols-3 sm:grid-cols-6 gap-y-5 px-3 py-5 rounded-2xl bg-[#0B2D22] border border-white/10">
      {steps.map((s, i) => (
        <li key={s} aria-current={i === last ? "step" : undefined} className="relative text-center px-1">
          {i > 0 && <span aria-hidden="true" className={`hidden sm:block absolute top-3.5 right-1/2 w-full h-0.5 -translate-y-1/2 ${i <= last ? "bg-emerald-500" : "bg-white/10"}`} />}
          <span className={`relative z-10 mx-auto w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${i <= last ? "bg-emerald-500 text-white" : "bg-[#071E16] border border-white/20 text-white/40"}`}>
            {i <= last ? <Check size={14} /> : i + 1}
          </span>
          <span className={`block mt-2 text-xs font-bold ${i <= last ? "text-white" : "text-white/40"}`}>{s}</span>
          {time[s] && <span className="block text-xs text-white/40 mt-0.5">{when(time[s])}</span>}
        </li>
      ))}
    </ol>
  );
}

export default function BookingOverview({ booking: b, timeRange, preferredTime, address, notes, rooms, extras, pet, onConfirmPayment, onExtraHours, cleanerControls, children }) {
  const w = b.assignedWorker?.firstName ? b.assignedWorker : null;
  const cleaner = w ? `${w.firstName} ${w.lastName || ""}`.trim() : b.assignedWorkerName || "";
  const paid = isPaid(b.payment?.status);
  const held = b.payment?.status === "Authorized";
  const p = b.payment || {};
  const roomList = Object.entries(rooms).filter(([, q]) => q > 0);
  const extraList = Object.entries(extras);
  const done = b.checklist?.filter((t) => t.done).length || 0;
  const hours = Number(b.details?.duration) || 0;
  // What the cleaner gets and what is left, when both are known (UK bookings only).
  const payHours = Number(b.workerDuration) || hours;
  const cleanerPay = b.workerRate > 0 && payHours ? b.workerRate * payHours : 0;
  const left = cleanerPay && p.amount ? Number(p.amount) - Number(p.taxAmount || 0) - cleanerPay : null;

  const facts = [
    { icon: Calendar, label: "Date", value: b.schedule?.date ? new Date(b.schedule.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "Not set" },
    { icon: Clock, label: "Time", value: timeRange || preferredTime || SLOT[b.schedule?.timeSlot] || b.schedule?.timeSlot || "Not set" },
    { icon: User, label: "Cleaner", value: cleaner || "Not assigned", warn: !cleaner && b.status !== "Cancelled" },
    { icon: CreditCard, label: paid ? "Paid" : held ? "Card held" : p.status === "Failed" ? "Payment failed" : "To pay", value: money(b, p.amount), good: paid, warn: p.status === "Failed" },
  ];

  return (
    <div className="@container space-y-5">
      <div className="grid grid-cols-2 @2xl:grid-cols-4 rounded-2xl bg-[#0B2D22] border border-white/10 overflow-hidden">
        {facts.map((f) => (
          <div key={f.label} className="px-5 py-4 border-white/10 [&:nth-child(even)]:border-l @2xl:[&:not(:first-child)]:border-l [&:nth-child(n+3)]:border-t @2xl:[&:nth-child(n+3)]:border-t-0">
            <p className="flex items-center gap-1.5 text-xs text-white/40"><f.icon size={13} /> {f.label}</p>
            <p className={`mt-1 text-[15px] leading-snug font-bold ${f.good ? "text-emerald-400" : f.warn ? "text-amber-400" : "text-white"}`}>{f.value}</p>
          </div>
        ))}
      </div>

      <Progress b={b} />
      {children}

      <div className="grid @3xl:grid-cols-2 gap-5 items-start">
        <div className="space-y-5 min-w-0">
          <Card title="Visit" icon={Calendar}>
            <Rows rows={[
              ["Service", b.service],
              ["Date", longDay(b.schedule?.date)],
              ["Arrival to finish", timeRange || preferredTime || "Not specified"],
              ["Time slot", SLOT[b.schedule?.timeSlot] || (b.schedule?.timeSlot !== preferredTime ? b.schedule?.timeSlot : "")],
              ["Length", hours ? `${hours} hour${hours === 1 ? "" : "s"}` : "Not set"],
              ["How often", b.details?.frequency],
              ["Address", address],
              ["Parking", b.details?.parking],
              ["Getting in", b.details?.keyAccess],
              ["Supplies", b.suppliesProvidedBy || b.details?.suppliesProvidedBy],
            ]} />
          </Card>
          <Card title="Customer notes" icon={MessageSquareText}>
            <p className={`text-sm whitespace-pre-wrap leading-relaxed ${notes ? "text-white/80" : "text-white/40"}`}>{notes || "No instructions given."}</p>
          </Card>
        </div>

        <div className="space-y-5 min-w-0">
          <Card
            title="Payment" icon={CreditCard}
            action={<span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${paid ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/25" : p.status === "Failed" ? "bg-rose-500/15 text-rose-400 border-rose-500/25" : "bg-amber-500/15 text-amber-400 border-amber-500/25"}`}>{paid ? "Paid" : held ? "Card held" : p.status || "Pending"}</span>}
          >
            <Rows rows={[
              ["Total", <b key="t">{money(b, p.amount)}</b>],
              [p.taxAmount ? `Includes ${p.taxLabel || "tax"}${p.taxRate ? ` ${p.taxRate}%` : ""}` : "", p.taxAmount ? money(b, p.taxAmount) : ""],
              ["Discount code", b.meta?.coupon ? `${b.meta.coupon.code} (${b.meta.coupon.discountPercent}% off)` : ""],
              ["Cleaner's pay", cleanerPay ? `${money(b, cleanerPay)} (${money(b, b.workerRate)} × ${payHours}h)` : ""],
              ["Left after cleaner", left !== null ? <b key="m" className={left < 0 ? "text-rose-400" : ""}>{money(b, left)}</b> : ""],
              ["Method", p.method],
              ["Card taken", when(p.capturedAt)],
              ["Problem", p.failureReason],
              ["Pay link", p.paymentLinkUrl ? <a key="l" href={p.paymentLinkUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-400 underline">Open</a> : ""],
            ]} />
            <div className="flex flex-wrap gap-2 mt-5">
              {!paid && <button onClick={onConfirmPayment} className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold">Mark as paid</button>}
              <button onClick={onExtraHours} className="px-3.5 py-2 rounded-lg bg-white/5 border border-white/10 hover:bg-white/10 text-sm font-bold text-white/80">Charge extra hours</button>
            </div>
          </Card>

          <Card title="Cleaner" icon={User} action={!cleaner && !/^(Completed|Cancelled)/.test(b.status) ? <Link to="/admin/assign-jobs" className="text-sm font-bold text-emerald-400">Assign</Link> : null}>
            {cleaner ? (
              <div className="mb-4">
                <p className="text-base font-bold text-white">{cleaner}</p>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
                  {w?.phone && <a href={`tel:${w.phone}`} className="flex items-center gap-2 text-white/80 hover:text-emerald-400"><Phone size={14} className="text-white/40" /> {w.phone}</a>}
                  {w?.email && <a href={`mailto:${w.email}`} className="flex items-center gap-2 text-white/80 hover:text-emerald-400 break-all"><Mail size={14} className="text-white/40" /> {w.email}</a>}
                </div>
                <div className="mt-3"><Rows rows={[
                  ["Expected hours", b.workerDuration ? `${b.workerDuration}` : ""],
                  ["Actual time", b.jobDurationActual ? `${b.jobDurationActual} minutes` : ""],
                  ["Customer's rating", b.cleanerRating?.stars ? `${b.cleanerRating.stars} out of 5${b.cleanerRating.comment ? ` — ${b.cleanerRating.comment}` : ""}` : ""],
                ]} /></div>
              </div>
            ) : <p className="text-sm text-white/40 mb-4">No cleaner is assigned yet.</p>}
            {cleanerControls}
          </Card>

          <Card title="Property and extras" icon={Home}>
            {roomList.length > 0 && <Rows rows={roomList.map(([k, q]) => [k, `${q}`])} />}
            {extraList.length > 0 && (
              <div className={roomList.length ? "mt-5 pt-4 border-t border-white/10" : ""}>
                <p className="text-xs text-white/40 mb-2">Extras</p>
                <ul className="flex flex-wrap gap-2">{extraList.map(([k, q]) => <li key={k} className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-sm text-white/80">{k}{Number(q) > 1 ? ` × ${q}` : ""}</li>)}</ul>
              </div>
            )}
            {pet && <p className={`flex items-center gap-2 text-sm ${roomList.length || extraList.length ? "mt-5 pt-4 border-t border-white/10" : ""} ${pet === "Yes" ? "text-amber-400 font-bold" : "text-white/60"}`}><PawPrint size={15} /> {pet === "Yes" ? "Pets at the property" : "No pets"}</p>}
            {!roomList.length && !extraList.length && !pet && <p className="text-sm text-white/40">No property details given.</p>}
          </Card>

          <Card title="About this booking" icon={Info}>
            <Rows rows={[
              ["Reference", b.bookingId],
              ["Booked", when(b.createdAt)],
              ["Came from", b.leadSource],
              ["Created by", b.createdByAdmin],
              ["Regular clean", b.meta?.subscriptionId ? <Link key="r" to="/admin/subscriptions" className="text-emerald-400 underline">Part of a regular clean</Link> : ""],
              ["Checklist", b.checklist?.length ? `${done} of ${b.checklist.length} done` : ""],
            ]} />
          </Card>
        </div>
      </div>
    </div>
  );
}
