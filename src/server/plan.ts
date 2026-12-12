import type { Platform, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { NETWORK_NAMES, TRIAL, TRIAL_DAYS, planNamed, type Plan } from "@/lib/plans";
import { fromPlatform, toPlatform } from "./data";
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

export const ended = () => new HttpError(402, "TRIAL_ENDED", "Your free trial or plan has ended. Choose a plan in Plans & billing to keep going.");

const onPlan = (plan: Plan, platform: string) => !plan.limits.networks || (plan.limits.networks as string[]).includes(platform);
const notOnPlan = (plan: Plan) =>
  new HttpError(402, "NETWORK_LIMIT", `The ${plan.key === "trial" ? "free trial" : `${plan.name} plan`} works with ${new Intl.ListFormat("en").format((plan.limits.networks ?? []).map((n) => NETWORK_NAMES[n]))}. Upgrade to Growth in Plans & billing for other networks.`);

/** The networks this workspace's plan may use, or null for every one. */
export async function allowedNetworks(workspaceId: string) {
  if (!billingEnforced()) return null;
  return (await entitlementOf(await billingOfWorkspace(workspaceId))).plan.limits.networks;
}

/**
 * Before posts are scheduled: refuses when the trial has ended, when the plan does not include
 * the network, or when the account would go over its plan's posts for a month.
 * `except` is a post being moved, so it is not counted twice.
 */
export async function requirePosting(workspaceId: string, items: { accountId: string | null; at: Date; platform?: string }[], except?: string) {
  if (!billingEnforced() || !items.length) return;
  const billing = await billingOfWorkspace(workspaceId);
  const ent = await entitlementOf(billing);
  if (ent.state === "expired") throw ended();
  if (items.some((i) => i.platform && !onPlan(ent.plan, i.platform))) throw notOnPlan(ent.plan);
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
      throw new HttpError(402, "POST_LIMIT", `You have scheduled ${used} of the ${limit} posts the ${ent.plan.name} plan includes for ${month}. Upgrade in Plans & billing for more.`);
    }
  }
}

/**
 * Before a channel is connected. Reconnecting a platform this workspace already has is always
 * allowed, so a channel that needs signing in again is never locked out. What the sign-in may
 * then add is checked again when it returns (hasChannelRoom).
 */
export async function requireChannelSlot(workspaceId: string, platform: string) {
  if (!billingEnforced()) return;
  const billing = await billingOfWorkspace(workspaceId);
  const ent = await entitlementOf(billing);
  if (ent.state === "expired") throw ended();
  if (!onPlan(ent.plan, platform)) throw notOnPlan(ent.plan);
  const same = await prisma.socialAccount.count({ where: { workspaceId, platform: toPlatform(platform) } });
  if (same) return;
  if ((await channelsInUse(billing)) >= ent.plan.limits.channels) throw channelsFull(ent.plan);
}

const channelsInUse = async (billing: string) => prisma.socialAccount.count({ where: { workspaceId: { in: await workspacesOf(billing) }, status: { not: "DISCONNECTED" } } });
const channelsFull = (plan: Plan) => new HttpError(402, "CHANNEL_LIMIT", `The ${plan.name} plan includes ${plan.limits.channels} social profiles. Switch one off in Channels, or upgrade in Plans & billing.`);

/** Before switched-off channels are turned back on: each one takes a place again. */
export async function requireChannelRoom(workspaceId: string, which: { id: string } | { platform: Platform }) {
  if (!billingEnforced()) return;
  const adding = await prisma.socialAccount.findMany({ where: { workspaceId, status: "DISCONNECTED", ...which }, select: { platform: true } });
  if (!adding.length) return;
  const billing = await billingOfWorkspace(workspaceId);
  const ent = await entitlementOf(billing);
  if (ent.state === "expired") throw ended();
  if (adding.some((a) => !onPlan(ent.plan, fromPlatform(a.platform)))) throw notOnPlan(ent.plan);
  if ((await channelsInUse(billing)) + adding.length > ent.plan.limits.channels) throw channelsFull(ent.plan);
}

