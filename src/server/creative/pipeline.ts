import type { AiJob, CreativeProject, Prisma } from "@prisma/client";
import sharp from "sharp";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAiPost } from "../credits";
import { HttpError, isUniqueClash, notFound } from "../errors";
import { mediaBase, storeBytes } from "../storage";
import type { CurrentWorkspace } from "../workspaces";
import type { Actor } from "../ai/client";
import { contactLines, loadBrandContext, type BrandContext } from "./brand-context";
import { makeBackground, referenceFor } from "./background";
import { writeContent } from "./content";
import { directBrief, directorInput } from "./director";
import { canvasFor, MAX_SIDE, MIN_SIDE, type FormatKey } from "./formats";
import { planDesign } from "./planner";
import type { ProviderReference } from "./providers/types";
import { qaAndFix } from "./qa/run";
import type { QaReport } from "./qa/types";
import { checkVision } from "./qa/vision";
import { isCutout, renderDesign } from "./render/compose";
import { assetIdsOf, loadAssetBytes, readMediaBytes } from "./render/assets";
import { content as contentShape, designSpec, PRESERVED_ROLES, type AssetRole, type Content, type CreativeBrief, type DesignSpec, type PlacedAsset } from "./schema";

// The design workflow, end to end, as background jobs:
//   start → brief and words (the person reviews them) → design each variation → quality checks.
// Every stage saves what it finished before the next one starts, so a failure keeps the work done.

const json = (v: unknown) => v as Prisma.InputJsonValue;
export const RENDERS_FOLDER = "AI designs";
export type Step = (text: string) => Promise<void>;

// ---------- Inputs ----------

export const startInput = directorInput.extend({
  width: z.number().int().min(MIN_SIDE).max(MAX_SIDE).optional(),
  height: z.number().int().min(MIN_SIDE).max(MAX_SIDE).optional(),
  variations: z.number().int().min(1).max(4).default(2),
  engine: z.enum(["auto", "gemini", "muapi", "flux"]).default("auto"),
  requestKey: z.string().regex(/^[\w-]{8,60}$/),
}).refine((v) => v.format !== "custom" || (v.width && v.height), "Give a width and height for a custom size.");
export type StartInput = z.infer<typeof startInput>;
type Inputs = Omit<StartInput, "requestKey">;

export const approveInput = z.object({ content: contentShape.omit({ approved: true, language: true }) });
export const answerInput = z.object({ answer: z.string().trim().min(1, "Write an answer.").max(1000) });
export const specInput = z.object({ baseRevisionId: z.string().max(40), spec: designSpec });
export const exportInput = z.object({ revisionId: z.string().max(40).optional(), scale: z.union([z.literal(1), z.literal(2)]).default(1), format: z.enum(["jpeg", "png"]).default("jpeg") });

// ---------- Jobs ----------

const STALE = 3 * 60_000;

