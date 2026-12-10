import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { HttpError, notFound } from "../../errors";
import type { CurrentWorkspace } from "../../workspaces";
import { askJson, requireBudget, type Actor } from "../../ai/client";
import { brandPromptText, loadBrandContext, type BrandContext } from "../brand-context";
import { RULES } from "../director";
import { canvasFor, FORMATS } from "../formats";
import { launch } from "../pipeline";
import { onceMore } from "./retry";
import { checkFiles, sizeGiven, turnFields, turnStage, type ChatInputs } from "./turn";

// Several posts from one request. One call decides how they differ, then each becomes its own
// design with its own chat, so any one of them can be changed, undone or used on its own.

export const BATCH_MAX = 10;
const AT_ONCE = 3;
/** A cautious cost per design (one picture, sometimes a correction), checked before starting. */
const USD_EACH = 0.06;

export const batchInput = turnFields
  .omit({ projectId: true, requestKey: true })
  .extend({
    count: z.number().int().min(2, "Choose at least two.").max(BATCH_MAX, `Make up to ${BATCH_MAX} at a time.`),
    // No underscores: the key is matched as the start of each design's request key.
    batchKey: z.string().regex(/^[a-zA-Z0-9-]{8,50}$/),
  })
  .refine(sizeGiven, "Give a width and height for a custom size.");
export type BatchInput = z.infer<typeof batchInput>;

const ideasShape = z.object({ ideas: z.array(z.object({ title: z.string(), angle: z.string() })) });
export type Idea = { title: string; angle: string };

/** Pure: exactly `count` ideas, whatever the AI sent. */
export function tidyIdeas(ideas: Idea[], count: number): Idea[] {
  const clean = ideas.map((i) => ({ title: i.title.trim().slice(0, 80), angle: i.angle.trim().slice(0, 600) })).filter((i) => i.angle).slice(0, count);
  while (clean.length < count) clean.push({ title: "", angle: "A clearly different take from the others: another subject, setting or composition." });
  return clean.map((i, n) => ({ ...i, title: i.title || `Design ${n + 1}` }));
}

export async function planIdeas(actor: Actor, ctx: BrandContext, input: { message: string; count: number; format: string }) {
  const answer = await onceMore(() =>
    askJson(
      actor,
      "write",
      `You plan a set of ${input.count} different social media posts from one request. Each will be designed separately. ` +
        "For each give title (up to 6 words, the language of the request) and angle: two or three sentences saying what this one post shows and says, " +
        "so that the set is clearly varied (different subject, setting, composition, moment or message) while looking like one brand. " +
        "Keep every requirement of the request in every post. Wording the person put in quotes belongs in every post unless they say otherwise. " +
        "If the request is a series (tips, days of the week, several products or offers), give each post its own item, in order. " +
        "Mention words to be printed only if the request asks for words. Never mention a logo. " +
        RULES,
      [brandPromptText(ctx), `Format: ${input.format}`, `Request:\n<request>\n${input.message}\n</request>`].join("\n\n"),
      ideasShape
    )
  );
  return tidyIdeas(answer.ideas, input.count);
}

const setOf = (workspaceId: string, batchKey: string) => ({ workspaceId, requestKey: { startsWith: `${batchKey}.` } });
const indexOf = (requestKey: string | null) => Number(requestKey?.split(".").pop() ?? 0);

export async function startBatch(workspace: CurrentWorkspace, userId: string, input: BatchInput) {
  await checkFiles(workspace.id, input.logoUrl, input.attachments);
  // The same set sent twice is answered with the designs already started.
  if (await prisma.creativeProject.count({ where: setOf(workspace.id, input.batchKey) })) return { batchKey: input.batchKey, run: null };
  await requireBudget(workspace.id, input.count * USD_EACH);

  const ctx = await loadBrandContext(workspace);
  const ideas = await planIdeas({ workspaceId: workspace.id, userId }, ctx, { message: input.message, count: input.count, format: FORMATS[input.format].label });
  const canvas = canvasFor(input.format, input.width, input.height);

  const jobs: { jobId: string; run: () => Promise<void> }[] = [];
  for (const [index, idea] of ideas.entries()) {
    const inputs: ChatInputs = {
      mode: "chat", request: input.message, format: input.format, quality: input.quality, logoUrl: input.logoUrl, keepProduct: input.keepProduct, attachments: input.attachments,
      messages: [{ role: "user", text: input.message }], variations: 1, assets: [],
      set: { key: input.batchKey, index, total: input.count, angle: idea.angle },
    };
    const project = await prisma.creativeProject.create({
      data: { workspaceId: workspace.id, userId, title: idea.title, format: input.format, width: canvas.width, height: canvas.height, status: "designing", inputs: inputs as unknown as Prisma.InputJsonValue, requestKey: `${input.batchKey}.${index}` },
      select: { id: true },
    });
    const { job, run } = await launch(workspace, userId, project.id, "chat", (actor, step) => turnStage(actor, workspace, project.id, step));
    await prisma.aiJob.updateMany({ where: { id: job.id, status: "RUNNING" }, data: { step: "Waiting its turn" } });
    jobs.push({ jobId: job.id, run });
  }

  /** A few at a time. Waiting jobs are kept alive so they are not taken for abandoned ones. */
  const run = async () => {
    const waiting = new Set(jobs.map((j) => j.jobId));
    const beat = setInterval(() => void prisma.aiJob.updateMany({ where: { id: { in: [...waiting] }, status: "RUNNING" }, data: { heartbeatAt: new Date() } }).catch(() => {}), 30_000);
    const queue = [...jobs];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        waiting.delete(next.jobId);
        await next.run(); // records its own failure; the rest carry on
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, worker));
    } finally {
      clearInterval(beat);
    }
  };
  return { batchKey: input.batchKey, run };
}

export async function getBatch(workspaceId: string, batchKey: string) {
  if (!/^[a-zA-Z0-9-]{8,50}$/.test(batchKey)) throw notFound();
  const rows = await prisma.creativeProject.findMany({
    where: setOf(workspaceId, batchKey),
    take: BATCH_MAX,
    select: { id: true, title: true, status: true, coverUrl: true, error: true, jobId: true, currentRevisionId: true, width: true, height: true, requestKey: true, inputs: true },
  });
  if (!rows.length) throw new HttpError(404, "NOT_FOUND", "That set of designs was not found.");
  const jobs = await prisma.aiJob.findMany({ where: { workspaceId, id: { in: rows.flatMap((r) => (r.jobId ? [r.jobId] : [])) } }, select: { id: true, status: true, step: true } });
  const designs = rows
    .sort((a, b) => indexOf(a.requestKey) - indexOf(b.requestKey))
    .map((r) => {
      const job = jobs.find((j) => j.id === r.jobId);
      const inputs = r.inputs as unknown as ChatInputs;
      return {
        id: r.id, title: r.title, status: r.status, coverUrl: r.coverUrl, error: r.error, revisionId: r.currentRevisionId, width: r.width, height: r.height,
        step: job?.status === "RUNNING" ? job.step : "",
        // A design waiting for an answer shows the designer's question.
        note: r.status === "chat" && !r.error ? (inputs.messages.findLast((m) => m.role === "assistant")?.text ?? "") : "",
      };
    });
  return { batchKey, request: (rows[0].inputs as unknown as ChatInputs).request, designs };
}
