import type { Prisma } from "@prisma/client";
import sharp from "sharp";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAiPost } from "../../credits";
import { HttpError, isUniqueClash, notFound } from "../../errors";
import { mediaBase, storeBytes } from "../../storage";
import type { CurrentWorkspace } from "../../workspaces";
import type { Actor } from "../../ai/client";
import { loadBrandContext } from "../brand-context";
import { PARTS_FOLDER } from "../background";
import { canvasFor, FORMAT_KEYS, FORMATS, MAX_SIDE, MIN_SIDE, type FormatKey } from "../formats";
import { launch, saveRevision, type Step } from "../pipeline";
import { runModel, uploadReference } from "../providers/muapi-client";
import { MUAPI_MODELS } from "../providers/muapi-models";
import type { ProviderReference } from "../providers/types";
import { muapiReady } from "../../muapi";
import { recordUse, requireBudget } from "../../ai/client";
import { isCutout, renderDesign } from "../render/compose";
import { loadAssetBytes, readMediaBytes, storedNameOf } from "../render/assets";
import type { Content, CreativeBrief, DesignSpec, PlacedAsset } from "../schema";
import { direct, type Attached, type Direction } from "./art-director";
import { chatSpec, maskOriginal } from "./finish";
import { paint } from "./paint";

// One turn of the /design chat: read the message and pictures, then paint, edit or just rearrange,
// and save the result as a new version. Runs as a background job.

const json = (v: unknown) => v as Prisma.InputJsonValue;

export const turnFields = z
  .object({
    projectId: z.string().max(40).optional(),
    message: z.string().trim().min(2, "Say what you want.").max(3000),
    format: z.enum(FORMAT_KEYS).default("ig_portrait"),
    width: z.number().int().min(MIN_SIDE).max(MAX_SIDE).optional(),
    height: z.number().int().min(MIN_SIDE).max(MAX_SIDE).optional(),
    quality: z.enum(["standard", "sharp"]).default("standard"),
    /** A logo uploaded here; pasted on exactly as it is. Empty for none. */
    logoUrl: z.string().trim().max(2083).default(""),
    attachments: z.array(z.object({ mediaId: z.string().max(40), role: z.enum(["product", "subject", "reference_style", "reference_layout"]), name: z.string().max(120).default("") })).max(6).default([]),
    /** Paste the real product photo instead of letting the model paint it into the scene. */
    keepProduct: z.boolean().default(true),
    requestKey: z.string().regex(/^[\w-]{8,60}$/),
  });
export const sizeGiven = (v: { format: string; width?: number; height?: number }) => v.format !== "custom" || Boolean(v.width && v.height);
export const turnInput = turnFields.refine(sizeGiven, "Give a width and height for a custom size.");
export type TurnInput = z.infer<typeof turnInput>;

type Message = { role: "user" | "assistant"; text: string; revisionId?: string };
export type ChatInputs = { mode: "chat"; request: string; format: FormatKey; quality: "standard" | "sharp"; logoUrl: string; keepProduct: boolean; attachments: TurnInput["attachments"]; messages: Message[]; variations: number; assets: [];
  /** How this design differs from the others made in the same go. */
  set?: { key: string; index: number; total: number; angle: string };
};

const isOwnFile = (url: string) => Boolean(storedNameOf({ objectKey: null, sourceUrl: url, deletedAt: null }));

/** The logo must be a file stored here, and attached pictures this workspace's own. */
export async function checkFiles(workspaceId: string, logoUrl: string, attachments: TurnInput["attachments"]) {
  if (logoUrl && !isOwnFile(logoUrl)) throw new HttpError(400, "LOGO", "Upload the logo again: it must be a PNG, JPG or WebP uploaded here.");
  if (!attachments.length) return;
  const found = await prisma.mediaAsset.findMany({ where: { workspaceId, id: { in: attachments.map((a) => a.mediaId) }, deletedAt: null }, select: { id: true, mimeType: true } });
  if (attachments.some((a) => !found.some((f) => f.id === a.mediaId && f.mimeType.startsWith("image/")))) throw new HttpError(400, "INVALID", "Attach pictures from this workspace only.");
}

