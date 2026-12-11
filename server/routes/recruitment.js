const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Applicant = require('../models/Applicant');
const Worker = require('../models/Worker');
const { sendEmail, templates } = require('../utils/emailService');
const adminAuth = require('../middleware/adminAuth');
const emails = require('../utils/cleaniqEmailTemplates');
const { missingKeys, missingFor, missingForApplicant } = require('../utils/applicantMissing');

const storage = multer.diskStorage({
  destination: (req, file, cb) => { cb(null, 'uploads/'); },
  filename: (req, file, cb) => {
    const suffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, file.fieldname + '-' + suffix + path.extname(file.originalname));
  }
});
const DOC_TYPES = /\.(pdf|doc|docx|jpg|jpeg|png|webp|heic)$/i;
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 6 },
  fileFilter: (req, file, cb) => (DOC_TYPES.test(file.originalname || '') ? cb(null, true) : cb(new Error('Please upload a PDF, Word document or photo (JPG/PNG).'))),
});

// What the public form may set (status, region checks etc. are ours to decide).
const TEXT_FIELDS = ['fullName', 'email', 'phone', 'dateOfBirth', 'address', 'postcode', 'city', 'experience', 'currentlyWorking',
  'currentJob', 'selfEmployed', 'longTerm', 'hoursPerWeek', 'areas', 'canIron', 'okWithPets', 'languages', 'canProvideReferences',
  'heardAboutUs', 'jobHistory', 'britishOrIrish', 'drives', 'drivingLicence', 'availabilityText', 'rightToWorkUK', 'rightToWorkCode', 'nationalInsurance', 'utr', 'additionalNotes'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const TRAVEL = ['Car', 'Public transport', 'Walk / cycle'];
function cleanApplication(d) {
  const out = {};
  const LONG = ['jobHistory', 'additionalNotes', 'experience', 'availabilityText'];
  for (const k of TEXT_FIELDS) if (d[k] != null && d[k] !== '') out[k] = String(d[k]).trim().slice(0, LONG.includes(k) ? 4000 : 300);
  if (Array.isArray(d.travel)) out.travel = d.travel.filter((t) => TRAVEL.includes(t));
  if (out.travel || out.drives) out.hasTransport = out.drives === 'Yes' || (out.travel || []).includes('Car');
  if (Array.isArray(d.availability)) {
    out.availability = d.availability
      .filter((a) => a && DAYS.includes(a.day) && (a.from || a.to))
      .map((a) => ({ day: a.day, from: String(a.from || '').trim().slice(0, 40), to: String(a.to || '').trim().slice(0, 40) }));
  }
  out.region = d.region === 'NG' ? 'NG' : 'UK';
  out.source = d.source === 'Website' ? 'Website' : 'Manual';
  if (d.consent) out.consentAt = new Date();
  return out;
}
// Step two: each applicant gets a private link (in their email) to upload their documents later.
const SITE = () => (process.env.FRONTEND_URL || 'https://www.cleaniqservices.com').replace(/\/+$/, '');
const DOCS_DAYS = 30;
const hashToken = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
async function newDocsLink(applicant) {
  const token = crypto.randomBytes(24).toString('base64url');
  await Applicant.updateOne({ _id: applicant._id }, { docsTokenHash: hashToken(token), docsTokenExpires: new Date(Date.now() + DOCS_DAYS * 864e5) });
  return `${SITE()}/recruitment/documents/${token}`;
}
async function findByDocsToken(token) {
  if (!token || String(token).length < 20) return null;
  const hash = hashToken(token);
  return Applicant.findOne({ $or: [
    { docsTokenHash: hash, docsTokenExpires: { $gt: new Date() } },
    { extraLinks: { $elemMatch: { hash, expires: { $gt: new Date() } } } },
  ] });
}
// A link that also asks the questions they haven't answered. Earlier links keep working.
async function newDetailsLink(applicant) {
  const token = crypto.randomBytes(24).toString('base64url');
  await Applicant.updateOne({ _id: applicant._id }, {
    $set: { detailsRequestedAt: new Date() },
    $push: { extraLinks: { $each: [{ hash: hashToken(token), expires: new Date(Date.now() + DOCS_DAYS * 864e5) }], $slice: -10 } },
  });
  return `${SITE()}/recruitment/documents/${token}`;
}
// The right to work document is only asked of UK applicants who aren't British or Irish citizens.
const needsRightToWorkDoc = (a) => a.region !== 'NG' && a.britishOrIrish !== 'Yes';
const DOC_FIELDS = { photo: 'photoPath', idDocument: 'idPath', proofOfAddress: 'proofOfAddressPath', rightToWork: 'rightToWorkPath', dbsCheck: 'dbsCheckPath' };


const genTempPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
};

