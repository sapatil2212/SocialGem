import { findImage, geminiReady, geminiRequest, type ImageSize } from "../../ai/images";
import { nearestRatio } from "../formats";
import { GEMINI } from "./config";
import { ProviderError, type Capabilities, type EditRequest, type ImageProvider, type ImageRequest, type ImageResult } from "./types";

// Gemini: the primary provider. Takes reference pictures, edits pictures, 14 aspect ratios.

/** 2K when the 1K picture would be smaller than the canvas (e.g. a 1920 px tall story). */
export const sizeFor = (width: number, height: number): ImageSize => (Math.max(width, height) > GEMINI.sizes["1K"].longSide ? "2K" : "1K");

async function run(prompt: string, req: ImageRequest, references: { mimeType: "image/png" | "image/jpeg" | "image/webp"; data: string }[]): Promise<ImageResult> {
  const size = sizeFor(req.width, req.height);
  const aspectRatio = nearestRatio(req.width, req.height, GEMINI.aspectRatios);
  const reply = await geminiRequest(prompt.slice(0, 8000), { size, aspectRatio, references });
  const found = findImage(reply);
  // Google charges once it answers; the caller records the cost even when no picture came back.
  if (!found) throw Object.assign(new ProviderError(422, "IMAGE_REFUSED", "Gemini did not return a picture. Try describing it differently.", false), { charged: GEMINI.sizes[size].usd });
  const [a, b] = aspectRatio.split(":").map(Number);
  const long = GEMINI.sizes[size].longSide;
  return { bytes: Buffer.from(found.data, "base64"), provider: "gemini", model: GEMINI.model(), costUsd: GEMINI.sizes[size].usd, aspectRatio, width: a >= b ? long : Math.round((long * a) / b), height: a >= b ? Math.round((long * b) / a) : long };
}

export const gemini: ImageProvider = {
  id: "gemini",
  model: GEMINI.model,
  ready: geminiReady,
  capabilities: (): Capabilities => ({ aspectRatios: GEMINI.aspectRatios, step: 0, maxSide: GEMINI.sizes["2K"].longSide, maxReferences: GEMINI.maxReferences, edit: true, maxPromptChars: 8000 }),
  estimate: (req) => GEMINI.sizes[sizeFor(req.width, req.height)].usd,
  generate(req) {
    const refs = (req.references ?? []).slice(0, GEMINI.maxReferences);
    const uses = [...new Set(refs.map((r) => (r.purpose === "layout" ? "composition" : "mood, colour and lighting")))].join("; ");
    const note = refs.length && !req.referencesExplained
      ? `\n\nThe attached ${refs.length === 1 ? "picture is" : "pictures are"} inspiration only (${uses}). Do not copy any text, logo, product or person from ${refs.length === 1 ? "it" : "them"}.`
      : "";
    return run(req.prompt + note, req, refs);
  },
  edit(req: EditRequest) {
    const prompt =
      `Edit the first attached picture: ${req.instruction}\n` +
      `Keep everything else exactly as it is: composition, subjects, camera angle and empty areas.${req.referencesExplained ? "" : " Add no text, letters, logos or products."}\n\n` +
      `The picture as a whole: ${req.prompt}`;
    return run(prompt, req, [req.source, ...(req.references ?? [])].slice(0, GEMINI.maxReferences));
  },
};
