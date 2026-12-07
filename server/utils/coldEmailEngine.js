const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const { google } = require("googleapis");

const ColdMailbox = require("../models/ColdMailbox");
const ColdContact = require("../models/ColdContact");
const ColdCampaign = require("../models/ColdCampaign");
const ColdSend = require("../models/ColdSend");
const ColdSuppressionList = require("../models/ColdSuppressionList");
const ColdEvent = require("../models/ColdEvent");
const { effectiveDailyLimit, inSendingWindow, nextSendAfter } = require("./deliverability");
const protection = require("./coldProtection");
const { newToken, addTracking } = require("./coldTracking");

// ── Token encryption ──────────────────────────────────────────────────────────

const RAW_KEY =
  process.env.COLD_EMAIL_ENCRYPTION_KEY || "dev_cold_email_key_32chars_pad00";
const ENC_KEY = crypto.createHash("sha256").update(RAW_KEY).digest();

function encrypt(text) {
  if (!text) return "";
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENC_KEY, iv);
  const enc = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

function decrypt(encText) {
  if (!encText) return "";
  const [ivHex, tagHex, encHex] = encText.split(":");
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  const enc = Buffer.from(encHex, "hex");
  const dec = crypto.createDecipheriv("aes-256-gcm", ENC_KEY, iv);
  dec.setAuthTag(tag);
  return Buffer.concat([dec.update(enc), dec.final()]).toString("utf8");
}

// ── Gmail OAuth client ────────────────────────────────────────────────────────

const REDIRECT_URI = `${process.env.BACKEND_URL || "http://localhost:5000"}/api/cold-email/auth/callback`;
const MS_REDIRECT_URI = `${process.env.BACKEND_URL || "http://localhost:5000"}/api/cold-email/auth/microsoft/callback`;

const MS_TOKEN_URL =
  "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const MS_AUTH_URL =
  "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MS_SCOPES =
  "offline_access https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/User.Read";

function buildMsAuthUrl() {
  const p = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID || "",
    response_type: "code",
    redirect_uri: MS_REDIRECT_URI,
    scope: MS_SCOPES,
    response_mode: "query",
    prompt: "consent",
  });
  return `${MS_AUTH_URL}?${p.toString()}`;
}

async function exchangeMsCode(code) {
  const params = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID || "",
    client_secret: process.env.MS_CLIENT_SECRET || "",
    code,
    redirect_uri: MS_REDIRECT_URI,
    grant_type: "authorization_code",
  });
  const res = await fetch(MS_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(
      data.error_description || data.error || "MS token exchange failed",
    );
  return data;
}

async function refreshMsToken(rawRefreshToken) {
  const params = new URLSearchParams({
    client_id: process.env.MS_CLIENT_ID || "",
    client_secret: process.env.MS_CLIENT_SECRET || "",
    refresh_token: rawRefreshToken,
    grant_type: "refresh_token",
    scope: MS_SCOPES,
  });
  const res = await fetch(MS_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });
  const data = await res.json();
  if (!res.ok)
    throw new Error(
      data.error_description || data.error || "MS token refresh failed",
    );
  return data;
}

async function getMsAccessToken(mailbox) {
  const expiry = mailbox.tokenExpiry
    ? new Date(mailbox.tokenExpiry).getTime()
    : 0;
  if (expiry - Date.now() > 5 * 60 * 1000) {
    return decrypt(mailbox.accessToken);
  }
  const raw = decrypt(mailbox.refreshToken);
  if (!raw)
    throw new Error("No Microsoft refresh token — reconnect this mailbox");
  const tokens = await refreshMsToken(raw);
  const update = {
    accessToken: encrypt(tokens.access_token),
    tokenExpiry: new Date(Date.now() + (tokens.expires_in || 3600) * 1000),
  };
  if (tokens.refresh_token) update.refreshToken = encrypt(tokens.refresh_token);
  await ColdMailbox.findByIdAndUpdate(mailbox._id, update);
  return tokens.access_token;
}

function buildOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    REDIRECT_URI,
  );
}

