// How to delete an account, for the Cleaniq Service (customers) and Cleaniq Services Pro (cleaners)
// apps. Google Play links to this page, so it must say how to ask, what is deleted and what is kept.
// Keep it in step with what deletion really does: DELETE /customer-auth/account and
// DELETE /workers/:id/delete-account.
import { Helmet } from "react-helmet-async";
import { Link } from "react-router-dom";
import { Trash2, Mail } from "lucide-react";

const EMAIL = "info@cleaniqservices.com";
const APPS = [
  {
    name: "Cleaniq Service (customers)",
    steps: [
      "Cancel any upcoming one-off bookings. Regular cleans are cancelled for you, unless the next one is less than 24 hours away: then cancel it in the app first.",
      "Open the app and log in.",
      "Go to Profile.",
      "Scroll down, tap Delete Account and confirm.",
    ],
    deleted: "Your account and login, your saved details, and your name, email address and phone number on your past bookings.",
    kept: "Booking and payment records, including the address cleaned, for at least 7 years to meet accounting and tax rules. Messages and emails about a booking may be kept with that record.",
  },
  {
    name: "Cleaniq Services Pro (cleaners)",
    steps: [
      "Finish or hand back any jobs you have accepted.",
      "Open the app and log in.",
      "Go to My Account (the person icon).",
      "Scroll down, tap Delete Account and confirm.",
    ],
    deleted: "Your account, login, profile, address and bank details. A backup copy is removed automatically within about 30 days. Your name is removed from the jobs you were assigned.",
    kept: "Job and payment records for at least 7 years to meet accounting and tax rules. Messages and emails about a job, and your job application, may be kept separately. Email us if you want those deleted too.",
  },
];

export default function DeleteAccount() {
  return (
    <div className="bg-white">
      <Helmet>
        <title>Delete your account | Cleaniq Services</title>
        <meta name="description" content="How to delete your Cleaniq Service or Cleaniq Services Pro account and data." />
        <meta name="robots" content="noindex, follow" />
        <link rel="canonical" href="https://www.cleaniqservices.com/delete-account" />
      </Helmet>
      <section className="pt-40 pb-20 px-6">
        <div className="max-w-3xl mx-auto">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-6"><Trash2 size={26} /></div>
          <h1 className="text-4xl md:text-5xl font-black text-primary-dark tracking-tighter mb-4">Delete your account</h1>
          <p className="text-lg text-slate-600 font-medium leading-relaxed">
            How to delete your account and data in the Cleaniq Service and Cleaniq Services Pro apps, from Cleaniq Services.
          </p>

          {APPS.map((a) => (
            <div key={a.name} className="mt-10 p-6 md:p-8 rounded-3xl border border-slate-200">
              <h2 className="text-2xl font-black text-primary-dark tracking-tight mb-4">{a.name}</h2>
              <h3 className="font-bold text-primary-dark mb-2">Delete it in the app</h3>
              <ol className="list-decimal pl-5 space-y-1 text-slate-600 font-medium">
                {a.steps.map((s) => <li key={s}>{s}</li>)}
              </ol>
              <h3 className="font-bold text-primary-dark mt-5 mb-1">What is deleted</h3>
              <p className="text-slate-600 font-medium">{a.deleted}</p>
              <h3 className="font-bold text-primary-dark mt-5 mb-1">What we keep</h3>
              <p className="text-slate-600 font-medium">{a.kept}</p>
            </div>
          ))}

          <div className="mt-10 p-6 md:p-8 rounded-3xl bg-primary/5 border border-primary/10">
            <h2 className="text-2xl font-black text-primary-dark tracking-tight mb-3 flex items-center gap-2"><Mail size={22} /> Can't use the app?</h2>
            <p className="text-slate-600 font-medium leading-relaxed">
              Email <a className="text-primary font-bold underline" href={`mailto:${EMAIL}?subject=Delete%20my%20account`}>{EMAIL}</a> from the email address on your account with the subject “Delete my account”, and tell us which app you use. You can also ask us to delete some of your data without closing your account. We reply within 30 days and may check it's really you first.
            </p>
            <p className="text-slate-600 font-medium mt-3">See our <Link to="/privacy" className="text-primary font-bold underline">privacy policy</Link> for how we use your data.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
