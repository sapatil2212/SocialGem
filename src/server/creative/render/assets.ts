import { readFile } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { openStored } from "../../storage";
import type { DesignSpec } from "../schema";

// Reads the pictures a design uses from our own storage, for this workspace only.
// A picture that cannot be found is left out; the renderer reports it and QA fails the design.

export const assetIdsOf = (spec: DesignSpec) => [...new Set(spec.layers.flatMap((l) => ("assetId" in l && l.assetId ? [l.assetId] : [])))];

type MediaRow = { objectKey: string | null; sourceUrl: string | null; deletedAt: Date | null };

/** The stored file name of a library item: its objectKey, or the name in its own /m/ link. */
export function storedNameOf(media: MediaRow) {
  if (media.deletedAt) return null;
  if (media.objectKey) return media.objectKey;
  try {
    return /\/m\/([a-f0-9]{32}\.[a-z0-9]+)$/.exec(new URL(media.sourceUrl ?? "").pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

async function bytesOf(media: MediaRow) {
  const name = storedNameOf(media);
  const file = name ? await openStored(name) : null;
  return file ? readFile(/* turbopackIgnore: true */ file.path).catch(() => null) : null;
}

/** One library picture of this workspace, as bytes, or null when it is not ours or not stored here. */
export async function readMediaBytes(workspaceId: string, mediaId: string) {
  const media = await prisma.mediaAsset.findFirst({ where: { id: mediaId, workspaceId, deletedAt: null }, select: { objectKey: true, sourceUrl: true, deletedAt: true, mimeType: true } });
  return media ? bytesOf(media) : null;
}

export async function loadAssetBytes(workspaceId: string, spec: DesignSpec) {
  const ids = assetIdsOf(spec);
  const rows = ids.length
    ? await prisma.creativeAsset.findMany({ where: { workspaceId, id: { in: ids } }, select: { id: true, media: { select: { objectKey: true, sourceUrl: true, deletedAt: true } } } })
    : [];
  const bytes = new Map<string, Buffer>();
  for (const row of rows) {
    const data = await bytesOf(row.media);
    if (data) bytes.set(row.id, data);
  }
  return bytes;
}