async function getGmailClient(mailbox) {
  const oauth2 = buildOAuth2Client();
  oauth2.setCredentials({
    access_token: decrypt(mailbox.accessToken),
    refresh_token: decrypt(mailbox.refreshToken),
    expiry_date: mailbox.tokenExpiry
      ? mailbox.tokenExpiry.getTime()
      : undefined,
  });

  // Persist refreshed tokens
  oauth2.on("tokens", async (tokens) => {
    const update = {};
    if (tokens.access_token) update.accessToken = encrypt(tokens.access_token);
    if (tokens.expiry_date) update.tokenExpiry = new Date(tokens.expiry_date);
    if (Object.keys(update).length) {
      await ColdMailbox.findByIdAndUpdate(mailbox._id, update);
    }
  });

  return google.gmail({ version: "v1", auth: oauth2 });
}

// ── Gmail send ────────────────────────────────────────────────────────────────

async function sendViaGmail(mailbox, { to, subject, html, text, fromName, unsubUrl }) {
  const gmail = await getGmailClient(mailbox);
  const from = fromName ? `=?UTF-8?B?${Buffer.from(fromName).toString("base64")}?= <${mailbox.email}>` : mailbox.email;

  // A plain-text copy next to the HTML, and one-click unsubscribe headers (Gmail and Yahoo expect
  // both from senders; emails without them are more likely to be filtered).
  const boundary = `cq_${crypto.randomBytes(12).toString("hex")}`;
  const b64 = (s) => Buffer.from(s, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
  const mime = [
    `MIME-Version: 1.0`,
    `From: ${from}`,
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=`,
    ...(unsubUrl ? [`List-Unsubscribe: <${unsubUrl}>`, `List-Unsubscribe-Post: List-Unsubscribe=One-Click`] : []),
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    ``,
    `--${boundary}`,
    `Content-Type: text/plain; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    b64(text || htmlToText(html)),
    `--${boundary}`,
    `Content-Type: text/html; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    b64(html),
    `--${boundary}--`,
  ].join("\r\n");

  const raw = Buffer.from(mime)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

  const result = await gmail.users.messages.send({
    userId: "me",
    requestBody: { raw },
  });

  return result.data;
}

// Microsoft's error as readable text: status, error code and message, plus a hint for new mailboxes.
function graphError(res, body) {
  const code = body?.error?.code || "";
  const msg = body?.error?.message || res.statusText || "";
  let text = [res.status, code, msg].filter(Boolean).join(" ");
  if (res.status >= 500) {
    text += " (Microsoft busy, or a new mailbox still being set up, which can take up to 24 hours; it retries automatically)";
  } else if (/MailboxNotEnabled|MailboxNotFound|not provisioned/i.test(text)) {
    text += " (this Microsoft 365 mailbox isn't ready yet; wait a few hours, then press Retry failed)";
  }
  return text;
}

// ── Microsoft Graph send ──────────────────────────────────────────────────────
// Creates a draft first (so we get message ID + conversationId), then sends it.
async function sendViaOutlook(mailbox, { to, subject, html, fromName }) {
  const accessToken = await getMsAccessToken(mailbox);

  const draft = {
    subject,
    body: { contentType: "HTML", content: html },
    toRecipients: [{ emailAddress: { address: to } }],
    from: { emailAddress: { name: fromName || "", address: mailbox.email } },
  };

  // Step 1 — create draft
  const createRes = await fetch(
    "https://graph.microsoft.com/v1.0/me/messages",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(draft),
    },
  );
  if (!createRes.ok) {
    const err = await createRes.json().catch(() => ({}));
    throw new Error(`MS Graph create: ${graphError(createRes, err)}`);
  }
  const msg = await createRes.json();

  // Step 2 — send
  const sendRes = await fetch(
    `https://graph.microsoft.com/v1.0/me/messages/${msg.id}/send`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!sendRes.ok) {
    const err = await sendRes.json().catch(() => ({}));
    throw new Error(`MS Graph send: ${graphError(sendRes, err)}`);
  }

  return { id: msg.id, conversationId: msg.conversationId };
}

// ── Answering a reply (admin inbox), in the same email thread ─────────────────
async function sendGmailReply(mailbox, { to, subject, text, threadId, inReplyTo, fromName }) {
  const gmail = await getGmailClient(mailbox);
  const from = fromName ? `=?UTF-8?B?${Buffer.from(fromName).toString("base64")}?= <${mailbox.email}>` : mailbox.email;
  const subj = /^re:/i.test(subject) ? subject : `Re: ${subject}`;
  const mime = [
    `MIME-Version: 1.0`,
    `From: ${from}`,
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subj).toString("base64")}?=`,
    ...(inReplyTo ? [`In-Reply-To: ${inReplyTo}`, `References: ${inReplyTo}`] : []),
    `Content-Type: text/plain; charset=UTF-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    Buffer.from(text, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n"),
  ].join("\r\n");
  const raw = Buffer.from(mime).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const result = await gmail.users.messages.send({ userId: "me", requestBody: { raw, ...(threadId ? { threadId } : {}) } });
  return { id: result.data.id, threadId: result.data.threadId };
}

