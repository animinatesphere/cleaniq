// The application questions an applicant hasn't answered yet, on their private link. Same questions
// and wording as the form on /recruitment (src/blocks/RecruitBlocks.jsx).
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TRAVEL = ["Car", "Public transport", "Walk / cycle"];
const YES_NO = ["Yes", "No"];
const SECTIONS = [
  ["Contact details", [
    { key: "phone", label: "Phone number", type: "tel", auto: "tel" },
    { key: "dateOfBirth", label: "Date of birth", type: "date", auto: "bday" },
    { key: "address", label: "Address", rows: 2, auto: "street-address", hint: "House number and street, town" },
    { key: "postcode", label: "Postcode", auto: "postal-code", hint: "M1 1AA" },
  ]],
  ["Work information", [
    { key: "currentlyWorking", label: "Are you working at the moment?", options: YES_NO },
    { key: "currentJob", label: "If yes, what do you do?", hide: (f) => f.currentlyWorking === "No" },
    { key: "experience", label: "Cleaning experience", rows: 2, hint: "e.g. 2 years cleaning homes and offices" },
    { key: "selfEmployed", label: "Are you registered self-employed?", options: ["Yes", "No, but I'm willing to register", "No"] },
    { key: "longTerm", label: "Looking for long-term work?", options: YES_NO },
    { key: "hoursPerWeek", label: "Hours wanted per week", hint: "e.g. 20" },
    { key: "areas", label: "Which areas can you work in?", hint: "e.g. Salford, Stockport, city centre" },
    { key: "drives", label: "Do you drive?", options: YES_NO },
    { key: "drivingLicence", label: "Do you have a driving licence?", options: YES_NO },
    { key: "travel", label: "How will you get to jobs?", travel: true },
    { key: "canIron", label: "Can you iron?", options: YES_NO },
    { key: "okWithPets", label: "Happy to work in homes with pets?", options: YES_NO },
    { key: "languages", label: "Languages you speak", hint: "e.g. English, Polish" },
    { key: "canProvideReferences", label: "Can you provide references?", options: YES_NO },
  ]],
  ["When can you work?", [{ key: "availability", label: "", days: true }]],
  ["Your history", [{ key: "jobHistory", label: "Jobs in the past 5 years", rows: 4, hint: "Employer, job, and dates for each job" }]],
  ["Right to work & tax", [
    { key: "britishOrIrish", label: "Are you a British or Irish citizen?", options: YES_NO, wide: true },
    { key: "rightToWorkUK", label: "Do you have the right to work in the UK?", options: YES_NO, hide: (f, asked) => asked.includes("britishOrIrish") && f.britishOrIrish !== "No" },
    { key: "rightToWorkCode", label: "Share code (if you have one)", hint: "e.g. W12 345 678", hide: (f, asked) => asked.includes("britishOrIrish") && f.britishOrIrish !== "No" },
    { key: "nationalInsurance", label: "National Insurance number", hint: "e.g. QQ 12 34 56 C" },
    { key: "utr", label: "Tax UTR (if self-employed)", hint: "10 digits" },
  ]],
];

/** What to send: answered questions only, with the days as a list. */
export function answersFrom(f, asked) {
  const out = {};
  for (const [, qs] of SECTIONS) {
    for (const q of qs) {
      if (!asked.includes(q.key) || q.hide?.(f, asked)) continue;
      if (q.days) {
        const days = DAYS.map((day) => ({ day, from: (f.availability?.[day]?.from || "").trim(), to: (f.availability?.[day]?.to || "").trim() })).filter((d) => d.from || d.to);
        if (days.length) out.availability = days;
      } else if (Array.isArray(f[q.key]) ? f[q.key].length : String(f[q.key] || "").trim()) out[q.key] = f[q.key];
    }
  }
  return out;
}

const input = "w-full p-4 rounded-2xl bg-white text-slate-800 placeholder:text-slate-300 border border-slate-200 focus:border-primary outline-none transition-all font-bold";
const labelCls = "text-sm font-bold text-slate-600 ml-1 block";

export default function ApplicantQuestions({ asked, value: f, onChange }) {
  const set = (k, v) => onChange({ ...f, [k]: v });
  const setDay = (day, k, v) => set("availability", { ...f.availability, [day]: { ...f.availability?.[day], [k]: v } });
  const toggle = (t) => set("travel", (f.travel || []).includes(t) ? f.travel.filter((x) => x !== t) : [...(f.travel || []), t]);
  const field = (q) => {
    const id = `q-${q.key}`;
    if (q.days) return (
      <div key={q.key} className="sm:col-span-2 space-y-3">
        <p className="text-sm text-slate-500 font-medium">Type the times you're free each day. Leave a day empty if you can't work it.</p>
        {DAYS.map((day) => (
          <div key={day} className="grid grid-cols-2 gap-3">
            {["from", "to"].map((k) => (
              <label key={k} className="space-y-1.5"><span className={labelCls}>{day}: {k === "from" ? "From" : "To"}</span>
                <input type="text" placeholder={k === "from" ? "e.g. 9am" : "e.g. 5pm"} className={input} value={f.availability?.[day]?.[k] || ""} onChange={(e) => setDay(day, k, e.target.value)} />
              </label>
            ))}
          </div>
        ))}
      </div>
    );
    if (q.travel) return (
      <div key={q.key} className="sm:col-span-2 space-y-2">
        <p className={labelCls}>{q.label}</p>
        <div className="flex flex-wrap gap-2">
          {TRAVEL.map((t) => (
            <button type="button" key={t} aria-pressed={(f.travel || []).includes(t)} onClick={() => toggle(t)} className={`px-4 py-2.5 rounded-2xl border text-sm font-bold transition-all cursor-pointer ${(f.travel || []).includes(t) ? "bg-primary text-white border-primary" : "bg-white text-slate-500 border-slate-200 hover:border-primary"}`}>{t}</button>
          ))}
        </div>
      </div>
    );
    const props = { id, className: input, value: f[q.key] || "", onChange: (e) => set(q.key, e.target.value) };
    return (
      <div key={q.key} className={`space-y-1.5 ${q.rows || q.wide ? "sm:col-span-2" : ""}`}>
        <label htmlFor={id} className={labelCls}>{q.label}</label>
        {q.options ? <select {...props} className={`${input} cursor-pointer`}><option value="">Please choose…</option>{q.options.map((o) => <option key={o}>{o}</option>)}</select>
          : q.rows ? <textarea {...props} rows={q.rows} placeholder={q.hint} autoComplete={q.auto} className={`${input} resize-none`} />
          : <input {...props} type={q.type || "text"} placeholder={q.hint} autoComplete={q.auto} />}
      </div>
    );
  };
  return SECTIONS.map(([title, qs]) => {
    const shown = qs.filter((q) => asked.includes(q.key) && !q.hide?.(f, asked));
    if (!shown.length) return null;
    return (
      <section key={title} className="pb-6 mb-6 border-b border-slate-100">
        <h2 className="text-lg font-black text-primary-dark tracking-tight mb-4">{title}</h2>
        <div className="grid sm:grid-cols-2 gap-5">{shown.map(field)}</div>
      </section>
    );
  });
}
