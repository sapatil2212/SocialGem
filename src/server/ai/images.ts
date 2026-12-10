import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { HttpError } from "../errors";
import { generateImage as muapiGenerateImage, muapiReady } from "../muapi";
import { mediaBase, openStored, storeBytes } from "../storage";
import { geminiKey as key, geminiReady } from "./ready";
import { recordUse, requireBudget, type Actor } from "./client";
import { GEMINI, MUAPI_FLUX } from "../creative/providers/config";
import { ProviderError } from "../creative/providers/types";

// The only module that talks to Gemini. Model and prices live in creative/providers/config.ts.
export const IMAGE_USD = GEMINI.sizes["1K"].usd;
// Google's standard prices for this model. 2K is sharper and costs 50% more.
export const IMAGE_PRICES = { "1K": GEMINI.sizes["1K"].usd, "2K": GEMINI.sizes["2K"].usd } as const;
export type ImageSize = keyof typeof IMAGE_PRICES;
const OUTPUT = { "1K": [1080, 1350], "2K": [2160, 2700] } as const;
/** A picture sent with the prompt, such as the brand logo. */
export type Reference = { mimeType: "image/png" | "image/jpeg" | "image/webp"; data: string };
export { geminiReady };

/** True when at least one image provider is configured (Gemini or MuAPI). */
export const imageReady = () => geminiReady() || muapiReady();

type Found = { data: string };
// The reply layout is not fully documented, so look for the first image anywhere in it.
export function findImage(value: unknown, depth = 0): Found | null {
  if (!value || typeof value !== "object" || depth > 12) return null;
  const o = value as Record<string, unknown>;
  if (typeof o.data === "string" && o.data.length > 100 && (o.type === "image" || /^image\//.test(String(o.mime_type ?? o.mimeType ?? "")))) return { data: o.data };
  for (const child of Object.values(o)) {
    const found = findImage(child, depth + 1);
    if (found) return found;
  }
  return null;
}

/**
 * One Gemini image request. Errors say whether trying again could help (`transient`).
 * Shared by the compose page (always 4:5) and the creative engine's provider.
 */
export async function geminiRequest(prompt: string, options: { size: ImageSize; aspectRatio?: string; references?: Reference[]; timeoutMs?: number }) {
  const references = options.references ?? [];
  const input = references.length
    ? [{ type: "text", text: prompt }, ...references.map((r) => ({ type: "image", mime_type: r.mimeType, data: r.data }))]
    : prompt;
  let response: Response;
  try {
    response = await fetch(`${GEMINI.baseUrl()}/v1beta/interactions`, {
      method: "POST",
      headers: { "x-goog-api-key": key(), "Content-Type": "application/json", "Api-Revision": GEMINI.apiRevision },
      body: JSON.stringify({ model: GEMINI.model(), input, response_format: { type: "image", mime_type: "image/jpeg", aspect_ratio: options.aspectRatio ?? "4:5", image_size: options.size } }),
      redirect: "error",
      signal: AbortSignal.timeout(options.timeoutMs ?? GEMINI.timeoutMs),
    });
  } catch {
    throw new ProviderError(502, "IMAGE_PROVIDER", "Gemini did not respond. Please try again.", true);
  }
  if (!response.ok) {
    console.error("[gemini]", response.status);
    if (response.status === 401 || response.status === 403) throw new ProviderError(503, "AI_KEY", "The Gemini key was not accepted, or billing is off.", false);
    if (response.status === 429) throw new ProviderError(503, "AI_BUSY", "Gemini is busy or out of quota. Please try again later.", true);
    throw new ProviderError(502, "IMAGE_PROVIDER", "Gemini could not make that image.", response.status >= 500);
  }
  return response.json().catch(() => null) as Promise<unknown>;
}

export async function readMedia(name: string) {
  const file = await openStored(name);
  return file ? readFile(/* turbopackIgnore: true */ file.path).catch(() => null) : null;
}

/** Makes one image and stores it. The bytes are decoded and re-encoded, never saved as sent. */
export type ImageEngine = "auto" | "muapi" | "gemini";

/** Which provider makes a picture: the one asked for when it is set up, else Gemini, else MuAPI. */
export const engineFor = (engine: ImageEngine = "auto"): "muapi" | "gemini" =>
  muapiReady() && (engine === "muapi" || !geminiReady()) ? "muapi" : "gemini";

export async function makeImage(actor: Actor, prompt: string, options: { size?: ImageSize; references?: Reference[]; engine?: ImageEngine } = {}) {
  if (!imageReady()) throw new HttpError(503, "AI_NOT_SET", "No image provider is set up on this server yet. Add GEMINI_API_KEY or MUAPI_API_KEY.");

  // --- MuAPI path (asked for, or the only provider set up). It cannot take reference pictures. ---
  if (engineFor(options.engine) === "muapi") {
    await requireBudget(actor.workspaceId, MUAPI_FLUX.usd);
    let b64: string;
    try {
      b64 = await muapiGenerateImage(prompt.slice(0, 3000));
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(502, "IMAGE_PROVIDER", "MuAPI did not return an image. Please try again.");
    }
    // MuAPI flux-schnell generates at 1024×1280 (4:5); keep those dimensions.
    const width = 1024;
    const height = 1280;
    let jpeg: Buffer;
    try {
      jpeg = await sharp(Buffer.from(b64, "base64"), { limitInputPixels: 30_000_000 }).rotate().resize(width, height, { fit: "cover" }).jpeg({ quality: 88 }).toBuffer();
    } catch {
      throw new HttpError(502, "IMAGE_SHAPE", "MuAPI sent a file we could not read.");
    }
    // MuAPI is pay-per-use, so the picture counts against the budget.
    await recordUse(actor, { provider: "muapi", model: "flux-schnell", task: "image", images: 1, costUsd: MUAPI_FLUX.usd });
    const name = await storeBytes(jpeg, "jpg");
    return { objectKey: name, url: `${mediaBase()}/${name}`, bytes: jpeg.length, width, height };
  }

  // --- Gemini path ---
  const size = options.size ?? "1K";
  const cost = IMAGE_PRICES[size];
  const [width, height] = OUTPUT[size];
  await requireBudget(actor.workspaceId, cost);
  const found = findImage(await geminiRequest(prompt, { size, references: options.references }));
  // Charged by Google once it answers, whether or not the picture is usable.
  await recordUse(actor, { provider: "gemini", model: GEMINI.model(), task: "image", images: 1, costUsd: cost });
  if (!found) throw new HttpError(422, "IMAGE_REFUSED", "Gemini did not return an image. Try a different description.");
  let jpeg: Buffer;
  try {
    jpeg = await sharp(Buffer.from(found.data, "base64"), { limitInputPixels: 30_000_000 }).rotate().resize(width, height, { fit: "cover" }).jpeg({ quality: 88 }).toBuffer();
  } catch {
    throw new HttpError(502, "IMAGE_SHAPE", "Gemini sent a file we could not read.");
  }
  const name = await storeBytes(jpeg, "jpg");
  return { objectKey: name, url: `${mediaBase()}/${name}`, bytes: jpeg.length, width, height };
}