async function sendOutlookReply(mailbox, { messageId, text }) {
  const accessToken = await getMsAccessToken(mailbox);
  const GRAPH = process.env.MS_GRAPH_URL || "https://graph.microsoft.com";
  const res = await fetch(`${GRAPH}/v1.0/me/messages/${messageId}/reply`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ comment: text }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(`Microsoft reply: ${graphError(res, err)}`);
  }
  return { id: "" };
}

// A/B tests: each contact always gets the same version of a step, half A and half B.
function pickVariant(step, contactId, stepIndex) {
  if (!step?.subjectB?.trim() && !step?.bodyB?.trim()) return "A";
  const h = crypto.createHash("md5").update(`${contactId}:${stepIndex}`).digest();
  return h[0] % 2 ? "B" : "A";
}

// ── Template helpers ──────────────────────────────────────────────────────────
// Plain-text version of an email for the text/plain part.
function htmlToText(html) {
  return String(html || "")
    .replace(/<(style|title|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h[1-6]|li)>/gi, "\n")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#847;/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}


// Placeholders, like Apollo: {{first_name}} or {{firstName}}, {{last_name}}, {{full_name}}, {{company}},
// {{email}}, {{domain}}, any imported column (e.g. {{city}}), and a fallback after "|" for when it's
// empty: "Hi {{first_name|there}}". Unknown placeholders become the fallback (or nothing), never "{{…}}".
function personalizeTemplate(template, contact) {
  const norm = (k) => String(k).toLowerCase().replace(/[\s_-]+/g, "");
  const values = {
    firstname: contact.firstName || "",
    lastname: contact.lastName || "",
    fullname: `${contact.firstName || ""} ${contact.lastName || ""}`.trim(),
    name: `${contact.firstName || ""} ${contact.lastName || ""}`.trim(),
    company: contact.company || "",
    email: contact.email || "",
    domain: contact.domain || "",
  };
  const extra = contact.extraFields instanceof Map ? Object.fromEntries(contact.extraFields) : contact.extraFields || {};
  for (const [k, v] of Object.entries(extra)) if (!(norm(k) in values)) values[norm(k)] = String(v ?? "");
  return String(template || "").replace(/\{\{\s*([^}|]+?)\s*(?:\|([^}]*))?\}\}/g, (m, key, fallback) => {
    const v = values[norm(key)];
    return v && v.trim() ? v : (fallback ?? "").trim();
  });
}