/** Starts a turn: saves the person's message, then does the work in the background. */
export async function startTurn(workspace: CurrentWorkspace, userId: string, input: TurnInput) {
  await checkFiles(workspace.id, input.logoUrl, input.attachments);

  let projectId = input.projectId;
  let inputs: ChatInputs;
  const settings = { quality: input.quality, logoUrl: input.logoUrl, keepProduct: input.keepProduct, attachments: input.attachments };
  if (projectId) {
    const project = await prisma.creativeProject.findFirst({ where: { id: projectId, workspaceId: workspace.id } });
    if (!project) throw notFound();
    const before = project.inputs as unknown as ChatInputs;
    if (before.mode !== "chat") throw new HttpError(409, "STATE", "This design is edited with its layers, not by chat.");
    if (project.status === "designing") throw new HttpError(409, "AI_RUNNING", "Still working on your last message.");
    inputs = { ...before, ...settings, messages: [...before.messages, { role: "user", text: input.message }].slice(-40) as Message[] };
    await prisma.creativeProject.update({ where: { id: projectId }, data: { inputs: json(inputs), status: "designing" } });
  } else {
    const canvas = canvasFor(input.format, input.width, input.height);
    inputs = { mode: "chat", request: input.message, format: input.format, ...settings, messages: [{ role: "user", text: input.message }], variations: 1, assets: [] };
    try {
      const project = await prisma.creativeProject.create({
        data: { workspaceId: workspace.id, userId, title: input.message.replace(/\s+/g, " ").slice(0, 60), format: input.format, width: canvas.width, height: canvas.height, status: "designing", inputs: json(inputs), requestKey: input.requestKey },
      });
      projectId = project.id;
    } catch (error) {
      if (!isUniqueClash(error)) throw error;
      const existing = await prisma.creativeProject.findFirst({ where: { workspaceId: workspace.id, requestKey: input.requestKey }, select: { id: true } });
      if (!existing) throw error;
      return { project: { id: existing.id }, job: null, run: null };
    }
  }
  const id = projectId;
  const { job, run } = await launch(workspace, userId, id, "chat", (actor, step) => turnStage(actor, workspace, id, step));
  return { project: { id }, job, run };
}

