import { useState, useEffect, useCallback } from 'react';
import {
  Search, UserCheck, FileText, Mail, Phone, MapPin,
  CheckCircle2, XCircle, Clock, Download, Users,
  Trash2, ShieldCheck, Edit3, Save, UserPlus,
  FileCheck, AlertTriangle, Briefcase, CalendarDays, MessageCircle, ClipboardList, Copy, Link2,
} from 'lucide-react';
import StatDetailDrawer from "./StatDetailDrawer";
import SidePage from "./SidePage";
import useOpenRecord from "./useOpenRecord";
import AskMissing from "./AskMissing";
import ApplicantInterview from "./ApplicantInterview";
import ApplicantAssessment from "./ApplicantAssessment";
import { Card, ContactButtons, Facts, Rows } from "./sideParts";

const STATUS_OPTIONS = ['Applied', 'Interviewing', 'Background Check', 'Hired', 'Rejected'];

// The applicants API is admin-only: send the admin login with every call.
const authFetch = (url, opts = {}) => fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${localStorage.getItem('adminToken') || ''}` } });

const DOC_URL = (p) => p ? `https://api.cleaniqservices.com/${p.replace(/\\/g, '/')}` : null;

const DocLink = ({ path, label, icon: Icon }) => {
  const url = DOC_URL(path);
  if (!url) return (
    <div className="flex items-center gap-2 py-3 px-4 rounded-xl bg-white/5 border border-white/10 text-white/25 text-xs font-bold">
      <AlertTriangle size={14} /> {label} — Not uploaded
    </div>
  );
  return (
    <a href={url} target="_blank" rel="noreferrer"
      className="flex items-center gap-2 py-3 px-4 rounded-xl bg-emerald-500/15 border border-emerald-500/25 text-emerald-400 text-xs font-bold hover:bg-emerald-500/25 transition-all">
      <Icon size={14} /> View {label}
    </a>
  );
};

const availabilityText = (list) => (list || []).map(d => `${d.day.slice(0, 3)} ${d.from || '?'}-${d.to || '?'}`).join(', ');

// Every question on a card; ones the applicant didn't answer say "Not answered".
const Answers = ({ title, icon, rows }) => (
  <Card title={title} icon={icon}><Rows showEmpty="Not answered" rows={rows} /></Card>
);

