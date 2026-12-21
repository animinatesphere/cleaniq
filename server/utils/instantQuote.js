// Website "Get a Quote" form → instant quote, emailed straight away.
//
// Priced from the admin price list exactly like the Quote Builder and the AI receptionist:
// hourly rate × the hours the customer chose, plus add-ons. The savings the form promises are
// applied to those add-ons (60% off carpet cleaning, 5% off oven, 5% off fridge cleaning). The quote
// email has an Accept button; accepting turns it into a booking (routes/quotes.js).
//
// Returns { quoteRef, grandTotal } or { skipped: reason } when the team should price it instead
// (e.g. a service that isn't charged by the hour, or a price-list item that's missing).
const { loadUkServices, quoteTaxSettings, QUOTE_DEFAULTS, SUPPLIES_LINE } = require("./aiTools");
const { rateForFrequency } = require("./pricing");

const CARPET_DISCOUNT = 60;
const EXTRA_DISCOUNT = 5; // owner's choice (2026-12-21): fridge and other extras 5% off, same as oven
const OVEN_DISCOUNT = 5;
/** % off an add-on when it's booked with a clean through a quote. */
const addOnDiscount = (name) => (/oven|cooker/i.test(name) ? OVEN_DISCOUNT : EXTRA_DISCOUNT);
const MAX_PER_EMAIL_PER_DAY = 3;
const CARPET_WITH = "With Carpet Cleaning (Save 60%)";

// Form choice → price-list name (admin → Price List).
const OVEN_ITEMS = { "Single oven": "Single Oven Cleaning", "Double oven": "Double Oven Cleaning", "Range oven": "Range Oven Cleaning" };
const FRIDGE_ITEMS = { "Single fridge": "Single fridge", "Fridge freezer": "Fridge and freezer", "American fridge freezer": "American fridge freeze" };
const CARPET_ITEM = "Carpet Cleaning";
const STAIRS_ITEM = "Stairs/Landing";
const FRIDGE_FALLBACK = "Fridge Cleaning"; // one price for every fridge, when the type has none of its own

// Carpet and oven cleaning are fixed-price jobs (no hours): priced per carpet / per oven type
// from the price list, at full price (the 60% / 5% savings are for add-ons to a clean).
const flatKindOf = (service) => {
  const n = String(service || "").toLowerCase();
  if (/carpet/.test(n)) return "carpet";
  if (/oven/.test(n)) return "oven";
  return null;
};

// Customer-typed text goes into the quote emails (theirs and the team copy): no HTML tags.
const plain = (v) => String(v ?? "").replace(/[<>]/g, "").trim();
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const money = (n) => Math.round(n * 100) / 100;

function addOn(services, name, qty, discount = 0) {
  const match = services.find((s) => s.category === "Extras" && norm(s.name) === norm(name) && Number(s.rate) > 0);
  if (!match) return { missing: name };
  const unitPrice = money(Number(match.rate) * (1 - discount / 100));
  return { name: discount ? `${match.name} – ${discount}% off` : match.name, qty, unitPrice };
}

// Dirt levels of an extra (admin → Services), only those with a name and a price.
const levelsOf = (s) => (Array.isArray(s?.levels) ? s.levels : []).filter((l) => l && l.name && Number(l.price) > 0);

/** The add-ons a customer can put on a quote: the Extras shown to customers, with today's prices. */
async function quoteAddOns() {
  return (await loadUkServices())
    .filter((s) => s.category === "Extras" && !s.hidden && !/^cleaning suppl|carpet|stairs/i.test(s.name))
    .map((s) => ({
      name: s.name,
      price: Number(s.rate),
      discountPercent: addOnDiscount(s.name),
      levels: levelsOf(s).map((l) => ({ name: l.name, price: Number(l.price), minutes: Number(l.minutes) || 0 })),
    }));
}

