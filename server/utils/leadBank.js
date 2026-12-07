// Lead bank (models/ColdLeadBank.js): emails found ahead of time by the overnight n8n runs.
// put() keeps one found lead; take() moves up to `count` of them into Contacts (and a campaign),
// newest first, matching the chosen business types and areas; stats() says what's waiting.
const ColdLeadBank = require("../models/ColdLeadBank");
const ColdContact = require("../models/ColdContact");
const { LABELS } = require("./mapSource");

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Saves a found lead (skipped if that email is already a contact or already in the bank). */
async function put({ key, email, firstName = "", lastName = "", company = "", extra = {}, area = "" }) {
  email = String(email || "").toLowerCase().trim();
  if (!key || !email) return { banked: false };
  if (await ColdContact.exists({ email })) return { banked: false, reason: "already a contact" };
  if (await ColdLeadBank.exists({ email, key: { $ne: key } })) return { banked: false, reason: "already in the bank" };
  const clean = {};
  for (const [k, v] of Object.entries(extra || {})) if (/^[a-zA-Z][\w]{0,30}$/.test(k) && v != null && v !== "") clean[k] = String(v).slice(0, 300);
  await ColdLeadBank.updateOne(
    { key },
    {
      $set: { email, firstName, lastName, company, businessType: clean.businessType || "", source: clean.source || "", area: String(area || clean.area || "").toLowerCase().trim(), extra: clean },
      $setOnInsert: { foundAt: new Date(), takenAt: null },
    },
    { upsert: true },
  );
  return { banked: true };
}

function filterFor({ types = [], areas = [] } = {}) {
  const q = { takenAt: null };
  const labels = types.map((t) => LABELS[t]).filter(Boolean);
  if (labels.length) q.businessType = { $in: labels };
  const names = areas.map((a) => String(a).trim()).filter(Boolean);
  if (names.length) {
    const re = names.map((a) => new RegExp(`^${esc(a)}$`, "i"));
    q.$or = [{ area: { $in: names.map((a) => a.toLowerCase()) } }, { "extra.town": { $in: re } }];
  }
  return q;
}

/** Moves up to `count` waiting leads into Contacts. → { added, updated, skipped, suppressed, addedToCampaign, taken } */
async function take({ count = 100, types = [], areas = [], campaignId = "" } = {}) {
  const { saveContacts } = require("../routes/leadFeed");
  const leads = await ColdLeadBank.find(filterFor({ types, areas })).sort({ foundAt: -1 }).limit(Math.max(0, Math.min(1000, count))).lean();
  if (!leads.length) return { added: 0, updated: 0, skipped: 0, suppressed: 0, addedToCampaign: 0, taken: 0 };
  const contacts = leads.map((l) => ({ email: l.email, firstName: l.firstName, lastName: l.lastName, company: l.company, extra: l.extra || {} }));
  const r = await saveContacts(contacts, campaignId, `Lead bank ${new Date().toISOString().slice(0, 10)}`);
  await ColdLeadBank.updateMany({ _id: { $in: leads.map((l) => l._id) } }, { $set: { takenAt: new Date() } });
  return { ...r.body, taken: leads.length };
}

/** What's waiting: total, by business type and by area. */
async function stats() {
  const [waiting, byType, byArea, lastFound] = await Promise.all([
    ColdLeadBank.countDocuments({ takenAt: null }),
    ColdLeadBank.aggregate([{ $match: { takenAt: null } }, { $group: { _id: "$businessType", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    ColdLeadBank.aggregate([{ $match: { takenAt: null } }, { $group: { _id: "$area", count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    ColdLeadBank.findOne().sort({ foundAt: -1 }).select("foundAt").lean(),
  ]);
  return {
    waiting,
    types: byType.filter((t) => t._id).map((t) => ({ type: t._id, count: t.count })),
    areas: byArea.filter((a) => a._id).map((a) => ({ area: a._id, count: a.count })),
    lastFoundAt: lastFound?.foundAt || null,
  };
}

const count = (opts) => ColdLeadBank.countDocuments(filterFor(opts));

module.exports = { put, take, stats, count, filterFor };
