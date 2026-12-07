// Warm-up network: our own cold email mailboxes email each other every day, like Instantly/lemwarm.
//  1. Each mailbox sends a few ordinary-looking emails a day to our other mailboxes (2 on day 1,
//     +2 a day, up to 20 by default), spread over 7am–9pm UK, every day.
//  2. The receiving mailbox looks for them: in the inbox → opened; in spam → moved to the inbox,
//     opened and marked important ("rescued"). That is what teaches Gmail/Microsoft the sender is
//     wanted. Emails not found after a day count as "missing".
//  3. About a third get an answer in the same thread.
// The inbox rate (inbox ÷ (inbox + spam + missing), last 7 days) shows each mailbox's health.
// Separate from cold sending: warm-up emails don't use the mailbox's cold daily limit.
// Tests replace `providers` with fakes.
const ColdMailbox = require("../models/ColdMailbox");
const ColdWarmup = require("../models/ColdWarmup");

const DAY_MS = 864e5;
const START_HOUR = 7;
const END_HOUR = 21;

// ── UK time ──────────────────────────────────────────────────────────────────
function ukNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "numeric", hour12: false, weekday: "short" }).formatToParts(date).map((p) => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24, minute: Number(parts.minute), weekend: ["Sat", "Sun"].includes(parts.weekday) };
}

/** Warm-up emails this mailbox sends today (fewer at weekends, like a real person). */
function warmupTarget(box, settings, now = new Date()) {
  const start = new Date(box.warmupStartedAt || box.createdAt || now);
  const day = Math.max(1, Math.floor((now - start) / DAY_MS) + 1);
  const n = Math.min(settings.warmupMax, settings.warmupStart + (day - 1) * settings.warmupStep);
  return ukNow(now).weekend ? Math.max(1, Math.round(n / 2)) : n;
}

// ── What the emails say ──────────────────────────────────────────────────────
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
const TIMES = ["9:30", "10am", "11:15", "midday", "2pm", "3:30", "4pm"];
const THINGS = ["the invoice", "the rota", "the key handover", "the supplies order", "the new checklist", "the meeting notes", "the parking permit", "the quote", "the photos", "the training dates"];
const TOPICS = [
  { s: () => `Catch up on ${pick(DAYS)}?`, b: () => `Are you free for a quick call on ${pick(DAYS)} around ${pick(TIMES)}? Just want to go over ${pick(THINGS)} before the end of the week.` },
  { s: () => `${cap(pick(THINGS))}`, b: () => `I've had a look at ${pick(THINGS)} and it all seems fine. Could you double check the dates on your side when you get a minute?` },
  { s: () => `Quick question`, b: () => `Do you know if ${pick(THINGS)} went out yesterday? I couldn't see it in the shared folder.` },
  { s: () => `Thanks for today`, b: () => `Thanks for sorting that so quickly. I'll send ${pick(THINGS)} over by ${pick(DAYS)} so we're ready for next week.` },
  { s: () => `Next week`, b: () => `Just a heads up that I'm out on ${pick(DAYS)} morning. Happy to move our chat to ${pick(TIMES)} if that works for you.` },
  { s: () => `Update on ${pick(THINGS)}`, b: () => `Small update: ${pick(THINGS)} is done and ${pick(THINGS)} should be ready by ${pick(DAYS)}. Let me know if you need anything else.` },
  { s: () => `Following up`, b: () => `Following up on our chat. Shall we go ahead with ${pick(THINGS)} as planned, or would you rather wait until ${pick(DAYS)}?` },
  { s: () => `Re-arranging ${pick(DAYS)}`, b: () => `Something came up, could we push ${pick(DAYS)} to ${pick(TIMES)}? Sorry for the short notice.` },
  { s: () => `Notes from earlier`, b: () => `Here are the main points from earlier: we agreed on ${pick(THINGS)}, and I'll chase ${pick(THINGS)}. Shout if I missed anything.` },
  { s: () => `Have you got a minute?`, b: () => `When you have a minute could you have a look at ${pick(THINGS)}? No rush, any time before ${pick(DAYS)} is fine.` },
];
const REPLIES = [
  () => `Thanks, that works for me.`,
  () => `Sounds good, speak ${pick(DAYS)}.`,
  () => `Great, thanks for letting me know.`,
  () => `No problem at all. ${pick(TIMES)} is fine.`,
  () => `Perfect, I'll keep an eye out for it.`,
  () => `Thanks! I've checked and all looks good.`,
  () => `Yes, let's go ahead. Thanks for sorting it.`,
];
const GREET = ["Hi", "Hello", "Hi there", "Morning"];
const BYE = ["Thanks", "Many thanks", "Best", "Cheers", "Kind regards"];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const nameOf = (box) => (box.fromName || "").split(" ")[0] || cap(box.email.split("@")[0].split(/[._-]/)[0]);

