// The set-up fee for one service: its own fee from admin → Services when set (0 = none),
// otherwise the main set-up fee (admin → Regular Cleans). Same rule as the server
// (server/utils/subscriptions.js setupFeeForService) and the customer app.
export function feeForService(fee, service) {
  if (!fee) return fee;
  if (!service || service.setupFee == null || service.setupFee === "") return fee;
  const amount = Math.max(0, Math.round(Number(service.setupFee) * 100) / 100);
  return { ...fee, enabled: amount > 0, amount, per: service.setupFeePer === "clean" ? "clean" : "hour" };
}

export const findService = (list, name) =>
  (Array.isArray(list) ? list : []).find(
    (s) => s?.category === "Base" && String(s.name || "").trim().toLowerCase() === String(name || "").trim().toLowerCase(),
  );
