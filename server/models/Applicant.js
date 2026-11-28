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
  canIron: String,
  okWithPets: String,
  languages: String,
  canProvideReferences: String,
  heardAboutUs: String,

  // Availability, e.g. [{ day: 'Monday', from: '09:00', to: '17:00' }]
  availability: [{ _id: false, day: String, from: String, to: String }],

  // History
  jobHistory: String,

  // UK paperwork
  rightToWorkUK: String,       // 'Yes' | 'No'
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

  additionalNotes: String,
  consentAt: Date,             // accepted the privacy policy
  region: { type: String, default: 'UK' },
  source: { type: String, default: null }, // 'Website' | 'Manual' | null
  status: { type: String, default: 'Applied' },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model('Applicant', applicantSchema);
