// One-off: fills in the "What's included" (cleaning specification) of the house clean and deep
// clean services, from the owner's written specifications. Only services that don't have one yet
// are filled (add --force to replace). After this, edit them in admin → Services.
//   cd ~/cleaniq/server && node scripts/set-service-specs.js
require("dotenv").config();
const mongoose = require("mongoose");
const Service = require("../models/Service");

const HOUSE = [
  { title: "Kitchen & bathroom", text: "Clean sinks, stove top, cabinet surfaces, toilets and bathroom surfaces." },
  { title: "Surfaces", text: "Wipe countertops, tables, chairs, light switches and handles, and empty the bins." },
  { title: "Floors", text: "Vacuum and mop all areas." },
  { title: "Dusting", text: "Lights, appliances, shelves and furniture." },
];
const DEEP = [
  { title: "Hidden & hard-to-reach spots", text: "Clean behind and under furniture and appliances, and dust the tops of cabinets, air vents and light fixtures." },
  { title: "Heavy scrubbing & descaling", text: "Tile grout, descaling taps and shower screens, doors and window frames." },
  { title: "Inside appliances", text: "Clean inside the fridge, freezer and microwave." },
];

/** Which specification a service gets from its name (null = none). */
function specFor(name) {
  const n = String(name || "").toLowerCase();
  if (/deep/.test(n)) return DEEP;
  if (/office|commercial/.test(n)) return null;
  if (/house|standard|regular|general|domestic|residential|home/.test(n)) return HOUSE;
  return null;
}

async function main() {
  const force = process.argv.includes("--force");
  await mongoose.connect(process.env.MONGODB_URI);
  const bases = await Service.find({ region: "UK", category: "Base" });
  for (const s of bases) {
    const spec = specFor(s.name);
    if (!spec) { console.log(`- ${s.name}: skipped`); continue; }
    if (s.spec?.length && !force) { console.log(`- ${s.name}: already has one (use --force to replace)`); continue; }
    s.spec = spec;
    await s.save();
    console.log(`✓ ${s.name}: ${spec.length} parts`);
  }
  await mongoose.disconnect();
}

if (require.main === module) main().catch((err) => { console.error(err.message); process.exit(1); });
module.exports = { specFor, HOUSE, DEEP };