function buildEmailHtml(rawBody, unsubUrl, replySubject) {
  // Already a full HTML doc — use as-is
  if (/<html|<!DOCTYPE/i.test(rawBody)) return rawBody;

  // Convert plain text to styled <p> blocks; preserve existing HTML tags
  const hasHtml = /<[a-z][\s\S]*>/i.test(rawBody);
  const content = hasHtml
    ? rawBody
    : rawBody
        .split(/\n/)
        .map((line) => {
          if (!line.trim())
            return `<tr><td style="height:10px;font-size:10px;line-height:10px;">&nbsp;</td></tr>`;
          return `<tr><td style="padding:0 0 6px;color:#1e293b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,Helvetica,sans-serif;font-size:15px;line-height:1.7;">${line}</td></tr>`;
        })
        .join("\n");

  const logoUrl = `${process.env.BACKEND_URL || "https://api.cleaniqservices.com"}/public/images/logo.jpg`;

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<title>Email from cleaniq services</title>
<style>
  body { margin:0; padding:0; -webkit-font-smoothing:antialiased; background:#edf1f7; }
  a { color:#0a6644; text-decoration:none; }
  @media only screen and (max-width:620px) {
    .wrapper { width:100% !important; }
    .inner-cell { padding:28px 20px !important; }
    .header-cell { padding:24px 20px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#edf1f7;">

<!-- Preheader (hidden, shows in inbox preview) -->
<div style="display:none;max-height:0;overflow:hidden;color:#edf1f7;font-size:1px;">
  A message from the cleaniq services team.&nbsp;
  &#847;&nbsp;&#847;&nbsp;&#847;&nbsp;&#847;&nbsp;&#847;&nbsp;&#847;&nbsp;
</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
       style="background:#edf1f7;min-height:100%;">
  <tr>
    <td align="center" style="padding:40px 12px 48px;">

      <!-- Card wrapper -->
      <table class="wrapper" role="presentation" cellpadding="0" cellspacing="0" border="0"
             style="width:600px;max-width:600px;">

        <!-- ── HEADER ── -->
        <tr>
          <td class="header-cell" align="center"
              style="background:#073d27;border-radius:16px 16px 0 0;padding:28px 36px;text-align:center;">

            <!-- Logo image with text fallback -->
            <img src="${logoUrl}"
                 alt="cleaniq services"
                 width="80" height="80"
                 style="display:block;margin:0 auto 12px;width:80px;height:80px;border-radius:14px;object-fit:cover;border:2px solid rgba(255,255,255,0.12);" />

            <p style="margin:0;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:800;letter-spacing:-0.4px;line-height:1.2;">cleaniq services</p>
            <p style="margin:4px 0 0;color:rgba(255,255,255,0.45);font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:0.5px;text-transform:uppercase;">Professional Cleaning Solutions</p>
          </td>
        </tr>

        <!-- Gradient accent bar -->
        <tr>
          <td style="height:4px;background:linear-gradient(90deg,#10b981 0%,#3b82f6 60%,#8b5cf6 100%);font-size:0;line-height:0;">&nbsp;</td>
        </tr>

        <!-- ── BODY ── -->
        <tr>
          <td class="inner-cell"
              style="background:#ffffff;padding:40px 40px 32px;border-left:1px solid #dde5ed;border-right:1px solid #dde5ed;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              ${content}
            </table>
          </td>
        </tr>

        <!-- ── REPLY CTA ── -->
        <tr>
          <td style="background:#ffffff;border-left:1px solid #dde5ed;border-right:1px solid #dde5ed;padding:4px 40px 32px;text-align:center;">
            <a href="mailto:info@cleaniqservices.com?subject=${encodeURIComponent("Re: " + (replySubject || "Your message"))}&body=${encodeURIComponent("Hi,\n\nI received your email and I'm interested in learning more about your cleaning services.\n\nPlease get in touch.\n\nKind regards,")}"
               style="display:inline-block;background:#073d27;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:800;letter-spacing:0.2px;text-decoration:none;padding:14px 32px;border-radius:50px;border:2px solid #0a5c43;">
              &#9993;&nbsp; Yes, I'm Interested — Reply Now
            </a>
            <p style="margin:12px 0 0;color:#94a3b8;font-family:Arial,Helvetica,sans-serif;font-size:11px;line-height:1.5;">
              Clicking this opens your email client with a pre-filled reply to us
            </p>
          </td>
        </tr>

        <!-- Divider before footer -->
        <tr>
          <td style="background:#ffffff;border-left:1px solid #dde5ed;border-right:1px solid #dde5ed;padding:0 40px;">
            <div style="height:1px;background:linear-gradient(90deg,transparent,#e2e8f0 20%,#e2e8f0 80%,transparent);font-size:0;line-height:0;">&nbsp;</div>
          </td>
        </tr>

        <!-- ── FOOTER ── -->
        <tr>
          <td style="background:#f8fafc;border:1px solid #dde5ed;border-top:none;border-radius:0 0 16px 16px;padding:22px 40px 24px;text-align:center;">

            <!-- Brand badge -->
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto 14px;">
              <tr>
                <td style="background:#073d27;border-radius:50px;padding:6px 14px;">
                  <span style="color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:11px;font-weight:800;letter-spacing:0.3px;">cleaniq services</span>
                </td>
              </tr>
            </table>

            <p style="margin:0 0 8px;color:#94a3b8;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;">
              You received this because you're on our outreach list.
            </p>
            <p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#94a3b8;">
              <a href="${unsubUrl}"
                 style="color:#64748b;text-decoration:underline;text-underline-offset:2px;">Unsubscribe</a>
              &nbsp;&nbsp;·&nbsp;&nbsp;
              <a href="https://cleaniqservices.com"
                 style="color:#64748b;text-decoration:none;">cleaniqservices.com</a>
            </p>
          </td>
        </tr>

        <!-- Bottom spacing -->
        <tr>
          <td style="height:24px;font-size:0;line-height:0;">&nbsp;</td>
        </tr>

      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}

function buildPlainEmailHtml(rawBody, unsubUrl) {
  const escapeHtml = (text) =>
    text.replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    })[char]);
  const paragraphs = String(rawBody || "")
    .trim()
    .split(/\r?\n(?:[ \t]*\r?\n)+/)
    .filter(Boolean)
    .map((paragraph) => paragraph.split(/\r?\n/).map(escapeHtml).join("<br>"));
  const content = paragraphs
    .map((paragraph) => `<p style="margin:0 0 12px;">${paragraph}</p>`)
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1e293b;">
${content}
<p style="margin:16px 0 0;font-size:11px;line-height:1.4;color:#94a3b8;">
  <a href="${unsubUrl}" style="color:#64748b;text-decoration:underline;">Unsubscribe</a>
</p>
</body></html>`;
}

// Keep legacy alias used by older code paths
function unsubscribeFooter(url) {
  return `<p style="font-size:11px;color:#94a3b8;text-align:center;margin-top:32px;">
    <a href="${url}" style="color:#64748b;">Unsubscribe</a> · cleaniq services</p>`;
}

// ── Daily counter reset ───────────────────────────────────────────────────────

async function resetDailyCounters() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  await ColdMailbox.updateMany(
    { lastResetDate: { $lt: today } },
    { $set: { sentToday: 0, lastResetDate: new Date() } },
  );
}

// ── Pick available mailbox ────────────────────────────────────────────────────

// Returns { box } when a mailbox may send now, { wait: true } when every mailbox with room today is
// still in its gap between emails, or {} when all of them have reached today's (warm-up) limit.
async function pickMailbox(mailboxIds) {
  const now = new Date();
  const boxes = await ColdMailbox.find({
    _id: { $in: mailboxIds },
    status: "active",
  }).sort({ sentToday: 1 });
  let wait = false;
  for (const box of boxes) {
    if (box.sentToday >= effectiveDailyLimit(box, now)) continue;
    // Claim this mailbox's next slot (only if it's free) so it sends one email per gap.
    const claimed = await ColdMailbox.findOneAndUpdate(
      { _id: box._id, $or: [{ nextSendAt: null }, { nextSendAt: { $lte: now } }] },
      { $set: { nextSendAt: nextSendAfter(now) } },
      { new: true },
    );
    if (claimed) return { box: claimed };
    wait = true;
  }
  return wait ? { wait: true } : {};
}

// ── Schedule next step ────────────────────────────────────────────────────────

async function scheduleNextStep(send, campaign) {
  const nextIdx = send.stepIndex + 1;
  if (nextIdx >= campaign.steps.length) return;
  const nextStep = campaign.steps[nextIdx];

  const base = new Date();
  base.setDate(base.getDate() + (nextStep.waitDays || 1));
  base.setHours(
    9 + Math.floor(Math.random() * 7),
    Math.floor(Math.random() * 60),
    0,
    0,
  );

  // Deduplicate — may already exist if this step was scheduled before
  const exists = await ColdSend.findOne({
    campaignId: send.campaignId,
    contactId: send.contactId,
    stepIndex: nextIdx,
  });
  if (exists) return;

  await ColdSend.create({
    campaignId: send.campaignId,
    contactId: send.contactId,
    contactEmail: send.contactEmail,
    stepIndex: nextIdx,
    status: "pending",
    scheduledAt: base,
  });
}

// ── Process one send ──────────────────────────────────────────────────────────

async function processSingleSend(send) {
  const campaign = await ColdCampaign.findById(send.campaignId);
  if (!campaign) {
    return ColdSend.findByIdAndUpdate(send._id, {
      status: "skipped",
      error: "Campaign not found",
    });
  }

  // Auto-activate scheduled campaigns whose start time has arrived
  if (campaign.status === "scheduled") {
    if (campaign.scheduledStartAt && campaign.scheduledStartAt <= new Date()) {
      campaign.status = "active";
      await campaign.save();
    } else {
      return; // not time yet — leave pending
    }
  }

  // Paused: the email waits (Resume carries on). Only finished/draft campaigns drop their emails.
  if (campaign.status === "paused") return "wait";
  if (campaign.status !== "active") {
    return ColdSend.findByIdAndUpdate(send._id, {
      status: "skipped",
      error: "Campaign not active",
    });
  }

  // Suppressed?
  const suppressed = await ColdSuppressionList.findOne({
    email: send.contactEmail,
  });
  if (suppressed) {
    return ColdSend.findByIdAndUpdate(send._id, {
      status: "skipped",
      error: "Suppressed",
    });
  }

  // Contact still active?
  const contact = await ColdContact.findById(send.contactId);
  if (!contact || contact.status !== "active") {
    return ColdSend.findByIdAndUpdate(send._id, {
      status: "skipped",
      error: "Contact inactive",
    });
  }
  // The address can't receive email (no mail server): skip, so it doesn't bounce and hurt the mailbox.
  if (campaign.skipInvalid !== false && contact.verification?.status === "invalid") {
    await protection.log("invalid", send);
    return ColdSend.findByIdAndUpdate(send._id, {
      status: "skipped",
      error: `Email can't receive mail: ${contact.verification.reason || "invalid"}`,
    });
  }

  // Sending protection: risky addresses, someone already in another campaign, same company too soon.
  const rule = await protection.checkBeforeSend(contact, send);
  if (rule?.skip) return ColdSend.findByIdAndUpdate(send._id, { status: "skipped", error: rule.skip });
  if (rule?.later) return ColdSend.findByIdAndUpdate(send._id, { scheduledAt: rule.later, error: rule.reason });

  // Pick mailbox (warm-up limit + gap between emails)
  const picked = await pickMailbox(campaign.mailboxIds);
  if (picked.wait) return "wait"; // a mailbox frees up in a few minutes; stays pending
  const mailbox = picked.box;
  if (!mailbox) {
    // Every mailbox has reached today's limit: defer to tomorrow
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(
      9 + Math.floor(Math.random() * 6),
      Math.floor(Math.random() * 60),
      0,
      0,
    );
    return ColdSend.findByIdAndUpdate(send._id, { scheduledAt: tomorrow });
  }

  const step = campaign.steps[send.stepIndex];
  if (!step) {
    return ColdSend.findByIdAndUpdate(send._id, {
      status: "skipped",
      error: "Step missing",
    });
  }

  const variant = pickVariant(step, send.contactId, send.stepIndex);
  const subject = personalizeTemplate(variant === "B" && step.subjectB?.trim() ? step.subjectB : step.subject, contact);
  const body = personalizeTemplate(variant === "B" && step.bodyB?.trim() ? step.bodyB : step.body, contact);
  const trackToken = newToken();

  const unsubToken = jwt.sign(
    { email: contact.email, campaignId: send.campaignId.toString() },
    process.env.JWT_SECRET || "cleaniq_jwt_secret",
    { expiresIn: "90d" },
  );
  const unsubUrl = `${process.env.BACKEND_URL || "http://localhost:5000"}/api/cold-email/unsubscribe/${unsubToken}`;
  const fullHtml = addTracking(
    campaign.emailStyle === "plain"
      ? buildPlainEmailHtml(body, unsubUrl)
      : buildEmailHtml(body, unsubUrl, subject),
    trackToken,
    { opens: campaign.trackOpens !== false, clicks: campaign.trackClicks !== false },
  );

  // ── Dry-run mode ──────────────────────────────────────────────────────────
  if (process.env.COLD_EMAIL_DRY_RUN === "true") {
    console.log(
      `[COLD EMAIL DRY RUN] → ${contact.email} | Step ${send.stepIndex + 1} | Subject: "${subject}"`,
    );
    await ColdSend.findByIdAndUpdate(send._id, {
      status: "sent",
      sentAt: new Date(),
      mailboxId: mailbox._id,
      variant,
      trackToken,
    });
    await ColdMailbox.findByIdAndUpdate(mailbox._id, {
      $inc: { sentToday: 1 },
    });
    await ColdCampaign.findByIdAndUpdate(send.campaignId, {
      $inc: { "stats.sent": 1 },
    });
    await afterSent(send, mailbox, variant);
    await scheduleNextStep(send, campaign);
    return;
  }

  // ── Real send — route based on provider ──────────────────────────────────
  const sendOpts = {
    to: contact.email,
    subject,
    html: fullHtml,
    text: `${campaign.emailStyle === "plain" ? body.trim() : htmlToText(fullHtml)}\n\nUnsubscribe: ${unsubUrl}`,
    fromName: campaign.fromName || "",
    unsubUrl,
  };
  let result;
  try {
    result =
      mailbox.provider === "outlook" ? await sendViaOutlook(mailbox, sendOpts)
      : mailbox.provider === "smtp" ? await require("./coldSmtp").sendViaSmtp(mailbox, sendOpts)
      : await sendViaGmail(mailbox, sendOpts);
  } catch (err) {
    err.mailboxId = mailbox._id;
    // The mailbox's sign-in is broken: it's not this person's fault, so their email waits.
    if (protection.isSignInError(`${err.message} ${err.response?.data?.error || ""} ${err.code || ""}`)) err.signIn = true;
    throw err;
  }

  await ColdSend.findByIdAndUpdate(send._id, {
    status: "sent",
    sentAt: new Date(),
    mailboxId: mailbox._id,
    variant,
    trackToken,
    gmailMessageId: result.id,
    gmailThreadId:
      mailbox.provider === "outlook" ? result.conversationId : result.threadId,
  });
  await ColdMailbox.findByIdAndUpdate(mailbox._id, { $inc: { sentToday: 1 } });
  await ColdCampaign.findByIdAndUpdate(send.campaignId, {
    $inc: { "stats.sent": 1 },
  });
  await afterSent(send, mailbox, variant);
  await scheduleNextStep(send, campaign);
}

