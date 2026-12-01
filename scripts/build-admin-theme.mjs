// Builds src/admin/admin-theme.css: the admin's professional light and dark themes.
// Admin pages use utility classes like bg-[#0B2D22], text-white/40 and border-white/10. This reads
// every admin file, finds those classes and points them at a small set of theme colours, so all
// pages share one design. Run it again after adding classes of that kind:
//   node scripts/build-admin-theme.mjs
import fs from "node:fs";
import path from "node:path";

const DIR = "src/admin";
const files = fs.readdirSync(DIR, { recursive: true }).filter((f) => /\.(jsx|js)$/.test(f)).map((f) => path.join(DIR, f));
const classes = new Set();
for (const f of files) for (const m of fs.readFileSync(f, "utf8").matchAll(/(?:[a-z-]+(?:\/[a-z]+)?:)*(?:bg|text|border|divide|ring|from|via|to|placeholder)-(?:white|\[#[0-9A-Fa-f]{6}\]|(?:emerald|green|amber|yellow|orange|rose|red|blue|sky|cyan|indigo|violet|purple|pink|teal|lime|fuchsia)-(?:100|200|300|400))(?:\/(?:\[[0-9.]+\]|[0-9]+))?/g)) classes.add(m[0]);

const esc = (c) => c.replace(/[^\w-]/g, "\\$&");
const VARIANT = { hover: ":hover", focus: ":focus", "focus-within": ":focus-within", "focus-visible": ":focus-visible", active: ":active", disabled: ":disabled" };
const R = '[data-admin-theme]';
const alpha = (s) => (!s ? 100 : s.startsWith("[") ? Number(s.slice(1, -1)) * 100 : Number(s));
const PAGE = ["061A13", "0A0F1C", "060D09", "040807"];
const INSET = ["071D16", "071E16", "071B14", "080F0B", "0A1510", "0A1F16"];
const dark = (hex, limit = 62) => { const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)); return 0.3 * r + 0.59 * g + 0.11 * b < limit; };
const surface = (hex) => (PAGE.includes(hex) ? "--a-page" : INSET.includes(hex) ? "--a-inset" : "--a-card");

const out = [], light = [];
for (const c of [...classes].sort()) {
  const parts = c.split(":");
  const u = parts.pop();
  if (parts.some((p) => !VARIANT[p] && !["group-hover", "placeholder", "sm", "md", "lg", "xl"].includes(p.replace(/\/.*/, "")))) continue;
  if (parts.some((p) => ["sm", "md", "lg", "xl"].includes(p))) continue;
  const m = u.match(/^(bg|text|border|divide|ring|placeholder)-(white|\[#([0-9A-Fa-f]{6})\]|([a-z]+)-(\d+))(?:\/(.+))?$/);
  if (!m) continue;
  const [, prop, , hexRaw, hue, , op] = m;
  const a = alpha(op), hex = hexRaw?.toUpperCase();
  let sel = "." + esc(c);
  if (parts.includes("group-hover")) sel = `.group:hover ${sel}`;
  for (const p of parts) if (VARIANT[p]) sel += VARIANT[p];
  if (parts.includes("placeholder") || prop === "placeholder") sel += "::placeholder";
  const full = `${R} ${sel}`;
  let decl = null;
  if (hue) {
    // Light tints of colour are unreadable on white: use the dark shade there.
    if (prop === "text" || prop === "placeholder") light.push(`[data-admin-theme="light"] ${sel} { color: var(--color-${hue}-700) !important; }`);
    continue;
  }
  if (hex) {
    if (!dark(hex)) continue;
    if (prop === "bg") decl = `background-color: var(${surface(hex)}) !important`;
    if (prop === "border" ) decl = `border-color: var(--a-line) !important`;
    if (prop === "text" && dark(hex)) continue;
  } else if (prop === "text" || prop === "placeholder") {
    if (a === 100 && !op) { (parts.length ? out : out).push(`${full} { color: var(--a-1) !important; }`); continue; }
    decl = `color: var(${a >= 80 ? "--a-1" : a >= 55 ? "--a-2" : a >= 30 ? "--a-3" : "--a-4"}) !important`;
  } else if (prop === "bg") {
    if (!op) continue; // solid white stays white (documents, previews)
    decl = `background-color: var(${a <= 3 ? "--a-w1" : a <= 5 ? "--a-w2" : a <= 8 ? "--a-w3" : a <= 12 ? "--a-w4" : a <= 30 ? "--a-w5" : "--a-w6"}) !important`;
  } else if (prop === "border" || prop === "ring") {
    if (!op) continue;
    decl = `${prop === "ring" ? "--tw-ring-color" : "border-color"}: var(${a <= 12 ? "--a-line" : "--a-line2"}) !important`;
  } else if (prop === "divide") {
    out.push(`${R} .${esc(c)} > * { border-color: var(--a-line) !important; }`);
    continue;
  }
  if (decl) out.push(`${full} { ${decl}; }`);
}

// Areas with a strong or dark background of their own (buttons, document previews) keep white text.
const inline = new Set();
for (const f of files) for (const m of fs.readFileSync(f, "utf8").matchAll(/background(?:Color)?: ?["']#([0-9A-Fa-f]{6})["']/g)) {
  if (dark(m[1].toUpperCase(), 125)) inline.add([0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).join(", "));
}
const HUES = ["emerald", "green", "rose", "red", "blue", "sky", "indigo", "violet", "purple", "orange", "amber", "teal", "cyan", "pink"];
const SOLID = [...HUES.flatMap((h) => [500, 600, 700, 800, 900].map((n) => `.bg-${h}-${n}`)),
  ...["slate", "gray", "zinc", "neutral"].flatMap((h) => [600, 700, 800, 900, 950].map((n) => `.bg-${h}-${n}`)),
  ".bg-primary", ".bg-primary-dark", ".bg-black", ...["10B981", "059669", "0A5C43", "0F6B4C", "036847", "0078D4", "106EBE", "1877F2"].map((h) => `.bg-\\[\\#${h}\\]`),
  ...["from-emerald", "from-rose", "from-blue", "from-violet", "from-indigo", "from-primary"].map((c) => `[class*="bg-gradient"][class*="${c}"]:not([class*="/"])`),
  ...[...inline].map((rgb) => `[style*="background: rgb(${rgb})"], [style*="background-color: rgb(${rgb})"]`)];
const solid = SOLID.join(", ");

fs.writeFileSync("src/admin/admin-theme.css", `/* GENERATED by scripts/build-admin-theme.mjs — change that file, not this one. */
[data-admin-theme] {
  --radius-lg: 7px; --radius-xl: 8px; --radius-2xl: 12px; --radius-3xl: 12px; --radius-4xl: 12px;
  --font-weight-black: 700; --font-weight-extrabold: 700; --font-weight-bold: 600;
  --tracking-widest: 0.04em; --tracking-wider: 0.02em; --tracking-wide: 0.01em;
}
[data-admin-theme="light"] {
  --a-page: #f5f7f6; --a-card: #ffffff; --a-inset: #f8faf9;
  --a-line: #e2e8e5; --a-line2: #c9d3ce;
  --a-1: #14211b; --a-2: #37473f; --a-3: #56655d; --a-4: #69776f;
  --a-w1: rgba(16, 40, 30, 0.02); --a-w2: rgba(16, 40, 30, 0.035); --a-w3: rgba(16, 40, 30, 0.055);
  --a-w4: rgba(16, 40, 30, 0.08); --a-w5: rgba(16, 40, 30, 0.14); --a-w6: rgba(16, 40, 30, 0.3);
  --a-shadow: 0 1px 2px rgba(16, 40, 30, 0.06); --a-accent: #047857; --a-accent-bg: #e7f5ee;
  color-scheme: light;
}
[data-admin-theme="dark"] {
  --a-page: #0e1312; --a-card: #171d1b; --a-inset: #121817;
  --a-line: #27302d; --a-line2: #3a4642;
  --a-1: #eef3f0; --a-2: #c3cec8; --a-3: #9caaa3; --a-4: #84928b;
  --a-w1: rgba(255, 255, 255, 0.02); --a-w2: rgba(255, 255, 255, 0.04); --a-w3: rgba(255, 255, 255, 0.06);
  --a-w4: rgba(255, 255, 255, 0.09); --a-w5: rgba(255, 255, 255, 0.16); --a-w6: rgba(255, 255, 255, 0.35);
  --a-shadow: none; --a-accent: #34d399; --a-accent-bg: rgba(16, 185, 129, 0.14);
  color-scheme: dark;
}

/* Small print people couldn't read */
[data-admin-theme] .text-\\[8px\\], [data-admin-theme] .text-\\[9px\\], [data-admin-theme] .text-\\[10px\\] { font-size: 11px !important; }
[data-admin-theme] .text-\\[11px\\] { font-size: 12px !important; }
[data-admin-theme] :is(.rounded-\\[32px\\], .rounded-\\[28px\\], .rounded-\\[24px\\], .rounded-\\[20px\\]) { border-radius: 12px !important; }

${out.join("\n")}

/* Dark gradients become plain surfaces */
[data-admin-theme] :is([class*="from-[#0"], [class*="bg-[linear-gradient(135deg,rgba"], [class*="bg-[radial-gradient"]) { background-image: none !important; background-color: var(--a-card) !important; }
[data-admin-theme] [class*="bg-[linear-gradient(120deg"] { background-image: none !important; }

/* Form fields */
[data-admin-theme] select { background-color: var(--a-card); color: var(--a-1); color-scheme: inherit; }
[data-admin-theme] select option { background-color: var(--a-card); color: var(--a-1); }
[data-admin-theme] input:not([type="checkbox"]):not([type="radio"]), [data-admin-theme] textarea { color: var(--a-1); }
[data-admin-theme] input::placeholder, [data-admin-theme] textarea::placeholder { color: var(--a-4) !important; opacity: 1; }
[data-admin-theme] input[type="checkbox"], [data-admin-theme] input[type="radio"] { accent-color: #059669; }
[data-admin-theme] .adm-main :is(a, button, input, select, textarea):focus-visible { outline: 2px solid #10b981; outline-offset: 1px; }

/* Readable colours on white */
${light.join("\n")}

/* White text stays white on strong and dark colours */
[data-admin-theme] :is(${solid}) { --a-1: #fff; --a-2: rgba(255, 255, 255, 0.88); --a-3: rgba(255, 255, 255, 0.74); --a-4: rgba(255, 255, 255, 0.62); --a-line: rgba(255, 255, 255, 0.2); }
${HUES.map((h) => `[data-admin-theme="light"] :is(${solid}) :is(.text-${h}-200, .text-${h}-300, .text-${h}-400) { color: var(--color-${h}-300) !important; }`).join("\n")}
[data-admin-theme] [class*="hover:bg-emerald-"].hover\\:text-white:hover,
[data-admin-theme] [class*="hover:bg-rose-5"].hover\\:text-white:hover { color: #fff !important; }

/* One size for page titles, even page edges, soft shadows */
[data-admin-theme] .adm-page h1 { font-size: 24px !important; line-height: 1.25 !important; font-weight: 600 !important; }
[data-admin-theme] .adm-page > :is(.p-6, .p-8, .min-h-screen, [class*="sm:p-6"]) { padding: 0 !important; min-height: 0; max-width: none; background: transparent !important; }
[data-admin-theme] .adm-page [class*="shadow-["] { box-shadow: var(--a-shadow) !important; }
`);
console.log(`${classes.size} classes found, ${out.length + light.length} rules written`);