/** Quote line for a chosen add-on ({ name, level }), priced by how dirty it is when it has levels. */
function chosenAddOn(available, { name, level }) {
  const item = available.find((a) => norm(a.name) === norm(name));
  if (!item) return { missing: name };
  const picked = item.levels.find((l) => norm(l.name) === norm(level));
  if (item.levels.length && !picked) return { missing: `${item.name} (how dirty it is)` };
  return {
    name: `${item.name}${picked ? ` (${picked.name})` : ""} – ${item.discountPercent}% off`,
    qty: 1,
    unitPrice: money((picked ? picked.price : item.price) * (1 - item.discountPercent / 100)),
  };
}

/** Builds the quote lines for a checked quote request (see readQuoteRequest in routes/contact.js). */
async function priceFlatRequest(q, services, kind) {
  const main = kind === "carpet"
    ? (q.carpets > 0 ? addOn(services, CARPET_ITEM, q.carpets) : { missing: "number of carpets" })
    : (q.ovenType ? addOn(services, OVEN_ITEMS[q.ovenType], 1) : { missing: "type of oven" });
  if (main.missing) return { skipped: `"${main.missing}" has no price in the price list` };

  const wanted = [];
  if (kind === "carpet" && q.stairs > 0) wanted.push([STAIRS_ITEM, q.stairs, 0]);
  // Carpet and oven cleaning have no add-ons (only stairs/landing for carpets).
  const extras = [];
  for (const [name, qty, discount] of wanted) {
    const line = addOn(services, name, qty, discount);
    if (line.missing) return { skipped: `"${line.missing}" has no price in the price list` };
    extras.push(line);
  }
  const item = {
    service: q.service,
    customService: "",
    description: kind === "oven" ? q.ovenType : `${q.carpets} carpet${q.carpets === 1 ? "" : "s"} / room${q.carpets === 1 ? "" : "s"}`,
    billingType: "flat",
    qty: main.qty,
    unitPrice: main.unitPrice,
    extras,
    subtotal: money(main.unitPrice * main.qty + extras.reduce((sum, e) => sum + e.unitPrice * e.qty, 0)),
  };
  return { items: [item] };
}

async function priceQuoteRequest(q) {
  const services = await loadUkServices();
  const kind = flatKindOf(q.service);
  if (kind) return priceFlatRequest(q, services, kind);
  const base = services.find((s) => s.type === "hourly" && s.category !== "Extras" && norm(s.name) === norm(q.service));
  if (!base) return { skipped: `${q.service} isn't priced by the hour, so the team will quote it` };
  if (!(q.hours >= 1)) return { skipped: "No hours chosen" };

  const wanted = [];
  if (q.carpets > 0) {
    const discount = q.carpet === CARPET_WITH && q.carpets >= 2 ? CARPET_DISCOUNT : 0;
    wanted.push([CARPET_ITEM, q.carpets, discount]);
  }
  if (q.ovenType) wanted.push([OVEN_ITEMS[q.ovenType], 1, OVEN_DISCOUNT]);
  if (q.fridgeType) {
    const own = FRIDGE_ITEMS[q.fridgeType];
    wanted.push([addOn(services, own, 1).missing ? FRIDGE_FALLBACK : own, 1, EXTRA_DISCOUNT]);
  }
  // Regular cleaning without carpet cleaning: stairs/landings are included at £0.
  const freeStairs = /regular/.test(norm(base.name)) && q.carpet === "Without Carpet Cleaning";
  // No price for stairs in the price list: they only add time, like on the booking page.
  if (q.stairs > 0 && !addOn(services, STAIRS_ITEM, 1).missing) wanted.push([STAIRS_ITEM, q.stairs, freeStairs ? 100 : 0]);
  const extras = [];
  for (const [name, qty, discount] of wanted) {
    const line = addOn(services, name, qty, discount);
    if (line.missing) return { skipped: `"${line.missing}" has no price in the price list` };
    if (name === STAIRS_ITEM && freeStairs) line.name = `${STAIRS_ITEM} – included`;
    extras.push(line);
  }

  if (q.addons?.length) {
    const available = await quoteAddOns();
    for (const a of q.addons) {
      const line = chosenAddOn(available, a);
      if (line.missing) return { skipped: `"${line.missing}" has no price in the price list` };
      extras.push(line);
    }
  }

  // Supplies brought by Cleaniq: per hour of the clean (admin → Services → "Cleaning Supply").
  if (q.supplies === "Cleaniq") {
    const fee = await require("./supplies").suppliesRate();
    if (fee > 0) extras.push({ name: SUPPLIES_LINE, qty: Number(q.hours) || 1, unitPrice: fee });
  }

  const unitPrice = rateForFrequency(base, "Once");
  const item = {
    service: base.name,
    customService: "",
    description: "",
    billingType: "hourly",
    qty: q.hours,
    unitPrice,
    extras,
    subtotal: money(unitPrice * q.hours + extras.reduce((sum, e) => sum + e.unitPrice * e.qty, 0)),
  };
  return { items: [item] };
}

