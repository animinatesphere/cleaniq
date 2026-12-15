// Weekly/fortnightly prices set in admin (Services), falling back to the normal one-off price.
//   node --test tests/*.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { rateForFrequency, parseOptionalRate } = require("../utils/pricing");
const { calculateQuote } = require("../utils/aiTools");

const regular = { name: "Regular House Cleaning", type: "hourly", rate: 20.9, weeklyRate: 17.9, fortnightlyRate: 18.9 };
const deep = { name: "Deep Cleaning", type: "hourly", rate: 30.85, weeklyRate: null, fortnightlyRate: 0 };

test("one-off uses the normal price; weekly/fortnightly use theirs when set", () => {
  assert.equal(rateForFrequency(regular, "Once"), 20.9);
  assert.equal(rateForFrequency(regular, undefined), 20.9);
  assert.equal(rateForFrequency(regular, "Weekly"), 17.9);
  assert.equal(rateForFrequency(regular, "Fortnightly"), 18.9);
  assert.equal(rateForFrequency(regular, "Bi-weekly"), 18.9);
  assert.equal(rateForFrequency(regular, "Monthly"), 20.9);
  assert.equal(rateForFrequency(deep, "Weekly"), 30.85, "not set → normal price");
  assert.equal(rateForFrequency(deep, "Fortnightly"), 30.85, "0 → normal price");
});

test("admin input: empty clears, numbers are rounded, rubbish is rejected", () => {
  assert.equal(parseOptionalRate(undefined), undefined);
  assert.equal(parseOptionalRate(""), null);
  assert.equal(parseOptionalRate(null), null);
  assert.equal(parseOptionalRate("0"), null);
  assert.equal(parseOptionalRate("17.899"), 17.9);
  assert.throws(() => parseOptionalRate("abc"));
  assert.throws(() => parseOptionalRate(-5));
});

test("AI quotes use the weekly price for a weekly clean", () => {
  const q = calculateQuote([regular], { service: "Regular House Cleaning", hours: 2, frequency: "Weekly" });
  assert.equal(q.hourlyRate, 17.9);
  assert.equal(q.total, 35.8);
  assert.equal(calculateQuote([regular], { service: "Regular House Cleaning", hours: 2 }).total, 41.8);
});

test("frequencies: one-off always, the service defaults (Regular weekly/fortnightly/monthly, Deep monthly/quarterly) and anything priced", () => {
  const { offeredFrequencies } = require("../utils/pricing");
  assert.deepEqual(offeredFrequencies({ rate: 20.9, weeklyRate: 17.9, fortnightlyRate: 18.9 }), ["Once", "Weekly", "Fortnightly"]);
  assert.deepEqual(offeredFrequencies({ rate: 30.85, monthlyRate: 28, quarterlyRate: 29 }), ["Once", "Monthly", "Quarterly"]);
  assert.deepEqual(offeredFrequencies({ rate: 25 }), ["Once"]);
  // Always offered for Regular / Deep (unpriced ones use the one-off price):
  assert.deepEqual(offeredFrequencies({ name: "Regular House Cleaning", rate: 20.9 }), ["Once", "Weekly", "Fortnightly", "Monthly"]);
  assert.deepEqual(offeredFrequencies({ name: "Regular House Cleaning", rate: 20.9, weeklyRate: 17.9, fortnightlyRate: 18.9 }), ["Once", "Weekly", "Fortnightly", "Monthly"]);
  assert.equal(rateForFrequency({ name: "Regular House Cleaning", rate: 20.9, weeklyRate: 17.9 }, "Monthly"), 20.9);
  assert.deepEqual(offeredFrequencies({ name: "Deep Cleaning", rate: 30.85 }), ["Once", "Monthly", "Quarterly"]);
  assert.deepEqual(offeredFrequencies({ name: "Office Cleaning", rate: 20.8 }), ["Once", "Weekly", "Monthly"]);
  assert.equal(rateForFrequency({ name: "Office Cleaning", rate: 20.8 }, "Weekly"), 20.8, "unpriced: the normal office price");
  assert.deepEqual(offeredFrequencies({ name: "Airbnb Cleaning", rate: 24.95 }), ["Once"]);
  assert.deepEqual(offeredFrequencies({ name: "Deep Cleaning", rate: 30.85, monthlyRate: 28 }), ["Once", "Monthly", "Quarterly"]);
  assert.deepEqual(offeredFrequencies({ name: "Airbnb Cleaning", rate: 24.95, weeklyRate: 22 }), ["Once", "Weekly"], "anything admin prices is added");
  assert.equal(rateForFrequency({ rate: 30.85, quarterlyRate: 29 }, "Quarterly"), 29);
  assert.equal(rateForFrequency({ rate: 30.85, monthlyRate: 28 }, "Monthly"), 28);
});
