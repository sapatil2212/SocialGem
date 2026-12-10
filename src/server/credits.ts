import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Plan } from "@/lib/plans";
import { HttpError } from "./errors";
import { billingEnforced, entitlementOf } from "./plan";

// AI posts: how many a billing account has used this month, kept in LedgerEntry.
//
// - Each AI picture or video made is held (unit AI, RESERVE) before the provider is called,
//   and given back (RELEASE) if it fails, so a failed generation never uses anything.
// - Scheduling or approving a post with an AI-made file captures one AI post (unit POST,
//   CAPTURE), once per file, whichever month it is used in.
// - Add-ons are GRANTs for the month.
//
// A plan's free retries are shared across the month: every (1 + retries) pictures made cost at
// least one post, so making more than that uses up another post. Posts used are whichever is
// higher: posts scheduled, or pictures made divided by (1 + retries).
// Everything is recorded always; refusals only happen when BILLING_ENFORCED=true.

export type AiKind = "image" | "video" | "premium_video";
export const AI_KINDS: AiKind[] = ["image", "video", "premium_video"];
const asKind = (k: string | null): AiKind | null => (AI_KINDS.includes(k as AiKind) ? (k as AiKind) : null);

type Db = Prisma.TransactionClient | typeof prisma;
type Counts = Record<AiKind, { made: number; posted: number }> & { grants: { image: number; video: number } };

