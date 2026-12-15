const mongoose = require('mongoose');

const applicantSchema = new mongoose.Schema({
  // Contact details
  fullName: { type: String, required: true },
  email: { type: String, required: true },
  phone: String,
  dateOfBirth: String,
  address: String,
  postcode: String,
  city: String,

  // Work
  experience: String,          // previous cleaning experience
  currentlyWorking: String,    // 'Yes' | 'No'
  currentJob: String,          // what they do now
  selfEmployed: String,        // 'Yes' | 'No, but willing to register' | 'No'
  longTerm: String,            // looking for long-term work? 'Yes' | 'No'
  hoursPerWeek: String,
  areas: String,               // areas they'll work in
  travel: [String],            // 'Car' | 'Public transport' | 'Walk / cycle'
  hasTransport: Boolean,       // true if they drive (kept for older records)
  drives: String,              // 'Yes' | 'No'
  drivingLicence: String,      // 'Yes' | 'No'
  canIron: String,
  okWithPets: String,
  languages: String,
  canProvideReferences: String,
  heardAboutUs: String,

  availabilityText: String,    // days/times they can work, in their own words
  // Older applications: [{ day: 'Monday', from: '09:00', to: '17:00' }]
  availability: [{ _id: false, day: String, from: String, to: String }],

  // History
  jobHistory: String,

  // UK paperwork
  britishOrIrish: String,      // 'Yes' | 'No' — British/Irish citizens don't need a share code
  rightToWorkUK: String,       // 'Yes' | 'No' (asked only when not British/Irish)
  rightToWorkCode: String,     // share code
  nationalInsurance: String,
  utr: String,                 // self-assessment Unique Taxpayer Reference

  // Documents
  cvPath: String,
  photoPath: String,
  idPath: String,
  proofOfAddressPath: String,
  rightToWorkPath: String,
  dbsCheckPath: String,

  // Step two: the private link in their email for uploading documents
  docsTokenHash: { type: String, index: true, select: false },
  docsTokenExpires: { type: Date, select: false },
  documentsSubmittedAt: Date,
  // "Fill in the missing details" links sent by admin (several can work at once).
  extraLinks: { type: [{ _id: false, hash: String, expires: Date }], default: undefined, select: false },
  // Every link we've sent them, so admin can see it and not send the same one twice.
  //   kind: "documents" (upload link) | "details" (missing details link); via: "application" | "email" | "copied"
  linksSent: { type: [{ _id: false, kind: String, via: String, at: Date }], default: undefined },
  detailsRequestedAt: Date,    // admin last asked for the missing details
  detailsSubmittedAt: Date,    // they last answered through the link
  rejectionEmailSentAt: Date,  // the "not taking it forward" email went out
  // Hired: the "accept your offer" link in the welcome email, and when they accepted.
  offerTokenHash: { type: String, index: true, select: false },
  offerSentAt: Date,
  offerAcceptedAt: Date,

  additionalNotes: String,
  consentAt: Date,             // accepted the privacy policy
  region: { type: String, default: 'UK' },
  source: { type: String, default: null }, // 'Website' | 'Manual' | null
  status: { type: String, default: 'Applied' },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Applicant', applicantSchema);
