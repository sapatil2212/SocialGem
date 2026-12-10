import sharp from "sharp";
import { HttpError } from "../../errors";
import { recordUse, requireBudget, type Actor } from "../../ai/client";
import { RETRY } from "./config";
import { gemini } from "./gemini";
import { muapiFlux, muapiNano } from "./muapi";
import { ProviderError, type EditRequest, type ImageProvider, type ImageRequest, type ImageResult } from "./types";

// Picks an image provider by what the request needs, runs it with retries, budget and cost
// tracking, and returns a picture cropped to the exact canvas size.

/** In order of preference: MuAPI is the primary provider, Gemini direct is the fallback, Flux makes drafts. */
export const PROVIDERS: ImageProvider[] = [muapiNano, gemini, muapiFlux];
export type Engine = "auto" | "gemini" | "muapi" | "flux";

type Need = { engine?: Engine; references?: number; edit?: boolean };
/** Every provider that can really do the job, the one asked for first. */
export function candidates(o: Need = {}): ImageProvider[] {
  const ready = PROVIDERS.filter((p) => p.ready());
  // The picture being edited counts as one of the pictures sent.
  const pictures = (o.references ?? 0) + (o.edit ? 1 : 0);
  const fits = (p: ImageProvider) => (!o.edit || (p.capabilities().edit && Boolean(p.edit))) && pictures <= p.capabilities().maxReferences;
  const able = ready.filter(fits);
  // Flux is only used when asked for, or when nothing else is set up.
  const main = able.filter((p) => p.id !== "flux");
  const list = main.length ? main : able;
  const asked = o.engine && o.engine !== "auto" ? able.find((p) => p.id === o.engine) : undefined;
  if (asked) return [asked, ...list.filter((p) => p !== asked)];
  if (list.length) return list;
  if (!ready.length) throw new HttpError(503, "AI_NOT_SET", "No image provider is set up on this server yet. Add MUAPI_API_KEY or GEMINI_API_KEY.");
  throw new HttpError(503, "AI_NOT_SET", o.edit ? "Editing a picture needs MuAPI or Gemini. Add MUAPI_API_KEY on the server." : "Reference pictures need MuAPI or Gemini. Add MUAPI_API_KEY on the server.");
}
export const pickProvider = (o: Need = {}): ImageProvider => candidates(o)[0];

/** Failures where another provider may succeed, and nothing was charged by the first one. */
const CAN_FALL_BACK = new Set(["AI_KEY", "AI_CREDITS", "AI_BUSY", "IMAGE_PROVIDER"]);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Tries again only when the failure is transient (timeout, 429, 5xx), at most RETRY.tries times in all. */
export async function withRetry<T>(fn: () => Promise<T>, tries = RETRY.tries, delays = RETRY.delaysMs): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!(error instanceof ProviderError) || !error.transient || attempt >= tries) throw error;
      await wait(delays[Math.min(attempt - 1, delays.length - 1)] ?? 2000);
    }
  }
}

/** Decodes and re-encodes the provider's bytes at exactly width × height, cropping from the centre. */
export async function fitToCanvas(bytes: Buffer, width: number, height: number, focus: "centre" | "attention" = "centre") {
  try {
    return await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().resize(width, height, { fit: "cover", position: focus }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
  } catch {
    throw new ProviderError(502, "IMAGE_SHAPE", "The image service sent a file we could not read.", false);
  }
}

export type Produced = { jpeg: Buffer; result: ImageResult; provider: ImageProvider };

/**
 * One picture: budget check, provider call with retries, cost recorded, cropped to the canvas.
 * If the first provider is unavailable (and has not charged for the job), the next one that
 * supports the same inputs is used, and the result says so.
 */
export async function produceImage(actor: Actor, req: ImageRequest, o: { engine?: Engine; edit?: Pick<EditRequest, "source" | "instruction"> } = {}): Promise<Produced> {
  const list = candidates({ engine: o.engine, references: req.references?.length ?? 0, edit: Boolean(o.edit) });
  let failed: unknown;
  for (const [index, provider] of list.entries()) {
    await requireBudget(actor.workspaceId, provider.estimate(req));
    let result: ImageResult;
    try {
      result = await withRetry(() => (o.edit ? provider.edit!({ ...req, ...o.edit }) : provider.generate(req)));
    } catch (error) {
      // Some failures are still billed; record them so the budget stays honest.
      const charged = (error as { charged?: number }).charged;
      if (charged) await recordUse(actor, { provider: provider.id, model: provider.model(), task: "image", images: 1, costUsd: charged });
      if (charged !== undefined || !(error instanceof ProviderError) || !CAN_FALL_BACK.has(error.code) || index === list.length - 1) throw error;
      failed = error;
      continue;
    }
    await recordUse(actor, { provider: result.provider, model: result.model.slice(0, 60), task: "image", images: 1, costUsd: result.costUsd });
    if (failed) result.fallbackFrom = list[0].id;
    return { jpeg: await fitToCanvas(result.bytes, req.width, req.height), result, provider };
  }
  throw failed;
}
