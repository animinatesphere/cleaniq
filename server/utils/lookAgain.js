// "Look again": businesses the lead finder found a website for but no email get three more tries —
// every page of the site, the site in a real browser (utils/browserLook.js), and asking the mail
// server which likely addresses exist (utils/mailboxCheck.js).
// Emails found go to Contacts (the button in Find new contacts) or to the lead bank (every night,
// 1am–6am UK time, so the morning's "Find new contacts" has them ready). Each site is looked at once.
const ColdLeadSource = require("../models/ColdLeadSource");

let run = null; // { total, done, found, toBank }

const waitingQuery = () => ({ result: "no_email", website: { $nin: ["", null] }, browserCheckedAt: null });

async function waiting() {
  return ColdLeadSource.countDocuments(waitingQuery());
}

const status = () => (run ? { running: true, ...run } : { running: false });

/** Current directors of a limited company: [{ name, role }] (none for map businesses). */
async function directorsOf(number) {
  if (!/^[A-Z0-9]{8}$/i.test(String(number || ""))) return [];
  return require("./companiesHouse").directors(String(number).toUpperCase()).catch(() => []);
}

/** Who to address and their job title: the director named in the address, else the first one. */
function personFor(people, email) {
  if (!people.length) return {};
  const local = String(email).split("@")[0].toLowerCase();
  const p = people.find((x) => local.includes(x.name.split(" ")[0].toLowerCase())) || people[0];
  const [firstName, ...rest] = p.name.split(" ");
  return { firstName, lastName: rest.join(" "), jobTitle: p.role };
}

const domainOf = (url) => { try { return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };

/**
 * One business, cheapest way first:
 *  1. the whole website the quick way (sitemap: contact, about, team, FAQ, booking, privacy… pages)
 *  2. the website in a real browser (emails written in by scripts)
 *  3. ask its mail server which likely addresses exist (info@, hello@, a director's name…)
 */
async function checkOne(src, toBank, batch) {
  const lf = require("./leadFinder");
  const domain = domainOf(src.website);
  const own = (list) => (list || []).filter((e) => e.endsWith(`@${domain}`));
  let how = "";
  let phone = "";
  let website = src.website;

  const crawl = await lf.deepCrawl(src.website).catch(() => null);
  let emails = crawl?.emails || [];
  if (crawl?.phones?.length) phone = crawl.phones[0];
  if (crawl?.website) website = crawl.website;
  if (emails.length) how = "Website (all pages)";

  let opened = Boolean(crawl?.opened);
  if (!own(emails).length) {
    const seen = await require("./browserLook").emailsFromSite(src.website).catch(() => null);
    if (seen?.website) { opened = true; website = seen.website; }
    if (seen?.emails?.length) { emails = lf.rankEmails([...seen.emails, ...emails], domain); how = "Website (browser)"; }
    if (!phone && seen?.phone) phone = seen.phone;
  }

  // The site didn't open at all (down, too slow, or the browser hiccuped): once more on a later run.
  if (!opened && (src.browserTries || 0) < 1) {
    await ColdLeadSource.updateOne({ _id: src._id }, { $inc: { browserTries: 1 } });
    return false;
  }

  const people = await directorsOf(src.companyNumber);
  if (!own(emails).length && domain) {
    const confirmed = await require("./mailboxCheck").confirmEmails(domain, people.map((p) => p.name)).catch(() => null);
    if (confirmed?.emails?.length) { emails = confirmed.emails; how = "Mail server confirmed"; }
  }

  const email = emails[0] || "";
  await ColdLeadSource.updateOne(
    { _id: src._id },
    { $set: { browserCheckedAt: new Date(), ...(email ? { email, result: "found" } : {}) } },
  );
  if (!email) return false;
  const details = src.details || {};
  const person = personFor(people, email);
  const extra = {
    ...details,
    website,
    ...(details.phone ? {} : phone ? { phone } : {}),
    ...(person.jobTitle && !details.jobTitle ? { jobTitle: person.jobTitle } : {}),
    source: details.source || "Website",
    emailFoundBy: how,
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