export async function launch(workspace: CurrentWorkspace, userId: string, projectId: string, stage: "brief" | "design" | "chat", work: (actor: Actor, step: Step) => Promise<void>) {
  await prisma.aiJob.updateMany({ where: { workspaceId: workspace.id, status: "RUNNING", heartbeatAt: { lt: new Date(Date.now() - STALE) } }, data: { status: "FAILED", activeKey: null, error: "This was interrupted. Please start it again.", finishedAt: new Date() } });
  let job: AiJob;
  try {
    job = await prisma.aiJob.create({ data: { workspaceId: workspace.id, userId, kind: "creative", input: json({ projectId, stage }), status: "RUNNING", activeKey: `creative:${projectId}`, step: "Starting", heartbeatAt: new Date() } });
  } catch (error) {
    if (isUniqueClash(error)) throw new HttpError(409, "AI_RUNNING", "This design is already being worked on.");
    throw error;
  }
  await prisma.creativeProject.updateMany({ where: { id: projectId, workspaceId: workspace.id }, data: { jobId: job.id, error: null } });
  const mine = { id: job.id, status: "RUNNING" as const };
  const run = async () => {
    const beat = setInterval(() => void prisma.aiJob.updateMany({ where: mine, data: { heartbeatAt: new Date() } }).catch(() => {}), 30_000);
    const step: Step = async (text) => {
      const { count } = await prisma.aiJob.updateMany({ where: mine, data: { step: text.slice(0, 300), heartbeatAt: new Date() } });
      if (!count) throw new HttpError(409, "STOPPED", "This was stopped.");
    };
    try {
      await work({ workspaceId: workspace.id, userId, jobId: job.id }, step);
      await prisma.aiJob.updateMany({ where: mine, data: { status: "DONE", activeKey: null, step: "Done", finishedAt: new Date() } });
    } catch (error) {
      const known = error instanceof HttpError;
      if (!known) console.error("[creative]", stage, (error as Error).name, (error as Error).message?.slice(0, 200));
      const message = known ? error.message : "Something went wrong. Please try again.";
      await prisma.aiJob.updateMany({ where: mine, data: { status: "FAILED", activeKey: null, error: message.slice(0, 300), finishedAt: new Date() } }).catch(() => {});
      const done = await prisma.creativeRevision.count({ where: { projectId, workspaceId: workspace.id } });
      await prisma.creativeProject.updateMany({ where: { id: projectId, workspaceId: workspace.id }, data: { status: stage !== "brief" && done ? "ready" : stage === "design" ? "content" : stage === "chat" ? "chat" : "failed", error: message.slice(0, 300) } }).catch(() => {});
    } finally {
      clearInterval(beat);
    }
  };
  return { job: showJob(job), run };
}

const showJob = (j: AiJob) => ({ id: j.id, status: j.status, step: j.step, error: j.error });

// ---------- Start, question, words ----------

/** Files attached to a request must be this workspace's pictures. */
async function checkAttachments(workspaceId: string, assets: Inputs["assets"]) {
  if (!assets.length) return;
  const found = await prisma.mediaAsset.findMany({ where: { workspaceId, id: { in: assets.map((a) => a.mediaId) }, deletedAt: null }, select: { id: true, mimeType: true, sourceUrl: true } });
  for (const a of assets) {
    const m = found.find((f) => f.id === a.mediaId);
    if (!m || m.mimeType.startsWith("video/") || /\.(mp4|mov|webm)(\?|$)/i.test(m.sourceUrl ?? "")) throw new HttpError(400, "INVALID", "Attach pictures from this workspace only.");
  }
}

export async function startProject(workspace: CurrentWorkspace, userId: string, input: StartInput) {
  await checkAttachments(workspace.id, input.assets);
  const canvas = canvasFor(input.format, input.width, input.height);
  const { requestKey, ...inputs } = input;
  let project: CreativeProject;
  try {
    project = await prisma.creativeProject.create({
      data: { workspaceId: workspace.id, userId, title: input.request.replace(/\s+/g, " ").slice(0, 60), format: input.format, width: canvas.width, height: canvas.height, status: "briefing", inputs: json(inputs), requestKey },
    });
  } catch (error) {
    if (!isUniqueClash(error)) throw error;
    // The same request sent twice: answer with the design already started.
    const existing = await prisma.creativeProject.findFirst({ where: { workspaceId: workspace.id, requestKey }, select: { id: true } });
    if (!existing) throw error;
    return { project: { id: existing.id }, job: null, run: null };
  }
  const { job, run } = await launch(workspace, userId, project.id, "brief", (actor, step) => briefStage(actor, workspace, project.id, inputs, step));
  return { project: { id: project.id }, job, run };
}

async function briefStage(actor: Actor, workspace: CurrentWorkspace, projectId: string, inputs: Inputs, step: Step) {
  await step("Understanding your request");
  const ctx = await loadBrandContext(workspace);
  const brief = await directBrief(actor, ctx, inputs);
  if (brief.question) {
    await prisma.creativeProject.updateMany({ where: { id: projectId, workspaceId: workspace.id }, data: { status: "question", question: brief.question, brief: json(brief) } });
    return;
  }
  await step("Writing the words");
  const content = await writeContent(actor, ctx, brief, inputs.format);
  await prisma.creativeProject.updateMany({ where: { id: projectId, workspaceId: workspace.id }, data: { status: "content", question: null, brief: json(brief), content: json(content), title: brief.title.slice(0, 120) } });
}

