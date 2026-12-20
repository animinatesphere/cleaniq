// The order our services are shown in everywhere:
// 1 Standard Regular Cleaning, 2 Deep Cleaning, 3 Airbnb Cleaning, 4 Office Cleaning.
// Anything else (a new service) comes after them.
export function serviceRank(name = "") {
  const n = String(name).toLowerCase();
  if (/standard|regular|residential/.test(n)) return 0;
  if (/deep|move/.test(n)) return 1;
  if (/airbnb|short.?let/.test(n)) return 2;
  if (/office|commercial/.test(n)) return 3;
  return 9;
}
