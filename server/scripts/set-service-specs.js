// One-off: fills in the "What's included" (cleaning specification) of the house clean, deep
// clean and Airbnb clean services, from the owner's written specifications. Only services that don't have one yet
// are filled (add --force to replace). After this, edit them in admin → Services.
//   cd ~/cleaniq/server && node scripts/set-service-specs.js
require("dotenv").config();
const mongoose = require("mongoose");
const Service = require("../models/Service");

const HOUSE = [
  { title: "Kitchen & bathroom", text: "Clean sink, stove top, cabinet surfaces, toilets, bathroom surfaces." },
  { title: "Surfaces", text: "Wiping countertops, tables, chairs, light switches, handles & empty bin." },
  { title: "Floor", text: "Vacuuming and mopping all areas." },
  { title: "Dusting", text: "Light, appliances, shelves & furniture." },
];
const DEEP = [
  { title: "Hidden & hard-to-reach spots", text: "Clean behind and under furniture, appliances, dusting tops of cabinets, air vents and light fixtures." },
  { title: "Heavy scrubbing & descaling", text: "Tile grout, descaling taps and shower screens, door and window frames." },
  { title: "Inside appliances", text: "Clean inside fridge/freezer & microwaves." },
];
const AIRBNB = [
  { title: "Kitchen & bathroom", text: "Clean kitchen sink, wipe cabinets and taps, inside appliances, wash dishes, toilet, bathtub and floors, vacuuming and mopping, and empty bin." },
  { title: "Linen & towel laundry", text: "Host shall provide a washing machine, dryer and detergent on-site if linen and towel laundry is required." },
  { title: "Linen & towel change", text: "Replace old linen and towels with fresh clean linen & towels." },
];

/** Which specification a service gets from its name (null = none). */
function specFor(name) {
  const n = String(name || "").toLowerCase();
  if (/deep/.test(n)) return DEEP;
  if (/airbnb|short[- ]?let/.test(n)) return AIRBNB;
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
module.exports = { specFor, HOUSE, DEEP, AIRBNB };