async function own(workspaceId: string, projectId: string) {
  const project = await prisma.creativeProject.findFirst({ where: { id: projectId, workspaceId } });
  if (!project) throw notFound();
  return project;
}

export async function answerQuestion(workspace: CurrentWorkspace, userId: string, projectId: string, answer: string) {
  const project = await own(workspace.id, projectId);
  if (project.status !== "question") throw new HttpError(409, "STATE", "This design is not waiting for an answer.");
  const inputs = project.inputs as unknown as Inputs;
  const next: Inputs = { ...inputs, request: `${inputs.request}\n\nThe designer asked: ${project.question}\nAnswer: ${answer}`.slice(0, 3000) };
  await prisma.creativeProject.update({ where: { id: project.id }, data: { inputs: json(next), status: "briefing", question: null } });
  return launch(workspace, userId, project.id, "brief", (actor, step) => briefStage(actor, workspace, project.id, next, step));
}

/** Saves the words as the person approved them and starts the design. Contact lines must come from the brand kit. */
export async function approveContent(workspace: CurrentWorkspace, userId: string, projectId: string, edited: z.infer<typeof approveInput>["content"]) {
  const project = await own(workspace.id, projectId);
  if (project.status !== "content" && project.status !== "ready") throw new HttpError(409, "STATE", "The words cannot be changed right now.");
  const brief = project.brief as unknown as CreativeBrief;
  const ctx = await loadBrandContext(workspace);
  const allowed = contactLines(ctx, 4);
  if (edited.contact.some((c) => !allowed.includes(c))) throw new HttpError(400, "INVALID", "Contact details come from your brand kit. Change them there.");
  if (!edited.headline.trim()) throw new HttpError(400, "INVALID", "Write a headline.");
  const content: Content = { ...edited, language: brief.language, approved: true };
  await prisma.creativeProject.update({ where: { id: project.id }, data: { content: json(content), status: "designing" } });
  return launch(workspace, userId, project.id, "design", (actor, step) => designStage(actor, workspace, project.id, step));
}

// ---------- Design ----------

/** Registers a picture this design keeps exactly as it is (logo, product), and reads its real shape. */
async function preserved(actor: Actor, projectId: string, mediaId: string, role: AssetRole, name: string) {
  const bytes = await readMediaBytes(actor.workspaceId, mediaId);
  if (!bytes) return null;
  const meta = await sharp(bytes).metadata().catch(() => null);
  if (!meta?.width || !meta.height) return null;
  const transparent = meta.hasAlpha ? await isCutout(await sharp(bytes).png().toBuffer()) : false;
  const row = await prisma.creativeAsset.create({ data: { workspaceId: actor.workspaceId, projectId, mediaId, role, preserve: true }, select: { id: true } });
  const asset: PlacedAsset = { id: row.id, role, url: "", width: meta.autoOrient?.width ?? meta.width, height: meta.autoOrient?.height ?? meta.height, transparent, name };
  return { asset, bytes };
}

async function nextNumber(projectId: string) {
  return (await prisma.creativeRevision.count({ where: { projectId } })) + 1;
}

export async function saveRevision(actor: Actor, projectId: string, data: { parentId: string | null; source: string; instruction?: string; brief: CreativeBrief; content: Content; spec: DesignSpec; jpeg: Buffer; qa: QaReport }) {
  const name = await storeBytes(data.jpeg, "jpg");
  const renderUrl = `${mediaBase()}/${name}`;
  for (let tries = 0; ; tries++) {
    try {
      return await prisma.creativeRevision.create({
        data: { workspaceId: actor.workspaceId, projectId, parentId: data.parentId, number: await nextNumber(projectId), source: data.source, instruction: (data.instruction ?? "").slice(0, 2000), brief: json(data.brief), content: json(data.content), spec: json(data.spec), renderUrl, qa: json(data.qa), createdById: actor.userId },
        select: { id: true, number: true, renderUrl: true },
      });
    } catch (error) {
      if (!isUniqueClash(error) || tries > 3) throw error;
    }
  }
}

