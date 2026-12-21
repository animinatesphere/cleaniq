// The drawn cleaning objects (bucket, sponge, spray, quote), the same drawings as the customer app.
const ART = {
  bucket: `<path d="M24 46C26 10 76 8 78 44" fill="none" stroke="#7b8a83" stroke-width="4" stroke-linecap="round"/><path d="M32 40q6-16 20-12 14-8 20 12z" fill="#fff"/><circle cx="44" cy="34" r="8" fill="#e8f6ff"/><circle cx="60" cy="30" r="7" fill="#d7effd"/><path d="M18 42h66l-8 46q-1 6-7 6H33q-6 0-7-6z" fill="#17976b"/><path d="M62 42h22l-8 46q-1 6-7 6H56q8-20 6-52z" fill="#0f6b4c"/><rect x="14" y="37" width="74" height="10" rx="5" fill="#2bb583"/><path d="M27 40h24l3 34q-7 5-13 0-6 5-11 0z" fill="#ffd24a"/><path d="M34 40l2 34M43 40l2 34" stroke="#f0a92b" stroke-width="3.5"/>`,
  sponge: `<circle cx="26" cy="24" r="9" fill="#bfe6fb"/><circle cx="23" cy="21" r="3" fill="#fff"/><circle cx="76" cy="17" r="6" fill="#bfe6fb"/><circle cx="46" cy="14" r="5" fill="#d7effd"/><g transform="rotate(-9 50 60)"><rect x="14" y="38" width="72" height="30" rx="9" fill="#ffd24a"/><path d="M14 62h72v16q0 8-8 8H22q-8 0-8-8z" fill="#17976b"/><path d="M14 76h72v2q0 8-8 8H22q-8 0-8-8z" fill="#0f6b4c"/><g fill="#eeb32c"><circle cx="27" cy="48" r="3.5"/><circle cx="42" cy="56" r="2.5"/><circle cx="54" cy="46" r="4"/><circle cx="70" cy="54" r="3"/><circle cx="77" cy="45" r="2"/></g></g>`,
  spray: `<path d="M56 46h30v40q0 7-7 7H63q-7 0-7-7z" fill="#ff8a5c"/><path d="M76 46h10v40q0 7-7 7h-6q4-20 3-47z" fill="#e66a3c"/><rect x="62" y="32" width="18" height="16" rx="3" fill="#fff"/><rect x="60" y="28" width="22" height="9" rx="4" fill="#e66a3c"/><path d="M18 48q0-9 10-12h10q10 3 10 12v38q0 7-7 7H25q-7 0-7-7z" fill="#58b8ec"/><path d="M38 36q10 3 10 12v38q0 7-7 7h-7q6-26 4-57z" fill="#2f93cb"/><rect x="27" y="24" width="12" height="13" fill="#10201a"/><path d="M16 11h27q6 0 6 7v7H27v-6H16z" fill="#17976b"/><path d="M23 22q-2 8-7 11" stroke="#0f6b4c" stroke-width="4" fill="none" stroke-linecap="round"/><rect x="23" y="56" width="20" height="20" rx="4" fill="#fff"/><path d="M33 60v12M27 66h12" stroke="#17976b" stroke-width="3"/><g fill="#9bd7f7"><circle cx="9" cy="9" r="2.5"/><circle cx="5" cy="16" r="2.5"/><circle cx="10" cy="21" r="2"/></g>`,
  quote: `<g transform="rotate(7 50 54)"><rect x="20" y="20" width="58" height="72" rx="8" fill="#17976b"/><rect x="26" y="29" width="46" height="57" rx="4" fill="#fff"/><rect x="36" y="14" width="26" height="14" rx="5" fill="#10201a"/><path d="M33 43l4 4 7-8M33 58l4 4 7-8M33 73l4 4 7-8" stroke="#17976b" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M50 44h15M50 59h15M50 74h11" stroke="#cfdad5" stroke-width="4" stroke-linecap="round"/></g><circle cx="78" cy="78" r="16" fill="#ffd24a"/><path d="M84 71q-9-5-10 3v12h11M70 79h10" stroke="#3c2c00" stroke-width="3.4" fill="none" stroke-linecap="round"/>`,
};

/** Which drawing and background colour go with a service. */
export function artFor(service) {
  const n = String(service?.label || service?.name || service?.id || service || "");
  if (service?.oneOff || /one.?off/i.test(n)) return { art: "sponge", bg: "#FFE3D6" };
  if (/deep|move|tenancy/i.test(n)) return { art: "spray", bg: "#FFF0C2" };
  if (/office|commercial/i.test(n)) return { art: "spray", bg: "#DCE9FB" };
  return { art: "bucket", bg: "#D5EEFB" };
}

/** art: bucket | sponge | spray | quote. With bg it fills a square tile. */
export default function ServiceArt({ art, bg, size = 88, className = "" }) {
  const body = ART[art] || ART.bucket;
  const inner = bg ? `<rect width="100" height="100" fill="${bg}"/><g transform="translate(13 12) scale(0.75)">${body}</g>` : body;
  return (
    <span className={`inline-block overflow-hidden ${className}`} style={{ width: size, height: size }} aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 100 100" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">${inner}</svg>` }} />
  );
}
