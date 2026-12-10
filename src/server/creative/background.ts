import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { HttpError } from "../errors";
import { mediaBase, storeBytes } from "../storage";
import { readMediaBytes } from "./render/assets";
import type { Actor } from "../ai/client";
import type { BrandContext } from "./brand-context";
import { backgroundPrompt } from "./prompt-builder";
import { produceImage, type Engine } from "./providers/registry";
import type { ProviderReference } from "./providers/types";
import type { Content, CreativeBrief, DesignSpec } from "./schema";

// Makes (or changes) only the background picture of a design. Every other layer is left alone.

/** The library folder where pictures made for designs are kept, apart from people's uploads. */
export const PARTS_FOLDER = "Design parts";

/** A stored picture of this workspace as a reference for the image model: shrunk, never altered otherwise. */
export async function referenceFor(workspaceId: string, mediaId: string, purpose: ProviderReference["purpose"]): Promise<ProviderReference> {
  const bytes = await readMediaBytes(workspaceId, mediaId);
  if (!bytes) throw new HttpError(400, "INVALID", "That reference must be a picture uploaded here.");
  const data = await sharp(bytes, { limitInputPixels: 50_000_000 }).rotate().resize(1536, 1536, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer().catch(() => null);
  if (!data) throw new HttpError(400, "INVALID", "That reference picture could not be read.");
  return { mimeType: "image/jpeg", data: data.toString("base64"), purpose };
}

export type BackgroundInput = {
  project: { id: string; title: string };
  spec: DesignSpec;
  brief: CreativeBrief;
  content: Content;
  ctx: BrandContext;
  engine?: Engine;
  /** Mood or layout inspiration (never products or logos). */
  references?: ProviderReference[];
  /** Change the existing background instead of starting again, e.g. "warmer light". */
  change?: string;
  /** Problems with the last background that the new one must avoid (from QA). */
  avoid?: string[];
};

/** Makes the background, stores it, and returns the spec with only its background layer pointing at it. */
export async function makeBackground(actor: Actor, input: BackgroundInput) {
  const { spec } = input;
  const bg = spec.layers.find((l) => l.type === "background");
  if (!bg || bg.type !== "background") throw new HttpError(400, "INVALID", "This design has no background layer.");
  const brief = input.avoid?.length ? { ...input.brief, avoid: [...input.brief.avoid, ...input.avoid] } : input.brief;
  const prompt = backgroundPrompt({ spec, brief, content: input.content, ctx: input.ctx, change: input.change });

  let edit: { source: ProviderReference; instruction: string } | undefined;
  if (input.change && bg.assetId) {
    const current = await prisma.creativeAsset.findFirst({ where: { id: bg.assetId, workspaceId: actor.workspaceId, projectId: input.project.id }, select: { mediaId: true } });
    if (current) edit = { source: await referenceFor(actor.workspaceId, current.mediaId, "edit_source"), instruction: input.change };
  }

  const made = await produceImage(actor, { prompt, width: spec.width, height: spec.height, references: edit ? undefined : input.references }, { engine: edit ? "gemini" : input.engine, edit });
  const objectKey = await storeBytes(made.jpeg, "jpg");
  const url = `${mediaBase()}/${objectKey}`;
  const asset = await prisma.$transaction(async (tx) => {
    const media = await tx.mediaAsset.create({
      data: {
        workspaceId: actor.workspaceId, objectKey, sourceUrl: url, name: `Background · ${input.project.title}`.slice(0, 190), mimeType: "image/jpeg",
        sizeBytes: made.jpeg.length, width: spec.width, height: spec.height, folder: PARTS_FOLDER, tags: "ai,design,background", aiKind: "image", status: "READY",
      },
    });
    return tx.creativeAsset.create({
      data: {
        workspaceId: actor.workspaceId, projectId: input.project.id, mediaId: media.id, role: "background", preserve: false,
        provider: made.result.provider, model: made.result.model.slice(0, 60), prompt: edit ? `${prompt}\n\nEdit: ${input.change}` : prompt, costUsd: made.result.costUsd.toFixed(6),
      },
      select: { id: true, mediaId: true },
    });
  });

  const next: DesignSpec = { ...spec, layers: spec.layers.map((l) => (l.id === bg.id ? { ...l, assetId: asset.id } : l)) };
  return { spec: next, asset: { ...asset, url }, bytes: made.jpeg, prompt, provider: made.result.provider, model: made.result.model, costUsd: made.result.costUsd, edited: Boolean(edit) };
}
