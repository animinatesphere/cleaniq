// "Look again": businesses the lead finder found a website for but no email (the quick check reads
// the page without running its scripts) are opened in a real browser (utils/browserLook.js).
// Emails found go to Contacts (the button in Find new contacts) or to the lead bank (every night,
// 1am–6am UK time, so the morning's "Find new contacts" has them ready). Each site is looked at once.
const ColdLeadSource = require("../models/ColdLeadSource");

let run = null; // { total, done, found, toBank }

const waitingQuery = () => ({ result: "no_email", website: { $nin: ["", null] }, browserCheckedAt: null });

async function waiting() {
  return ColdLeadSource.countDocuments(waitingQuery());
}

const status = () => (run ? { running: true, ...run } : { running: false });

/** Who to address and their job title, for a limited company (Companies House directors). */
async function personFor(number, email) {
  if (!/^[A-Z0-9]{8}$/i.test(String(number || ""))) return {};
  const people = await require("./companiesHouse").directors(String(number).toUpperCase()).catch(() => []);
  if (!people.length) return {};
  const local = String(email).split("@")[0].toLowerCase();
  const p = people.find((x) => local.includes(x.name.split(" ")[0].toLowerCase())) || people[0];
  const [firstName, ...rest] = p.name.split(" ");
  return { firstName, lastName: rest.join(" "), jobTitle: p.role };
}

async function checkOne(src, toBank, batch) {
  const { emailsFromSite } = require("./browserLook");
  const seen = await emailsFromSite(src.website).catch(() => null);
  const email = seen?.emails?.[0] || "";
  // The site didn't open (down, too slow, or the browser hiccuped): try once more on a later run.
  if (!seen?.website && (src.browserTries || 0) < 1) {
    await ColdLeadSource.updateOne({ _id: src._id }, { $inc: { browserTries: 1 } });
    return false;
  }
  await ColdLeadSource.updateOne(
    { _id: src._id },
    { $set: { browserCheckedAt: new Date(), ...(email ? { email, result: "found" } : {}) } },
  );
  if (!email) return false;
  const details = src.details || {};
  const person = await personFor(src.companyNumber, email);
  const extra = {
    ...details,
    website: seen.website || src.website,
    ...(details.phone ? {} : seen.phone ? { phone: seen.phone } : {}),
    ...(person.jobTitle && !details.jobTitle ? { jobTitle: person.jobTitle } : {}),
    source: details.source || "Website",
  };
  const lead = { email, firstName: person.firstName || "", lastName: person.lastName || "", company: src.company, extra };
  if (toBank) {
    const r = await require("./leadBank").put({ key: src.companyNumber, ...lead, area: src.area || details.town || "" });
    return Boolean(r?.banked);
  }
  const r = await require("../routes/leadFeed").saveContacts([lead], "", batch);
  return Boolean(r?.body?.added || r?.body?.updated);
}

/** Look again at up to `limit` sites (newest first), 2 at a time. Runs in the background. */
async function start({ limit = 300, toBank = false } = {}) {
  if (run) return { started: false, ...status() };
  const list = await ColdLeadSource.find(waitingQuery()).sort({ checkedAt: -1 }).limit(Math.min(1000, limit)).lean();
  if (!list.length) return { started: false, running: false, total: 0 };
  run = { total: list.length, done: 0, found: 0, toBank };
  const batch = `Look again ${new Date().toISOString().slice(0, 10)}`;
  (async () => {
    try {
      let i = 0;
      const worker = async () => {
        while (i < list.length && run) {
          const src = list[i++];
          try {
            if (await checkOne(src, toBank, batch)) run.found++;
          } catch (err) {
            console.error("look again:", err.message);
          }
          run.done++;
        }
      };
      await Promise.all([worker(), worker()]);
      console.log(`[look again] ${run.found} emails from ${run.total} websites${toBank ? " (lead bank)" : ""}`);
    } finally {
      run = null;
    }
  })();
  return { started: true, ...status() };
}

/** Every 15 minutes: between 1am and 6am UK time, look again at the next sites for the lead bank. */
function startNightly() {
  const t = setInterval(() => {
    const hour = Number(new Date().toLocaleString("en-GB", { hour: "2-digit", hour12: false, timeZone: "Europe/London" }));
    if (hour >= 1 && hour < 6 && !run) start({ limit: 150, toBank: true }).catch((err) => console.error("look again:", err.message));
  }, 15 * 60000);
  t.unref?.();
}

module.exports = { start, status, waiting, startNightly, checkOne };