async function sendInstantQuote(request) {
  const q = { ...request };
  for (const k of ["name", "address", "postcode", "phone", "notes", "property"]) q[k] = plain(q[k]);
  const Quote = require("../models/Quote");
  const recent = await Quote.countDocuments({ email: q.email, createdAt: { $gte: new Date(Date.now() - 24 * 3600 * 1000) } });
  if (recent >= MAX_PER_EMAIL_PER_DAY) return { skipped: "Several quotes were already sent to this email today" };

  const priced = await priceQuoteRequest(q);
  if (priced.skipped) return priced;

  const subtotal = money(priced.items.reduce((sum, i) => sum + i.subtotal, 0));
  // Creator / influencer code: their customer discount (admin → Commission), shown on the quote.
  let creatorCode = "";
  let discount = 0;
  if (q.ref) {
    const r = await require("./creators").checkCode(q.ref, q.email);
    if (r.valid) {
      creatorCode = r.creator.creator.code;
      discount = Number(r.discountPercent) || 0;
    }
  }
  const discountAmount = money((subtotal * discount) / 100);
  const afterDiscount = money(subtotal - discountAmount);
  const { includeVat, vatRate } = await quoteTaxSettings();
  const vat = includeVat ? money(afterDiscount * (vatRate / 100)) : 0;
  const grandTotal = money(afterDiscount + vat);
  const address = [q.address, q.postcode].filter(Boolean).join(", ");

  const { sendQuote } = require("../routes/quotes");
  const quote = await sendQuote({
    companyName: q.name,
    contactName: "",
    email: q.email,
    phone: q.phone,
    address,
    frequency: "once",
    serviceDate: q.date || null,
    serviceTimeSlot: q.time || null, // preferred arrival time; confirmed on the accept page
    vatRate,
    validDays: QUOTE_DEFAULTS.validDays,
    includeVat,
    sendCopy: true,
    paymentTerms: QUOTE_DEFAULTS.paymentTerms,
    depositRequired: false,
    depositPercent: 0,
    discount,
    creatorCode,
    notes: [QUOTE_DEFAULTS.notes, q.notes ? `Customer notes: ${q.notes}` : ""].filter(Boolean).join("\n"),
    quoteRef: `CLQ-${Date.now().toString().slice(-6)}`,
    date: new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" }),
    items: priced.items,
    property: {
      bedrooms: q.bedrooms || 0,
      bathrooms: q.bathrooms || 0,
      kitchens: q.kitchens || 0,
      receptionRooms: q.livingRooms || 0,
      utilityRooms: q.utilityRooms || 0,
      conservatories: q.conservatories || 0,
      cloakrooms: q.cloakrooms || 0,
    },
    suppliesProvidedBy: q.supplies || "",
    parking: "",
    keyAccess: "",
    hasPet: q.hasPet || "",
    specialInstructions: [q.property && `Property: ${q.property}`, q.notes].filter(Boolean).join(". "),
    subtotal,
    discountAmount,
    subtotalAfterDiscount: afterDiscount,
    vat,
    grandTotal,
    depositAmount: 0,
    balanceDue: grandTotal,
  });
  console.log(`[quote-form] instant quote ${quote.quoteRef} emailed to ${q.email} (£${grandTotal})`);
  return { quoteRef: quote.quoteRef, grandTotal };
}

module.exports = {
  flatKindOf, priceQuoteRequest, sendInstantQuote, quoteAddOns, CARPET_DISCOUNT, EXTRA_DISCOUNT, OVEN_DISCOUNT };