export const periodKey = (at = new Date()) => `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;

async function countsOf(db: Db, billingAccountId: string, period: string): Promise<Counts> {
  const rows = await db.ledgerEntry.groupBy({ by: ["unit", "type", "kind"], where: { billingAccountId, periodKey: period }, _sum: { amount: true } });
  const c: Counts = { image: { made: 0, posted: 0 }, video: { made: 0, posted: 0 }, premium_video: { made: 0, posted: 0 }, grants: { image: 0, video: 0 } };
  for (const r of rows) {
    const kind = asKind(r.kind);
    const n = r._sum.amount ?? 0;
    if (!kind) continue;
    if (r.unit === "AI" && r.type === "RESERVE") c[kind].made += n;
    else if (r.unit === "AI" && r.type === "RELEASE") c[kind].made -= n;
    else if (r.unit === "POST" && r.type === "CAPTURE") c[kind].posted += n;
    else if (r.unit === "POST" && r.type === "GRANT" && kind !== "premium_video") c.grants[kind] += n;
  }
  return c;
}

/** What this month's activity adds up to on a plan. */
export function tally(plan: Plan, c: Counts) {
  const l = plan.limits;
  const used = {
    image: Math.max(c.image.posted, Math.ceil(c.image.made / (1 + l.imageRetries))),
    video: Math.max(c.video.posted, Math.ceil(c.video.made / (1 + l.videoRetries))),
    // Premium video has no free retry.
    premium_video: Math.max(c.premium_video.posted, c.premium_video.made),
  };
  const allowed = { posts: l.aiPosts + c.grants.image + c.grants.video, videos: l.videoPosts + c.grants.video, premium: l.premiumVideos };
  const posts = used.image + used.video + used.premium_video;
  const videos = used.video + used.premium_video;
  // Free retries still in hand for the posts already started: made pictures not yet covered by a post.
  const imageRetriesLeft = Math.max(0, used.image * (1 + l.imageRetries) - c.image.made);
  return { used, allowed, posts, videos, premium: used.premium_video, imageRetriesLeft, made: { image: c.image.made, video: c.video.made, premium_video: c.premium_video.made } };
}

const LABEL: Record<AiKind, string> = { image: "image", video: "video", premium_video: "premium video" };

/** Why this would go over the plan, or null when it fits. */
function overBy(plan: Plan, t: ReturnType<typeof tally>, kind: AiKind) {
  if (kind !== "image" && t.allowed.videos === 0) return `The ${plan.name} plan makes images only. Upgrade to Growth in Plans & billing for video posts.`;
  if (kind === "premium_video" && t.allowed.premium === 0) return `Premium video is on the Pro plan. Upgrade in Plans & billing, or make a standard video.`;
  if (t.posts > t.allowed.posts) return `You have used all ${t.allowed.posts} AI posts on the ${plan.name} plan this month. Add 10 more in Plans & billing, or upgrade.`;
  if (t.videos > t.allowed.videos) return `You have used all ${t.allowed.videos} video posts on the ${plan.name} plan this month. Add 5 more in Plans & billing, or upgrade.`;
  if (t.premium > t.allowed.premium) return `You have used all ${t.allowed.premium} premium videos this month. Make a standard video instead.`;
  return null;
}

const billingOf = async (workspaceId: string) => (await prisma.workspace.findUniqueOrThrow({ where: { id: workspaceId }, select: { billingAccountId: true } })).billingAccountId;

// MySQL would otherwise count from a snapshot older than the lock (see docs/SCHEMA.md).
const TX = { isolationLevel: "ReadCommitted", maxWait: 10_000, timeout: 15_000 } as const;

/** One account's checks run one at a time, so two clicks cannot both take the last post. */
const lock = (tx: Prisma.TransactionClient, billingAccountId: string) => tx.$queryRaw`SELECT id FROM BillingAccount WHERE id = ${billingAccountId} FOR UPDATE`;

const refuse = (message: string) => new HttpError(402, "AI_POSTS", message);

/**
 * Holds one AI post's worth of generation before a provider is called, and gives it back if
 * `work` fails. Use it once per picture or video the person asked for: automatic re-dos inside
 * one request are not counted.
 */
export async function withAiPost<T>(actor: { workspaceId: string; userId: string }, kind: AiKind, work: () => Promise<T>): Promise<T> {
  const billingAccountId = await billingOf(actor.workspaceId);
  const ent = await entitlementOf(billingAccountId);
  const enforced = billingEnforced();
  if (enforced && ent.state === "expired") throw new HttpError(402, "TRIAL_ENDED", "Your free trial has ended. Choose a plan in Plans & billing to keep making posts.");
  const period = periodKey();
  const key = `gen:${randomUUID()}`;

  const held = await prisma.$transaction(async (tx) => {
    await lock(tx, billingAccountId);
    const c = await countsOf(tx, billingAccountId, period);
    c[kind].made += 1;
    const problem = overBy(ent.plan, tally(ent.plan, c), kind);
    if (problem && enforced) throw refuse(problem);
    return tx.ledgerEntry.create({ data: { billingAccountId, unit: "AI", type: "RESERVE", kind, amount: 1, periodKey: period, idempotencyKey: key, actorUserId: actor.userId, reason: "generate" }, select: { id: true } });
   }, TX);

  try {
    return await work();
  } catch (error) {
    await prisma.ledgerEntry
      .create({ data: { billingAccountId, unit: "AI", type: "RELEASE", kind, amount: 1, periodKey: period, idempotencyKey: `${key}:release`, targetId: held.id, actorUserId: actor.userId, reason: "failed" } })
      .catch((e: Error) => console.error("[credits] release", e.name));
    throw error;
  }
}

/**
 * When posts are scheduled or approved: one AI post for each AI-made file among `mediaUrls`
 * that has not been counted before. Refuses (when enforced) if that goes over the plan.
 */
export async function chargeAiPosts(workspaceId: string, userId: string, mediaUrls: (string | null | undefined)[]) {
  const urls = [...new Set(mediaUrls.filter((u): u is string => Boolean(u)))];
  if (!urls.length) return;
  const files = await prisma.mediaAsset.findMany({ where: { workspaceId, sourceUrl: { in: urls }, aiKind: { not: null } }, select: { id: true, aiKind: true } });
  if (!files.length) return;
  const billingAccountId = await billingOf(workspaceId);
  const ent = await entitlementOf(billingAccountId);
  const enforced = billingEnforced();
  const period = periodKey();

  await prisma.$transaction(async (tx) => {
    await lock(tx, billingAccountId);
    const counted = new Set((await tx.ledgerEntry.findMany({ where: { idempotencyKey: { in: files.map((f) => `post:${f.id}`) } }, select: { idempotencyKey: true } })).map((r) => r.idempotencyKey));
    const fresh = files.filter((f) => !counted.has(`post:${f.id}`) && asKind(f.aiKind));
    if (!fresh.length) return;
    const c = await countsOf(tx, billingAccountId, period);
    for (const f of fresh) c[asKind(f.aiKind)!].posted += 1;
    for (const f of fresh) {
      const problem = overBy(ent.plan, tally(ent.plan, c), asKind(f.aiKind)!);
      if (problem && enforced) throw refuse(problem);
    }
    await tx.ledgerEntry.createMany({
      data: fresh.map((f) => ({ billingAccountId, unit: "POST" as const, type: "CAPTURE" as const, kind: f.aiKind, amount: 1, periodKey: period, idempotencyKey: `post:${f.id}`, targetId: f.id, actorUserId: userId, reason: "scheduled" })),
    });
   }, TX);
}

/** An add-on bought for this month. `idempotencyKey` is the payment's, so it is granted once. */
export async function grantAddOn(billingAccountId: string, addOn: "images10" | "videos5", idempotencyKey: string, actorUserId?: string) {
  const [kind, amount] = addOn === "images10" ? (["image", 10] as const) : (["video", 5] as const);
  await prisma.ledgerEntry.upsert({
    where: { idempotencyKey: `addon:${idempotencyKey}` },
    create: { billingAccountId, unit: "POST", type: "GRANT", kind, amount, periodKey: periodKey(), idempotencyKey: `addon:${idempotencyKey}`, actorUserId: actorUserId ?? null, reason: addOn },
    update: {},
  });
}

/** This month's AI posts for the billing page. */
export async function aiPostUsage(billingAccountId: string, plan: Plan) {
  const t = tally(plan, await countsOf(prisma, billingAccountId, periodKey()));
  return { aiPosts: t.posts, aiPostsAllowed: t.allowed.posts, videos: t.videos, videosAllowed: t.allowed.videos, premium: t.premium, premiumAllowed: t.allowed.premium, imagesMade: t.made.image, imageRetriesLeft: t.imageRetriesLeft };
}
