const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const Applicant = require('../models/Applicant');
const Worker = require('../models/Worker');
const { sendEmail, templates } = require('../utils/emailService');
const adminAuth = require('../middleware/adminAuth');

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
  'heardAboutUs', 'jobHistory', 'drives', 'drivingLicence', 'availabilityText', 'rightToWorkUK', 'rightToWorkCode', 'nationalInsurance', 'utr', 'additionalNotes'];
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
  return Applicant.findOne({ docsTokenHash: hashToken(token), docsTokenExpires: { $gt: new Date() } }).select('+docsTokenExpires');
}
const DOC_FIELDS = { photo: 'photoPath', idDocument: 'idPath', proofOfAddress: 'proofOfAddressPath', rightToWork: 'rightToWorkPath' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const genTempPassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
};

// GET all applicants (admin only: names, addresses and ID documents)
router.get('/', adminAuth, async (req, res) => {
  try {
    const applicants = await Applicant.find().sort({ createdAt: -1 });
    res.json(applicants);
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
    const ukDocs = saved.region !== 'NG';
    await sendEmail({
      to: saved.email,
      subject: 'Application Received – Cleaniq Services',
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
        <h2 style="color:#064E3B">Application Received</h2>
        <p>Hi ${esc(saved.fullName)},</p>
        <p>Thank you for applying to join Cleaniq Services. We have received your application and CV.</p>
        <h3 style="color:#064E3B;margin-top:24px">Step 2: send us your documents</h3>
        <p>To speed up your application, please upload these if you have them:</p>
        <ul>
          <li>A photo of yourself</li>
          <li>Proof of identity (passport, driving licence or ID card)</li>
          <li>Proof of address (utility bill or bank statement)</li>
          ${ukDocs ? '<li>Right to work document (if you have one)</li>' : ''}
        </ul>
        <p><a href="${docsLink}" style="display:inline-block;padding:12px 22px;background:#064E3B;color:#fff;border-radius:6px;text-decoration:none;font-weight:bold">Upload my documents</a></p>
        <p style="color:#6B7280;font-size:13px">This link is just for you and works for ${DOCS_DAYS} days. You can use it more than once.</p>
        <p>Our team will review your application within <strong>24–72 hours</strong>. You will receive an email once it has been reviewed.</p>
        <p>Please do not reply to this email. If you have questions, contact us at info@cleaniqservices.com.</p>
        <p style="color:#6B7280;font-size:12px">Cleaniq Services · Manchester, UK</p>
      </div>`
    });

    const row = (label, v) => (v ? `<p><strong>${label}:</strong> ${esc(v)}</p>` : '');
    await sendEmail({
      to: process.env.EMAIL_USER,
      subject: `🚨 New Worker Application: ${saved.fullName}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
        <h2>New Job Application</h2>
        ${row('Source', saved.source || 'Unknown')}
        ${row('Name', saved.fullName)}
        ${row('Email', saved.email)}
        ${row('Phone', saved.phone || '—')}
        ${row('Postcode', saved.postcode)}
        ${row('Areas', saved.areas)}
        ${row('Hours per week', saved.hoursPerWeek)}
        ${row('Drives', saved.drives)}
        ${row('Driving licence', saved.drivingLicence)}
        ${row('Travel', (saved.travel || []).join(', '))}
        ${row('Availability', saved.availabilityText)}
        ${row('Right to work in the UK', saved.rightToWorkUK)}
        ${row('Experience', saved.experience)}
        <p>CV ${saved.cvPath ? '✅' : '❌'} · Other documents come later through the link in their email.</p>
        <a href="https://www.cleaniqservices.com/admin/applicants" style="display:inline-block;padding:10px 20px;background:#064E3B;color:#fff;border-radius:6px;text-decoration:none;margin-top:12px">Review Application</a>
      </div>`
    });

    const out = saved.toObject();
    delete out.docsTokenHash; delete out.docsTokenExpires;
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
      sent: Object.fromEntries(Object.entries(DOC_FIELDS).map(([k, f]) => [k, !!a[f]])),
      expires: a.docsTokenExpires,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

const uploadStepTwo = upload.fields(Object.keys(DOC_FIELDS).map((name) => ({ name, maxCount: 1 })));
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
    for (const [k, f] of Object.entries(DOC_FIELDS)) if (req.files?.[k]?.[0]) set[f] = req.files[k][0].path;
    if (!Object.keys(set).length) return res.status(400).json({ message: 'Please choose at least one document to upload.' });
    set.documentsSubmittedAt = new Date();
    await Applicant.updateOne({ _id: a._id }, { $set: set });
    const names = { photoPath: 'Photo', idPath: 'Proof of identity', proofOfAddressPath: 'Proof of address', rightToWorkPath: 'Right to work' };
    await sendEmail({
      to: process.env.EMAIL_USER,
      subject: `📎 Documents uploaded: ${a.fullName}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
        <h2>Applicant documents uploaded</h2>
        <p><strong>${esc(a.fullName)}</strong> (${esc(a.email)}) sent: ${Object.keys(set).filter((k) => names[k]).map((k) => names[k]).join(', ')}.</p>
        <a href="https://www.cleaniqservices.com/admin/applicants" style="display:inline-block;padding:10px 20px;background:#064E3B;color:#fff;border-radius:6px;text-decoration:none;margin-top:12px">Review Application</a>
      </div>`,
    });
    res.json({ ok: true, sent: Object.fromEntries(Object.entries(DOC_FIELDS).map(([k, f]) => [k, !!(set[f] || a[f])])) });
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
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
        <h2 style="color:#064E3B">Send us your documents</h2>
        <p>Hi ${esc(String(a.fullName || '').split(' ')[0])},</p>
        <p>Thanks for applying to Cleaniq Services. Please upload your photo, proof of identity and proof of address${a.region !== 'NG' ? ', and right to work document if you have one' : ''}.</p>
        <p><a href="${link}" style="display:inline-block;padding:12px 22px;background:#064E3B;color:#fff;border-radius:6px;text-decoration:none;font-weight:bold">Upload my documents</a></p>
        <p style="color:#6B7280;font-size:13px">This link is just for you and works for ${DOCS_DAYS} days.</p>
      </div>`,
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
router.put('/:id', adminAuth, async (req, res) => {
  try {
    const updated = await Applicant.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!updated) return res.status(404).json({ message: 'Applicant not found' });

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
    const applicant = await Applicant.findByIdAndUpdate(req.params.id, { status }, { new: true });
    if (!applicant) return res.status(404).json({ message: 'Applicant not found' });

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