// Activity log + contact stage after an email goes out.
async function afterSent(send, mailbox, variant) {
  await ColdEvent.create({ type: "sent", sendId: send._id, campaignId: send.campaignId, contactId: send.contactId, mailboxId: mailbox._id, stepIndex: send.stepIndex, variant });
  await ColdContact.updateOne({ _id: send.contactId, stage: { $in: ["new", null] } }, { stage: "contacted" });
  await ColdContact.updateOne({ _id: send.contactId }, { lastActivityAt: new Date() });
}

// ── Main send processor ───────────────────────────────────────────────────────

// Errors worth retrying: the connection dropped, timed out, or Microsoft/Google were busy.
const MAX_RETRIES = 3;
function isTemporaryError(message = "") {
  return /fetch failed|ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|socket hang up|UND_ERR|network|timeout|\b(429|500|502|503|504)\b|throttl|try again|ServiceUnavailable|TooManyRequests|backendError|rateLimitExceeded/i.test(message);
}

// What to do when sending one email throws.
async function handleSendError(send, err) {
  // Node's "fetch failed" hides the real reason (e.g. ECONNRESET) in err.cause — keep it.
  const cause = err.cause ? `: ${err.cause.code || err.cause.message || err.cause}` : "";
  const reason = `${err.message}${cause}`;
  console.error(`Cold send error (${send.contactEmail}):`, reason);
  const attempts = (send.attempts || 0) + 1;
  if (err.signIn || protection.isSignInError(reason)) {
    // Mark the mailbox "Reconnect needed" (it's skipped until fixed); this email waits.
    await protection.markSignInBroken(err.mailboxId || send.mailboxId, reason);
    await ColdSend.findByIdAndUpdate(send._id, {
      status: "pending",
      error: "Waiting: the mailbox needs reconnecting (see Mailboxes)",
      scheduledAt: new Date(Date.now() + 30 * 60 * 1000),
    });
    return;
  }
  if (isTemporaryError(reason) && attempts <= MAX_RETRIES) {
    // Brief network/Microsoft/Google outage: try again in 10 minutes instead of failing.
    await ColdSend.findByIdAndUpdate(send._id, {
      status: "pending",
      attempts,
      error: `Retrying (${attempts}/${MAX_RETRIES}) after: ${reason}`,
      scheduledAt: new Date(Date.now() + 10 * 60 * 1000),
    });
    return;
  }
  await ColdSend.findByIdAndUpdate(send._id, {
    status: "failed",
    attempts,
    error: reason,
  });
}

