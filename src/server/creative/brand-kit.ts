import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { HttpError, isUniqueClash, notFound } from "../errors";
import type { Brand } from "../ai/shapes";
import type { CurrentWorkspace } from "../workspaces";
import { brandExtras, loadBrandContext } from "./brand-context";

// The brand kit's files and contact details, as the Design studio edits them. The AI-written
// guidelines stay in the AI studio; this only adds what a designer needs: real logos, product
// photos and the contact details that may be printed.

export const addAssetInput = z.object({
  mediaId: z.string().min(1).max(40),
  kind: z.enum(["logo", "logo_light", "product", "reference"]),
  name: z.string().trim().min(1, "Give it a name.").max(120),
  notes: z.string().trim().max(500).default(""),
});
export const contactInput = brandExtras.shape.contact.unwrap();

export async function brandKit(workspace: CurrentWorkspace) {
  const ctx = await loadBrandContext(workspace);
  const profile = await prisma.brandProfile.findUnique({ where: { workspaceId: workspace.id }, select: { approvedAt: true } });
  return {
    hasGuidelines: Boolean(profile),
    approved: Boolean(profile?.approvedAt),
    name: ctx.name,
    colors: ctx.colors,
    contact: ctx.contact,
    files: [...ctx.logos, ...ctx.products, ...ctx.references].map((f) => ({ id: f.id, mediaId: f.mediaId, kind: f.kind, name: f.name, notes: f.notes, url: f.url, width: f.width, height: f.height })),
  };
}

export async function addBrandAsset(workspace: CurrentWorkspace, input: z.infer<typeof addAssetInput>) {
  const media = await prisma.mediaAsset.findFirst({ where: { id: input.mediaId, workspaceId: workspace.id, deletedAt: null }, select: { mimeType: true, sourceUrl: true } });
  if (!media || media.mimeType.startsWith("video/") || /\.(mp4|mov|webm)(\?|$)/i.test(media.sourceUrl ?? "")) throw new HttpError(400, "INVALID", "Choose a picture from this workspace.");
  const order = await prisma.brandAsset.count({ where: { workspaceId: workspace.id, kind: input.kind } });
  if (order >= 20) throw new HttpError(400, "INVALID", "Keep up to 20 of each kind.");
  try {
    await prisma.brandAsset.create({ data: { workspaceId: workspace.id, mediaId: input.mediaId, kind: input.kind, name: input.name, notes: input.notes, sortOrder: order } });
  } catch (error) {
    if (!isUniqueClash(error)) throw error;
    throw new HttpError(409, "EXISTS", "That picture is already in your brand kit.");
  }
  return brandKit(workspace);
}

export async function removeBrandAsset(workspace: CurrentWorkspace, id: string) {
  const { count } = await prisma.brandAsset.deleteMany({ where: { id, workspaceId: workspace.id } });
  if (!count) throw notFound();
  return brandKit(workspace);
}

const EMPTY_BRAND: Brand = {
  name: "", oneLiner: "", audience: "", positioning: "", voice: { traits: [], dos: [], donts: [] }, pillars: [], colors: [], fonts: { heading: "", body: "" },
  imageStyle: "", logoNotes: "", hashtags: [], avoid: [], facts: [], assumptions: [],
};

/** Saves the contact details. With no guidelines yet, starts an empty, unapproved set the AI studio can fill in. */
export async function saveContact(workspace: CurrentWorkspace, contact: z.infer<typeof contactInput>) {
  const row = await prisma.brandProfile.findUnique({ where: { workspaceId: workspace.id }, select: { data: true } });
  const data = { ...((row?.data as object | null) ?? { ...EMPTY_BRAND, name: workspace.name }), contact };
  await prisma.brandProfile.upsert({ where: { workspaceId: workspace.id }, create: { workspaceId: workspace.id, data, sources: [], approvedAt: null }, update: { data } });
  return brandKit(workspace);
}