// GET all applicants (admin only: names, addresses and ID documents)
router.get('/', adminAuth, async (req, res) => {
  try {
    const applicants = await Applicant.find().sort({ createdAt: -1 });
    res.json(applicants.map((a) => ({ ...a.toObject(), missing: missingFor(a) })));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST new application (multipart with documents)
const uploadDocs = upload.fields([
  { name: 'cv', maxCount: 1 },
  { name: 'photo', maxCount: 1 },
  { name: 'idDocument', maxCount: 1 },
  { name: 'proofOfAddress', maxCount: 1 },
  { name: 'rightToWork', maxCount: 1 },
  { name: 'dbsCheck', maxCount: 1 },
]);
router.post('/', (req, res, next) => uploadDocs(req, res, (err) => {
  if (!err) return next();
  const message = err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be under 10MB.' : err.message;
  res.status(400).json({ message });
}), async (req, res) => {
  try {
    let data;
    try { data = req.body.data ? JSON.parse(req.body.data) : req.body; } catch { return res.status(400).json({ message: 'Invalid form data.' }); }
    const file = (k) => req.files?.[k]?.[0]?.path || null;
    const discardUploads = () => Object.values(req.files || {}).flat().forEach((f) => fs.unlink(f.path, () => {}));
    // Step one needs a CV; without it nothing is saved.
    if (!file('cv')) {
      discardUploads();
      return res.status(400).json({ message: 'Please upload your CV to apply.' });
    }
    const required = { fullName: 'your full name', email: 'your email address', phone: 'your phone number' };
    for (const [k, label] of Object.entries(required)) {
      if (!String(data?.[k] || '').trim()) { discardUploads(); return res.status(400).json({ message: `Please enter ${label}.` }); }
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(data.email).trim())) { discardUploads(); return res.status(400).json({ message: 'Please enter a valid email address.' }); }

    const applicant = new Applicant({
      ...cleanApplication(data || {}),
      cvPath: file('cv'),
      photoPath: file('photo'),
      idPath: file('idDocument'),
      proofOfAddressPath: file('proofOfAddress'),
      rightToWorkPath: file('rightToWork'),
      dbsCheckPath: file('dbsCheck'),
      status: 'Applied',
    });

    const saved = await applicant.save();

    const docsLink = await newDocsLink(saved);
    const ukDocs = needsRightToWorkDoc(saved);
    await sendEmail({
      to: saved.email,
      subject: 'Application received – Cleaniq Services',
      html: emails.applicationReceivedWithDocsLink({ name: saved.fullName, link: docsLink, days: DOCS_DAYS, rightToWork: ukDocs }),
    });

    await sendEmail({
      to: process.env.EMAIL_USER,
      subject: `New job application: ${saved.fullName}`,
      html: emails.adminApplicantAlert({
        applicant: saved,
        rows: [
          ['Name', saved.fullName], ['Email', saved.email], ['Phone', saved.phone], ['Postcode', saved.postcode],
          ['Areas', saved.areas], ['Hours per week', saved.hoursPerWeek], ['Drives', saved.drives], ['Driving licence', saved.drivingLicence],
          ['British or Irish citizen', saved.britishOrIrish], ['Right to work in the UK', saved.rightToWorkUK], ['Experience', saved.experience], ['CV', saved.cvPath ? 'Uploaded' : 'Missing'],
          ['Applied through', saved.source || 'Unknown'],
        ],
      }),
    });

    const out = saved.toObject();
    delete out.docsTokenHash; delete out.docsTokenExpires; delete out.extraLinks;
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// ── Step two: documents through the private email link ──────────────────────
// GET /documents/:token — who the link is for and what they've already sent.
router.get('/documents/:token', async (req, res) => {
  try {
    const a = await findByDocsToken(req.params.token);
    if (!a) return res.status(404).json({ message: 'This link has expired or is not valid. Please contact us at info@cleaniqservices.com.' });
    res.json({
      firstName: String(a.fullName || '').split(' ')[0],
      region: a.region || 'UK',
      needsRightToWork: needsRightToWorkDoc(a),
      sent: Object.fromEntries(Object.entries(DOC_FIELDS).map(([k, f]) => [k, !!a[f]])),
      needsCv: !a.cvPath,
      // Only when admin has asked: which questions are unanswered (never the answers they gave).
      questions: a.detailsRequestedAt ? missingKeys(a) : [],
      needsConsent: !!a.detailsRequestedAt && !a.consentAt,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

const uploadStepTwo = upload.fields(['cv', ...Object.keys(DOC_FIELDS)].map((name) => ({ name, maxCount: 1 })));
// The link is checked before any file is accepted, so dead or made-up links can't store files.
router.post('/documents/:token', async (req, res, next) => {
  try {
    req.applicant = await findByDocsToken(req.params.token);
    if (!req.applicant) return res.status(404).json({ message: 'This link has expired or is not valid. Please contact us at info@cleaniqservices.com.' });
    next();
  } catch (err) { res.status(500).json({ message: err.message }); }
}, (req, res, next) => uploadStepTwo(req, res, (err) => {
  if (!err) return next();
  res.status(400).json({ message: err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be under 10MB.' : err.message });
}), async (req, res) => {
  try {
    const a = req.applicant;
    const set = {};
    const refuse = (message) => {
      Object.values(req.files || {}).flat().forEach((f) => fs.unlink(f.path, () => {}));
      return res.status(400).json({ message });
    };
    for (const [k, f] of Object.entries(DOC_FIELDS)) if (req.files?.[k]?.[0]) set[f] = req.files[k][0].path;
    const cv = req.files?.cv?.[0];
    if (cv && !a.cvPath) set.cvPath = cv.path;
    else if (cv) fs.unlink(cv.path, () => {}); // their CV is never replaced through the link
    const hasDocs = Object.keys(set).length > 0;

    // Answers: only questions that are still blank, and only when admin asked for them.
    let answered = 0;
    if (req.body?.data && a.detailsRequestedAt) {
      let data;
      try { data = JSON.parse(req.body.data); } catch { return refuse('Invalid form data.'); }
      if (!data || typeof data !== 'object') return refuse('Invalid form data.');
      const asked = missingKeys(a);
      const clean = cleanApplication(data);
      for (const k of asked) {
        if (Array.isArray(clean[k]) ? clean[k].length : clean[k]) { set[k] = clean[k]; answered++; }
      }
      // British and Irish citizens don't need these.
      if (set.britishOrIrish === 'Yes') for (const k of ['rightToWorkUK', 'rightToWorkCode']) if (set[k]) { delete set[k]; answered--; }
      if (set.travel || set.drives) set.hasTransport = (set.drives || a.drives) === 'Yes' || (set.travel || a.travel || []).includes('Car');
      if (answered && !a.consentAt) {
        if (!clean.consentAt) return refuse('Please accept the privacy policy to send your details.');
        set.consentAt = clean.consentAt;
      }
    }
    if (!hasDocs && !answered) return refuse(a.detailsRequestedAt ? 'Please answer a question or choose a document.' : 'Please choose at least one document to upload.');
    if (hasDocs) set.documentsSubmittedAt = new Date();
    if (answered) set.detailsSubmittedAt = new Date();
    await Applicant.updateOne({ _id: a._id }, { $set: set });
    const now = { ...a.toObject(), ...set };
    const names = { cvPath: 'CV', photoPath: 'Photo', idPath: 'Proof of identity', proofOfAddressPath: 'Proof of address', rightToWorkPath: 'Right to work document', dbsCheckPath: 'DBS certificate' };
    const docs = [...Object.keys(set).filter((k) => names[k]).map((k) => names[k]), ...(answered ? [`${answered} answer${answered === 1 ? '' : 's'} to our questions`] : [])];
    await sendEmail({
      to: a.email,
      subject: answered ? 'Your details are under review – Cleaniq Services' : 'Your documents are under review – Cleaniq Services',
      html: emails.applicantDocsUnderReview({ name: a.fullName, docs, details: answered > 0 }),
    });
    await sendEmail({
      to: process.env.EMAIL_USER,
      subject: answered ? `Details filled in: ${a.fullName}` : `Documents uploaded: ${a.fullName}`,
      html: emails.adminApplicantDocsAlert({ applicant: a, docs, details: answered > 0 }),
    });
    res.json({ ok: true, sent: Object.fromEntries(Object.entries(DOC_FIELDS).map(([k, f]) => [k, !!now[f]])), needsCv: !now.cvPath, needsRightToWork: needsRightToWorkDoc(now), questions: a.detailsRequestedAt ? missingKeys(now) : [], needsConsent: !!a.detailsRequestedAt && !now.consentAt });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /:id/documents-link (admin) — email the applicant a fresh upload link (e.g. the first expired).
router.post('/:id/documents-link', adminAuth, async (req, res) => {
  try {
    const a = await Applicant.findById(req.params.id);
    if (!a) return res.status(404).json({ message: 'Applicant not found' });
    const link = await newDocsLink(a);
    const ok = await sendEmail({
      to: a.email,
      subject: 'Upload your documents – Cleaniq Services',
      html: emails.applicantDocsLink({ name: a.fullName, link, days: DOCS_DAYS, rightToWork: needsRightToWorkDoc(a) }),
    });
    res.json({ sent: !!ok, link });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /:id/details-link (admin) — a link to fill in unanswered questions and missing documents.
// Emailed to them, or with { email: false } just returned (to send on WhatsApp).
router.post('/:id/details-link', adminAuth, async (req, res) => {
  try {
    const a = await Applicant.findById(req.params.id);
    if (!a) return res.status(404).json({ message: 'Applicant not found' });
    const items = missingForApplicant(a);
    if (!items.length) return res.status(400).json({ message: 'Nothing is missing for this applicant.' });
    const link = await newDetailsLink(a);
    if (req.body?.email === false) return res.json({ sent: false, link });
    const ok = await sendEmail({
      to: a.email,
      subject: 'Please complete your details – Cleaniq Services',
      html: emails.applicantDetailsLink({ name: a.fullName, link, days: DOCS_DAYS, items }),
    });
    res.json({ sent: !!ok, link });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// Helper: create Worker account from a hired applicant
async function createWorkerFromApplicant(applicant) {
  const existingWorker = await Worker.findOne({ email: applicant.email });
  if (existingWorker) return existingWorker;

  const nameParts = applicant.fullName.trim().split(' ');
  const firstName = nameParts[0];
  const lastName = nameParts.slice(1).join(' ') || '-';

  const tempPassword = genTempPassword();
  const workerId = 'WK-' + Date.now();

  const worker = new Worker({
    workerId,
    firstName,
    lastName,
    email: applicant.email,
    phone: applicant.phone || '',
    region: applicant.region || 'UK',
    role: 'Cleaner',
    status: 'Active',
    appAccessGranted: true,
    tempPassword,
    profileCompleted: false,
  });

  await worker.save();

  await sendEmail({
    to: applicant.email,
    subject: '🎉 You have been approved – Cleaniq Services',
    html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
      <h2 style="color:#064E3B">Welcome to Cleaniq Services!</h2>
      <p>Hi ${firstName},</p>
      <p>Your application has been reviewed and approved. You can now log in to the Cleaniq Worker App.</p>
      <div style="background:#F0FDF4;border:1px solid #A7F3D0;border-radius:8px;padding:16px;margin:20px 0">
        <p style="margin:0 0 6px 0"><strong>Login Email:</strong> ${applicant.email}</p>
        <p style="margin:0"><strong>Temporary Password:</strong> <span style="font-size:18px;font-weight:700;color:#064E3B">${tempPassword}</span></p>
      </div>
      <p>Please download the <strong>Cleaniq Worker App</strong> and log in with the credentials above. You will be asked to complete your profile on first login.</p>
      <p style="color:#EF4444;font-size:13px">Keep these credentials safe. Do not share them with anyone.</p>
      <p style="color:#6B7280;font-size:12px">Cleaniq Services · London, UK</p>
    </div>`
  });

  return worker;
}

// PUT full applicant update
// When an application is first marked Rejected, the applicant gets a polite email (only once).
async function emailIfRejected(applicant) {
  if (applicant?.status !== 'Rejected' || applicant.rejectionEmailSentAt) return applicant;
  const claimed = await Applicant.findOneAndUpdate(
    { _id: applicant._id, rejectionEmailSentAt: null },
    { rejectionEmailSentAt: new Date() },
    { new: true },
  );
  if (!claimed) return applicant;
  const ok = await sendEmail({
    to: claimed.email,
    subject: 'Your application to Cleaniq Services',
    html: emails.applicantRejected({ name: claimed.fullName }),
  });
  if (!ok) {
    await Applicant.updateOne({ _id: claimed._id }, { $unset: { rejectionEmailSentAt: 1 } });
    return Object.assign(claimed.toObject(), { rejectionEmailSentAt: null, rejectionEmailFailed: true });
  }
  return claimed;
}

router.put('/:id', adminAuth, async (req, res) => {
  try {
    const body = { ...req.body };
    for (const k of ['_id', 'rejectionEmailSentAt', 'docsTokenHash', 'docsTokenExpires', 'extraLinks', 'detailsRequestedAt', 'detailsSubmittedAt', 'createdAt']) delete body[k];
    let updated = await Applicant.findByIdAndUpdate(req.params.id, body, { new: true });
    if (!updated) return res.status(404).json({ message: 'Applicant not found' });
    updated = await emailIfRejected(updated);

    if (req.body.status === 'Hired') {
      const worker = await createWorkerFromApplicant(updated);
      return res.json({ applicant: updated, worker });
    }

    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT status-only update
router.put('/:id/status', adminAuth, async (req, res) => {
  try {
    const { status } = req.body;
    let applicant = await Applicant.findByIdAndUpdate(req.params.id, { status }, { new: true });
    if (!applicant) return res.status(404).json({ message: 'Applicant not found' });
    applicant = await emailIfRejected(applicant);

    if (status === 'Hired') {
      const worker = await createWorkerFromApplicant(applicant);
      return res.json({ applicant, worker });
    }

    res.json(applicant);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// DELETE applicant
router.delete('/:id', adminAuth, async (req, res) => {
  try {
    await Applicant.findByIdAndDelete(req.params.id);
    res.json({ message: 'Applicant deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE all applicants
router.delete('/all/delete', adminAuth, async (req, res) => {
  try {
    await Applicant.deleteMany({});
    res.json({ message: 'All applicants deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
