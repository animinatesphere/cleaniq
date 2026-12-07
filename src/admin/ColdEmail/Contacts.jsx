import { useState, useEffect, useRef, useCallback } from "react";
import {
  Upload,
  Trash2,
  Search,
  Users,
  CheckSquare,
  Square,
  X,
  UserPlus,
  Pencil,
  ShieldCheck,
  Phone,
  UserSearch,
  Briefcase,
} from "lucide-react";
import { STAGES, VERIFY, api } from "./coldApi";
import { Pill } from "./parts";
import ContactActivity from "./ContactActivity";
import FindLeads from "./FindLeads";

const API = import.meta.env.VITE_API_URL;
const auth = () => ({
  Authorization: `Bearer ${localStorage.getItem("adminToken") || ""}`,
});

function getDomainFromEmail(email) {
  const value = (email || "").trim().toLowerCase();
  const atIndex = value.lastIndexOf("@");
  if (atIndex <= 0 || atIndex === value.length - 1) return "";
  return value.slice(atIndex + 1);
}

export default function Contacts() {
  const [contacts, setContacts] = useState([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState({});
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [view, setView] = useState("all");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(new Set());
  const [uploading, setUploading] = useState(false);
  const [importRes, setImportRes] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteRes, setPasteRes] = useState(null);
  const [pasteSaving, setPasteSaving] = useState(false);
  const [addForm, setAddForm] = useState({
    email: "",
    firstName: "",
    lastName: "",
    company: "",
    domain: "",
    jobTitle: "",
    phone: "",
  });
  const [addErr, setAddErr] = useState("");
  const [addSaving, setAddSaving] = useState(false);
  const [activityId, setActivityId] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [verifyNote, setVerifyNote] = useState("");
  // Filters: email check and type of business (counts come from the server).
  const [verifyFilter, setVerifyFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [facets, setFacets] = useState({ verify: {}, types: [], noType: 0 });
  const [phoneNote, setPhoneNote] = useState("");
  const fileRef = useRef();
  const LIMIT = 50;

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ page, limit: LIMIT, search, view, verify: verifyFilter, type: typeFilter });
    const r = await fetch(`${API}/cold-email/contacts?${params}`, {
      headers: auth(),
    });
    const d = await r.json();
    const resolvedContacts = (d.contacts || []).map((contact) => ({
      ...contact,
      domain: contact.domain || getDomainFromEmail(contact.email),
    }));
    setContacts(resolvedContacts);
    setTotal(d.total || 0);
    setStats(d.stats || {});
    if (d.facets) setFacets(d.facets);
    setLoading(false);
  }, [page, search, view, verifyFilter, typeFilter]);

  // Looks up phone numbers on contacts' websites (selected ones, or everyone without a number).
  async function findPhones() {
    setPhoneNote("Looking up phone numbers…");
    try {
      const ids = selected.size ? [...selected] : undefined;
      const r = await api("/contacts/find-phones", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) });
      if (!r.total && !r.running) { setPhoneNote("No contacts with a website are missing a phone number."); return; }
      const poll = async () => {
        const st = await api("/contacts/find-phones");
        if (st.running) {
          setPhoneNote(`Looking up phone numbers… ${st.done} of ${st.total} websites checked, ${st.found} found.`);
          setTimeout(poll, 4000);
        } else {
          setPhoneNote("Phone numbers added where the website shows one.");
          load();
        }
      };
      setTimeout(poll, 2000);
    } catch (e) { setPhoneNote(e.message); }
  }

  // Fills in the director's name and job title from Companies House.
  async function findNames() {
    setPhoneNote("Looking up names and job titles on Companies House…");
    try {
      const ids = selected.size ? [...selected] : undefined;
      const r = await api("/contacts/find-names", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) });
      if (!r.total && !r.running) { setPhoneNote("Every contact already has a job title."); return; }
      const poll = async () => {
        const st = await api("/contacts/find-names");
        if (st.running) {
          setPhoneNote(`Looking up names and job titles… ${st.done} of ${st.total} businesses checked, ${st.found} found. (Companies House allows about 100 a minute.)`);
          setTimeout(poll, 5000);
        } else {
          setPhoneNote("Names and job titles added where Companies House lists the business's directors. Sole traders and businesses not registered as a company have none.");
          load();
        }
      };
      setTimeout(poll, 3000);
    } catch (e) { setPhoneNote(e.message); }
  }

  useEffect(() => {
    load();
  }, [load]);

  // Checks every unchecked address (or the selected ones): does it have a mail server, is it disposable, etc.
  async function checkEmails() {
    setVerifying(true); setVerifyNote("");
    try {
      const ids = selected.size ? [...selected] : undefined;
      const r = await api("/contacts/verify", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) });
      const c = r.counts || {};
      setVerifyNote(`Checked. ${c.valid || 0} valid · ${c.risky || 0} risky · ${c.invalid || 0} can't receive email${c.unknown ? ` · ${c.unknown} not checked yet` : ""}. Invalid ones are skipped when sending. Use the Email filter below to see each group.`);
      await load();
    } catch (e) { setVerifyNote(e.message); }
    finally { setVerifying(false); }
  }

  // Reset page on search/view change
  useEffect(() => { setPage(1); }, [search, view, verifyFilter, typeFilter]);

  async function handleFile(file) {
    if (!file || !file.name.endsWith(".csv")) return;
    setUploading(true);
    setImportRes(null);
    const form = new FormData();
    form.append("file", file);
    const r = await fetch(`${API}/cold-email/contacts/import`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${localStorage.getItem("adminToken") || ""}`,
      },
      body: form,
    });
    const d = await r.json();
    setImportRes(d);
    setUploading(false);
    load();
  }

  function onFilePick(e) {
    handleFile(e.target.files[0]);
    e.target.value = "";
  }
  function onDrop(e) {
    e.preventDefault();
    setDragOver(false);
    handleFile(e.dataTransfer.files[0]);
  }

  async function deleteSelected() {
    if (!selected.size) return;
    if (
      !confirm(
        `Delete ${selected.size} contact${selected.size > 1 ? "s" : ""}? This cannot be undone.`,
      )
    )
      return;
    setDeleting(true);
    await fetch(`${API}/cold-email/contacts`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json", ...auth() },
      body: JSON.stringify({ ids: [...selected] }),
    });
    setSelected(new Set());
    setDeleting(false);
    load();
  }

  async function deleteSingle(id) {
    await fetch(`${API}/cold-email/contacts/${id}`, {
      method: "DELETE",
      headers: auth(),
    });
    load();
  }

  function resetAddForm() {
    setAddForm({
      email: "",
      firstName: "",
      lastName: "",
      company: "",
      domain: "",
      jobTitle: "",
      phone: "",
    });
    setAddErr("");
  }

  function openAddModal() {
    setEditingContact(null);
    resetAddForm();
    setAddOpen(true);
  }

  function openEditModal(contact) {
    setEditingContact(contact);
    setAddForm({
      email: contact.email || "",
      firstName: contact.firstName || "",
      lastName: contact.lastName || "",
      company: contact.company || "",
      domain: contact.domain || getDomainFromEmail(contact.email),
      jobTitle: contact.jobTitle || "",
      phone: contact.phone || "",
    });
    setAddErr("");
    setAddOpen(true);
  }

  async function submitAdd(e) {
    e.preventDefault();
    setAddErr("");
    if (!addForm.email.trim()) {
      setAddErr("Email is required");
      return;
    }
    setAddSaving(true);
    try {
      const method = editingContact ? "PUT" : "POST";
      const url = editingContact
        ? `${API}/cold-email/contacts/${editingContact._id}`
        : `${API}/cold-email/contacts`;
      const r = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", ...auth() },
        body: JSON.stringify(addForm),
      });
      const d = await r.json();
      if (!r.ok) {
        setAddErr(
          d.message ||
            (editingContact
              ? "Failed to update contact"
              : "Failed to add contact"),
        );
        setAddSaving(false);
        return;
      }
      setAddOpen(false);
      setEditingContact(null);
      resetAddForm();
      load();
    } catch {
      setAddErr("Network error — check connection");
    }
    setAddSaving(false);
  }

  async function submitPaste(e) {
    e.preventDefault();
    setPasteRes(null);
    // Split on commas, semicolons, whitespace, newlines — grab anything that looks like an email
    const emails = pasteText
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.includes("@"));
    if (!emails.length) { setPasteRes({ error: "No valid emails found in the text." }); return; }
    setPasteSaving(true);
    try {
      const r = await fetch(`${API}/cold-email/contacts/import-bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...auth() },
        body: JSON.stringify({ emails }),
      });
      const d = await r.json();
      if (!r.ok) { setPasteRes({ error: d.message || "Import failed" }); }
      else { setPasteRes(d); load(); }
    } catch { setPasteRes({ error: "Network error" }); }
    setPasteSaving(false);
  }

  const allSelected =
    contacts.length > 0 && contacts.every((c) => selected.has(c._id));
  function toggleAll() {
    if (allSelected) {
      const s = new Set(selected);
      contacts.forEach((c) => s.delete(c._id));
      setSelected(s);
    } else {
      const s = new Set(selected);
      contacts.forEach((c) => s.add(c._id));
      setSelected(s);
    }
  }
  function toggleOne(id) {
    const s = new Set(selected);
    s.has(id) ? s.delete(id) : s.add(id);
    setSelected(s);
  }

  const totalPages = Math.ceil(total / LIMIT);
  const activeCount     = stats.active    || 0;
  const suppressedCount = stats.suppressed || 0;
  const emailedCount    = stats.emailed    || 0;
  const notEmailedCount = stats.notEmailed || 0;

  return (
    <div className="space-y-5">
      {activityId && <ContactActivity contactId={activityId} onClose={() => { setActivityId(null); load(); }} />}
      {verifyNote && (
        <div className="flex items-start gap-3 bg-white/[0.04] border border-white/[0.07] rounded-xl px-4 py-3">
          <ShieldCheck size={15} className="text-emerald-400 shrink-0 mt-0.5" />
          <p className="text-white/60 text-sm flex-1">{verifyNote}</p>
          <button onClick={() => setVerifyNote("")} className="text-white/30 hover:text-white/70 cursor-pointer">×</button>
        </div>
      )}
      {phoneNote && (
        <div className="flex items-start gap-3 bg-white/[0.04] border border-white/[0.07] rounded-xl px-4 py-3">
          <Phone size={15} className="text-emerald-400 shrink-0 mt-0.5" />
          <p className="text-white/60 text-sm flex-1">{phoneNote}</p>
          <button onClick={() => setPhoneNote("")} className="text-white/30 hover:text-white/70 cursor-pointer">×</button>
        </div>
      )}
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-white font-black text-lg">Contacts</h2>
          <div className="flex items-center gap-3 mt-1 text-xs text-white/40 font-medium">
            <span>{(stats.active !== undefined ? (activeCount + suppressedCount) : total).toLocaleString()} total</span>
            <span className="text-emerald-400">{activeCount.toLocaleString()} active</span>
            <span className="text-rose-400">{suppressedCount.toLocaleString()} suppressed</span>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {selected.size > 0 && (
            <button
              onClick={deleteSelected}
              disabled={deleting}
              className="flex items-center gap-1.5 px-3 py-2 bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm font-bold rounded-xl hover:bg-rose-500/20 transition-all cursor-pointer disabled:opacity-40"
            >
              <Trash2 size={13} />{" "}
              {deleting ? "Deleting…" : `Delete ${selected.size}`}
            </button>
          )}
          <button
            onClick={checkEmails}
            disabled={verifying}
            title="Check which addresses can actually receive email, so they don't bounce"
            className="flex items-center gap-2 px-4 py-2 bg-white/6 border border-white/10 text-white/70 text-sm font-bold rounded-xl hover:bg-white/10 transition-all cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck size={14} /> {verifying ? "Checking…" : selected.size ? `Check ${selected.size} emails` : "Check emails"}
          </button>
          <button
            onClick={findPhones}
            title="Look up phone numbers on the contacts' websites"
            className="flex items-center gap-2 px-4 py-2 bg-white/6 border border-white/10 text-white/70 text-sm font-bold rounded-xl hover:bg-white/10 transition-all cursor-pointer"
          >
            <Phone size={14} /> {selected.size ? `Find ${selected.size} phone numbers` : "Find phone numbers"}
          </button>
          <button
            onClick={findNames}
            title="Get the director's name and job title from Companies House"
            className="flex items-center gap-2 px-4 py-2 bg-white/6 border border-white/10 text-white/70 text-sm font-bold rounded-xl hover:bg-white/10 transition-all cursor-pointer"
          >
            <UserSearch size={14} /> {selected.size ? `Find ${selected.size} names & job titles` : "Find names & job titles"}
          </button>
          <button
            onClick={openAddModal}
            className="flex items-center gap-2 px-4 py-2 bg-white/6 border border-white/10 text-white/70 text-sm font-bold rounded-xl hover:bg-white/10 transition-all cursor-pointer"
          >
            <UserPlus size={14} /> Add Contact
          </button>
          <button
            onClick={() => { setPasteOpen(true); setPasteText(""); setPasteRes(null); }}
            className="flex items-center gap-2 px-4 py-2 bg-white/6 border border-white/10 text-white/70 text-sm font-bold rounded-xl hover:bg-white/10 transition-all cursor-pointer"
          >
            Paste Emails
          </button>
          <FindLeads onNewContacts={load} />
          <button
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-500 text-white text-sm font-bold rounded-xl hover:bg-emerald-400 transition-all cursor-pointer shadow-lg shadow-emerald-500/20"
          >
            <Upload size={14} /> Import CSV
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv"
            onChange={onFilePick}
            className="hidden"
          />
        </div>
      </div>

      {/* Emailed / Not emailed filter tabs */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { id: "all",         label: "All contacts",  count: activeCount + suppressedCount },
          { id: "emailed",     label: "Emailed",        count: emailedCount,    color: "text-blue-400" },
          { id: "not-emailed", label: "Not yet emailed", count: notEmailedCount, color: "text-white/50" },
        ].map(({ id, label, count, color }) => (
          <button
            key={id}
            onClick={() => setView(id)}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all border ${
              view === id
                ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-400"
                : "bg-white/[0.03] border-white/[0.07] text-white/35 hover:text-white/70 hover:bg-white/[0.06]"
            }`}
          >
            {label}
            <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full tabular-nums ${view === id ? "bg-emerald-500/25 text-emerald-300" : "bg-white/[0.07] " + (color || "text-white/30")}`}>
              {count.toLocaleString()}
            </span>
          </button>
        ))}
      </div>

      {/* Import result */}
      {importRes && (
        <div
          className={`flex items-center justify-between rounded-xl px-4 py-3 ${
            importRes.message
              ? "bg-rose-500/10 border border-rose-500/20"
              : "bg-emerald-500/10 border border-emerald-500/20"
          }`}
        >
          {importRes.message ? (
            <span className="text-rose-400 text-sm font-semibold">
              {importRes.message}
            </span>
          ) : (
            <span className="text-emerald-400 text-sm font-semibold">
              ✓ {importRes.imported} imported
              {importRes.duplicates > 0 && (
                <span className="text-white/40">
                  {" "}
                  · {importRes.duplicates} duplicates skipped
                </span>
              )}
              {importRes.invalid > 0 && (
                <span className="text-amber-400">
                  {" "}
                  · {importRes.invalid} invalid emails
                </span>
              )}
              <span className="text-white/30">
                {" "}
                — {importRes.total} rows processed
              </span>
            </span>
          )}
          <button
            onClick={() => setImportRes(null)}
            className="text-white/30 hover:text-white/60 ml-4 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* CSV Drop zone (when empty) */}
      {!loading && contacts.length === 0 && !search && !verifyFilter && !typeFilter && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          onClick={() => fileRef.current?.click()}
          className={`border-2 border-dashed rounded-2xl py-16 flex flex-col items-center text-center cursor-pointer transition-all ${
            dragOver
              ? "border-emerald-500 bg-emerald-500/5"
              : "border-white/10 hover:border-emerald-500/40 hover:bg-white/[0.02]"
          }`}
        >
          {uploading ? (
            <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mb-3" />
          ) : (
            <div className="w-14 h-14 bg-emerald-500/10 rounded-2xl flex items-center justify-center mb-4">
              <Upload size={24} className="text-emerald-400/60" />
            </div>
          )}
          <h3 className="text-white font-bold text-base mb-1">
            {uploading ? "Importing…" : "Import your first contacts"}
          </h3>
          <p className="text-white/30 text-sm max-w-sm">
            Drag & drop a CSV file here or click to browse. Required column:{" "}
            <code className="text-emerald-400">email</code>. Optional:{" "}
            <code className="text-white/40">first_name</code>,{" "}
            <code className="text-white/40">last_name</code>,{" "}
            <code className="text-white/40">company</code>,{" "}
            <code className="text-white/40">domain</code>.
          </p>
        </div>
      )}

      {/* Contacts table */}
      {(loading || contacts.length > 0 || search || verifyFilter || typeFilter) && (
        <div className="bg-[#0B2D22] border border-white/6 rounded-2xl overflow-hidden">
          {/* Toolbar */}
          <div className="px-4 py-3 border-b border-white/6 flex items-center gap-3">
            <button
              onClick={toggleAll}
              className="p-1 text-white/40 hover:text-white/80 cursor-pointer"
            >
              {allSelected ? (
                <CheckSquare size={16} className="text-emerald-400" />
              ) : (
                <Square size={16} />
              )}
            </button>
            <div className="flex-1 relative">
              <Search
                size={13}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, email or company…"
                className="w-full bg-white/[0.04] border border-white/6 rounded-xl pl-8 pr-4 py-2 text-sm text-white placeholder:text-white/25 focus:outline-none focus:border-emerald-500/40"
              />
            </div>
            {search && (
              <button
                onClick={() => setSearch("")}
                className="text-white/30 hover:text-white/60 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Filters: email check and type of business */}
          <div className="px-4 py-3 border-b border-white/6 flex items-center gap-2 flex-wrap">
            <span className="text-white/35 text-[11px] font-bold uppercase tracking-wider mr-1">Email</span>
            {[
              ["", "All", null],
              ["valid", "Valid", "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"],
              ["risky", "Risky", "bg-amber-500/15 text-amber-300 border-amber-500/30"],
              ["invalid", "Can't receive", "bg-rose-500/15 text-rose-300 border-rose-500/30"],
              ["unknown", "Not checked", "bg-white/10 text-white/70 border-white/20"],
            ].map(([key, label, on]) => {
              const active = verifyFilter === key;
              const n = key ? facets.verify?.[key] || 0 : null;
              return (
                <button
                  key={key || "all"}
                  onClick={() => setVerifyFilter(key)}
                  title={key ? VERIFY[key]?.tip : "Every contact"}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer ${active ? (on || "bg-emerald-500 text-white border-emerald-500") : "bg-white/[0.03] text-white/50 border-white/[0.07] hover:text-white/80"}`}
                >
                  {label}{n !== null && <span className="opacity-70"> · {n.toLocaleString()}</span>}
                </button>
              );
            })}
            <span className="w-px h-5 bg-white/10 mx-1 hidden sm:block" />
            <label className="flex items-center gap-2 text-white/35 text-[11px] font-bold uppercase tracking-wider">
              <Briefcase size={13} /> Business
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="bg-white/[0.04] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/80 normal-case tracking-normal focus:outline-none focus:border-emerald-500/40 cursor-pointer"
              >
                <option value="" className="bg-[#0B2D22]">All types</option>
                {(facets.types || []).map((t) => (
                  <option key={t.type} value={t.type} className="bg-[#0B2D22]">{t.type} ({t.count})</option>
                ))}
                {facets.noType > 0 && <option value="none" className="bg-[#0B2D22]">Not known ({facets.noType})</option>}
              </select>
            </label>
            {(verifyFilter || typeFilter) && (
              <button onClick={() => { setVerifyFilter(""); setTypeFilter(""); }} className="text-xs font-bold text-white/40 hover:text-white/80 cursor-pointer ml-auto">
                Clear filters
              </button>
            )}
          </div>

          {/* Table */}
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <div className="w-6 h-6 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : contacts.length === 0 ? (
            <div className="py-12 text-center text-white/30 text-sm">
              No contacts match{verifyFilter || typeFilter ? " these filters" : " your search"}
            </div>
          ) : (
            <>
              {/* Header row */}
              <div className="grid grid-cols-[40px_1.3fr_1.5fr_1.3fr_0.9fr_auto_40px] gap-x-4 px-4 py-2 border-b border-white/[0.04] text-[10px] font-bold text-white/30 uppercase tracking-wider">
                <span />
                <span>Name · job title</span>
                <span>Email</span>
                <span>Company · business</span>
                <span>Phone</span>
                <span>Status</span>
                <span />
              </div>

              <div className="max-h-[480px] overflow-y-auto">
                {contacts.map((c) => {
                  const name = `${c.firstName || ""} ${c.lastName || ""}`.trim() || "—";
                  const sel  = selected.has(c._id);
                  return (
                    <div
                      key={c._id}
                      className={`grid grid-cols-[40px_1.3fr_1.5fr_1.3fr_0.9fr_auto_40px] gap-x-4 px-4 py-3 border-b border-white/[0.03] items-center transition-colors ${sel ? "bg-emerald-500/[0.06]" : "hover:bg-white/[0.02]"}`}
                    >
                      <button
                        onClick={() => toggleOne(c._id)}
                        className="cursor-pointer text-white/40 hover:text-white/80"
                      >
                        {sel ? (
                          <CheckSquare size={14} className="text-emerald-400" />
                        ) : (
                          <Square size={14} />
                        )}
                      </button>
                      <div className="flex items-center gap-2 min-w-0">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black shrink-0 ${c.contacted ? "bg-blue-500/15 text-blue-400" : "bg-white/[0.07] text-white/50"}`}>
                          {(name[0] || "?").toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <button onClick={() => setActivityId(c._id)} title="See everything that happened with this contact" className="block max-w-full text-white/80 text-sm font-medium truncate hover:underline cursor-pointer text-left">{name}</button>
                          {c.jobTitle ? <span className="block text-white/35 text-xs truncate">{c.jobTitle}</span> : !c.firstName && <span className="block text-white/25 text-xs truncate">Company inbox · no name yet</span>}
                        </div>
                      </div>
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="text-white/50 text-sm truncate">{c.email}</span>
                        {c.verification?.status && c.verification.status !== "unknown" && <Pill map={VERIFY} value={c.verification.status} />}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-white/50 text-sm truncate" title={c.domain || getDomainFromEmail(c.email)}>{c.company || c.domain || getDomainFromEmail(c.email) || "—"}</span>
                        {c.businessType && (
                          <button onClick={() => setTypeFilter(c.businessType)} title="Show only this type of business" className="block max-w-full text-left text-emerald-300/70 hover:text-emerald-300 text-xs truncate cursor-pointer">{c.businessType}</button>
                        )}
                      </span>
                      <span className="text-sm truncate">
                        {c.phone ? <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="text-white/60 hover:text-emerald-300">{c.phone}</a> : <span className="text-white/20">—</span>}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {c.stage && c.stage !== "new" ? (
                          <Pill map={STAGES} value={c.stage} fallback="new" />
                        ) : c.contacted && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider bg-blue-500/15 text-blue-400 border border-blue-500/20 whitespace-nowrap">
                            ✓ Emailed
                          </span>
                        )}
                        <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider whitespace-nowrap ${c.status === "active" ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}`}>
                          {c.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <button onClick={() => openEditModal(c)} className="text-white/20 hover:text-emerald-400 transition-colors cursor-pointer" title="Edit contact">
                          <Pencil size={13} />
                        </button>
                        <button onClick={() => deleteSingle(c._id)} className="text-white/20 hover:text-rose-400 transition-colors cursor-pointer" title="Delete contact">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t border-white/6">
                  <p className="text-white/30 text-xs">
                    {total.toLocaleString()} contacts · page {page} of{" "}
                    {totalPages}
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page === 1}
                      className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/[0.07] text-white/50 text-xs font-semibold hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                    >
                      Prev
                    </button>
                    <button
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                      disabled={page === totalPages}
                      className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/[0.07] text-white/50 text-xs font-semibold hover:bg-white/10 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Drop zone overlay during upload */}
      {uploading && contacts.length > 0 && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 backdrop-blur-sm">
          <div className="bg-[#0B2D22] border border-white/10 rounded-2xl px-8 py-6 flex flex-col items-center gap-3">
            <div className="w-8 h-8 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-white font-bold text-sm">Importing contacts…</p>
          </div>
        </div>
      )}

      {/* Paste emails modal */}
      {pasteOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 backdrop-blur-sm p-4">
          <div className="bg-[#0a1f16] border border-white/10 rounded-2xl w-full max-w-lg shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/6">
              <div>
                <h3 className="text-white font-black text-base">Paste Emails</h3>
                <p className="text-white/35 text-xs mt-0.5">Comma, semicolon, space, or one per line — any format works</p>
              </div>
              <button onClick={() => setPasteOpen(false)} className="text-white/30 hover:text-white/70 cursor-pointer"><X size={16} /></button>
            </div>
            <form onSubmit={submitPaste} className="px-6 py-5 space-y-4">
              <textarea
                autoFocus
                value={pasteText}
                onChange={(e) => { setPasteText(e.target.value); setPasteRes(null); }}
                placeholder={"john@acme.com, sarah@corp.com\nbob@example.com; alice@ltd.co.uk"}
                rows={8}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white text-sm placeholder:text-white/20 focus:outline-none focus:border-emerald-500/50 resize-none font-mono"
              />
              {pasteRes && (
                pasteRes.error
                  ? <p className="text-rose-400 text-sm font-semibold">{pasteRes.error}</p>
                  : <p className="text-emerald-400 text-sm font-semibold">
                      ✓ {pasteRes.imported} added
                      {pasteRes.duplicates > 0 && <span className="text-white/40"> · {pasteRes.duplicates} already existed</span>}
                      {pasteRes.invalid > 0 && <span className="text-amber-400"> · {pasteRes.invalid} invalid</span>}
                    </p>
              )}
              <div className="flex gap-3 pt-1">
                <button type="button" onClick={() => setPasteOpen(false)} className="flex-1 py-2.5 rounded-xl border border-white/10 text-white/50 text-sm font-bold hover:bg-white/5 transition-all cursor-pointer">
                  {pasteRes && !pasteRes.error ? "Done" : "Cancel"}
                </button>
                <button type="submit" disabled={pasteSaving || !pasteText.trim()} className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-bold hover:bg-emerald-400 transition-all cursor-pointer disabled:opacity-50">
                  {pasteSaving ? "Importing…" : "Import Emails"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add single contact modal */}
      {addOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 backdrop-blur-sm p-4">
          <div className="bg-[#0a1f16] border border-white/10 rounded-2xl w-full max-w-md shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/6">
              <h3 className="text-white font-black text-base">
                {editingContact ? "Edit Contact" : "Add Contact"}
              </h3>
              <button
                onClick={() => {
                  setAddOpen(false);
                  setEditingContact(null);
                  resetAddForm();
                }}
                className="text-white/30 hover:text-white/70 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={submitAdd} className="px-6 py-5 space-y-4">
              {/* Email */}
              <div>
                <label className="block text-white/50 text-xs font-bold mb-1.5 uppercase tracking-wider">
                  Email address *
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={addForm.email}
                  onChange={(e) =>
                    setAddForm((f) => ({ ...f, email: e.target.value }))
                  }
                  placeholder="name@company.com"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-white/25 focus:outline-none focus:border-emerald-500/50"
                />
              </div>

              {/* Name row */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-white/50 text-xs font-bold mb-1.5 uppercase tracking-wider">
                    First name
                  </label>
                  <input
                    type="text"
                    value={addForm.firstName}
                    onChange={(e) =>
                      setAddForm((f) => ({ ...f, firstName: e.target.value }))
                    }
                    placeholder="John"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-white/25 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>
                <div>
                  <label className="block text-white/50 text-xs font-bold mb-1.5 uppercase tracking-wider">
                    Last name
                  </label>
                  <input
                    type="text"
                    value={addForm.lastName}
                    onChange={(e) =>
                      setAddForm((f) => ({ ...f, lastName: e.target.value }))
                    }
                    placeholder="Smith"
                    className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-white/25 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>
              </div>

              {/* Company */}
              <div>
                <label className="block text-white/50 text-xs font-bold mb-1.5 uppercase tracking-wider">
                  Company
                </label>
                <input
                  type="text"
                  value={addForm.company}
                  onChange={(e) =>
                    setAddForm((f) => ({ ...f, company: e.target.value }))
                  }
                  placeholder="Acme Ltd"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-white/25 focus:outline-none focus:border-emerald-500/50"
                />
              </div>

              <div>
                <label className="block text-white/50 text-xs font-bold mb-1.5 uppercase tracking-wider">
                  Domain
                </label>
                <input
                  type="text"
                  value={addForm.domain}
                  onChange={(e) =>
                    setAddForm((f) => ({ ...f, domain: e.target.value }))
                  }
                  placeholder="acme.com"
                  className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-white/25 focus:outline-none focus:border-emerald-500/50"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                {[["jobTitle", "Job title", "Director"], ["phone", "Phone", "0161 234 5678"]].map(([k, label, ph]) => (
                  <div key={k}>
                    <label className="block text-white/50 text-xs font-bold mb-1.5 uppercase tracking-wider">{label}</label>
                    <input
                      type="text"
                      value={addForm[k] || ""}
                      onChange={(e) => setAddForm((f) => ({ ...f, [k]: e.target.value }))}
                      placeholder={ph}
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-white/25 focus:outline-none focus:border-emerald-500/50"
                    />
                  </div>
                ))}
              </div>

              {addErr && (
                <p className="text-rose-400 text-sm font-semibold">{addErr}</p>
              )}

              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAddOpen(false);
                    setEditingContact(null);
                    resetAddForm();
                  }}
                  className="flex-1 py-2.5 rounded-xl border border-white/10 text-white/50 text-sm font-bold hover:bg-white/5 transition-all cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addSaving}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-bold hover:bg-emerald-400 transition-all cursor-pointer disabled:opacity-50"
                >
                  {addSaving
                    ? editingContact
                      ? "Saving…"
                      : "Adding…"
                    : editingContact
                      ? "Save Contact"
                      : "Add Contact"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
