import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { Prisma } from "@prisma/client";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { HttpError } from "./errors";
import { hashPassword, verifyPassword } from "./password";
import { mediaBase, sniff, storageDir, storeBytes } from "./storage";

// The signed-in person's own profile: photo, password, and deleting the account.

const STORED = /^[a-f0-9]{32}\.(jpg|png|webp|gif|mp4|mov|webm)$/;
const MAX_PHOTO = 5 * 1024 * 1024;

/** The stored file name behind one of our /m/ links, or null for anything else (a Google photo, say). */
export function storedName(url: string | null | undefined) {
  const name = url?.split(/[?#]/)[0].split("/").pop() ?? "";
  return url && /\/m\//.test(url) && STORED.test(name) ? name : null;
}

/** Removes stored files that nothing points at any more. Never fails the request. */
async function forget(names: (string | null)[]) {
  for (const name of new Set(names.filter((n): n is string => Boolean(n)))) {
    const [media, users] = await Promise.all([
      prisma.mediaAsset.count({ where: { OR: [{ objectKey: name }, { sourceUrl: { endsWith: `/${name}` } }] } }),
      prisma.user.count({ where: { image: { endsWith: `/${name}` } } }),
    ]);
    if (media || users) continue;
    await unlink(/* turbopackIgnore: true */ join(storageDir(), name)).catch(() => {});
  }
}

/** A square profile photo, re-encoded so nothing hidden in the original survives. */
export async function setPhoto(userId: string, file: File, origin: string | null) {
  if (!file.size) throw new HttpError(400, "EMPTY", "That file is empty.");
  if (file.size > MAX_PHOTO) throw new HttpError(413, "TOO_LARGE", "Photos can be up to 5 MB.");
  const raw = Buffer.from(await file.arrayBuffer());
  const kind = sniff(raw.subarray(0, 16));
  if (kind !== "jpg" && kind !== "png" && kind !== "webp") throw new HttpError(415, "FILE_TYPE", "Upload a JPG, PNG or WebP photo.");
  let bytes: Buffer;
  try {
    bytes = await sharp(raw, { limitInputPixels: 50_000_000 }).rotate().resize(256, 256, { fit: "cover" }).webp({ quality: 88 }).toBuffer();
  } catch {
    throw new HttpError(415, "FILE_BROKEN", "That photo could not be read. Try saving it again as JPG or PNG.");
  }
  const name = await storeBytes(bytes, "webp");
  const before = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { image: true } });
  const image = `${mediaBase(origin)}/${name}`;
  await prisma.user.update({ where: { id: userId }, data: { image } });
  await forget([storedName(before.image)]);
  return { image };
}

export async function removePhoto(userId: string) {
  const before = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { image: true } });
  await prisma.user.update({ where: { id: userId }, data: { image: null } });
  await forget([storedName(before.image)]);
  return { image: null };
}

/** Needs the current password. Every session ends, so the person signs in again with the new one. */
export async function changePassword(userId: string, current: string, next: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
  if (!user.passwordHash) throw new HttpError(409, "NO_PASSWORD", "This account logs in with Google and has no password.");
  if (!(await verifyPassword(current, user.passwordHash))) throw new HttpError(400, "PASSWORD", "Your current password is not right.");
  if (current === next) throw new HttpError(400, "SAME", "Choose a password you have not used here.");
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(next), sessionVersion: { increment: 1 } } });
  return { done: true };
}

/** What deleting would remove, shown before the person confirms. */
export async function deletionSummary(userId: string) {
  const billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
  const owned = billing ? await prisma.workspace.findMany({ where: { billingAccountId: billing.id }, select: { id: true, name: true } }) : [];
  const ids = owned.map((w) => w.id);
  const [posts, media, channels, joined] = await Promise.all([
    prisma.post.count({ where: { workspaceId: { in: ids } } }),
    prisma.mediaAsset.count({ where: { workspaceId: { in: ids }, deletedAt: null } }),
    prisma.socialAccount.count({ where: { workspaceId: { in: ids } } }),
    prisma.workspaceMember.count({ where: { userId, workspaceId: { notIn: ids } } }),
  ]);
  return { workspaces: owned.map((w) => w.name), posts, media, channels, joined };
}

const PAID_STATUSES = ["ACTIVE", "TRIALING", "PAST_DUE"] as const;

/**
 * Deletes the account and everything it owns: its workspaces with their posts, media,
 * channels, AI work and notifications, and its uploaded files. Workspaces it only joined
 * lose this member and nothing else. A plan still being paid must be cancelled first.
 * Payments and invoices are tax records, so when there are any they stay (with the credit
 * history), tied to an
 * anonymous, disabled login; otherwise the login itself is deleted too.
 */
