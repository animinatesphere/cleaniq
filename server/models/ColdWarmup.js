// One warm-up email between two of our own cold email mailboxes (utils/coldWarmup.js).
// The receiving mailbox checks where it landed (inbox or spam), moves it out of spam, opens it and
// sometimes answers, which teaches Gmail/Microsoft that these mailboxes send wanted email.
const mongoose = require("mongoose");

const coldWarmupSchema = new mongoose.Schema({
  fromMailboxId: { type: mongoose.Schema.Types.ObjectId, ref: "ColdMailbox", index: true },
  toMailboxId: { type: mongoose.Schema.Types.ObjectId, ref: "ColdMailbox", index: true },
  fromEmail: String,
  toEmail: String,
  subject: String,
  kind: { type: String, enum: ["first", "reply"], default: "first" },
  sentAt: { type: Date, default: () => new Date() },
  // sent → inbox | spam (found by the receiver) | missing (not found after a day)
  status: { type: String, enum: ["sent", "inbox", "spam", "missing"], default: "sent", index: true },
  rescued: { type: Boolean, default: false }, // moved from spam to the inbox
  checkedAt: Date,
  // The message as the receiver sees it (for answering in the same thread).
  receivedId: String,
  receivedThreadId: String,
  receivedMessageId: String,
  replyDueAt: Date,
  repliedAt: Date,
});
coldWarmupSchema.index({ toMailboxId: 1, status: 1, sentAt: -1 });
coldWarmupSchema.index({ sentAt: 1 }, { expireAfterSeconds: 60 * 864e2 }); // keep 60 days

module.exports = mongoose.model("ColdWarmup", coldWarmupSchema);
