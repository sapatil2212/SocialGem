import { describe, expect, it } from "vitest";
import { planMessage } from "../src/components/layout/PlanNotice";
import { aiMeter } from "../src/lib/ai-usage";

// What the dashboard says about the plan: a warning at 80%, and a stop at 100%.
const now = Date.UTC(2026, 11, 11);
const of = (over: Record<string, unknown> = {}) => ({
  enforced: true, owner: true,
  plan: { key: "starter", name: "Starter", state: "active", endsAt: new Date(now + 20 * 864e5).toISOString() },
  posts: { used: 0, limit: 30 }, channels: { used: 3, limit: 3 }, tokens: { used: 0, limit: 600_000 }, ...over,
});

describe("the plan notice", () => {
  it("is quiet below 80%, and while billing is off", () => {
    expect(planMessage(of({ posts: { used: 23, limit: 30 } }), now)).toBeNull();
    expect(planMessage(of({ enforced: false, posts: { used: 30, limit: 30 } }), now)).toBeNull();
    expect(planMessage(null, now)).toBeNull();
  });
  it("warns at 80% and stops at 100%", () => {
    expect(planMessage(of({ posts: { used: 24, limit: 30 } }), now)).toMatchObject({ tone: "warn", title: "24 of 30 posts used this month" });
    expect(planMessage(of({ posts: { used: 30, limit: 30 } }), now)).toMatchObject({ tone: "stop", title: "You have used all 30 posts this month" });
    expect(planMessage(of({ tokens: { used: 480_000, limit: 600_000 } }), now)).toMatchObject({ tone: "warn", title: "80% of your AI tokens used this month" });
    expect(planMessage(of({ tokens: { used: 600_000, limit: 600_000 } }), now)?.tone).toBe("stop");
  });
  it("says when a trial is nearly over, or has ended", () => {
    const trial = (state: string, days: number) => of({ plan: { key: "trial", name: "Free trial", state, endsAt: new Date(now + days * 864e5).toISOString() } });
    expect(planMessage(trial("trial", 5), now)).toBeNull();
    expect(planMessage(trial("trial", 2), now)?.title).toBe("Your free trial ends in 2 days");
    expect(planMessage(trial("expired", -1), now)?.tone).toBe("stop");
  });
  it("shows customers on a plan tokens, never our costs", () => {
    expect(aiMeter({ shared: true, spent: 0.75, limit: 1.5, tokensUsed: 300_000, tokenLimit: 600_000 })).toMatchObject({ pct: 50, used: "3,00,000", limit: "6,00,000", unit: "tokens" });
    expect(aiMeter({ shared: true, spent: 1, limit: 0, tokensUsed: 10, tokenLimit: 0 }).pct).toBe(100);
  });
});
