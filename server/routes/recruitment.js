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
// Every UK applicant is asked for a right to work document. British/Irish citizens can send their
// passport (or birth certificate); the upload page and email say so.
const needsRightToWorkDoc = (a) => a.region !== 'NG';
const DOC_FIELDS = { photo: 'photoPath', idDocument: 'idPath', proofOfAddress: 'proofOfAddressPath', rightToWork: 'rightToWorkPath', dbsCheck: 'dbsCheckPath' };


const genTempPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
};

// GET all applicants (admin only: names, addresses and ID documents)
// Note that a link went out (kept to the last 30).
const logLink = (id, kind, via) =>
  Applicant.updateOne({ _id: id }, { $push: { linksSent: { $each: [{ kind, via, at: new Date() }], $slice: -30 } } }).catch(() => {});
// { documents: { last, count, via }, details: {...} } for the admin list.
const linkSummary = (a) => {
  const out = {};
  for (const l of a.linksSent || []) {
    const s = out[l.kind] || (out[l.kind] = { last: null, count: 0, via: '' });
    s.count++;
    if (!s.last || l.at > s.last) { s.last = l.at; s.via = l.via; }
  }
  // Applicants from before this log: work out the last link from what's stored.
  if (!out.documents && a.docsTokenExpires) out.documents = { last: new Date(a.docsTokenExpires.getTime() - DOCS_DAYS * 864e5), count: 1, via: '', older: true };
  if (!out.details && a.detailsRequestedAt) out.details = { last: a.detailsRequestedAt, count: 1, via: '', older: true };
  return out;
};

