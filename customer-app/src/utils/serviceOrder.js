// Services are always listed in this order, the same as the website:
// 1 Standard Regular Cleaning, 2 Deep Cleaning, 3 Airbnb Cleaning, 4 Office Cleaning.
// Any other service comes after them, lowest price first.
export const lowestPrice = (s) => {
  const all = [s?.rate, s?.weeklyRate, s?.fortnightlyRate, s?.monthlyRate, s?.quarterlyRate].map(Number).filter((n) => n > 0);
  return all.length ? Math.min(...all) : Infinity;
};
export function serviceRank(name = "") {
  const n = String(name).toLowerCase();
  if (/standard|regular|residential/.test(n)) return 0;
  if (/deep|move/.test(n)) return 1;
  if (/airbnb|short.?let/.test(n)) return 2;
  if (/office|commercial/.test(n)) return 3;
  return 9;
}
export const byLowestPrice = (a, b) => serviceRank(a?.name) - serviceRank(b?.name) || lowestPrice(a) - lowestPrice(b);
