import { prisma } from "@/lib/prisma";
import { PLANS, planNamed, type PlanKey } from "@/lib/plans";
import { mailReady, sendReminder, sendWelcome } from "./mail";
import { billingEnforced, entitlementOf } from "./plan";

// The first days of an account: the plan picked at sign-up, the welcome pop-up and email,
// the reminder before a trial or plan runs out, and who may still sign in once it has.
// Welcome and reminders are kept as rows in Notification (no workspace, so they never show
// in the bell): the dedupe key makes each happen once.

export const PLAN_COOKIE = "sg_plan";
const DAY = 86_400_000;
const REMIND_DAYS = 5;

export const pickPlan = (value: unknown): PlanKey => (PLANS.some((p) => p.key === value) ? (value as PlanKey) : "starter");
export const appUrl = () => (process.env.APP_URL || process.env.NEXTAUTH_URL || "").replace(/\/$/, "");

/**
 * Where to pay for a plan. A Razorpay payment page per plan (PAYMENT_LINK_STARTER, ...), or one
 * for all (PAYMENT_LINK_URL). Until those are set, people are sent to the contact page.
 */
export function paymentLink(plan: string = "starter") {
  const own = process.env[`PAYMENT_LINK_${plan.toUpperCase()}`]?.trim();
  const any = process.env.PAYMENT_LINK_URL?.trim();
  const link = own || any;
  return link && /^https:\/\//.test(link) ? link : `${appUrl()}/contact?plan=${encodeURIComponent(plan)}`;
}

/**
 * On sign-in: a brand-new person gets the welcome pop-up (once) and a welcome email.
 * Older accounts never do, so switching this on does not greet everyone again.
 */
export async function welcomeNewUser(userId: string, plan: unknown) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true, createdAt: true } });
  if (!user?.email || Date.now() - user.createdAt.getTime() > DAY) return false;
  const chosen = pickPlan(plan);
  const { count } = await prisma.notification.createMany({ data: [{ userId, type: "welcome", data: { plan: chosen }, dedupeKey: `${userId}:welcome` }], skipDuplicates: true });
  if (!count) return false;
  if (mailReady()) {
    const billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
    const ends = billing ? (await entitlementOf(billing.id)).endsAt : new Date(Date.now() + 7 * DAY);
    await sendWelcome(user.email, user.name, planNamed(chosen)!.name, ends, `${appUrl()}/overview`).catch((e: Error) => console.error("[mail] welcome", e.name));
    await prisma.notification.updateMany({ where: { dedupeKey: `${userId}:welcome` }, data: { emailedAt: new Date() } });
  }
  return true;
}

/** Whether to show the welcome pop-up, and what to put in it. */
export async function welcomeState(userId: string) {
  const row = await prisma.notification.findUnique({ where: { dedupeKey: `${userId}:welcome` }, select: { data: true, readAt: true } });
  if (!row || row.readAt) return { show: false as const };
  const billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
  const ent = billing ? await entitlementOf(billing.id) : null;
  const plan = planNamed(pickPlan((row.data as { plan?: string } | null)?.plan))!;
  return { show: true as const, plan, trialEndsAt: ent?.endsAt.toISOString() ?? null };
}

export async function dismissWelcome(userId: string) {
  await prisma.notification.updateMany({ where: { dedupeKey: `${userId}:welcome`, readAt: null }, data: { readAt: new Date() } });
  return { done: true };
}

/**
 * Once a free trial is over, its owner cannot sign in until they pay. Anyone who also works
 * in a workspace that is still on a trial or plan can, and so can admins.
 */
export async function loginAllowed(userId: string) {
  if (!billingEnforced()) return true;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true, memberships: { select: { workspace: { select: { billingAccountId: true } } } } } });
  if (!user || user.isSuperAdmin || !user.memberships.length) return true;
  const accounts = [...new Set(user.memberships.map((m) => m.workspace.billingAccountId))];
  for (const id of accounts) if ((await entitlementOf(id)).state !== "expired") return true;
  return false;
}

/** The plan to offer someone whose trial has ended: the one they picked, or Starter. */
export async function chosenPlan(userId: string) {
  const row = await prisma.notification.findUnique({ where: { dedupeKey: `${userId}:welcome` }, select: { data: true } });
  return planNamed(pickPlan((row?.data as { plan?: string } | null)?.plan))!;
}

/**
 * Emails the owner of every trial or plan that ends within 5 days, once per period, with a
 * link to pay. Only while billing is switched on, so grandfathered accounts are left alone.
 */
export async function sendExpiryReminders(now = new Date()) {
  if (!billingEnforced() || !mailReady()) return { sent: 0 };
  const soon = new Date(now.getTime() + REMIND_DAYS * DAY);
  // Trials end 7 days after sign-up, so only recent accounts can be in the window.
  const accounts = await prisma.billingAccount.findMany({
    where: { OR: [{ createdAt: { gte: new Date(now.getTime() - 8 * DAY) } }, { trialUsedAt: { gte: new Date(now.getTime() - 8 * DAY) } }, { subscriptions: { some: { status: { in: ["ACTIVE", "PAST_DUE"] }, periodEnd: { gt: now, lte: soon } } } }] },
    select: { id: true, owner: { select: { id: true, email: true, name: true, disabledAt: true } } },
    take: 500,
  });
  let sent = 0;
  for (const account of accounts) {
    const { owner } = account;
    if (!owner.email || owner.disabledAt) continue;
    const ent = await entitlementOf(account.id, now);
    if (ent.state === "expired" || ent.endsAt > soon || ent.endsAt <= now) continue;
    const key = `${owner.id}:reminder:${account.id}:${ent.endsAt.getTime()}`;
    const { count } = await prisma.notification.createMany({ data: [{ userId: owner.id, type: "billing.reminder", data: { endsAt: ent.endsAt.toISOString(), plan: ent.plan.key }, dedupeKey: key }], skipDuplicates: true });
    if (!count) continue;
    const plan = ent.state === "trial" ? await chosenPlan(owner.id) : ent.plan;
    try {
      await sendReminder(owner.email, owner.name, ent.state === "trial" ? "free trial" : `${ent.plan.name} plan`, ent.endsAt, plan.name, paymentLink(plan.key));
      await prisma.notification.updateMany({ where: { dedupeKey: key }, data: { emailedAt: new Date() } });
      sent++;
    } catch (error) {
      // Let the next run try again.
      await prisma.notification.deleteMany({ where: { dedupeKey: key } });
      console.error("[mail] reminder", (error as Error).name);
    }
  }
  return { sent };
}

type Holder = { sgBillingJobs?: ReturnType<typeof setInterval> };
/** Started with the server, like the publisher. BILLING_JOBS=off stops it. */
export function startBillingJobs(everyMs = 60 * 60_000) {
  const g = globalThis as Holder;
  if (g.sgBillingJobs || process.env.BILLING_JOBS === "off") return;
  g.sgBillingJobs = setInterval(() => void sendExpiryReminders().catch((e: Error) => console.error("[billing]", e.name)), everyMs);
  setTimeout(() => void sendExpiryReminders().catch((e: Error) => console.error("[billing]", e.name)), 60_000);
}