router.get('/', adminAuth, async (req, res) => {
  try {
    const applicants = await Applicant.find().select('+docsTokenExpires').sort({ createdAt: -1 });
    // Each applicant's latest assessment (test), for the list's filters and badges.
    const tests = await require('../models/Assessment').find({ applicant: { $in: applicants.map((a) => a._id) } })
      .select('applicant status passed percent finishedAt createdAt').sort({ createdAt: -1 }).lean();
    const latest = new Map();
    const testLinks = new Map(); // every test link sent, cancelled ones included
    for (const t of tests) {
      const k = String(t.applicant);
      if (t.status !== 'cancelled' && !latest.has(k)) latest.set(k, t);
      const s = testLinks.get(k) || { last: t.createdAt, count: 0, via: 'email' };
      s.count++;
      testLinks.set(k, s);
    }
    res.json(applicants.map((a) => {
      const t = latest.get(String(a._id));
      const { docsTokenExpires, ...plain } = a.toObject(); // eslint-disable-line no-unused-vars
      return {
        ...plain,
        missing: missingFor(a),
        linksSent: { ...linkSummary(a), ...(testLinks.has(String(a._id)) ? { test: testLinks.get(String(a._id)) } : {}) },
        test: t ? { status: t.status, passed: t.status === 'finished' ? !!t.passed : null, percent: t.percent ?? null, finishedAt: t.finishedAt || null, sentAt: t.createdAt } : null,
      };
    }));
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
    await logLink(saved._id, 'documents', 'application');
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
      british: a.britishOrIrish === 'Yes',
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
    if (ok) await logLink(a._id, 'documents', 'email');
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
    if (req.body?.email === false) { await logLink(a._id, 'details', 'copied'); return res.json({ sent: false, link }); }
    const ok = await sendEmail({
      to: a.email,
      subject: 'Please complete your details – Cleaniq Services',
      html: emails.applicantDetailsLink({ name: a.fullName, link, days: DOCS_DAYS, items }),
    });
    if (ok) await logLink(a._id, 'details', 'email');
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

  // Welcome email: accept the offer (a private link), bring your own cleaning supplies, app login.
  const offerToken = crypto.randomBytes(24).toString('base64url');
  await Applicant.updateOne({ _id: applicant._id }, { $set: { offerTokenHash: hashToken(offerToken), offerSentAt: new Date() } });
  const api = (process.env.PUBLIC_API_URL || 'https://api.cleaniqservices.com').replace(/\/+$/, '');
  await sendEmail({
    to: applicant.email,
    subject: "Welcome to Cleaniq Services – please accept your offer",
    html: emails.applicantHired({ name: applicant.fullName, email: applicant.email, tempPassword, acceptLink: `${api}/api/recruitment/offer/${offerToken}` }),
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

// The hired applicant's "Accept my offer" link (from the welcome email): a small page with the
// points they're agreeing to, and a button that records the acceptance.
const OFFER_POINTS = [
  'I will bring my own cleaning supplies (cleaning products) to every job.',
  'Customers provide their own equipment, such as a vacuum cleaner and mop.',
  'If I can\'t make a job I\'ve accepted, I\'ll give it back in the app as early as possible. Giving a job back less than 1 hour before it starts counts as a 1-star rating.',
];
const offerPage = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} | Cleaniq Services</title>
<style>body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;background:#F5F7FC;color:#0f172a}main{max-width:560px;margin:40px auto;padding:0 16px}.card{background:#fff;border:1px solid #E3E7F2;border-radius:20px;padding:28px}h1{color:#000066;font-size:26px;margin:0 0 12px}li{margin:10px 0;line-height:1.5}button{width:100%;padding:16px;border:0;border-radius:14px;background:#000066;color:#fff;font-size:17px;font-weight:700;cursor:pointer;margin-top:18px}p{line-height:1.55;color:#334155}.brand{font-weight:800;color:#000066;letter-spacing:1px;font-size:13px;margin-bottom:14px}</style></head>
<body><main><div class="brand">CLEANIQ SERVICES</div><div class="card">${body}</div></main></body></html>`;
async function applicantByOffer(token) {
  if (!token || String(token).length < 20) return null;
  return Applicant.findOne({ offerTokenHash: hashToken(token) });
}
router.get('/offer/:token', async (req, res) => {
  const a = await applicantByOffer(req.params.token).catch(() => null);
  if (!a) return res.status(404).type('html').send(offerPage('Link not valid', '<h1>This link isn\'t valid</h1><p>Please contact us at info@cleaniqservices.com.</p>'));
  const first = String(a.fullName || '').split(' ')[0].replace(/[<>&"]/g, '');
  if (a.offerAcceptedAt) return res.type('html').send(offerPage('Offer accepted', `<h1>Thanks, ${first}!</h1><p>You've already accepted your offer. Log in to the Cleaniq Services Pro app to choose your jobs.</p>`));
  res.type('html').send(offerPage('Accept your offer', `<h1>Welcome, ${first}!</h1><p>Please read these points and press the button to accept your offer:</p><ul>${OFFER_POINTS.map((x) => `<li>${x}</li>`).join('')}</ul><form method="post"><button type="submit">I accept my offer</button></form>`));
});
router.post('/offer/:token', async (req, res) => {
  const a = await applicantByOffer(req.params.token).catch(() => null);
  if (!a) return res.status(404).type('html').send(offerPage('Link not valid', '<h1>This link isn\'t valid</h1><p>Please contact us at info@cleaniqservices.com.</p>'));
  if (!a.offerAcceptedAt) {
    await Applicant.updateOne({ _id: a._id }, { $set: { offerAcceptedAt: new Date() } });
    await Worker.updateOne({ email: a.email }, { $set: { offerAcceptedAt: new Date() } }).catch(() => {});
  }
  const first = String(a.fullName || '').split(' ')[0].replace(/[<>&"]/g, '');
  res.type('html').send(offerPage('Offer accepted', `<h1>Thank you, ${first}!</h1><p>Your offer is accepted. Download the Cleaniq Services Pro app, log in with the details in your email, and remember to bring your own cleaning supplies to every job.</p><p><a href="https://www.cleaniqservices.com/cleaner-app">Get the app</a></p>`));
});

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
