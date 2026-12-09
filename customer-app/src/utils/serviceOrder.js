// The owner's order for the main services, the same as the website:
// Standard House Clean, Deep Clean, Airbnb Clean, Office Clean. Anything else follows, cheapest first.
const ORDER = ["standard", "regular", "house", "deep", "airbnb", "office"];
const rank = (name = "") => {
  const n = String(name).toLowerCase();
  const i = ORDER.findIndex((k) => n.includes(k));
  return i === -1 ? ORDER.length : i;
};
export const byServiceOrder = (nameOf, rateOf) => (a, b) =>
  rank(nameOf(a)) - rank(nameOf(b)) || (Number(rateOf(a)) || 0) - (Number(rateOf(b)) || 0);
