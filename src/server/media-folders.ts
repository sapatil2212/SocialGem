import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { HttpError, isUniqueClash } from "./errors";

// Media library folders, always for one workspace. A file names its folder in
// MediaAsset.folder; a MediaFolder row lets a folder exist while it is empty.
// The database compares names without case, so "Logos" and "logos" are one folder.
// Every folder can be renamed or deleted. The app saves new uploads into "Post Uploads"
// and new AI images into "AI images", so those names come back when that happens.

/** What MediaAsset.folder holds for a file that is in no folder. */
export const UNFILED = "All Media";
const RESERVED = [UNFILED, "Unfiled", "All", "All files"].map((n) => n.toLowerCase());

export type FolderInfo = { name: string; count: number };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const missing = () => new HttpError(404, "NOT_FOUND", "That folder no longer exists.");
const taken = () => new HttpError(409, "FOLDER_EXISTS", "A folder with that name already exists.");
const reserved = () => new HttpError(400, "INVALID", "That name is used by the library. Pick a different one.");

// Until the MediaFolder migration has run there is nowhere to keep an empty folder.
// Everything else (renaming, deleting, moving) works from the files alone.
// Asked without causing a database error; a missing table is asked again after a minute.
let tableFound = false;
let checkedAt = 0;
async function hasFolderTable() {
  if (tableFound || Date.now() - checkedAt < 60_000) return tableFound;
  checkedAt = Date.now();
  const rows = await prisma.$queryRaw<{ n: bigint | number }[]>`SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'MediaFolder'`;
  tableFound = Number(rows[0]?.n ?? 0) > 0;
  if (!tableFound) console.warn("[media] The MediaFolder table is missing, so empty folders can't be saved. Run `npx prisma migrate deploy`.");
  return tableFound;
}

/** Files waiting to go out in a post. Deleting them would break the post. */
async function inUse(tx: Prisma.TransactionClient, workspaceId: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const targets = await tx.postTarget.findMany({
    where: { workspaceId, status: { notIn: ["PUBLISHED", "FAILED", "CANCELLED"] }, OR: [{ mediaId: { in: ids } }, { mediaId: null, post: { mediaId: { in: ids } } }] },
    select: { mediaId: true, post: { select: { mediaId: true } } },
  });
  return new Set(targets.map((t) => t.mediaId ?? t.post.mediaId).filter((id): id is string => Boolean(id)));
}

export function mediaFolders(workspaceId: string) {
  /** The real name of a folder, or null when there is no such folder. */
  async function find(name: string, tx: Prisma.TransactionClient = prisma, table = true) {
    if (same(name, UNFILED)) return null;
    if (table) {
      const row = await tx.mediaFolder.findFirst({ where: { workspaceId, name }, select: { name: true } });
      if (row) return row.name;
    }
    const file = await tx.mediaAsset.findFirst({ where: { workspaceId, folder: name, deletedAt: null }, select: { folder: true } });
    return file?.folder ?? null;
  }

  return {
    list: async () => {
      const table = await hasFolderTable();
      const [rows, groups, videos] = await Promise.all([
        table ? prisma.mediaFolder.findMany({ where: { workspaceId }, orderBy: { name: "asc" }, take: 500 }) : [],
        prisma.mediaAsset.groupBy({ by: ["folder"], where: { workspaceId, deletedAt: null }, _count: { _all: true } }),
        prisma.mediaAsset.count({ where: { workspaceId, deletedAt: null, mimeType: { startsWith: "video/" } } }),
      ]);
      const byName = new Map<string, FolderInfo>();
      const add = (name: string, count: number) => {
        const seen = byName.get(name.toLowerCase());
        if (seen) seen.count += count;
        else byName.set(name.toLowerCase(), { name, count });
      };
      for (const r of rows) add(r.name, 0);
      let total = 0;
      let unfiled = 0;
      for (const g of groups) {
        total += g._count._all;
        if (same(g.folder, UNFILED)) unfiled += g._count._all;
        else add(g.folder, g._count._all);
      }
      const folders = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
      return { folders, total, unfiled, videos, images: total - videos, canKeepEmpty: table };
    },

    create: async (name: string) => {
      if (RESERVED.includes(name.toLowerCase())) throw reserved();
      if (!(await hasFolderTable())) {
        throw new HttpError(503, "NEEDS_UPDATE", "New folders need a one-time database update that hasn't been run yet. Ask your admin to run the latest migration.");
      }
      if (await find(name)) throw taken();
      try {
        const row = await prisma.mediaFolder.create({ data: { workspaceId, name }, select: { name: true } });
        return { name: row.name, count: 0 } satisfies FolderInfo;
      } catch (error) {
        if (isUniqueClash(error)) throw taken();
        throw error;
      }
    },

    /** Renames a folder and moves every file in it. */
    rename: async (from: string, to: string) => {
      if (RESERVED.includes(to.toLowerCase())) throw reserved();
      const table = await hasFolderTable();
      try {
        return await prisma.$transaction(async (tx) => {
          const current = await find(from, tx, table);
          if (!current) throw missing();
          if (!same(current, to) && (await find(to, tx, table))) throw taken();
          if (table) {
            await tx.mediaFolder.deleteMany({ where: { workspaceId, name: current } });
            await tx.mediaFolder.create({ data: { workspaceId, name: to } });
          }
          // Deleted files move too, so nothing points at the old name.
          const { count } = await tx.mediaAsset.updateMany({ where: { workspaceId, folder: current }, data: { folder: to } });
          return { name: to, moved: count };
        });
      } catch (error) {
        if (isUniqueClash(error)) throw taken();
        throw error;
      }
    },

    /** Deletes a folder. Its files become unfiled, or are deleted unless a waiting post uses them. */
    remove: async (name: string, files: "unfile" | "delete") => {
      const table = await hasFolderTable();
      return prisma.$transaction(async (tx) => {
        const current = await find(name, tx, table);
        if (!current) throw missing();
        const where = { workspaceId, folder: current, deletedAt: null };
        let deleted = 0;
        if (files === "delete") {
          const ids = (await tx.mediaAsset.findMany({ where, select: { id: true }, take: 5000 })).map((a) => a.id);
          const keep = await inUse(tx, workspaceId, ids);
          const gone = ids.filter((id) => !keep.has(id));
          if (gone.length) deleted = (await tx.mediaAsset.updateMany({ where: { workspaceId, id: { in: gone }, deletedAt: null }, data: { deletedAt: new Date(), status: "DELETED" } })).count;
        }
        const { count: unfiled } = await tx.mediaAsset.updateMany({ where, data: { folder: UNFILED } });
        await tx.mediaAsset.updateMany({ where: { workspaceId, folder: current }, data: { folder: UNFILED } });
        if (table) await tx.mediaFolder.deleteMany({ where: { workspaceId, name: current } });
        // `kept` are files a waiting post still uses; they were left unfiled instead of deleted.
        return { deleted, unfiled, kept: files === "delete" ? unfiled : 0 };
      });
    },

    /** Moves files into a folder, or out of every folder with UNFILED. */
    move: async (ids: string[], folder: string) => {
      const target = same(folder, UNFILED) ? UNFILED : await find(folder, prisma, await hasFolderTable());
      if (!target) throw missing();
      const { count } = await prisma.mediaAsset.updateMany({ where: { workspaceId, id: { in: ids }, deletedAt: null }, data: { folder: target } });
      return { moved: count, folder: target };
    },
  };
}