export async function deleteAccount(userId: string, input: { password?: string; confirm: string }) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, passwordHash: true, image: true } });
  if (input.confirm.trim().toUpperCase() !== "DELETE") throw new HttpError(400, "CONFIRM", 'Type DELETE to confirm.');
  if (user.passwordHash && !(await verifyPassword(input.password ?? "", user.passwordHash))) throw new HttpError(400, "PASSWORD", "That password is not right.");

  const billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: userId }, select: { id: true } });
  if (billing) {
    const paying = await prisma.subscription.count({ where: { billingAccountId: billing.id, status: { in: [...PAID_STATUSES] }, provider: { not: null } } });
    if (paying) throw new HttpError(409, "SUBSCRIBED", "Cancel your paid plan first, then delete the account.");
  }
  const workspaceIds = billing ? (await prisma.workspace.findMany({ where: { billingAccountId: billing.id }, select: { id: true } })).map((w) => w.id) : [];
  const media = await prisma.mediaAsset.findMany({ where: { workspaceId: { in: workspaceIds } }, select: { objectKey: true, sourceUrl: true } });
  const files = [...media.flatMap((m) => [m.objectKey, storedName(m.sourceUrl)]), storedName(user.image)];

  const kept = await prisma.$transaction(
    async (tx) => {
      const inOwned = { workspaceId: { in: workspaceIds } };
      if (workspaceIds.length) {
        // Children first: several links refuse to let a parent go while something points at it.
        await tx.publishAttempt.deleteMany({ where: { target: inOwned } });
        await tx.postTarget.deleteMany({ where: inOwned });
        await tx.post.deleteMany({ where: inOwned });
        await tx.contentIdea.deleteMany({ where: inOwned });
        await tx.contentPlan.deleteMany({ where: inOwned });
        await tx.contentResearch.deleteMany({ where: inOwned });
        await tx.brandProfile.deleteMany({ where: inOwned });
        await tx.aiJob.deleteMany({ where: inOwned });
        await tx.aiUsage.deleteMany({ where: inOwned });
        await tx.postTag.deleteMany({ where: inOwned });
        // Designs and the brand kit point at media, so they go first.
        await tx.creativeAsset.deleteMany({ where: inOwned });
        await tx.creativeRevision.deleteMany({ where: inOwned });
        await tx.creativeProject.deleteMany({ where: inOwned });
        await tx.brandAsset.deleteMany({ where: inOwned });
        await tx.mediaAsset.deleteMany({ where: inOwned });
        await tx.mediaFolder.deleteMany({ where: inOwned });
        await tx.connectAttempt.deleteMany({ where: inOwned });
        await tx.socialAccount.deleteMany({ where: inOwned });
        await tx.notification.deleteMany({ where: inOwned });
        await tx.workspaceMember.deleteMany({ where: inOwned });
        await tx.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
      }
      await tx.verificationToken.deleteMany({ where: { identifier: { contains: `:${userId}:` } } });

      let records = 0;
      if (billing) {
        // Payments (and their invoices) are the tax records. Credit bookkeeping is not.
        records = await tx.payment.count({ where: { billingAccountId: billing.id } });
        if (!records) {
          await tx.ledgerEntry.deleteMany({ where: { billingAccountId: billing.id } });
          await tx.subscription.deleteMany({ where: { billingAccountId: billing.id } });
          await tx.billingAccount.delete({ where: { id: billing.id } });
        }
      }
      if (records) {
        // Kept for the tax records only: no name, no email, no way to log in.
        await tx.account.deleteMany({ where: { userId } });
        await tx.session.deleteMany({ where: { userId } });
        await tx.workspaceMember.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        await tx.connectAttempt.deleteMany({ where: { userId } });
        await tx.user.update({ where: { id: userId }, data: { name: "Deleted user", email: null, image: null, passwordHash: null, emailVerified: null, disabledAt: new Date(), sessionVersion: { increment: 1 } } });
        await tx.billingAccount.update({ where: { id: billing!.id }, data: { businessName: null, billingAddress: Prisma.DbNull, gstin: null } });
      } else {
        await tx.user.delete({ where: { id: userId } });
      }
      await tx.auditLog.create({ data: { actorUserId: null, action: "user.deleted_self", entityType: "User", entityId: userId, after: { workspaces: workspaceIds.length, keptBillingRecords: Boolean(records) } } });
      return Boolean(records);
    },
    { timeout: 60_000, maxWait: 10_000 }
  );
  await forget(files);
  return { deleted: true, keptBillingRecords: kept };
}