function compose(from, to) {
  const t = pick(TOPICS);
  const text = `${pick(GREET)} ${nameOf(to)},\n\n${t.b()}\n\n${pick(BYE)},\n${nameOf(from)}`;
  return { subject: t.s(), text };
}
function composeReply(from, to) {
  return `${pick(GREET)} ${nameOf(to)},\n\n${pick(REPLIES)()}\n\n${pick(BYE)},\n${nameOf(from)}`;
}
const toHtml = (text) => text.split("\n\n").map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\n/g, "<br>")}</p>`).join("");

const norm = (s) => String(s || "").replace(/^\s*(re|fwd?):\s*/i, "").replace(/\s+/g, " ").trim().toLowerCase();
const emailIn = (s) => (String(s || "").match(/[A-Z0-9._%+'-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i) || [""])[0].toLowerCase();
const kindOf = (box) => (box.provider === "outlook" ? "outlook" : box.provider === "smtp" ? "smtp" : "gmail");

// ── Providers: send, find (inbox/spam), rescue, reply ────────────────────────
// find(box, senders, since) → [{ from, subject, folder: "inbox"|"spam", id, threadId, messageId }]
// rescue(box, found) moves a spam message to the inbox, opens it and marks it important;
// open(box, found) marks an inbox message as read.
const providers = {
  gmail: {
    send: (box, m) => require("./coldEmailEngine").sendViaGmail(box, { to: m.to, subject: m.subject, html: toHtml(m.text), text: m.text }),
    reply: (box, r, text) => require("./coldEmailEngine").sendGmailReply(box, { to: r.fromEmail, subject: r.subject, text, threadId: r.receivedThreadId, inReplyTo: r.receivedMessageId }),
    async find(box, senders, since) {
      const gmail = await require("./coldEmailEngine").getGmailClient(box);
      const days = Math.max(1, Math.ceil((Date.now() - since) / DAY_MS));
      const q = `newer_than:${days}d {${senders.map((s) => `from:${s}`).join(" ")}}`;
      const list = await gmail.users.messages.list({ userId: "me", q, includeSpamTrash: true, maxResults: 200 });
      const out = [];
      for (const { id } of list.data.messages || []) {
        const msg = await gmail.users.messages.get({ userId: "me", id, format: "metadata", metadataHeaders: ["From", "Subject", "Message-ID"] });
        const h = (n) => (msg.data.payload?.headers || []).find((x) => x.name.toLowerCase() === n.toLowerCase())?.value || "";
        const labels = msg.data.labelIds || [];
        if (labels.includes("TRASH")) continue;
        out.push({ id, threadId: msg.data.threadId, from: emailIn(h("From")), subject: h("Subject"), messageId: h("Message-ID"), folder: labels.includes("SPAM") ? "spam" : "inbox", unread: labels.includes("UNREAD") });
      }
      return out;
    },
    async rescue(box, f) {
      const gmail = await require("./coldEmailEngine").getGmailClient(box);
      await gmail.users.messages.modify({ userId: "me", id: f.id, requestBody: { removeLabelIds: ["SPAM", "UNREAD"], addLabelIds: ["INBOX", "IMPORTANT"] } });
    },
    async open(box, f) {
      if (!f.unread) return;
      const gmail = await require("./coldEmailEngine").getGmailClient(box);
      await gmail.users.messages.modify({ userId: "me", id: f.id, requestBody: { removeLabelIds: ["UNREAD"] } });
    },
  },

  outlook: {
    send: (box, m) => require("./coldEmailEngine").sendViaOutlook(box, { to: m.to, subject: m.subject, html: toHtml(m.text) }),
    reply: (box, r, text) => require("./coldEmailEngine").sendOutlookReply(box, { messageId: r.receivedId, text }),
    async find(box, senders, since) {
      const token = await require("./coldEmailEngine").getMsAccessToken(box);
      const GRAPH = process.env.MS_GRAPH_URL || "https://graph.microsoft.com";
      const want = new Set(senders);
      const out = [];
      for (const [folder, name] of [["inbox", "inbox"], ["junkemail", "spam"]]) {
        const url = `${GRAPH}/v1.0/me/mailFolders/${folder}/messages?$filter=${encodeURIComponent(`receivedDateTime ge ${new Date(since).toISOString()}`)}&$top=200&$select=id,conversationId,from,subject,internetMessageId,isRead`;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000) });
        if (!res.ok) throw new Error(`Microsoft mailbox read failed (HTTP ${res.status})`);
        for (const m of (await res.json()).value || []) {
          const from = (m.from?.emailAddress?.address || "").toLowerCase();
          if (want.has(from)) out.push({ id: m.id, threadId: m.conversationId, from, subject: m.subject, messageId: m.internetMessageId, folder: name, unread: !m.isRead });
        }
      }
      return out;
    },
    async rescue(box, f) {
      const token = await require("./coldEmailEngine").getMsAccessToken(box);
      const GRAPH = process.env.MS_GRAPH_URL || "https://graph.microsoft.com";
      const res = await fetch(`${GRAPH}/v1.0/me/messages/${f.id}/move`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ destinationId: "inbox" }) });
      if (!res.ok) throw new Error(`Microsoft move failed (HTTP ${res.status})`);
      const moved = await res.json();
      f.id = moved.id || f.id; // the message gets a new id in its new folder
      await fetch(`${GRAPH}/v1.0/me/messages/${f.id}`, { method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ isRead: true, importance: "high", flag: { flagStatus: "flagged" } }) });
    },
    async open(box, f) {
      if (!f.unread) return;
      const token = await require("./coldEmailEngine").getMsAccessToken(box);
      const GRAPH = process.env.MS_GRAPH_URL || "https://graph.microsoft.com";
      await fetch(`${GRAPH}/v1.0/me/messages/${f.id}`, { method: "PATCH", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ isRead: true }) });
    },
  },

  smtp: {
    send: (box, m) => require("./coldSmtp").sendViaSmtp(box, { to: m.to, subject: m.subject, html: toHtml(m.text), text: m.text }),
    reply: (box, r, text) => require("./coldSmtp").sendSmtpReply(box, { to: r.fromEmail, subject: r.subject, text, inReplyTo: r.receivedMessageId }),
    // IMAP: looks in INBOX and the spam/junk folder; spam messages are flagged, opened and moved.
    async find(box, senders, since) {
      const smtp = require("./coldSmtp");
      if (!box.smtp?.imapHost) return [];
      const pass = require("./coldEmailEngine").decrypt(box.smtp.pass);
      const c = smtp.lib.openImap(smtp.imapOptions(box.smtp, pass));
      await c.connect();
      const want = new Set(senders);
      const out = [];
      try {
        const folders = await c.list();
        const junk = folders.find((f) => f.specialUse === "\\Junk") || folders.find((f) => /^(spam|junk|junk e-?mail|bulk mail)$/i.test(f.name));
        for (const [path, folder] of [["INBOX", "inbox"], ...(junk ? [[junk.path, "spam"]] : [])]) {
          const lock = await c.getMailboxLock(path);
          try {
            const uids = (await c.search({ since: new Date(since) }, { uid: true })) || [];
            if (!uids.length) continue;
            const found = [];
            for await (const msg of c.fetch(uids.join(","), { envelope: true, flags: true }, { uid: true })) {
              const from = (msg.envelope?.from?.[0]?.address || "").toLowerCase();
              if (want.has(from)) found.push({ id: String(msg.uid), from, subject: msg.envelope.subject || "", messageId: msg.envelope.messageId || "", threadId: msg.envelope.messageId || "", folder, path, unread: !(msg.flags || new Set()).has("\\Seen") });
            }
            out.push(...found);
          } finally {
            lock.release();
          }
        }
      } finally {
        await c.logout().catch(() => {});
      }
      return out;
    },
    async rescue(box, f) { await imapDo(box, f.path, async (c) => { await c.messageFlagsAdd(f.id, ["\\Seen", "\\Flagged"], { uid: true }); await c.messageMove(f.id, "INBOX", { uid: true }); }); },
    async open(box, f) { if (f.unread) await imapDo(box, f.path, (c) => c.messageFlagsAdd(f.id, ["\\Seen"], { uid: true })); },
  },
};

async function imapDo(box, path, fn) {
  const smtp = require("./coldSmtp");
  const c = smtp.lib.openImap(smtp.imapOptions(box.smtp, require("./coldEmailEngine").decrypt(box.smtp.pass)));
  await c.connect();
  try {
    const lock = await c.getMailboxLock(path);
    try { await fn(c); } finally { lock.release(); }
  } finally {
    await c.logout().catch(() => {});
  }
}

// ── 1. Sending ───────────────────────────────────────────────────────────────
async function getSettings() {
  return require("./coldProtection").getSettings();
}
const networkBoxes = () => ColdMailbox.find({ warmupEnabled: { $ne: false }, status: { $in: ["active", "paused"] } });

// Next send time: the rest of today's warm-up spread evenly over what's left of 7am–9pm, ± 40%.
function nextGap(now, left) {
  const { hour, minute } = ukNow(now);
  const minsLeft = Math.max(10, (END_HOUR - hour) * 60 - minute);
  const even = minsLeft / Math.max(1, left);
  return Math.max(6, even * (0.6 + Math.random() * 0.8)) * 60000;
}

async function sendDue(now = new Date()) {
  const settings = await getSettings();
  if (settings.warmupNetwork === false) return { sent: 0 };
  const { hour, day } = ukNow(now);
  if (hour < START_HOUR || hour >= END_HOUR) return { sent: 0 };
  const boxes = await networkBoxes();
  if (boxes.length < 2) return { sent: 0, reason: "needs at least 2 mailboxes" };
  let sent = 0;
  for (const box of boxes) {
    if (box.warmupDay !== day) { box.warmupDay = day; box.warmupSentToday = 0; box.warmupNextAt = null; }
    const target = warmupTarget(box, settings, now);
    if (box.warmupSentToday >= target) { await box.save(); continue; }
    if (box.warmupNextAt && box.warmupNextAt > now) { await box.save(); continue; }
    // Someone else, on another domain if possible, not emailed by this mailbox in the last 2 hours.
    const recent = new Set((await ColdWarmup.find({ fromMailboxId: box._id, sentAt: { $gte: new Date(now - 2 * 36e5) } }).distinct("toMailboxId")).map(String));
    const others = boxes.filter((b) => String(b._id) !== String(box._id) && !recent.has(String(b._id)));
    const domain = box.email.split("@")[1];
    const pool = others.filter((b) => b.email.split("@")[1] !== domain);
    const to = pick(pool.length ? pool : others.length ? others : boxes.filter((b) => String(b._id) !== String(box._id)));
    const m = compose(box, to);
    try {
      await providers[kindOf(box)].send(box, { to: to.email, ...m });
      await ColdWarmup.create({ fromMailboxId: box._id, toMailboxId: to._id, fromEmail: box.email, toEmail: to.email, subject: m.subject, sentAt: now });
      box.warmupSentToday += 1;
      sent++;
    } catch (err) {
      console.error(`[warm-up] ${box.email} → ${to.email}: ${err.message}`);
    }
    box.warmupNextAt = new Date(now.getTime() + nextGap(now, target - box.warmupSentToday));
    await box.save();
  }
  return { sent };
}

// ── 2. Checking where they landed, rescuing from spam ────────────────────────
async function checkPlacement(now = new Date()) {
  const settings = await getSettings();
  if (settings.warmupNetwork === false) return { checked: 0 };
  const since = new Date(now - 3 * DAY_MS);
  const waiting = await ColdWarmup.find({ status: "sent", sentAt: { $gte: since, $lte: new Date(now - 2 * 60000) } });
  const byBox = new Map();
  for (const w of waiting) {
    const k = String(w.toMailboxId);
    if (!byBox.has(k)) byBox.set(k, []);
    byBox.get(k).push(w);
  }
  const totals = { checked: 0, inbox: 0, spam: 0, rescued: 0, missing: 0 };
  for (const [boxId, rows] of byBox) {
    const box = await ColdMailbox.findById(boxId);
    if (!box || box.status === "error") continue;
    const p = providers[kindOf(box)];
    let found;
    try {
      const senders = [...new Set(rows.map((r) => r.fromEmail.toLowerCase()))];
      found = await p.find(box, senders, Math.min(...rows.map((r) => r.sentAt.getTime())) - 60000);
    } catch (err) {
      console.error(`[warm-up] can't check ${box.email}: ${err.message}`);
      continue;
    }
    const used = new Set();
    for (const r of rows) {
      const f = found.find((x) => !used.has(x.id) && x.from === r.fromEmail.toLowerCase() && norm(x.subject) === norm(r.subject));
      totals.checked++;
      if (!f) {
        if (now - r.sentAt > DAY_MS) { r.status = "missing"; r.checkedAt = now; await r.save(); totals.missing++; }
        continue;
      }
      used.add(f.id);
      r.status = f.folder;
      r.checkedAt = now;
      r.receivedId = f.id;
      r.receivedThreadId = f.threadId;
      r.receivedMessageId = f.messageId;
      try {
        if (f.folder === "spam") {
          await p.rescue(box, f);
          r.receivedId = f.id;
          r.rescued = true;
          totals.rescued++;
        } else {
          await p.open(box, f);
        }
      } catch (err) {
        // Gmail mailboxes connected before the "modify" permission was added can't move messages.
        if (/insufficient|scope|403/i.test(err.message) && box.warmupNote === "") {
          box.warmupNote = "Reconnect this Gmail mailbox so warm-up can move emails out of spam.";
          await box.save();
        }
        console.error(`[warm-up] ${box.email} rescue/open: ${err.message}`);
      }
      totals[f.folder]++;
      if (r.kind === "first" && Math.random() * 100 < settings.warmupReplyRate) r.replyDueAt = new Date(now.getTime() + (20 + Math.random() * 160) * 60000);
      await r.save();
    }
  }
  return totals;
}

