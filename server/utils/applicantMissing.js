// What an applicant still hasn't told us or sent us. Used for the "fill in the missing details"
// link, the email that goes with it, and the admin Applicants page.
const blank = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const uk = (a) => a.region !== "NG";
const notBritish = (a) => uk(a) && a.britishOrIrish !== "Yes";

// key, label, and: when it's asked (default always), optional (shown on the link, but not chased).
const QUESTIONS = [
  { key: "phone", label: "Phone number" },
  { key: "dateOfBirth", label: "Date of birth" },
  { key: "address", label: "Address" },
  { key: "postcode", label: "Postcode" },
  { key: "currentlyWorking", label: "Working at the moment" },
  { key: "currentJob", label: "Current job", optional: true, when: (a) => a.currentlyWorking !== "No" },
  { key: "experience", label: "Cleaning experience" },
  { key: "selfEmployed", label: "Registered self-employed", when: uk },
  { key: "longTerm", label: "Looking for long-term work" },
  { key: "hoursPerWeek", label: "Hours wanted per week" },
  { key: "areas", label: "Areas they can work in" },
  { key: "drives", label: "Drives" },
  { key: "drivingLicence", label: "Driving licence" },
  { key: "travel", label: "How they'll get to jobs" },
  { key: "canIron", label: "Can iron" },
  { key: "okWithPets", label: "Happy with pets" },
  { key: "languages", label: "Languages" },
  { key: "canProvideReferences", label: "References" },
  { key: "availability", label: "Days and times they can work", empty: (a) => blank(a.availabilityText) && blank(a.availability) },
  { key: "jobHistory", label: "Jobs in the past 5 years" },
  { key: "britishOrIrish", label: "British or Irish citizen", when: uk },
  { key: "rightToWorkUK", label: "Right to work in the UK", when: notBritish },
  { key: "rightToWorkCode", label: "Right to work share code", optional: true, when: notBritish },
  { key: "nationalInsurance", label: "National Insurance number", when: uk },
  { key: "utr", label: "Tax UTR", optional: true, when: uk },
];
// Same wording when it's the applicant reading it.
const TO_APPLICANT = { areas: "Areas you can work in", travel: "How you'll get to jobs", availability: "Days and times you can work", drives: "Whether you drive", currentlyWorking: "Whether you're working at the moment", longTerm: "Whether you want long-term work", canIron: "Whether you can iron", okWithPets: "Whether you're happy with pets", selfEmployed: "Whether you're registered self-employed", britishOrIrish: "Whether you're a British or Irish citizen", rightToWorkUK: "Whether you have the right to work in the UK", canProvideReferences: "Whether you can provide references" };

const DOCS = [
  { key: "cv", field: "cvPath", label: "CV" },
  { key: "photo", field: "photoPath", label: "Photo" },
  { key: "idDocument", field: "idPath", label: "Proof of identity" },
  { key: "proofOfAddress", field: "proofOfAddressPath", label: "Proof of address" },
  // Every UK applicant (British/Irish citizens send their passport or birth certificate).
  { key: "rightToWork", field: "rightToWorkPath", label: "Right to work document", when: uk },
  // "If you have one": on the link, but not chased.
  { key: "dbsCheck", field: "dbsCheckPath", label: "DBS certificate", optional: true },
];

const open = (list, a) => list.filter((q) => (!q.when || q.when(a)) && (q.empty ? q.empty(a) : blank(a[q.field || q.key])));

/** Keys of every question still unanswered (optional ones included). */
const missingKeys = (a) => open(QUESTIONS, a).map((q) => q.key);

/** What's worth chasing: { questions: [labels], docs: [labels] }. */
const missingFor = (a) => ({
  questions: open(QUESTIONS, a).filter((q) => !q.optional).map((q) => q.label),
  docs: open(DOCS, a).filter((q) => !q.optional).map((q) => q.label),
});

/** The same list, worded for the applicant's email. */
const missingForApplicant = (a) => [
  ...open(QUESTIONS, a).filter((q) => !q.optional).map((q) => TO_APPLICANT[q.key] || q.label),
  ...open(DOCS, a).filter((q) => !q.optional).map((q) => (q.key === "photo" ? "A photo of you" : q.label)),
];

module.exports = { missingKeys, missingFor, missingForApplicant };