let sendRunning = false;

async function processColdEmailSends() {
  if (sendRunning) return;
  sendRunning = true;
  try {
    await resetDailyCounters();

    // Only send Monday–Friday, 8am–6pm UK time, like a person at work (unless turned off in
    // Protection). Due emails wait until then.
    if ((await protection.getSettings()).businessHoursOnly !== false && !inSendingWindow()) return;

    const now = new Date();
    // Paused campaigns' emails stay pending and aren't looked at (so they don't block the queue).
    const paused = await ColdCampaign.find({ status: "paused" }).distinct("_id");
    const pending = await ColdSend.find({
      status: "pending",
      scheduledAt: { $lte: now },
      ...(paused.length ? { campaignId: { $nin: paused } } : {}),
    })
      .sort({ scheduledAt: 1 })
      .limit(150)
      .lean();

    // One at a time: each mailbox sends one email, then waits 4–9 minutes (see pickMailbox).
    // When a campaign's mailboxes are all waiting, its other emails stay pending for the next run
    // (every 2 minutes); other campaigns carry on.
    const waiting = new Set();
    for (const send of pending) {
      if (waiting.has(String(send.campaignId))) continue;
      try {
        const result = await processSingleSend(send);
        if (result === "wait") waiting.add(String(send.campaignId));
      } catch (err) {
        await handleSendError(send, err);
      }
    }
  } finally {
    sendRunning = false;
  }
}