// ── 3. Answering ─────────────────────────────────────────────────────────────
async function sendReplies(now = new Date()) {
  const { hour } = ukNow(now);
  if (hour < START_HOUR || hour >= END_HOUR) return { replied: 0 };
  const due = await ColdWarmup.find({ kind: "first", replyDueAt: { $lte: now }, repliedAt: null, status: { $in: ["inbox", "spam"] } }).limit(50);
  let replied = 0;
  for (const r of due) {
    const [box, sender] = await Promise.all([ColdMailbox.findById(r.toMailboxId), ColdMailbox.findById(r.fromMailboxId)]);
    if (!box || !sender || box.status === "error") { r.repliedAt = now; await r.save(); continue; }
    const text = composeReply(box, sender);
    try {
      await providers[kindOf(box)].reply(box, r, text);
      r.repliedAt = now;
      await r.save();
      await ColdWarmup.create({ kind: "reply", fromMailboxId: box._id, toMailboxId: sender._id, fromEmail: box.email, toEmail: sender.email, subject: /^re:/i.test(r.subject) ? r.subject : `Re: ${r.subject}`, sentAt: now });
      replied++;
    } catch (err) {
      console.error(`[warm-up] reply ${box.email} → ${sender.email}: ${err.message}`);
      r.replyDueAt = new Date(now.getTime() + 60 * 60000);
      await r.save();
    }
  }
  return { replied };
}