// Where each applicant is: documents, test (assessment) and interview. Used for the filters,
// the badges and the "select several" actions.
const docsMissing = (a) => (a.missing?.docs || []).length > 0;
const testState = (a) => (!a.test ? 'none' : a.test.status === 'finished' ? (a.test.passed ? 'passed' : 'failed') : 'sent');
const isClosed = (a) => ['Hired', 'Rejected'].includes(a.status);
// Links already sent: { last, count, via } per kind ("documents", "details", "test").
const SENT_NAME = { documents: 'Upload link', details: 'Details link', test: 'Test link' };
const shortDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const daysSince = (d) => Math.floor((Date.now() - new Date(d)) / 864e5);
const sentLine = (s) => !s ? '' : `${shortDate(s.last)}${s.count > 1 ? ` (${s.count} times)` : ''}${s.via === 'application' ? ', with the application' : s.via === 'copied' ? ', copied to send yourself' : ''}`;
const RECENT_DAYS = 7;
const sentRecently = (a, kind) => { const s = a.linksSent?.[kind]; return !!s && daysSince(s.last) < RECENT_DAYS; };
// "Already sent …" text for a confirm box, or "".
const alreadySent = (a, kind) => { const s = a.linksSent?.[kind]; return s ? `\n\n⚠️ ${SENT_NAME[kind]} already sent: ${sentLine(s)}.` : ''; };
const FILTERS = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'docs', label: 'Documents missing', test: (a) => !isClosed(a) && docsMissing(a) },
  { key: 'notest', label: 'Test not sent', test: (a) => !isClosed(a) && testState(a) === 'none' },
  { key: 'testsent', label: 'Test sent, not done', test: (a) => !isClosed(a) && testState(a) === 'sent' },
  { key: 'passed', label: 'Passed test', test: (a) => testState(a) === 'passed' },
  { key: 'failed', label: 'Failed test', test: (a) => testState(a) === 'failed' },
  { key: 'interview', label: 'Next for interview', test: (a) => !isClosed(a) && testState(a) === 'passed' },
  { key: 'hired', label: 'Hired', test: (a) => a.status === 'Hired' },
  { key: 'rejected', label: 'Rejected', test: (a) => a.status === 'Rejected' },
];
const TEST_BADGE = {
  none: ['No test yet', 'bg-white/5 text-white/40 border-white/10'],
  sent: ['Test sent', 'bg-sky-500/15 text-sky-300 border-sky-500/25'],
  passed: ['Passed test', 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25'],
  failed: ['Failed test', 'bg-rose-500/15 text-rose-400 border-rose-500/25'],
};

const longDate = (d) => d && new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const longTime = (d) => d && new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const Applicants = () => {
  const [applicants, setApplicants] = useState([]);
  // The open applicant is in the link (/admin/applicants?id=…).
  const { record: selectedApplicant, open: openApplicant, close } = useOpenRecord(applicants);
  // Which applicant is being edited, so moving to another one never saves over it.
  const [editingId, setEditingId] = useState(null);
  const isEditing = !!selectedApplicant && editingId === selectedApplicant._id;
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [editData, setEditData] = useState({});
  const [statusMessage, setStatusMessage] = useState({ type: '', text: '' });
  const [hiring, setHiring] = useState(false);
  const [drawer, setDrawer] = useState(null);
  const [view, setView] = useState('all');           // which filter button is on
  const [picked, setPicked] = useState(() => new Set()); // ticked applicants
  const [bulk, setBulk] = useState(null);            // { label, done, total } while sending

  useEffect(() => {
    if (statusMessage.text) {
      const t = setTimeout(() => setStatusMessage({ type: '', text: '' }), 5000);
      return () => clearTimeout(t);
    }
  }, [statusMessage]);

  const fetchApplicants = useCallback(async () => {
    try {
      const res = await authFetch(`${import.meta.env.VITE_API_URL}/recruitment`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'Could not load applicants');
      setApplicants(Array.isArray(data) ? data : []);
    } catch (e) { setStatusMessage({ type: 'error', text: e.message }); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchApplicants(); }, [fetchApplicants]);

  const handleUpdate = async (dataOverride = null) => {
    try {
      const payload = (dataOverride && !dataOverride.nativeEvent) ? dataOverride : editData;
      const res = await authFetch(`${import.meta.env.VITE_API_URL}/recruitment/${selectedApplicant._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        await fetchApplicants();
        setEditingId(null);
        setStatusMessage({ type: 'success', text: 'Applicant profile updated' });
      } else setStatusMessage({ type: 'error', text: 'Failed to update profile' });
    } catch { setStatusMessage({ type: 'error', text: 'Failed to update profile' }); }
  };

  const rejectApplicant = async () => {
    const a = selectedApplicant;
    const note = a.rejectionEmailSentAt ? '\n\n(They were already sent the rejection email, so no new email will go.)' : `\n\nThey'll get a polite email at ${a.email} saying we won't take their application forward.`;
    if (!window.confirm(`Reject ${a.fullName}?${note}`)) return;
    try {
      const res = await authFetch(`${import.meta.env.VITE_API_URL}/recruitment/${a._id}/status`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Rejected' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setStatusMessage({ type: 'error', text: data.message || 'Reject failed' });
      fetchApplicants();
      setStatusMessage(data.rejectionEmailFailed
        ? { type: 'error', text: `${a.fullName} rejected, but the email didn't send. Check the email settings.` }
        : { type: 'success', text: a.rejectionEmailSentAt ? `${a.fullName} rejected` : `${a.fullName} rejected · email sent` });
    } catch { setStatusMessage({ type: 'error', text: 'Network error' }); }
  };

  // Link to fill in unanswered questions and missing documents: emailed, or made to send on WhatsApp.
  const [asking, setAsking] = useState(false);       // the "ask several people" page
  const [detailsLink, setDetailsLink] = useState(null); // { id, link }
  const [makingLink, setMakingLink] = useState(false);
  const requestDetails = async (id, email) => {
    const res = await authFetch(`${import.meta.env.VITE_API_URL}/recruitment/${id}/details-link`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || "Couldn't make the link.");
    return data;
  };
  const askForDetails = async (a, email) => {
    if (email && !window.confirm(`Email ${a.fullName} a link to fill in what's missing?${alreadySent(a, 'details')}`)) return;
    setMakingLink(true);
    try {
      const data = await requestDetails(a._id, email);
      setDetailsLink({ id: a._id, link: data.link });
      if (email) setStatusMessage(data.sent ? { type: 'success', text: `Link emailed to ${a.email}` } : { type: 'error', text: "The email didn't send. You can copy the link below and send it yourself." });
      fetchApplicants();
    } catch (e) { setStatusMessage({ type: 'error', text: e.message }); }
    finally { setMakingLink(false); }
  };
  const copyLink = async (link) => {
    try { await navigator.clipboard.writeText(link); setStatusMessage({ type: 'success', text: 'Link copied' }); }
    catch { setStatusMessage({ type: 'error', text: "Couldn't copy. Select the link and copy it." }); }
  };

  const [sendingLink, setSendingLink] = useState(false);
  const sendDocsLink = async () => {
    if (!window.confirm(`Email ${selectedApplicant.fullName} a new link to upload their documents?${alreadySent(selectedApplicant, 'documents')}`)) return;
    setSendingLink(true);
    try {
      const res = await authFetch(`${import.meta.env.VITE_API_URL}/recruitment/${selectedApplicant._id}/documents-link`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.sent) { setStatusMessage({ type: 'success', text: `Upload link emailed to ${selectedApplicant.email}` }); fetchApplicants(); }
      else setStatusMessage({ type: 'error', text: data.message || "The email didn't send. Check the email settings." });
    } catch { setStatusMessage({ type: 'error', text: 'Network error' }); }
    finally { setSendingLink(false); }
  };

  const handleHire = async () => {
    if (!window.confirm(`Hire ${selectedApplicant.fullName}?\n\nThis will:\n• Create a worker account with login credentials\n• Email ${selectedApplicant.email} their login and an offer to accept (they bring their own cleaning supplies)\n• Mark the application as Hired`)) return;
    setHiring(true);
    try {
      const res = await authFetch(`${import.meta.env.VITE_API_URL}/recruitment/${selectedApplicant._id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'Hired' }),
      });
      const data = await res.json();
      if (res.ok) {
        fetchApplicants();
        setStatusMessage({ type: 'success', text: `✅ ${selectedApplicant.fullName} hired! Worker account created & login email sent.` });
      } else {
        setStatusMessage({ type: 'error', text: data.message || 'Hire failed' });
      }
    } catch { setStatusMessage({ type: 'error', text: 'Network error during hire' }); }
    finally { setHiring(false); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this applicant permanently?')) return;
    try {
      const res = await authFetch(`${import.meta.env.VITE_API_URL}/recruitment/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Delete failed');
      if (selectedApplicant) close();
      fetchApplicants();
      setStatusMessage({ type: 'success', text: 'Applicant deleted' });
    } catch { setStatusMessage({ type: 'error', text: 'Delete failed' }); }
  };

  const downloadCSV = () => {
    if (!filtered.length) return;
    const cols = [
      ['Full Name', a => a.fullName], ['Email', a => a.email], ['Phone', a => a.phone], ['Date of Birth', a => a.dateOfBirth],
      ['Address', a => a.address], ['Postcode', a => a.postcode], ['City', a => a.city], ['Region', a => a.region], ['Status', a => a.status],
      ['Applied', a => a.createdAt && new Date(a.createdAt).toLocaleDateString('en-GB')],
      ['Experience', a => a.experience], ['Working now', a => a.currentlyWorking], ['Current job', a => a.currentJob],
      ['Self-employed', a => a.selfEmployed], ['Long-term', a => a.longTerm], ['Hours/week', a => a.hoursPerWeek], ['Areas', a => a.areas],
      ['Travel', a => (a.travel || []).join(' / ')], ['Irons', a => a.canIron], ['Pets OK', a => a.okWithPets], ['Languages', a => a.languages],
      ['Drives', a => a.drives], ['Driving licence', a => a.drivingLicence],
      ['References', a => a.canProvideReferences], ['Availability', a => a.availabilityText || availabilityText(a.availability)], ['Job history', a => a.jobHistory],
      ['British or Irish', a => a.britishOrIrish], ['Right to work UK', a => a.rightToWorkUK], ['Right to Work Code', a => a.rightToWorkCode], ['NI number', a => a.nationalInsurance], ['UTR', a => a.utr],
      ['Heard about us', a => a.heardAboutUs], ['Message', a => a.additionalNotes],
    ];
    const cell = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const headers = cols.map(c => cell(c[0]));
    const rows = filtered.map(a => cols.map(c => cell(c[1](a))));
    const csv = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const link = document.createElement('a');
    link.href = encodeURI(csv).replace(/#/g, '%23');
    link.download = `cleaniq_applicants_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
  };

  const getStatusStyle = (s) => ({
    Applied: 'bg-blue-500/15 text-blue-400 border-blue-500/25',
    Pending: 'bg-blue-500/15 text-blue-400 border-blue-500/25',
    Interviewing: 'bg-amber-500/15 text-amber-400 border-amber-500/25',
    'Background Check': 'bg-purple-500/15 text-purple-400 border-purple-500/25',
    Hired: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25',
    Rejected: 'bg-rose-500/15 text-rose-400 border-rose-500/25',
  }[s] || 'bg-white/10 text-white/60 border-white/10');

  

  const activeFilter = FILTERS.find((f) => f.key === view) || FILTERS[0];
  const filtered = applicants.filter(a =>
    activeFilter.test(a) && (
    a.fullName?.toLowerCase().includes(search.toLowerCase()) ||
    a.email?.toLowerCase().includes(search.toLowerCase()))
  );
  const pickedList = applicants.filter((a) => picked.has(a._id));
  const allShownPicked = filtered.length > 0 && filtered.every((a) => picked.has(a._id));
  const togglePick = (id) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleAllShown = () => setPicked((p) => {
    const n = new Set(p);
    if (allShownPicked) filtered.forEach((a) => n.delete(a._id)); else filtered.forEach((a) => n.add(a._id));
    return n;
  });

  // One action for everyone ticked. Applicants it doesn't apply to are skipped and counted.
  const runBulk = async ({ label, confirmText, applies, request, kind }) => {
    const fits = pickedList.filter(applies);
    const recent = kind && skipRecent ? fits.filter((a) => sentRecently(a, kind)) : [];
    const list = fits.filter((a) => !recent.includes(a));
    const skipped = pickedList.length - fits.length;
    const olderSent = kind ? list.filter((a) => a.linksSent?.[kind]).length : 0;
    if (!list.length) return setStatusMessage({ type: 'error', text: recent.length ? `All ${recent.length} already got this link in the last ${RECENT_DAYS} days.` : `None of the ${pickedList.length} selected need this.` });
    if (!window.confirm(`${confirmText(list.length)}`
      + (recent.length ? `\n\n${recent.length} already got this link in the last ${RECENT_DAYS} days and will be skipped.` : '')
      + (olderSent ? `\n\n${olderSent} of the ${list.length} got it before (more than ${RECENT_DAYS} days ago) and will get it again.` : '')
      + (skipped ? `\n\n${skipped} selected applicant${skipped === 1 ? '' : 's'} will be skipped (it doesn't apply to them).` : ''))) return;
    let ok = 0; const failed = [];
    setBulk({ label, done: 0, total: list.length });
    for (const a of list) {
      try {
        const res = await request(a);
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.sent !== false) ok++; else failed.push(a.fullName);
      } catch { failed.push(a.fullName); }
      setBulk((b) => b && { ...b, done: b.done + 1 });
    }
    setBulk(null);
    await fetchApplicants();
    setPicked(new Set());
    setStatusMessage(failed.length
      ? { type: 'error', text: `${label}: ${ok} done, ${failed.length} didn't work (${failed.slice(0, 3).join(', ')}${failed.length > 3 ? '…' : ''})` }
      : { type: 'success', text: `${label}: done for ${ok} applicant${ok === 1 ? '' : 's'}${skipped + recent.length ? ` (${skipped + recent.length} skipped)` : ''}` });
  };
  const [skipRecent, setSkipRecent] = useState(true);
  const api = import.meta.env.VITE_API_URL;
  const json = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const BULK = [
    { label: 'Send test link', icon: ClipboardList, kind: 'test',
      // No test yet, or a link they never opened (e.g. it expired). Not those doing it now, passed or failed.
      applies: (a) => !isClosed(a) && (testState(a) === 'none' || a.test?.status === 'sent'),
      confirmText: (n) => `Email the assessment (test) link to ${n} applicant${n === 1 ? '' : 's'}?\n\nAnyone who is doing the test now, passed or failed is skipped.`,
      request: (a) => authFetch(`${api}/assessments/applicant/${a._id}`, json()) },
    { label: 'Send document upload link', icon: FileText, kind: 'documents',
      applies: (a) => !isClosed(a) && docsMissing(a),
      confirmText: (n) => `Email ${n} applicant${n === 1 ? '' : 's'} a link to upload their missing documents?`,
      request: (a) => authFetch(`${api}/recruitment/${a._id}/documents-link`, { method: 'POST' }) },
    { label: 'Ask for missing details', icon: Mail, kind: 'details',
      applies: (a) => !isClosed(a) && ((a.missing?.questions || []).length + (a.missing?.docs || []).length) > 0,
      confirmText: (n) => `Email ${n} applicant${n === 1 ? '' : 's'} a link to fill in their missing answers and documents?`,
      request: (a) => authFetch(`${api}/recruitment/${a._id}/details-link`, json({ email: true })) },
    { label: 'Move to Interviewing', icon: CalendarDays,
      applies: (a) => !isClosed(a) && a.status !== 'Interviewing',
      confirmText: (n) => `Move ${n} applicant${n === 1 ? '' : 's'} to Interviewing? (No email is sent.)`,
      request: (a) => authFetch(`${api}/recruitment/${a._id}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Interviewing' }) }) },
    { label: 'Reject', icon: XCircle, danger: true,
      applies: (a) => !isClosed(a),
      confirmText: (n) => `Reject ${n} applicant${n === 1 ? '' : 's'}?\n\nEach one gets a polite email saying we won't take their application forward (unless they already had it).`,
      request: (a) => authFetch(`${api}/recruitment/${a._id}/status`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'Rejected' }) }) },
  ];

  const toast = statusMessage.text && (
        <div className={`fixed top-10 right-10 z-9999 px-8 py-5 rounded-2xl border shadow-2xl flex items-center gap-4 font-bold text-sm transition-all ${
          statusMessage.type === 'success' ? 'bg-emerald-500 text-white border-emerald-400' : 'bg-rose-500 text-white border-rose-400'
        }`}>
          {statusMessage.type === 'success' ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
          {statusMessage.text}
        </div>
      );

  if (asking && !selectedApplicant) {
    return (
      <>
        {toast}
        <AskMissing applicants={applicants} send={(id) => requestDetails(id, true)} onBack={() => { setAsking(false); fetchApplicants(); }} onOpen={openApplicant} pillClass={getStatusStyle} />
      </>
    );
  }

  if (selectedApplicant) {
    const a = selectedApplicant;
    const list = filtered.some((x) => x._id === a._id) ? filtered : applicants;
    const missing = a.missing || { questions: [], docs: [] };
    const lacking = [...missing.questions, ...missing.docs];
    const linkHere = detailsLink?.id === a._id ? detailsLink.link : '';
    const waDigits = String(a.phone || '').replace(/\D/g, '').replace(/^0/, '44');
    const waNumber = waDigits.length >= 10 ? waDigits : '';
    const british = a.britishOrIrish === 'Yes';
    const docs = [
      [a.cvPath, 'CV', FileText], [a.photoPath, 'Photo', UserCheck], [a.idPath, 'Proof of identity', ShieldCheck],
      [a.proofOfAddressPath, 'Proof of address', MapPin], [a.rightToWorkPath, 'Right to work document', FileCheck],
      [a.dbsCheckPath, 'DBS certificate', ShieldCheck],
    ];
    const pill = (x) => <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border shrink-0 ${getStatusStyle(x.status || 'Applied')}`}>{x.status || 'Applied'}</span>;
    const btn = 'px-4 py-2.5 rounded-lg text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60';
    const plain = `${btn} bg-white/5 border border-white/10 text-white/80 hover:bg-white/10`;
    const field = 'w-full p-3 rounded-lg bg-white/5 border border-white/10 text-white text-sm focus:border-emerald-500/50 focus:outline-none';
    return (
      <>
        {toast}
        <SidePage
          title={a.fullName} backLabel="All applicants" status={pill(a)} meta={<span>Applied {longDate(a.createdAt)}</span>}
          items={list} openId={a._id} onOpen={openApplicant} onClose={close}
          search={search} onSearch={setSearch} searchLabel="Search applicants"
          renderItem={(x) => (
            <>
              <span className="flex items-center gap-2"><span className="flex-1 min-w-0 truncate text-sm font-bold text-white">{x.fullName}</span>{pill(x)}</span>
              <span className="block text-xs text-white/40 truncate mt-0.5">{[x.postcode || x.city, longDate(x.createdAt)].filter(Boolean).join(' · ')}</span>
            </>
          )}
          aside={
            <>
              <Card title="Contact" icon={Phone}>
                <ContactButtons phone={a.phone} email={a.email} icons={{ Phone, MessageCircle, Mail }} />
                <div className="mt-4"><Rows showEmpty="Not answered" rows={[['Email', a.email], ['Phone', a.phone], ['Address', a.address], ['Postcode', a.postcode], ['City', a.city]]} /></div>
              </Card>
              <Card title="Missing details" icon={ClipboardList}>
                {lacking.length === 0 ? <p className="flex items-center gap-2 text-sm text-emerald-400"><CheckCircle2 size={16} /> Nothing is missing.</p> : (
                  <>
                    <p className="text-sm text-white/60">{missing.questions.length} question{missing.questions.length === 1 ? '' : 's'} and {missing.docs.length} document{missing.docs.length === 1 ? '' : 's'}:</p>
                    <p className="mt-1.5 text-sm text-white/90">{lacking.join(', ')}</p>
                    <button onClick={() => askForDetails(a, true)} disabled={makingLink} className={`${btn} w-full mt-3 bg-emerald-500 hover:bg-emerald-600 text-white`}><Mail size={15} /> {makingLink ? 'Please wait…' : 'Email a link to fill these'}</button>
                    {linkHere ? (
                      <div className="mt-2 space-y-2">
                        <input readOnly value={linkHere} aria-label="Link" onFocus={(e) => e.target.select()} className={field} />
                        <div className="grid grid-cols-2 gap-2">
                          <button onClick={() => copyLink(linkHere)} className={plain}><Copy size={15} /> Copy</button>
                          {waNumber && <a href={`https://wa.me/${waNumber}?text=${encodeURIComponent(`Hi ${String(a.fullName || '').split(' ')[0]}, thank you for applying to Cleaniq Services. Please complete your details here: ${linkHere}`)}`} target="_blank" rel="noopener noreferrer" className={plain}><MessageCircle size={15} /> WhatsApp</a>}
                        </div>
                      </div>
                    ) : <button onClick={() => askForDetails(a, false)} disabled={makingLink} className={`${plain} w-full mt-2`}><Link2 size={15} /> Get a link to send myself</button>}
                  </>
                )}
                {a.detailsRequestedAt && <p className="mt-3 text-xs text-white/40">Last asked {longTime(a.detailsRequestedAt)}</p>}
                {a.detailsSubmittedAt && <p className="mt-1 text-xs text-emerald-400">They filled it in {longTime(a.detailsSubmittedAt)}</p>}
              </Card>
              <Card title="Documents" icon={FileText}>
                <div className="space-y-2">{docs.map(([path, label, icon]) => <DocLink key={label} path={path} label={label} icon={icon} />)}</div>
                {a.documentsSubmittedAt && <p className="mt-3 text-sm text-emerald-400">Sent through their link on {longDate(a.documentsSubmittedAt)}</p>}
                {a.linksSent?.documents && <p className="mt-3 text-xs text-white/50">✉ Upload link last sent {sentLine(a.linksSent.documents)}</p>}
                <button onClick={sendDocsLink} disabled={sendingLink} className={`${plain} w-full mt-3`}><Mail size={15} /> {sendingLink ? 'Sending…' : a.linksSent?.documents ? 'Send the upload link again' : 'Email them the upload link'}</button>
              </Card>
            </>
          }
          footer={isEditing ? (
            <>
              <button onClick={() => setEditingId(null)} className={plain}>Cancel</button>
              <button onClick={() => handleUpdate()} className={`${btn} bg-emerald-500 hover:bg-emerald-600 text-white`}><Save size={16} /> Save changes</button>
            </>
          ) : (
            <>
              {a.status === 'Hired'
                ? <span className={`${btn} bg-emerald-500/15 border border-emerald-500/25 text-emerald-400`}><CheckCircle2 size={16} /> Worker account created</span>
                : <button onClick={handleHire} disabled={hiring} className={`${btn} bg-emerald-500 hover:bg-emerald-600 text-white`}><UserPlus size={16} /> {hiring ? 'Creating account…' : 'Hire and create worker account'}</button>}
              <button onClick={() => { setEditData(Object.fromEntries(['fullName', 'email', 'phone', 'city', 'status', 'experience'].map((k) => [k, a[k] || '']))); setEditingId(a._id); }} className={plain}><Edit3 size={15} /> Edit</button>
              <button onClick={rejectApplicant} className={`${btn} bg-rose-500/15 border border-rose-500/25 text-rose-400 hover:bg-rose-500/25`}>Reject</button>
              <button onClick={() => handleDelete(a._id)} className={`${plain} sm:ml-auto`}><Trash2 size={15} /> Delete</button>
            </>
          )}
        >
          {isEditing ? (
            <Card title="Edit application" icon={Edit3}>
              <div className="grid sm:grid-cols-2 gap-4">
                {[['Full name', 'fullName', 'text'], ['Email', 'email', 'email'], ['Phone', 'phone', 'text'], ['City', 'city', 'text']].map(([label, key, type]) => (
                  <label key={key} className="block space-y-1"><span className="text-sm text-white/60">{label}</span>
                    <input type={type} value={editData[key] || ''} onChange={(e) => setEditData({ ...editData, [key]: e.target.value })} className={field} />
                  </label>
                ))}
                <label className="block space-y-1 sm:col-span-2"><span className="text-sm text-white/60">Status</span>
                  <select value={editData.status || 'Applied'} onChange={(e) => setEditData({ ...editData, status: e.target.value })} className={field}>{STATUS_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}</select>
                </label>
                <label className="block space-y-1 sm:col-span-2"><span className="text-sm text-white/60">Experience / notes</span>
                  <textarea value={editData.experience || ''} onChange={(e) => setEditData({ ...editData, experience: e.target.value })} className={`${field} h-28`} />
                </label>
              </div>
            </Card>
          ) : (
            <>
              <Facts facts={[
                { icon: Clock, label: 'Hours a week', value: a.hoursPerWeek || 'Not answered' },
                { icon: MapPin, label: 'Areas', value: a.areas || a.postcode || 'Not answered' },
                { icon: ShieldCheck, label: 'Right to work', value: british ? 'British/Irish' : a.rightToWorkUK || 'Not answered', good: british || a.rightToWorkUK === 'Yes', warn: !british && a.rightToWorkUK !== 'Yes' },
                { icon: FileText, label: 'Documents', value: `${docs.filter(([x]) => x).length} of ${docs.length} uploaded`, good: docs.every(([x]) => x) },
              ]} />
              <ApplicantAssessment key={`t${a._id}`} applicant={a} onMessage={setStatusMessage} />
              <ApplicantInterview key={a._id} applicant={a} onMessage={setStatusMessage} />
              {a.rightToWorkCode && (
                <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-xs font-bold text-amber-400">Right to work share code</p><p className="text-lg font-bold tracking-widest text-amber-300">{a.rightToWorkCode}</p></div>
                  <a href="https://www.gov.uk/view-right-to-work" target="_blank" rel="noreferrer" className="text-sm font-bold text-amber-400 underline">Check it on gov.uk</a>
                </div>
              )}
              <div className="grid @2xl:grid-cols-2 gap-5 items-start">
                <div className="space-y-5 min-w-0">
                  <Answers title="Work" icon={Briefcase} rows={[
                    ['Experience', a.experience], ['Working at the moment', a.currentlyWorking], ['Current job', a.currentJob],
                    ['Registered self-employed', a.selfEmployed], ['Looking for long-term work', a.longTerm], ['Hours wanted per week', a.hoursPerWeek], ['Areas', a.areas],
                    ['Drives', a.drives || (a.hasTransport === true ? 'Yes' : '')], ['Driving licence', a.drivingLicence], ['Travel', (a.travel || []).join(', ')],
                    ['Can iron', a.canIron], ['Happy with pets', a.okWithPets], ['Languages', a.languages], ['Can provide references', a.canProvideReferences],
                  ]} />
                  <Answers title="Job history (past 5 years)" icon={FileText} rows={[['Jobs', a.jobHistory]]} />
                </div>
                <div className="space-y-5 min-w-0">
                  <Answers title="Availability" icon={CalendarDays} rows={a.availabilityText || !a.availability?.length ? [['Available', a.availabilityText]] : a.availability.map((d) => [d.day, `${d.from || '?'} – ${d.to || '?'}`])} />
                  <Answers title="Personal details" icon={UserCheck} rows={[['Date of birth', longDate(a.dateOfBirth)], ['Region', a.region]]} />
                  <Answers title="Right to work and tax" icon={ShieldCheck} rows={[
                    ['British or Irish citizen', a.britishOrIrish], ['Right to work in the UK', a.rightToWorkUK || (british ? 'Yes (British/Irish citizen)' : '')],
                    ['Share code', a.rightToWorkCode || (british ? 'Not needed' : '')], ['National Insurance number', a.nationalInsurance], ['Tax UTR', a.utr],
                  ]} />
                  <Answers title="Other" icon={MessageCircle} rows={[
                    ['Message from applicant', a.additionalNotes], ['Heard about us', a.heardAboutUs], ['Applied through', a.source],
                    ...(a.status === 'Rejected' || a.rejectionEmailSentAt ? [['Rejection email sent', longTime(a.rejectionEmailSentAt)]] : []),
                    ...(a.status === 'Hired' || a.offerSentAt ? [['Job offer', a.offerAcceptedAt ? `Accepted ${longTime(a.offerAcceptedAt)}` : a.offerSentAt ? `Not accepted yet (sent ${longTime(a.offerSentAt)})` : 'No offer email sent']] : []),
                    ['Accepted privacy policy', longTime(a.consentAt)],
                  ]} />
                </div>
              </div>
            </>
          )}
        </SidePage>
      </>
    );
  }

  return (
    <div className="space-y-6 pb-20 relative">
      {toast}

      {/* Header */}
      <div className="bg-[#0B2D22] p-6 md:p-8 rounded-2xl border border-white/7 flex flex-col md:flex-row justify-between items-center gap-6">
        <div>
          <h1 className="text-3xl font-bold text-white tracking-tighter">Recruitment</h1>
          <p className="text-white/40 font-bold text-sm mt-1">Review applications & hire workers</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button onClick={downloadCSV} className="bg-white/5 border border-white/10 text-white/80 hover:bg-white/10 rounded-xl font-bold text-sm px-6 py-3 flex items-center gap-2 transition-all">
            <Download size={18}/> Export CSV
          </button>
          <button onClick={() => setAsking(true)} className="bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold text-sm px-6 py-3 flex items-center gap-2 transition-all">
            <ClipboardList size={18}/> Ask for missing details
          </button>
          <button onClick={async () => {
            if (window.confirm('⚠️ Delete ALL applicants? This cannot be undone.')) {
              await authFetch(`${import.meta.env.VITE_API_URL}/recruitment/all/delete`, { method: 'DELETE' });
              fetchApplicants();
            }
          }} className="px-6 py-3 bg-rose-500/15 border border-rose-500/25 text-rose-400 hover:bg-rose-500/25 rounded-xl font-bold text-xs transition-all">
            Clear All
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Total', value: applicants.length, color: 'text-blue-400', icon: <Users size={20}/> },
          { label: 'Hired', value: applicants.filter(a => a.status === 'Hired').length, color: 'text-emerald-400', icon: <CheckCircle2 size={20}/> },
          { label: 'Pending Review', value: applicants.filter(a => ['Applied','Pending','Interviewing','Background Check'].includes(a.status)).length, color: 'text-amber-400', icon: <Clock size={20}/> },
          { label: 'Rejected', value: applicants.filter(a => a.status === 'Rejected').length, color: 'text-rose-400', icon: <XCircle size={20}/> },
        ].map((s, i) => {
          const drawerItems =
            s.label === 'Total' ? applicants
            : s.label === 'Hired' ? applicants.filter(a => a.status === 'Hired')
            : s.label === 'Pending Review' ? applicants.filter(a => ['Applied','Pending','Interviewing','Background Check'].includes(a.status))
            : applicants.filter(a => a.status === 'Rejected');
          const drawerColor =
            s.label === 'Hired' ? 'emerald'
            : s.label === 'Rejected' ? 'rose'
            : s.label === 'Pending Review' ? 'amber'
            : 'blue';
          return (
            <div
              key={i}
              className="bg-[#0B2D22] p-6 rounded-2xl border border-white/7 flex items-center justify-between cursor-pointer"
              onClick={() => setDrawer({
                title: s.label === 'Total' ? 'All Applicants' : `${s.label} Applicants`,
                subtitle: `${s.value} applicant${s.value !== 1 ? 's' : ''}`,
                items: drawerItems,
                renderItem: (a) => (
                  <div className="flex items-center gap-3 px-5 py-3 hover:bg-white/[0.04] transition-colors">
                    <div className="w-8 h-8 rounded-full bg-white/[0.07] flex items-center justify-center shrink-0">
                      <span className="text-[10px] font-semibold text-white/50">
                        {(a.fullName||"?")[0].toUpperCase()}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white/85 truncate">{a.fullName}</p>
                      <p className="text-xs text-white/40 truncate">{a.email} · {a.appliedFor || "Cleaner"}</p>
                    </div>
                    <span className="text-[10px] font-semibold text-amber-400 shrink-0">{a.status}</span>
                  </div>
                ),
                accentColor: drawerColor,
              })}
            >
              <div>
                <p className="text-[10px] font-bold text-white/40">{s.label}</p>
                <h3 className={`text-2xl font-bold mt-1 ${s.color}`}>{s.value}</h3>
              </div>
              <div className="p-3 bg-white/[0.03] rounded-2xl">{s.icon}</div>
            </div>
          );
        })}
      </div>

      {/* Table */}
      <div className="bg-[#0B2D22] border border-white/7 rounded-2xl overflow-hidden">
        <div className="p-6 border-b border-white/7 space-y-4 bg-white/[0.03]">
          <div className="flex items-center gap-3 px-4 py-3 bg-white/5 rounded-xl border border-white/10 w-full md:w-96 group focus-within:border-emerald-500/50 transition-all">
            <Search size={18} className="text-white/40 group-focus-within:text-emerald-400 transition-colors"/>
            <input type="text" placeholder="Search applicants..." value={search} onChange={e => setSearch(e.target.value)}
              className="bg-transparent outline-none text-sm font-bold w-full text-white/80 placeholder:text-white/20"/>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter applicants">
            {FILTERS.map((f) => {
              const n = applicants.filter(f.test).length;
              const on = view === f.key;
              return (
                <button key={f.key} onClick={() => setView(f.key)} aria-pressed={on}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${on ? 'bg-emerald-500 text-white border-emerald-400' : 'bg-white/5 text-white/60 border-white/10 hover:bg-white/10'}`}>
                  {f.label} <span className={on ? 'text-white/80' : 'text-white/35'}>{n}</span>
                </button>
              );
            })}
          </div>
          {picked.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
              <span className="text-sm font-bold text-white mr-1">{picked.size} selected</span>
              {bulk ? (
                <span className="text-sm text-emerald-300 font-bold">{bulk.label}… {bulk.done} of {bulk.total}</span>
              ) : (
                <>
                  {BULK.map(({ label, icon: Icon, danger, ...rest }) => (
                    <button key={label} onClick={() => runBulk({ label, ...rest })}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border transition-all ${danger ? 'bg-rose-500/15 text-rose-300 border-rose-500/25 hover:bg-rose-500/25' : 'bg-white/5 text-white/80 border-white/10 hover:bg-white/10'}`}>
                      <Icon size={14} /> {label}
                    </button>
                  ))}
                  <label className="flex items-center gap-1.5 text-xs font-bold text-white/70 cursor-pointer ml-2">
                    <input type="checkbox" className="w-3.5 h-3.5 accent-emerald-600" checked={skipRecent} onChange={(e) => setSkipRecent(e.target.checked)} />
                    Skip anyone who got the same link in the last {RECENT_DAYS} days
                  </label>
                  <button onClick={() => setPicked(new Set())} className="ml-auto text-xs font-bold text-white/50 hover:text-white">Clear selection</button>
                </>
              )}
            </div>
          )}
        </div>

        {loading ? (
          <div className="p-12 text-center text-white/40 font-bold text-sm">Loading applicants…</div>
        ) : !filtered.length ? (
          <div className="p-12 text-center text-white/40 font-bold text-sm">No applicants found</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-white/40 text-xs font-semibold uppercase tracking-wide bg-white/[0.03]">
                  <th className="pl-6 py-5 w-10">
                    <input type="checkbox" checked={allShownPicked} onChange={toggleAllShown} aria-label="Select everyone shown" className="w-4 h-4 accent-emerald-500 cursor-pointer" />
                  </th>
                  <th className="px-8 py-5">Applicant</th>
                  <th className="px-4 py-5">Details</th>
                  <th className="px-4 py-5">Documents</th>
                  <th className="px-4 py-5">Status</th>
                  <th className="px-8 py-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filtered.map(a => (
                  <tr key={a._id} className={`group hover:bg-white/[0.04] transition-colors cursor-pointer border-b border-white/[0.04] ${picked.has(a._id) ? 'bg-emerald-500/[0.06]' : ''}`} onClick={() => openApplicant(a)}>
                    <td className="pl-6 py-6" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={picked.has(a._id)} onChange={() => togglePick(a._id)} aria-label={`Select ${a.fullName}`} className="w-4 h-4 accent-emerald-500 cursor-pointer" />
                    </td>
                    <td className="px-8 py-6">
                      <div className="flex items-center gap-4">
                        <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center font-bold text-sm">
                          {a.fullName?.charAt(0)}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-white">{a.fullName}</p>
                            {a.source === 'Website' && (
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wide bg-blue-500/15 text-blue-400 border border-blue-500/25">
                                Website
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-white/40 font-bold">{a.email}</p>
                          <p className="text-[10px] text-emerald-400 font-bold">{a.phone}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-6 text-xs text-white/60 font-semibold space-y-0.5 min-w-[180px]">
                      {(a.postcode || a.areas) && <p><span className="text-white/35">Area:</span> {[a.postcode, a.areas].filter(Boolean).join(' · ')}</p>}
                      {a.hoursPerWeek && <p><span className="text-white/35">Hours/week:</span> {a.hoursPerWeek}</p>}
                      {a.availabilityText ? <p className="max-w-[220px] truncate"><span className="text-white/35">Available:</span> {a.availabilityText}</p>
                        : a.availability?.length > 0 && <p><span className="text-white/35">Days:</span> {a.availability.map(d => d.day.slice(0, 3)).join(', ')}</p>}
                      {a.drives && <p><span className="text-white/35">Drives:</span> {a.drives}{a.drivingLicence ? ` · Licence: ${a.drivingLicence}` : ''}</p>}
                      {a.travel?.length > 0 && <p><span className="text-white/35">Travel:</span> {a.travel.join(', ')}</p>}
                      {(a.rightToWorkUK || a.britishOrIrish === 'Yes') && <p><span className="text-white/35">Right to work:</span> {a.britishOrIrish === 'Yes' ? 'British/Irish' : a.rightToWorkUK}</p>}
                      <p className="text-white/30">Applied {new Date(a.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                    </td>
                    <td className="px-4 py-6">
                      <div className="flex gap-1 flex-wrap">
                        {[
                          { path: a.cvPath, label: 'CV' },
                          { path: a.photoPath, label: 'Photo' },
                          { path: a.idPath, label: 'ID' },
                          { path: a.proofOfAddressPath, label: 'Address' },
                          { path: a.rightToWorkPath, label: 'RTW' },
                        ].map(d => (
                          <span key={d.label} className={`px-2 py-0.5 rounded text-[10px] font-bold border ${d.path ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/25' : 'bg-white/5 text-white/25 border-white/10'}`}>
                            {d.label}
                          </span>
                        ))}
                      </div>
                      {docsMissing(a) ? <p className="mt-1.5 text-[10px] font-bold text-amber-300">{a.missing.docs.length} missing</p> : <p className="mt-1.5 text-[10px] font-bold text-emerald-400">All uploaded</p>}
                      {['documents', 'details'].map((k) => a.linksSent?.[k] && (
                        <p key={k} className={`mt-1 text-[10px] font-semibold ${sentRecently(a, k) ? 'text-sky-300' : 'text-white/40'}`}>✉ {SENT_NAME[k]} sent {sentLine(a.linksSent[k])}</p>
                      ))}
                    </td>
                    <td className="px-4 py-6">
                      <div className="flex flex-col items-start gap-1.5">
                        <span className={`px-3 py-1.5 rounded-xl text-[10px] font-bold border shadow-sm ${getStatusStyle(a.status || 'Applied')}`}>
                          {a.status || 'Applied'}
                        </span>
                        {(() => { const [t, cls] = TEST_BADGE[testState(a)]; return (
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${cls}`}>{t}{a.test?.percent != null && a.test.status === 'finished' ? ` · ${a.test.percent}%` : ''}</span>
                        ); })()}
                        {!isClosed(a) && testState(a) === 'passed' && <span className="text-[10px] font-bold text-amber-300">Next: interview</span>}
                        {a.linksSent?.test && <span className={`text-[10px] font-semibold ${sentRecently(a, 'test') ? 'text-sky-300' : 'text-white/40'}`}>✉ Test link sent {sentLine(a.linksSent.test)}</span>}
                      </div>
                    </td>
                    <td className="px-8 py-6 text-right">
                      <div className="flex justify-end gap-2">
                        <button onClick={(e) => { e.stopPropagation(); handleDelete(a._id); }}
                          className="p-3 rounded-xl bg-white/5 text-white/40 hover:bg-rose-500/15 hover:text-rose-400 transition-all">
                          <Trash2 size={18}/>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <StatDetailDrawer
        isOpen={!!drawer}
        onClose={() => setDrawer(null)}
        title={drawer?.title || ""}
        subtitle={drawer?.subtitle || ""}
        items={drawer?.items || []}
        renderItem={drawer?.renderItem}
        onViewAll={drawer?.onViewAll}
        accentColor={drawer?.accentColor || "emerald"}
      />
    </div>
  );
};

export default Applicants;