// ── Reply detection ───────────────────────────────────────────────────────────

// Replies, bounces and out-of-office messages: see utils/coldInbox.js.
async function detectReplies() {
  return require("./coldInbox").scanAllMailboxes();
}

// Decode Gmail base64url safely
function b64Decode(data) {
  if (!data) return "";
  try {
    // Gmail uses base64url (- and _ instead of + and /)
    const std = data.replace(/-/g, "+").replace(/_/g, "/");
    return Buffer.from(std, "base64").toString("utf8");
  } catch {
    return "";
  }
}

// Recursively search MIME parts for text content
function extractGmailBody(payload, depth = 0) {
  if (!payload || depth > 6) return "";

  // Direct body data (simple messages)
  if (payload.body?.data) {
    const text = b64Decode(payload.body.data);
    if (text.trim()) return text;
  }

  if (!payload.parts) return "";

  // Search text/plain parts first (most reliable for reply content)
  for (const part of payload.parts) {
    if (part.mimeType === "text/plain" && part.body?.data) {
      const text = b64Decode(part.body.data);
      if (text.trim()) return text;
    }
  }

  // Recursively search nested multipart containers
  for (const part of payload.parts) {
    if (part.mimeType?.startsWith("multipart/")) {
      const nested = extractGmailBody(part, depth + 1);
      if (nested) return nested;
    }
  }

  // Fall back to text/html (strip tags)
  for (const part of payload.parts) {
    if (part.mimeType === "text/html" && part.body?.data) {
      const html = b64Decode(part.body.data);
      if (html.trim()) {
        return html
          .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
          .replace(/<[^>]+>/g, " ")
          .replace(/&nbsp;/g, " ")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/[ \t]{2,}/g, " ")
          .replace(/\n{3,}/g, "\n\n")
          .trim();
      }
    }
  }

  return "";
}

// ── Exports ───────────────────────────────────────────────────────────────────

module.exports = {
  encrypt,
  decrypt,
  buildPlainEmailHtml,
  htmlToText,
  isTemporaryError,
  buildOAuth2Client,
  buildMsAuthUrl,
  exchangeMsCode,
  processColdEmailSends,
  processSingleSend,
  detectReplies,
  getGmailClient,
  getMsAccessToken,
  extractGmailBody,
  sendViaGmail,
  sendViaOutlook,
  sendGmailReply,
  sendOutlookReply,
  personalizeTemplate,
  pickVariant,
  handleSendError,
  REDIRECT_URI,
  MS_REDIRECT_URI,
};
