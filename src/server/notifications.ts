import type { Platform, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fromPlatform, type TargetOptions } from "./data";

// The bell in the top bar. Notifications are made from what already happened in the
// workspace (posts published or failed, channels that need reconnecting) the first time
// someone looks, one row per person and event, so read and unread is kept per person.
// The dedupe key makes doing this again harmless.

const DAYS = 14;
const NAMES: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", youtube: "YouTube", tiktok: "TikTok", x_twitter: "X", linkedin: "LinkedIn", threads: "Threads", pinterest: "Pinterest" };
const platformName = (p: Platform) => NAMES[fromPlatform(p)] ?? fromPlatform(p);
const short = (text: string | null | undefined, n = 70) => {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export type NoticeData = { kind: "published" | "failed" | "check" | "reconnect"; title: string; body: string; href: string };

async function collect(userId: string, workspaceId: string) {
  const since = new Date(Date.now() - DAYS * 86_400_000);
  const [targets, accounts] = await Promise.all([
    prisma.postTarget.findMany({
      where: { workspaceId, status: { in: ["PUBLISHED", "FAILED", "NEEDS_CHECK"] }, updatedAt: { gte: since } },
      orderBy: { updatedAt: "desc" },
      take: 40,
      select: { id: true, status: true, platform: true, options: true, updatedAt: true, publishedAt: true, errorMessage: true, socialAccount: { select: { name: true } }, post: { select: { title: true, caption: true } } },
    }),
    prisma.socialAccount.findMany({ where: { workspaceId, status: "NEEDS_RECONNECT" }, take: 20, select: { id: true, name: true, platform: true, updatedAt: true } }),
  ]);
  const rows: Prisma.NotificationCreateManyInput[] = [];
  for (const t of targets) {
    const where = `${platformName(t.platform)}${t.socialAccount?.name ? ` (${t.socialAccount.name})` : ""}`;
    const what = short(t.post.title || t.post.caption) || "Your post";
    const data: NoticeData =
      t.status === "PUBLISHED"
        ? { kind: "published", title: `Published on ${where}`, body: what, href: "/calendar" }
        : t.status === "FAILED"
          ? { kind: "failed", title: `Could not post to ${where}`, body: short(t.errorMessage, 110) || what, href: "/calendar" }
          : { kind: "check", title: `Check your post on ${where}`, body: what, href: "/calendar" };
    // YouTube's own switch cannot be set for them, so they are reminded to set it.
    if (t.status === "PUBLISHED" && t.platform === "YOUTUBE" && (t.options as TargetOptions | null)?.aiContent) {
      const note: NoticeData = { kind: "check", title: "Mark your YouTube video as altered content", body: `Open "${what}" in the calendar, then switch it on in YouTube Studio.`, href: "/calendar" };
      rows.push({ userId, workspaceId, type: "post.disclose", data: note, dedupeKey: `${userId}:target:${t.id}:disclose`, createdAt: t.publishedAt ?? t.updatedAt });
    }
    rows.push({ userId, workspaceId, type: `post.${data.kind}`, data, dedupeKey: `${userId}:target:${t.id}:${t.status}`, createdAt: t.publishedAt ?? t.updatedAt });
  }
  for (const a of accounts) {
    const data: NoticeData = { kind: "reconnect", title: `Reconnect ${platformName(a.platform)}`, body: `${a.name} needs signing in again before it can post.`, href: "/integrations" };
    rows.push({ userId, workspaceId, type: "account.reconnect", data, dedupeKey: `${userId}:account:${a.id}:${a.updatedAt.getTime()}`, createdAt: a.updatedAt });
  }
  if (rows.length) await prisma.notification.createMany({ data: rows, skipDuplicates: true });
}

export async function listNotifications(userId: string, workspaceId: string) {
  await collect(userId, workspaceId);
  const where = { userId, workspaceId };
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, type: true, data: true, readAt: true, createdAt: true } }),
    prisma.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return { items, unread };
}

/** Marks some, or all, of this person's notifications in this workspace as read. */
export async function markRead(userId: string, workspaceId: string, ids?: string[]) {
  const { count } = await prisma.notification.updateMany({ where: { userId, workspaceId, readAt: null, ...(ids ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
  return { marked: count };
}