// ── Numbers for the admin page ───────────────────────────────────────────────
/** Per mailbox, last 7 days: sent, received, inbox, spam, rescued, missing, replies and inbox rate (%). */
async function stats(now = new Date()) {
  const since = new Date(now - 7 * DAY_MS);
  const settings = await getSettings();
  const [boxes, rows] = await Promise.all([ColdMailbox.find({}).lean(), ColdWarmup.find({ sentAt: { $gte: since } }).lean()]);
  const day = ukNow(now).day;
  const { effectiveDailyLimit } = require("./deliverability");
  return {
    enabled: settings.warmupNetwork !== false,
    // Cold emails all active mailboxes may send today (after their warm-up ramp), and when fully warmed.
    coldToday: boxes.filter((b) => b.status === "active").reduce((n, b) => n + effectiveDailyLimit(b, now), 0),
    coldFull: boxes.filter((b) => b.status === "active").reduce((n, b) => n + (b.dailyLimit || 40), 0),
    mailboxes: boxes.map((b) => {
      const id = String(b._id);
      const received = rows.filter((r) => String(r.fromMailboxId) === id && r.status !== "sent");
      const inbox = received.filter((r) => r.status === "inbox").length;
      const spam = received.filter((r) => r.status === "spam").length;
      const missing = received.filter((r) => r.status === "missing").length;
      const landed = inbox + spam + missing;
      return {
        mailboxId: id,
        email: b.email,
        inNetwork: b.warmupEnabled !== false && ["active", "paused"].includes(b.status),
        sentToday: b.warmupDay === day ? b.warmupSentToday || 0 : 0,
        todayTarget: b.warmupEnabled === false ? 0 : warmupTarget(b, settings, now),
        sent7d: rows.filter((r) => String(r.fromMailboxId) === id).length,
        inbox, spam, missing,
        rescued: rows.filter((r) => String(r.toMailboxId) === id && r.rescued).length,
        replies: rows.filter((r) => String(r.fromMailboxId) === id && r.kind === "reply").length,
        inboxRate: landed ? Math.round((inbox / landed) * 100) : null,
        note: b.warmupNote || "",
      };
    }),
  };
}

let running = false;
/** One warm-up round (called every 2 minutes by automationEngine; placement every ~10 minutes). */
async function tick({ check = false } = {}) {
  if (running) return;
  running = true;
  try {
    await sendDue();
    if (check) await checkPlacement();
    await sendReplies();
  } catch (err) {
    console.error("[warm-up]", err.message);
  } finally {
    running = false;
  }
}

module.exports = { tick, sendDue, checkPlacement, sendReplies, stats, warmupTarget, compose, providers, ukNow };