async function designStage(actor: Actor, workspace: CurrentWorkspace, projectId: string, step: Step) {
  const project = await own(workspace.id, projectId);
  const inputs = project.inputs as unknown as Inputs;
  const brief = project.brief as unknown as CreativeBrief;
  const content = project.content as unknown as Content;
  const ctx: BrandContext = await loadBrandContext(workspace);
  const canvas = { width: project.width, height: project.height, format: project.format as FormatKey };

  await step("Gathering your logo and product photos");
  const pick = (role: AssetRole) => inputs.assets.find((a) => a.role === role);
  const bytes = new Map<string, Buffer>();
  const placed: { product?: PlacedAsset | null; image?: PlacedAsset | null; logo?: PlacedAsset | null } = {};
  const productSource = pick("product") ?? (brief.useProduct && ctx.products[0] ? { mediaId: ctx.products[0].mediaId, name: ctx.products[0].name } : undefined);
  if (brief.useProduct && productSource) {
    const p = await preserved(actor, projectId, productSource.mediaId, "product", productSource.name || "Product");
    if (p) (placed.product = p.asset), bytes.set(p.asset.id, p.bytes);
  }
  const imageSource = pick("image");
  if (imageSource) {
    const p = await preserved(actor, projectId, imageSource.mediaId, "image", imageSource.name || "Picture");
    if (p) (placed.image = p.asset), bytes.set(p.asset.id, p.bytes);
  }
  const logoSource = pick("logo") ?? (brief.useLogo && ctx.logos[0] ? { mediaId: ctx.logos[0].mediaId, name: "Logo" } : undefined);
  if (brief.useLogo && logoSource) {
    const p = await preserved(actor, projectId, logoSource.mediaId, "logo", "Logo");
    if (p) (placed.logo = p.asset), bytes.set(p.asset.id, p.bytes);
  }
  const references: ProviderReference[] = [];
  for (const r of inputs.assets.filter((a) => a.role === "reference_style" || a.role === "reference_layout")) {
    references.push(await referenceFor(workspace.id, r.mediaId, r.role === "reference_layout" ? "layout" : "style"));
  }

  const total = inputs.variations;
  let first: string | null = null;
  let best = null as { id: string; rank: number } | null;
  const failures: string[] = [];
  for (let v = 0; v < total; v++) {
    const label = total > 1 ? `Design ${v + 1} of ${total}: ` : "";
    try {
      // One AI post's worth per design asked for; automatic background re-dos are not counted.
      await withAiPost(actor, "image", async () => {
        await step(`${label}planning the layout`);
        const { spec: planned } = await planDesign(actor, ctx, brief, content, canvas, placed, v);
        await step(`${label}making the background`);
        const bg = await makeBackground(actor, { project: { id: projectId, title: project.title }, spec: planned, brief, content, ctx, engine: inputs.engine, references });
        const assets = new Map(bytes);
        assets.set(bg.asset.id, bg.bytes);
        await step(`${label}checking quality`);
        const checked = await qaAndFix(
          { spec: bg.spec, assets, brief, content, ctx, expect: placed, enforceContent: true },
          {
            vision: (i) => checkVision(actor, { ...i, brief }),
            newBackground: async (spec, reasons) => {
              await step(`${label}making a better background`);
              const again = await makeBackground(actor, { project: { id: projectId, title: project.title }, spec, brief, content, ctx, engine: inputs.engine, references, avoid: reasons.map((r) => r.message) });
              return { spec: again.spec, assetId: again.asset.id, bytes: again.bytes };
            },
          }
        );
        const saved = await saveRevision(actor, projectId, { parentId: null, source: "generate", brief, content, spec: checked.spec, jpeg: checked.buffer, qa: checked.qa });
        first ??= saved.id;
        const rank = { passed: 0, needs_review: 1, failed: 2 }[checked.qa.status];
        if (!best || rank < best.rank) best = { id: saved.id, rank };
      });
    } catch (error) {
      // One variation failing does not lose the others.
      if (error instanceof HttpError && error.code === "STOPPED") throw error;
      failures.push(error instanceof HttpError ? error.message : "Something went wrong.");
      if (error instanceof HttpError && ["AI_KEY", "AI_NOT_SET", "AI_BUDGET", "AI_BUSY", "AI_POSTS", "TRIAL_ENDED"].includes(error.code)) break;
    }
  }
  if (!best) throw new HttpError(502, "DESIGN_FAILED", failures[0] ?? "No design could be made. Please try again.");
  const cover = await prisma.creativeRevision.findFirst({ where: { id: best.id, workspaceId: workspace.id }, select: { renderUrl: true } });
  await prisma.creativeProject.update({
    where: { id: projectId },
    data: { status: "ready", currentRevisionId: best.id, headRevisionId: best.id, coverUrl: cover?.renderUrl ?? null, error: failures.length ? `${failures.length} of ${total} designs could not be made: ${failures[0]}`.slice(0, 300) : null },
  });
}

