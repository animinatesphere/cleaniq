// Warm-up network with a fake mail world: mailboxes email each other, spam is rescued to the inbox,
// answers go back, limits and quiet hours are kept, and the admin numbers add up.
const test = require("node:test");
const assert = require("node:assert/strict");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const mongoose = require("mongoose");

const warmup = require("../../utils/coldWarmup");
const ColdMailbox = require("../../models/ColdMailbox");
const ColdWarmup = require("../../models/ColdWarmup");
const ColdSettings = require("../../models/ColdSettings");

// Fake mail: every message lands in the receiver's inbox, except mail from spammy.co.uk → spam.
let mail = [];
let seq = 0;
const replies = [];
const fake = {
  async send(box, m) { mail.push({ id: String(++seq), to: m.to, from: box.email, subject: m.subject, text: m.text, folder: box.email.endsWith("@spammy.co.uk") ? "spam" : "inbox", unread: true }); },
  async reply(box, r, text) { replies.push({ from: box.email, to: r.fromEmail, subject: r.subject, text, inReplyTo: r.receivedMessageId }); },
  async find(box, senders) {
    return mail.filter((x) => x.to === box.email && senders.includes(x.from)).map((x) => ({ id: x.id, from: x.from, subject: x.subject, folder: x.folder, messageId: `<${x.id}@test>`, threadId: x.id, unread: x.unread }));
  },
  async rescue(box, f) { const m = mail.find((x) => x.id === f.id); m.folder = "inbox"; m.unread = false; m.important = true; },
  async open(box, f) { mail.find((x) => x.id === f.id).unread = false; },
};
warmup.providers.smtp = fake;

let mongod;
// Tuesday 8 December 2026, 10:00 UK (GMT).
const T = new Date("2026-12-08T10:00:00Z");
const at = (mins) => new Date(T.getTime() + mins * 60000);

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri() + "warmup");
  const created = new Date(T.getTime() - 4 * 864e5); // day 5 of warm-up → 2 + 4×2 = 10 a day
  await ColdMailbox.create([
    { email: "amy@first.co.uk", provider: "smtp", fromName: "Amy Jones", createdAt: created },
    { email: "ben@second.co.uk", provider: "smtp", createdAt: created },
    { email: "cara@spammy.co.uk", provider: "smtp", createdAt: created },
    { email: "off@first.co.uk", provider: "smtp", warmupEnabled: false, createdAt: created },
    { email: "broken@first.co.uk", provider: "smtp", status: "error", createdAt: created },
  ]);
  await ColdSettings.create({ key: "main", warmupReplyRate: 100 });
  require("../../utils/coldProtection").saveSettings({}); // clears the settings cache
});
test.after(async () => { await mongoose.disconnect(); await mongod.stop(); });

test("each mailbox in the network sends one, to someone on another domain; others are left out", async () => {
  const r = await warmup.sendDue(T);
  assert.equal(r.sent, 3);
  const rows = await ColdWarmup.find();
  assert.deepEqual(rows.map((x) => x.fromEmail).sort(), ["amy@first.co.uk", "ben@second.co.uk", "cara@spammy.co.uk"]);
  for (const x of rows) {
    assert.notEqual(x.fromEmail, x.toEmail);
    assert.notEqual(x.fromEmail.split("@")[1], x.toEmail.split("@")[1], "prefers another domain");
    assert.ok(!["off@first.co.uk", "broken@first.co.uk"].includes(x.toEmail));
  }
  assert.match(mail[0].text, /^(Hi|Hello|Hi there|Morning) \w+,\n\n/);
  // Straight away again: each mailbox waits for its next slot.
  assert.equal((await warmup.sendDue(at(1))).sent, 0);
});

test("no warm-up at night", async () => {
  assert.equal((await warmup.sendDue(new Date("2026-12-08T22:30:00Z"))).sent, 0);
  assert.equal((await warmup.sendDue(new Date("2026-12-08T05:00:00Z"))).sent, 0);
});

test("the receiver finds them, rescues spam to the inbox and opens the rest", async () => {
  const r = await warmup.checkPlacement(at(5));
  assert.equal(r.checked, 3);
  assert.equal(r.spam, 1);
  assert.equal(r.rescued, 1);
  assert.equal(r.inbox, 2);
  const fromCara = mail.find((m) => m.from === "cara@spammy.co.uk");
  assert.equal(fromCara.folder, "inbox");
  assert.equal(fromCara.important, true);
  assert.ok(mail.every((m) => !m.unread), "all opened");
  const row = await ColdWarmup.findOne({ fromEmail: "cara@spammy.co.uk" });
  assert.equal(row.status, "spam");
  assert.equal(row.rescued, true);
  assert.ok(row.replyDueAt, "reply rate 100% → every one gets an answer");
});

test("answers go back in the thread and are tracked too", async () => {
  assert.equal((await warmup.sendReplies(at(20))).replied, 0, "not due yet");
  const r = await warmup.sendReplies(at(200));
  assert.equal(r.replied, 3);
  assert.ok(replies.every((x) => x.inReplyTo && x.text.length > 10));
  assert.equal(await ColdWarmup.countDocuments({ kind: "reply" }), 3);
  assert.equal((await warmup.sendReplies(at(400))).replied, 0, "answered once only");
});

test("stops at the day's limit", async () => {
  let total = 0;
  for (let m = 2; m < 11 * 60 - 1; m += 2) total += (await warmup.sendDue(at(m))).sent;
  const boxes = await ColdMailbox.find({ email: { $in: ["amy@first.co.uk", "ben@second.co.uk", "cara@spammy.co.uk"] } });
  for (const b of boxes) assert.ok(b.warmupSentToday <= 10, `${b.email} sent ${b.warmupSentToday}`);
  assert.ok(boxes.every((b) => b.warmupSentToday >= 8), "spread over the day but still reaches the target");
});

test("admin numbers: inbox rate per sender and cold capacity", async () => {
  const s = await warmup.stats(at(5));
  const cara = s.mailboxes.find((m) => m.email === "cara@spammy.co.uk");
  const amy = s.mailboxes.find((m) => m.email === "amy@first.co.uk");
  assert.equal(cara.spam, 1);
  assert.equal(cara.inboxRate, 0);
  assert.equal(amy.inboxRate, 100);
  assert.equal(s.mailboxes.find((m) => m.email === "off@first.co.uk").inNetwork, false);
  assert.equal(s.coldFull, 4 * 40, "4 active mailboxes × 40");
  assert.ok(s.coldToday > 0 && s.coldToday <= s.coldFull);
});

test("turned off in settings → nothing is sent", async () => {
  await require("../../utils/coldProtection").saveSettings({ warmupNetwork: false });
  assert.equal((await warmup.sendDue(new Date("2026-12-09T10:00:00Z"))).sent, 0);
});
