const usd = (n) => `$${n.toFixed(2)}`;

/**
 * This month's AI use for a meter. On a plan it is a share of the plan's allowance: customers never
 * see token counts or what the AI costs us. Without a plan it is the server's own budget in dollars.
 * used is the big figure, detail goes beside it, and short fits on one line.
 */
export function aiMeter(usage) {
  if (!usage) return { pct: 0, used: "—", detail: "", short: "Loading" };
  if (usage.shared) {
    const pct = usage.tokenLimit > 0 ? Math.min(100, (usage.tokensUsed / usage.tokenLimit) * 100) : 100;
    const shown = Math.round(pct);
    return { pct, used: `${shown}%`, detail: `used · ${100 - shown}% left`, short: `${shown}% used` };
  }
  const pct = usage.limit > 0 ? Math.min(100, (usage.spent / usage.limit) * 100) : 100;
  return { pct, used: usd(usage.spent), detail: `of ${usd(usage.limit)} · ${usd(Math.max(0, usage.limit - usage.spent))} left`, short: `${usd(usage.spent)} of ${usd(usage.limit)}` };
}