// ---------- Editing, history, export ----------

async function revisionOf(workspaceId: string, projectId: string, revisionId: string) {
  const rev = await prisma.creativeRevision.findFirst({ where: { id: revisionId, projectId, workspaceId } });
  if (!rev) throw notFound();
  return rev;
}

/** A change made by hand in the editor. Checked (without moving anything the person placed) and saved as a new version. */
export async function editSpec(workspace: CurrentWorkspace, userId: string, projectId: string, input: z.infer<typeof specInput>) {
  const project = await own(workspace.id, projectId);
  if (project.status !== "ready") throw new HttpError(409, "STATE", "This design is not ready to edit.");
  const base = await revisionOf(workspace.id, projectId, input.baseRevisionId);
  const spec = input.spec;
  if (spec.width !== project.width || spec.height !== project.height) throw new HttpError(400, "INVALID", "The design size cannot change here.");
  // Only pictures that belong to this design may be used.
  const ids = assetIdsOf(spec);
  const mine = await prisma.creativeAsset.count({ where: { workspaceId: workspace.id, projectId, id: { in: ids } } });
  if (mine !== ids.length) throw new HttpError(400, "INVALID", "That picture is not part of this design.");
  const ctx = await loadBrandContext(workspace);
  const assets = await loadAssetBytes(workspace.id, spec);
  const brief = base.brief as unknown as CreativeBrief;
  const content = base.content as unknown as Content;
  const checked = await qaAndFix({ spec, assets, brief, content, ctx, expect: {}, enforceContent: false }, {}, { maxRounds: 0, maxBackgrounds: 0 });
  const actor: Actor = { workspaceId: workspace.id, userId };
  const saved = await saveRevision(actor, projectId, { parentId: base.id, source: "manual", brief, content, spec, jpeg: checked.buffer, qa: checked.qa });
  await prisma.creativeProject.update({ where: { id: projectId }, data: { currentRevisionId: saved.id, headRevisionId: saved.id, coverUrl: saved.renderUrl } });
  return getProject(workspace, projectId);
}

/** Undo goes to the version this one came from; redo to the newest version made from this one. */
export async function moveInHistory(workspace: CurrentWorkspace, projectId: string, to: "undo" | "redo" | { revisionId: string }) {
  const project = await own(workspace.id, projectId);
  if (!project.currentRevisionId) throw new HttpError(409, "STATE", "There is nothing to go back to yet.");
  const current = await revisionOf(workspace.id, projectId, project.currentRevisionId);
  let target: string | null = null;
  if (to === "undo") target = current.parentId;
  else if (to === "redo") target = (await prisma.creativeRevision.findFirst({ where: { workspaceId: workspace.id, projectId, parentId: current.id }, orderBy: { createdAt: "desc" }, select: { id: true } }))?.id ?? null;
  else target = (await revisionOf(workspace.id, projectId, to.revisionId)).id;
  if (!target) throw new HttpError(409, "STATE", to === "undo" ? "There is nothing to undo." : "There is nothing to redo.");
  await prisma.creativeProject.update({ where: { id: projectId }, data: { currentRevisionId: target } });
  return getProject(workspace, projectId);
}

