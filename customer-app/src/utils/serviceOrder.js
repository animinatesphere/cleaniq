// Services are listed lowest price first (one-off or any repeat price set in admin), the same as the
// website: e.g. Standard House Clean weekly £18.50 comes first.
export const lowestPrice = (s) => {
  const all = [s?.rate, s?.weeklyRate, s?.fortnightlyRate, s?.monthlyRate, s?.quarterlyRate].map(Number).filter((n) => n > 0);
  return all.length ? Math.min(...all) : Infinity;
};
export const byLowestPrice = (a, b) => lowestPrice(a) - lowestPrice(b);
