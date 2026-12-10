import { HttpError } from "../../errors";
import { generateImage, muapiReady } from "../../muapi";
import { MUAPI_FLUX } from "./config";
import { runModel, uploadReference } from "./muapi-client";
import { MUAPI_MODELS, payloadFor, selectModel } from "./muapi-models";
import { ProviderError, type Capabilities, type EditRequest, type ImageProvider, type ImageRequest, type ImageResult, type ProviderReference } from "./types";

// MuAPI. The primary provider is Nano Banana 2.1: it paints whole designs, writes legible text,
// takes up to 14 reference pictures and edits. Flux Schnell is a cheap draft model, text only.

async function nano(prompt: string, req: ImageRequest, references: ProviderReference[]): Promise<ImageResult> {
  const choice = selectModel({ references: references.length, width: req.width, height: req.height, sharp: req.sharp });
  const urls: string[] = [];
  for (const r of references.slice(0, choice.model.maxReferences)) urls.push(await uploadReference(Buffer.from(r.data, "base64"), r.mimeType));
  const done = await runModel(choice.model.id, payloadFor(choice, prompt, urls));
  return { bytes: done.bytes, provider: "muapi", model: choice.model.id, costUsd: done.costUsd ?? choice.usd, aspectRatio: choice.aspectRatio, width: req.width, height: req.height, requestId: done.requestId };
}

export const muapiNano: ImageProvider = {
  id: "muapi",
  model: () => MUAPI_MODELS["nano-banana-2-1"].id,
  ready: muapiReady,
  capabilities: (): Capabilities => ({ aspectRatios: MUAPI_MODELS["nano-banana-2-1"].aspectRatios, step: 0, maxSide: 2752, maxReferences: MUAPI_MODELS["nano-banana-2-1-edit"].maxReferences, edit: true, maxPromptChars: 8000 }),
  estimate: (req) => selectModel({ references: 0, width: req.width, height: req.height }).usd,
  generate(req) {
    const refs = req.references ?? [];
    const note = refs.length && !req.referencesExplained ? "\n\nThe attached pictures are inspiration only. Do not copy any text, logo, product or person from them." : "";
    return nano((req.prompt + note).slice(0, 8000), req, refs);
  },
  edit(req: EditRequest) {
    const prompt =
      `Edit the first attached picture: ${req.instruction}\n` +
      "Keep everything else exactly as it is: layout, subjects, lettering and empty areas.\n\n" +
      `The picture as a whole: ${req.prompt}`;
    return nano(prompt.slice(0, 8000), req, [req.source, ...(req.references ?? [])]);
  },
};

/** The canvas shape in 64-pixel steps, its long side at the verified maximum for the most detail. */
export function fluxSize(width: number, height: number) {
  const k = MUAPI_FLUX.maxSide / Math.max(width, height);
  const snap = (v: number) => Math.max(MUAPI_FLUX.step * 4, Math.round((v * k) / MUAPI_FLUX.step) * MUAPI_FLUX.step);
  return { width: Math.min(MUAPI_FLUX.maxSide, snap(width)), height: Math.min(MUAPI_FLUX.maxSide, snap(height)) };
}

export const muapiFlux: ImageProvider = {
  id: "flux",
  model: () => MUAPI_FLUX.model,
  ready: muapiReady,
  capabilities: (): Capabilities => ({ aspectRatios: [], step: MUAPI_FLUX.step, maxSide: MUAPI_FLUX.maxSide, maxReferences: 0, edit: false, maxPromptChars: 3000 }),
  estimate: () => MUAPI_FLUX.usd,
  async generate(req) {
    const size = fluxSize(req.width, req.height);
    let b64: string;
    try {
      b64 = await generateImage(req.prompt.slice(0, 3000), size);
    } catch (error) {
      if (error instanceof HttpError) throw new ProviderError(error.status, error.code, error.message, error.code === "PROVIDER" || error.code === "AI_TIMEOUT");
      throw new ProviderError(502, "IMAGE_PROVIDER", "MuAPI did not return a picture. Please try again.", true);
    }
    return { bytes: Buffer.from(b64, "base64"), provider: "flux", model: MUAPI_FLUX.model, costUsd: MUAPI_FLUX.usd, aspectRatio: `${size.width}:${size.height}`, ...size };
  },
};
