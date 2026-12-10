import { prisma } from "@/lib/prisma";
import { TRIAL, TRIAL_DAYS, planNamed, type Plan } from "@/lib/plans";
import { toPlatform } from "./data";
import { HttpError } from "./errors";

// What a billing account may do on its plan: a 7-day free trial from sign-up, then a paid plan.
// The limits are always worked out and shown, but only applied when BILLING_ENFORCED=true,
// so existing accounts keep working until checkout is switched on.

const DAY = 86_400_000;
const LIVE = ["TRIALING", "ACTIVE", "PAST_DUE"] as const;
const COUNTED = ["SCHEDULED", "QUEUED", "PUBLISHING", "PUBLISHED", "NEEDS_CHECK"] as const;

export const billingEnforced = () => process.env.BILLING_ENFORCED === "true";

export type Entitlement = { state: "trial" | "active" | "expired"; plan: Plan; startsAt: Date; endsAt: Date; cancelAtPeriodEnd: boolean; subscriptionStatus: string | null };

export async function entitlementOf(billingAccountId: string, now = new Date()): Promise<Entitlement> {
  const [account, sub] = await Promise.all([
    prisma.billingAccount.findUniqueOrThrow({ where: { id: billingAccountId }, select: { createdAt: true, trialUsedAt: true } }),
    prisma.subscription.findFirst({ where: { billingAccountId, status: { in: [...LIVE] }, periodEnd: { gt: now } }, orderBy: { periodEnd: "desc" } }),
  ]);
  const plan = sub && planNamed(sub.planKey);
  if (sub && plan) return { state: "active", plan, startsAt: sub.periodStart, endsAt: sub.periodEnd, cancelAtPeriodEnd: sub.cancelAtPeriodEnd, subscriptionStatus: sub.status };
  const startsAt = account.trialUsedAt ?? account.createdAt;
  const endsAt = new Date(startsAt.getTime() + TRIAL_DAYS * DAY);
  return { state: endsAt > now ? "trial" : "expired", plan: TRIAL, startsAt, endsAt, cancelAtPeriodEnd: false, subscriptionStatus: null };
}

async function billingOfWorkspace(workspaceId: string) {
  const w = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { billingAccountId: true } });
  return w.billingAccountId;
}
const workspacesOf = async (billingAccountId: string) => (await prisma.workspace.findMany({ where: { billingAccountId }, select: { id: true } })).map((w) => w.id);

const monthOf = (at: Date) => {
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  return { start, end: new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1)) };
};

const ended = () => new HttpError(402, "TRIAL_ENDED", "Your free trial has ended. Choose a plan in Plans & billing to keep posting.");

/**
 * Before posts are scheduled: refuses when the trial has ended, or when the account would go
 * over its scheduled posts for a month (Starter and the trial only: own posts plus AI posts).
 * `except` is a post being moved, so it is not counted twice.
 */
export async function requirePosting(workspaceId: string, items: { accountId: string | null; at: Date }[], except?: string) {
  if (!billingEnforced() || !items.length) return;
  const billing = await billingOfWorkspace(workspaceId);
  const ent = await entitlementOf(billing);
  if (ent.state === "expired") throw ended();
  if (ent.plan.limits.ownPosts === null) return;
  const limit = ent.plan.limits.ownPosts + ent.plan.limits.aiPosts;
  const ids = await workspacesOf(billing);
  const months = new Map<number, { month: ReturnType<typeof monthOf>; n: number }>();
  for (const { accountId, at } of items) {
    if (!accountId) continue;
    const month = monthOf(at);
    const g = months.get(month.start.getTime()) ?? { month, n: 0 };
    g.n += 1;
    months.set(month.start.getTime(), g);
  }
  for (const g of months.values()) {
    const used = await prisma.postTarget.count({
      where: { workspaceId: { in: ids }, status: { in: [...COUNTED] }, scheduledAt: { gte: g.month.start, lt: g.month.end }, ...(except ? { id: { not: except } } : {}) },
    });
    if (used + g.n > limit) {
      const month = g.month.start.toLocaleDateString("en-IN", { month: "long", timeZone: "UTC" });
      throw new HttpError(402, "POST_LIMIT", `You have scheduled ${used} of the ${limit} posts the ${ent.plan.name} plan includes for ${month}. Upgrade to Growth in Plans & billing for unlimited scheduling.`);
    }
  }
}

/**
 * Before a channel is connected. Reconnecting a platform this workspace already has is always
 * allowed, so a channel that needs signing in again is never locked out.
 */
export async function requireChannelSlot(workspaceId: string, platform: string) {
  if (!billingEnforced()) return;
  const billing = await billingOfWorkspace(workspaceId);
  const ent = await entitlementOf(billing);
  if (ent.state === "expired") throw ended();
  const same = await prisma.socialAccount.count({ where: { workspaceId, platform: toPlatform(platform) } });
  if (same) return;
  const used = await prisma.socialAccount.count({ where: { workspaceId: { in: await workspacesOf(billing) }, status: { not: "DISCONNECTED" } } });
  if (used >= ent.plan.limits.channels) {
    throw new HttpError(402, "CHANNEL_LIMIT", `The ${ent.plan.name} plan includes ${ent.plan.limits.channels} social profiles, and all are in use. Switch one off in Channels, or upgrade in Plans & billing.`);
  }
}

const envMonthly = () => {
  const value = Number(process.env.AI_WORKSPACE_MONTHLY_USD);
  return process.env.AI_WORKSPACE_MONTHLY_USD?.trim() && Number.isFinite(value) && value >= 0 ? value : 5;
};
const sumAi = async (where: object) => Number((await prisma.aiUsage.aggregate({ where, _sum: { costUsd: true } }))._sum.costUsd ?? 0);

/**
 * AI credits this month. On a plan they are shared by all of the account's workspaces;
 * before billing is switched on each workspace has the server's own monthly budget.
 */
export async function aiAllowance(workspaceId: string) {
  const { start } = monthOf(new Date());
  if (!billingEnforced()) return { limit: envMonthly(), spent: await sumAi({ workspaceId, createdAt: { gte: start } }), shared: false };
  const billing = await billingOfWorkspace(workspaceId);
  const ent = await entitlementOf(billing);
  const spent = await sumAi({ workspaceId: { in: await workspacesOf(billing) }, createdAt: { gte: start } });
  return { limit: ent.state === "expired" ? 0 : ent.plan.limits.aiUsd, spent, shared: true };
}

/** How much of the plan this billing account has used this month, for the billing page. */
export async function planUsage(billingAccountId: string) {
  const ids = await workspacesOf(billingAccountId);
  const { start, end } = monthOf(new Date());
  const [channels, posts, ai] = await Promise.all([
    prisma.socialAccount.count({ where: { workspaceId: { in: ids }, status: { not: "DISCONNECTED" } } }),
    prisma.postTarget.count({ where: { workspaceId: { in: ids }, status: { in: [...COUNTED] }, scheduledAt: { gte: start, lt: end } } }),
    sumAi({ workspaceId: { in: ids }, createdAt: { gte: start } }),
  ]);
  return { channels, posts, aiUsd: Number(ai.toFixed(2)), workspaces: ids.length };
}
