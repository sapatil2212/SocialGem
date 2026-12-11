const usd = (n) => `$${n.toFixed(2)}`;
const whole = (n) => n.toLocaleString("en-IN");

/** This month's AI use for a meter: tokens on a plan, or the server's own budget in dollars. */
export function aiMeter(usage) {
  if (!usage) return { pct: 0, used: "—", limit: "—", left: "—", unit: "" };
  const onPlan = Boolean(usage.shared);
  const used = onPlan ? usage.tokensUsed : usage.spent;
  const limit = onPlan ? usage.tokenLimit : usage.limit;
  const show = onPlan ? whole : usd;
  return { pct: limit > 0 ? Math.min(100, (used / limit) * 100) : 100, used: show(used), limit: show(limit), left: show(Math.max(0, limit - used)), unit: onPlan ? "tokens" : "" };
}