/** Renders a version at full quality and saves it to the media library. */
export async function exportDesign(workspace: CurrentWorkspace, projectId: string, input: z.infer<typeof exportInput>) {
  const project = await own(workspace.id, projectId);
  const rev = await revisionOf(workspace.id, projectId, input.revisionId ?? project.currentRevisionId ?? "");
  const spec = designSpec.parse(rev.spec);
  const assets = await loadAssetBytes(workspace.id, spec);
  const { buffer, report, mimeType } = await renderDesign(spec, assets, { scale: input.scale, format: input.format });
  if (report.missingAssets.length) throw new HttpError(409, "MISSING_FILE", "A picture this design uses is missing. Open the design and check it.");
  const name = await storeBytes(buffer, input.format === "png" ? "png" : "jpg");
  const url = `${mediaBase()}/${name}`;
  const media = await prisma.mediaAsset.create({
    data: { workspaceId: workspace.id, objectKey: name, sourceUrl: url, name: `${project.title} · v${rev.number}${input.scale === 2 ? " · 2x" : ""}`.slice(0, 190), mimeType, sizeBytes: buffer.length, width: report.width, height: report.height, folder: RENDERS_FOLDER, tags: "ai,design", aiKind: "image", status: "READY" },
    select: { id: true },
  });
  return { url, mediaId: media.id, width: report.width, height: report.height, caption: [(rev.content as unknown as Content).caption, (rev.content as unknown as Content).hashtags.join(" ")].filter(Boolean).join("\n\n") };
}

// ---------- Reading ----------

export async function listProjects(workspaceId: string) {
  const rows = await prisma.creativeProject.findMany({ where: { workspaceId }, orderBy: { updatedAt: "desc" }, take: 60, select: { id: true, title: true, format: true, width: true, height: true, status: true, coverUrl: true, updatedAt: true } });
  return { projects: rows };
}

export async function getProject(workspace: CurrentWorkspace, projectId: string) {
  const project = await own(workspace.id, projectId);
  const [revisions, job, current] = await Promise.all([
    prisma.creativeRevision.findMany({ where: { workspaceId: workspace.id, projectId }, orderBy: { number: "asc" }, select: { id: true, number: true, parentId: true, source: true, instruction: true, renderUrl: true, qa: true, createdAt: true } }),
    project.jobId ? prisma.aiJob.findFirst({ where: { id: project.jobId, workspaceId: workspace.id } }) : null,
    project.currentRevisionId ? prisma.creativeRevision.findFirst({ where: { id: project.currentRevisionId, workspaceId: workspace.id } }) : null,
  ]);
  const ctx = await loadBrandContext(workspace);
  const assets = await prisma.creativeAsset.findMany({ where: { workspaceId: workspace.id, projectId }, select: { id: true, role: true, preserve: true, media: { select: { sourceUrl: true } } } });
  const chat = project.inputs as unknown as { mode?: string; messages?: { role: "user" | "assistant"; text: string; revisionId?: string }[] };
  return {
    mode: chat.mode === "chat" ? ("chat" as const) : ("layers" as const),
    messages: chat.messages ?? [],
    project: {
      id: project.id, title: project.title, format: project.format, width: project.width, height: project.height, status: project.status, question: project.question, error: project.error,
      brief: project.brief as unknown as CreativeBrief | null, content: project.content as unknown as Content | null, inputs: project.inputs as unknown as Inputs, currentRevisionId: project.currentRevisionId,
    },
    job: job ? showJob(job) : null,
    revisions: revisions.map((r) => ({ ...r, qaStatus: (r.qa as QaReport | null)?.status ?? null, qa: undefined })),
    current: current ? { id: current.id, number: current.number, parentId: current.parentId, spec: current.spec as unknown as DesignSpec, qa: current.qa as unknown as QaReport | null, renderUrl: current.renderUrl, content: current.content as unknown as Content } : null,
    assets: assets.map((a) => ({ id: a.id, role: a.role, preserve: a.preserve, url: a.media.sourceUrl })),
    allowedContact: contactLines(ctx, 4),
  };
}

export async function deleteProject(workspaceId: string, projectId: string) {
  const { count } = await prisma.creativeProject.deleteMany({ where: { id: projectId, workspaceId } });
  if (!count) throw notFound();
  return { success: true };
}

export { PRESERVED_ROLES };
