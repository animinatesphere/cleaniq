// Asks a business's mail server whether likely addresses exist (info@, hello@, enquiries@, a
// director's first name…) — the way Hunter/Apollo confirm emails. Nothing is sent: the conversation
// stops before any message ("RCPT TO" then "QUIT"). Only addresses the server says exist are kept.
// If the server says yes to a made-up address too ("catch-all"), nothing is trusted.
// Needs outgoing port 25; many hosts block it, so a blocked port switches this off for 6 hours.
// Used by "Look again" (utils/lookAgain.js) only. Tests replace `lib`.
const net = require("net");
const dns = require("dns").promises;
const crypto = require("crypto");

const lib = {
  connect: (host, port) => net.createConnection({ host, port }),
  resolveMx: (d) => dns.resolveMx(d),
};

const GUESSES = ["info", "hello", "enquiries", "contact", "office", "admin", "bookings", "sales", "mail", "reception"];
const BIG_PROVIDERS = /^(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|aol|btinternet|sky|talktalk|virginmedia|msn|protonmail|proton)\./i;
let blockedUntil = 0;
let failures = 0;

/** One SMTP conversation. → { exists: [...], catchAll, error } */
function talk(mx, domain, locals, timeout = 12000) {
  return new Promise((resolve) => {
    const out = { exists: [], catchAll: false, error: null };
    let sock;
    try { sock = lib.connect(mx, 25); } catch (err) { resolve({ ...out, error: err.message }); return; }
    let buf = "";
    let step = 0;
    const probe = `${crypto.randomBytes(6).toString("hex")}-nobody@${domain}`;
    const queue = [probe, ...locals.map((l) => `${l}@${domain}`)];
    let asking = null;
    let finished = false;
    const done = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      const result = { ...out, error: error || null };
      // Say goodbye politely, then close (at most 2 seconds later).
      const close = setTimeout(() => { try { sock.destroy(); } catch {} resolve(result); }, 2000);
      sock.once("close", () => { clearTimeout(close); resolve(result); });
      try { sock.end("QUIT\r\n"); } catch { clearTimeout(close); resolve(result); }
    };
    const timer = setTimeout(() => done("timeout"), timeout);
    sock.setEncoding?.("utf8");
    sock.on("error", (err) => { if (finished) { try { sock.destroy(); } catch {} } else done(err.code || err.message); });
    sock.on("data", (chunk) => {
      buf += chunk;
      // A reply is complete when its last line is "NNN text" (not "NNN-text").
      const lines = buf.split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1] || "";
      if (!/^\d{3} /.test(last) || !/\r?\n$/.test(buf)) return;
      buf = "";
      const code = Number(last.slice(0, 3));
      if (step === 0) { if (code !== 220) return done(`greeting ${code}`); step = 1; sock.write("EHLO api.cleaniqservices.com\r\n"); return; }
      if (step === 1) { if (code !== 250) return done(`ehlo ${code}`); step = 2; sock.write("MAIL FROM:<>\r\n"); return; }
      if (step === 2) { if (code !== 250) return done(`mail from ${code}`); step = 3; }
      else if (step === 3) {
        const ok = code === 250 || code === 251;
        if (asking === probe) {
          if (ok) { out.catchAll = true; return done(); }
          if (code >= 400 && code < 500) return done(`busy ${code}`); // greylisting: can't tell
        } else if (ok) out.exists.push(asking);
      }
      asking = queue.shift();
      if (!asking) return done();
      sock.write(`RCPT TO:<${asking}>\r\n`);
    });
  });
}

/**
 * Which of the likely addresses at this domain exist. people: ["Sarah Jones", …] adds sarah@ first.
 * → { emails: [...confirmed], catchAll, checked, reason }
 */
async function confirmEmails(domain, people = []) {
  domain = String(domain || "").toLowerCase().replace(/^www\./, "");
  if (!domain || BIG_PROVIDERS.test(domain)) return { emails: [], checked: false, reason: "not a business domain" };
  if (Date.now() < blockedUntil) return { emails: [], checked: false, reason: "port 25 blocked" };
  let mx;
  try {
    mx = (await lib.resolveMx(domain)).filter((m) => m.exchange && m.exchange !== ".").sort((a, b) => a.priority - b.priority);
  } catch {
    return { emails: [], checked: false, reason: "no mail server" };
  }
  if (!mx.length) return { emails: [], checked: false, reason: "no mail server" };
  const firsts = people.map((p) => String(p).toLowerCase().split(/\s+/)[0]).filter((f) => /^[a-z]{2,20}$/.test(f));
  const locals = [...new Set([...firsts, ...GUESSES])].slice(0, 12);
  const r = await talk(mx[0].exchange, domain, locals);
  if (r.error && /ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|timeout/.test(r.error) && !r.exists.length) {
    // Couldn't even talk to it: if this keeps happening, the host blocks port 25.
    failures++;
    if (failures >= 5) { blockedUntil = Date.now() + 6 * 3600 * 1000; failures = 0; console.warn("[mailbox check] port 25 looks blocked on this server; paused for 6 hours"); }
    return { emails: [], checked: false, reason: r.error };
  }
  failures = 0;
  if (r.catchAll) return { emails: [], checked: true, catchAll: true, reason: "accepts any address" };
  return { emails: r.exists, checked: true, catchAll: false, reason: r.error || "" };
}


const status = () => ({ blocked: Date.now() < blockedUntil });
const reset = () => { blockedUntil = 0; failures = 0; };

module.exports = { confirmEmails, status, reset, lib, GUESSES };