/** Whether a sign-in may save this account: one that is already on always may, a new one needs a free place. */
export async function hasChannelRoom(workspaceId: string, same: Prisma.SocialAccountWhereInput) {
  if (!billingEnforced()) return true;
  if (await prisma.socialAccount.count({ where: { AND: [{ workspaceId, status: { not: "DISCONNECTED" } }, same] } })) return true;
  const billing = await billingOfWorkspace(workspaceId);
  const ent = await entitlementOf(billing);
  return ent.state !== "expired" && (await channelsInUse(billing)) < ent.plan.limits.channels;
}

/** Whether the strongest (and dearest) Claude model may be used: Growth and Pro. */
export async function premiumWriting(workspaceId: string) {
  if (!billingEnforced()) return true;
  return (await entitlementOf(await billingOfWorkspace(workspaceId))).plan.limits.premiumWriting;
}

const envMonthly = () => {
  const value = Number(process.env.AI_WORKSPACE_MONTHLY_USD);
  return process.env.AI_WORKSPACE_MONTHLY_USD?.trim() && Number.isFinite(value) && value >= 0 ? value : 5;
};
const sumAi = async (where: object) => Number((await prisma.aiUsage.aggregate({ where, _sum: { costUsd: true } }))._sum.costUsd ?? 0);

/**
 * AI credits this month. On a plan they are shared by all of the account's workspaces;
 * before billing is switched on each workspace has the server's own monthly budget.
 *
 * The allowance is counted in AI tokens, shown to customers only as a share used. The spend ceiling (aiUsd) is what is measured, so
 * a token is the same share of both: using half the ceiling uses half the tokens.
 */
export async function aiAllowance(workspaceId: string) {
  const { start } = monthOf(new Date());
  if (!billingEnforced()) return { limit: envMonthly(), spent: await sumAi({ workspaceId, createdAt: { gte: start } }), shared: false as const };
  const billing = await billingOfWorkspace(workspaceId);
  const ent = await entitlementOf(billing);
  const spent = await sumAi({ workspaceId: { in: await workspacesOf(billing) }, createdAt: { gte: start } });
  const { aiUsd, aiTokens } = ent.plan.limits;
  const over = ent.state === "expired";
  return { limit: over ? 0 : aiUsd, spent, shared: true as const, ended: over, tokenLimit: over ? 0 : aiTokens, tokensUsed: tokensOf(ent.plan, spent) };
}

/** Dollars of AI spend as the tokens customers see. */
export const tokensOf = (plan: Plan, spentUsd: number) => Math.min(plan.limits.aiTokens, Math.round((spentUsd / plan.limits.aiUsd) * plan.limits.aiTokens));

/** The plan behind a workspace and how much of it is used, for the dashboard. Any member may see it. */
export async function workspacePlan(workspaceId: string, userId: string) {
  const { billingAccountId, billingAccount } = await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { billingAccountId: true, billingAccount: { select: { ownerUserId: true } } } });
  const [ent, used] = await Promise.all([entitlementOf(billingAccountId), planUsage(billingAccountId)]);
  const l = ent.plan.limits;
  return {
    enforced: billingEnforced(),
    owner: billingAccount.ownerUserId === userId,
    plan: { key: ent.plan.key, name: ent.plan.name, state: ent.state, endsAt: ent.endsAt.toISOString() },
    networks: l.networks,
    posts: { used: used.posts, limit: l.ownPosts === null ? null : l.ownPosts + l.aiPosts },
    channels: { used: used.channels, limit: l.channels },
    tokens: { used: tokensOf(ent.plan, used.aiUsd), limit: l.aiTokens },
  };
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
  return { channels, posts, aiUsd: ai, workspaces: ids.length };
}
