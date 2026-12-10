import { nearestRatio } from "../formats";

// MuAPI's image models, as verified on 8 Dec 2026 from https://api.muapi.ai/openapi.json (parameters)
// and /api/v1/models/<name>/estimate-cost (prices). Add a model only after checking both.
// None of these documents a negative prompt, seed or reference-strength parameter, so none is offered.

export type MuapiModel = {
  id: string;
  name: string;
  /** "create": text to picture. "edit": takes pictures to change or compose from. "cutout": background removal. */
  task: "create" | "edit" | "cutout";
  maxReferences: number;
  aspectRatios: readonly string[];
  /** The `resolution` values the model accepts, smallest first. */
  resolutions: readonly string[];
  usd: Readonly<Record<string, number>>;
  /** Extra fields this model takes, sent as they are. */
  extra?: Readonly<Record<string, string>>;
};

const NANO_RATIOS = ["1:1", "1:4", "1:8", "2:3", "3:2", "3:4", "4:1", "4:3", "4:5", "5:4", "8:1", "9:16", "16:9", "21:9"] as const;

export const MUAPI_MODELS = {
  "nano-banana-2-1": { id: "nano-banana-2-1", name: "Nano Banana 2.1", task: "create", maxReferences: 0, aspectRatios: NANO_RATIOS, resolutions: ["1k", "2k"], usd: { "1k": 0.04, "2k": 0.06 }, extra: { output_format: "jpg" } },
  "nano-banana-2-1-edit": { id: "nano-banana-2-1-edit", name: "Nano Banana 2.1 Edit", task: "edit", maxReferences: 14, aspectRatios: NANO_RATIOS, resolutions: ["1k", "2k"], usd: { "1k": 0.04, "2k": 0.06 }, extra: { output_format: "jpg" } },
  "ai-background-remover": { id: "ai-background-remover", name: "Background remover", task: "cutout", maxReferences: 1, aspectRatios: [], resolutions: [], usd: { "": 0.01 } },
} as const satisfies Record<string, MuapiModel>;
export type MuapiModelId = keyof typeof MUAPI_MODELS;

export type Selection = { model: MuapiModel; aspectRatio: string; resolution: string; usd: number };

/** The model for a job: editing or composing needs the edit model; otherwise text to picture. */
export function selectModel(need: { references: number; width: number; height: number; sharp?: boolean }): Selection {
  const model: MuapiModel = MUAPI_MODELS[need.references > 0 ? "nano-banana-2-1-edit" : "nano-banana-2-1"];
  // 1k gives about 1150 px on the long side; larger canvases need 2k to stay crisp.
  const resolution = need.sharp || Math.max(need.width, need.height) > 1400 ? "2k" : "1k";
  return { model, resolution, aspectRatio: nearestRatio(need.width, need.height, model.aspectRatios), usd: model.usd[resolution] };
}

/** The exact request body for a model. Only fields the model's own schema lists are sent. */
export function payloadFor(selection: Selection, prompt: string, imageUrls: string[]) {
  const { model, aspectRatio, resolution } = selection;
  return {
    prompt,
    aspect_ratio: aspectRatio,
    resolution,
    ...(model.extra ?? {}),
    ...(model.task === "edit" ? { images_list: imageUrls.slice(0, model.maxReferences) } : {}),
  };
}