const asReference = async (bytes: Buffer, purpose: ProviderReference["purpose"]): Promise<ProviderReference> => ({
  mimeType: "image/jpeg",
  data: (await sharp(bytes, { limitInputPixels: 50_000_000 }).rotate().resize(1536, 1536, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 90 }).toBuffer()).toString("base64"),
  purpose,
});
const asPicture = async (bytes: Buffer) => ({
  type: "image" as const,
  source: { type: "base64" as const, media_type: "image/jpeg" as const, data: (await sharp(bytes).resize(900, 900, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#808080" }).jpeg({ quality: 82 }).toBuffer()).toString("base64") },
});

/** Registers a file of this workspace as part of a design. */
async function register(actor: Actor, projectId: string, mediaId: string, role: string, bytes: Buffer, name: string): Promise<PlacedAsset> {
  const meta = await sharp(bytes).metadata();
  const transparent = meta.hasAlpha ? await isCutout(await sharp(bytes).png().toBuffer()) : false;
  const existing = await prisma.creativeAsset.findFirst({ where: { workspaceId: actor.workspaceId, projectId, mediaId, role }, select: { id: true } });
  const row = existing ?? (await prisma.creativeAsset.create({ data: { workspaceId: actor.workspaceId, projectId, mediaId, role, preserve: true }, select: { id: true } }));
  return { id: row.id, role: role as PlacedAsset["role"], url: "", width: meta.autoOrient?.width ?? meta.width ?? 1, height: meta.autoOrient?.height ?? meta.height ?? 1, transparent, name };
}

async function saveMedia(workspaceId: string, bytes: Buffer, ext: "jpg" | "png", name: string, tags: string, size: { width: number; height: number }) {
  const objectKey = await storeBytes(bytes, ext);
  const url = `${mediaBase()}/${objectKey}`;
  const media = await prisma.mediaAsset.create({
    data: { workspaceId, objectKey, sourceUrl: url, name: name.slice(0, 190), mimeType: ext === "png" ? "image/png" : "image/jpeg", sizeBytes: bytes.length, ...size, folder: PARTS_FOLDER, tags, aiKind: tags.split(",").includes("ai") ? "image" : null, status: "READY" },
    select: { id: true },
  });
  return { id: media.id, url };
}

/** The logo file as a library item of this workspace (the Create post page uploads logos without one). */
async function logoMedia(workspaceId: string, url: string) {
  const existing = await prisma.mediaAsset.findFirst({ where: { workspaceId, sourceUrl: url, deletedAt: null }, select: { id: true } });
  if (existing) return existing.id;
  const media = await prisma.mediaAsset.create({ data: { workspaceId, sourceUrl: url, name: "Logo", mimeType: "image/png", sizeBytes: 0, folder: "Brand kit", tags: "logo", status: "READY" }, select: { id: true } });
  return media.id;
}

/** The product cut out of its background, keeping the original pixels. The photo itself if that cannot be done. */
export async function cutOut(actor: Actor, bytes: Buffer) {
  const upright = await sharp(bytes).rotate().png().toBuffer();
  if (await isCutout(upright)) return upright;
  if (!muapiReady()) return upright;
  const usd = MUAPI_MODELS["ai-background-remover"].usd[""];
  try {
    await requireBudget(actor.workspaceId, usd);
    const small = await sharp(upright).resize(2048, 2048, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
    const done = await runModel("ai-background-remover", { image_url: await uploadReference(small, "image/jpeg") });
    await recordUse(actor, { provider: "muapi", model: "ai-background-remover", task: "image", images: 1, costUsd: done.costUsd ?? usd });
    return (await maskOriginal(upright, done.bytes)) ?? upright;
  } catch (error) {
    if (error instanceof HttpError && error.code === "AI_BUDGET") throw error;
    return upright; // It then sits on a clean card.
  }
}

export async function turnStage(actor: Actor, workspace: CurrentWorkspace, projectId: string, step: Step) {
  const project = await prisma.creativeProject.findFirstOrThrow({ where: { id: projectId, workspaceId: workspace.id } });
  const inputs = project.inputs as unknown as ChatInputs;
  const canvas = { width: project.width, height: project.height, format: project.format as FormatKey };
  const ctx = await loadBrandContext(workspace);
  const current = project.currentRevisionId ? await prisma.creativeRevision.findFirst({ where: { id: project.currentRevisionId, workspaceId: workspace.id } }) : null;
  const currentSpec = current ? (current.spec as unknown as DesignSpec) : null;
  const currentFiles = currentSpec ? await loadAssetBytes(workspace.id, currentSpec) : new Map<string, Buffer>();

  await step("Understanding what you want");
  const files: { role: TurnInput["attachments"][number]["role"]; name: string; mediaId: string; bytes: Buffer }[] = [];
  for (const a of inputs.attachments) {
    const bytes = await readMediaBytes(workspace.id, a.mediaId);
    if (bytes) files.push({ ...a, bytes });
  }
  const logoBytes = inputs.logoUrl ? await readLogo(inputs.logoUrl) : null;
  if (inputs.logoUrl && !logoBytes) throw new HttpError(400, "LOGO", "Upload the logo again: it could not be read.");

  const attached: Attached[] = [];
  for (const f of files) attached.push({ role: f.role, name: f.name, picture: await asPicture(f.bytes) });
  if (logoBytes) attached.push({ role: "logo", name: "", picture: await asPicture(logoBytes) });
  if (currentSpec) attached.push({ role: "current", name: "", picture: await asPicture((await renderDesign(currentSpec, currentFiles, { scale: 0.5 })).buffer) });

  const productFile = files.find((f) => f.role === "product");
  const keep = Boolean(productFile) && inputs.keepProduct;
  // One of a set: until it has a picture, the art director is also told which idea this one is.
  const set = inputs.set;
  const note = set ? `Make only ONE picture. It is number ${set.index + 1} of a set of ${set.total} different posts. This one: ${set.angle}` : "";
  const messages = set && !currentSpec ? inputs.messages.map((m, i) => (i === 0 ? { ...m, text: `${m.text}\n\n${note}` } : m)) : inputs.messages;
  const direction = await direct(actor, { messages, ctx, format: FORMATS[canvas.format].label, hasLogo: Boolean(logoBytes), keepProduct: keep, hasPicture: Boolean(currentSpec), attached, region: workspace.timezone });

  const reply = async (text: string, revisionId?: string) => {
    const fresh = await prisma.creativeProject.findFirstOrThrow({ where: { id: projectId, workspaceId: workspace.id }, select: { inputs: true } });
    const now = fresh.inputs as unknown as ChatInputs;
    return json({ ...now, messages: [...now.messages, { role: "assistant", text, ...(revisionId ? { revisionId } : {}) }].slice(-40) });
  };

  if (direction.action === "ask") {
    await prisma.creativeProject.update({ where: { id: projectId }, data: { inputs: await reply(direction.reply), status: current ? "ready" : "chat" } });
    return;
  }

  const logo = logoBytes ? { asset: await register(actor, projectId, await logoMedia(workspace.id, inputs.logoUrl), "logo", logoBytes, "Logo"), bytes: logoBytes } : null;
  const brief = briefFor(direction, inputs.request, Boolean(logo), keep);
  const content: Content = { language: "en", headline: direction.words[0] ?? "", subtitle: "", body: "", benefits: [], cta: "", contact: [], caption: direction.caption, hashtags: direction.hashtags, approved: true };

  const save = async (spec: DesignSpec, final: Buffer, qa: Parameters<typeof saveRevision>[2]["qa"], image: Record<string, unknown>, source: "generate" | "edit") => {
    const saved = await saveRevision(actor, projectId, { parentId: current?.id ?? null, source, instruction: inputs.messages.findLast((m) => m.role === "user")?.text, brief: { ...brief, image } as CreativeBrief, content, spec, jpeg: final, qa });
    await prisma.creativeProject.update({ where: { id: projectId }, data: { currentRevisionId: saved.id, headRevisionId: saved.id, coverUrl: saved.renderUrl, status: "ready", error: null, content: json(content), inputs: await reply(direction.reply, saved.id) } });
  };

  // Only moving or resizing what we pasted on: nothing is painted again, and nothing is charged for it.
  if (direction.action === "layout" && currentSpec && current) {
    await step("Rearranging");
    const spec = rearrange(currentSpec, direction, canvas, ctx);
    const { buffer } = await renderDesign(spec, currentFiles);
    await save(spec, buffer, { status: "passed", rounds: 0, backgroundsMade: 0, issues: [], checkedAt: new Date().toISOString() }, (current.brief as { image?: Record<string, unknown> }).image ?? {}, "edit");
    return;
  }

  let product: { asset: PlacedAsset; bytes: Buffer } | null = null;
  if (keep && productFile) {
    await step("Preparing your product photo");
    const cut = await cutOut(actor, productFile.bytes);
    const size = await sharp(cut).metadata();
    const media = await saveMedia(workspace.id, cut, "png", `Cut-out · ${productFile.name || "product"}`, "design,product", { width: size.width ?? 1, height: size.height ?? 1 });
    product = { asset: await register(actor, projectId, media.id, "product", cut, productFile.name || "Product"), bytes: cut };
  }

  const references: Parameters<typeof paint>[1]["references"] = [];
  if (!keep && productFile) references.push({ picture: await asReference(productFile.bytes, "product"), as: "product" });
  for (const f of files) {
    if (f.role === "subject") references.push({ picture: await asReference(f.bytes, "subject"), as: "subject" });
    if (f.role === "reference_style") references.push({ picture: await asReference(f.bytes, "style"), as: "style" });
    if (f.role === "reference_layout") references.push({ picture: await asReference(f.bytes, "layout"), as: "layout" });
  }

  // An edit works on the painted picture, without the logo and product, so they are never repainted.
  let source: ProviderReference | null = null;
  if (direction.action === "edit" && currentSpec) {
    const bg = currentSpec.layers.find((l) => l.type === "background");
    const bytes = bg?.type === "background" && bg.assetId ? currentFiles.get(bg.assetId) : null;
    if (bytes) source = await asReference(bytes, "edit_source");
  }

  // One AI post's worth per picture asked for; the automatic fix-up pass is not counted.
  const painted = await withAiPost(actor, "image", () => paint(
    actor,
    {
      direction, ctx, canvas, request: inputs.messages.filter((m) => m.role === "user").map((m) => m.text).join("\n"), sharp: inputs.quality === "sharp",
      source, previous: currentSpec?.background.prompt, references, logo, product, blendedProduct: !keep && productFile ? productFile.bytes : null,
    },
    {
      step,
      keep: async (jpeg, prompt, result) => {
        const media = await saveMedia(workspace.id, jpeg, "jpg", `Painted · ${project.title}`, "ai,design", { width: canvas.width, height: canvas.height });
        const row = await prisma.creativeAsset.create({
          data: { workspaceId: workspace.id, projectId, mediaId: media.id, role: "background", preserve: false, provider: result.provider, model: result.model.slice(0, 60), prompt, costUsd: result.costUsd.toFixed(6) },
          select: { id: true },
        });
        return row.id;
      },
    }
  ));
  const { result } = painted;
  await save(
    painted.spec,
    painted.final,
    painted.qa,
    { prompt: painted.prompt, words: direction.words, provider: result.provider, model: result.model, requestId: result.requestId ?? null, aspectRatio: result.aspectRatio, costUsd: painted.costUsd, fallbackFrom: result.fallbackFrom ?? null, references: direction.references },
    source ? "edit" : "generate"
  );
}

async function readLogo(url: string) {
  const name = storedNameOf({ objectKey: null, sourceUrl: url, deletedAt: null });
  if (!name || !/\.(png|jpg|webp)$/.test(name)) return null;
  const { openStored } = await import("../../storage");
  const { readFile } = await import("node:fs/promises");
  const file = await openStored(name);
  return file ? readFile(/* turbopackIgnore: true */ file.path).catch(() => null) : null;
}

/** The brief kept with each version, in the shape the layer editor's checks expect. */
function briefFor(d: Direction, request: string, useLogo: boolean, useProduct: boolean): CreativeBrief {
  return {
    title: request.slice(0, 80), category: "promotion", objective: "awareness", platform: "instagram", language: "en", audience: "", style: "realistic_photo", mood: "", subject: d.category,
    backgroundNeeds: "", useProduct, useLogo, showContact: false, mustSayExactly: [], keyPoints: [], constraints: [], avoid: [], question: "",
  };
}

/** Moves the pasted logo and product to where the person asked, keeping their files. */
function rearrange(spec: DesignSpec, d: Direction, canvas: { width: number; height: number; format: FormatKey }, ctx: Awaited<ReturnType<typeof loadBrandContext>>): DesignSpec {
  const bg = spec.layers.find((l) => l.type === "background");
  const logo = spec.layers.find((l) => l.type === "logo");
  const product = spec.layers.find((l) => l.type === "product");
  const backing = spec.layers.find((l) => l.id === "logo_backing");
  const placed = (l: typeof logo | typeof product): PlacedAsset | null =>
    l && (l.type === "logo" || l.type === "product") ? { id: l.assetId, role: l.type, url: "", width: l.w, height: l.h, transparent: !l.card, name: l.name } : null;
  return chatSpec({
    ...canvas, ctx, backgroundAssetId: bg?.type === "background" ? (bg.assetId ?? "") : "", prompt: spec.background.prompt,
    logo: placed(logo), logoPlace: d.logoPlace, logoSize: d.logoSize, logoBacking: backing?.type === "shape" ? backing.fill : null,
    product: placed(product), productPlace: d.productPlace,
  });
}
