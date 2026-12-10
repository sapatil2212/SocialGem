import { HttpError } from "../../errors";

// The contract every image provider meets. The engine asks for capabilities, never assumes them.

/** A picture sent with a request, and why. Logos are never sent: the real file is pasted on afterwards. */
export type ProviderReference = { mimeType: "image/png" | "image/jpeg" | "image/webp"; data: string; purpose: "style" | "layout" | "edit_source" | "subject" | "product" };

export type ImageRequest = {
  prompt: string;
  /** The canvas the picture is for; the provider picks its nearest supported size and shape. */
  width: number;
  height: number;
  references?: ProviderReference[];
  /** Ask for the sharper (2K) output where the model has one. */
  sharp?: boolean;
  /** The prompt already explains each reference picture, so the provider adds no note of its own. */
  referencesExplained?: boolean;
};
export type EditRequest = ImageRequest & { source: ProviderReference; instruction: string };

export type ImageResult = { bytes: Buffer; provider: string; model: string; costUsd: number; width: number; height: number; aspectRatio: string; requestId?: string; fallbackFrom?: string };

export type Capabilities = {
  /** Supported shapes, e.g. "4:5". Empty means any size in `step`-pixel steps. */
  aspectRatios: readonly string[];
  step: number;
  maxSide: number;
  maxReferences: number;
  edit: boolean;
  maxPromptChars: number;
};

export interface ImageProvider {
  id: "muapi" | "gemini" | "flux";
  model(): string;
  ready(): boolean;
  capabilities(): Capabilities;
  /** The price of one picture for this canvas, for the budget check before the call. */
  estimate(req: Pick<ImageRequest, "width" | "height">): number;
  generate(req: ImageRequest): Promise<ImageResult>;
  edit?(req: EditRequest): Promise<ImageResult>;
}

/** A provider failure. `transient` ones (timeouts, 429, 5xx) may be tried again; others may not. */
export class ProviderError extends HttpError {
  constructor(status: number, code: string, message: string, public transient: boolean) {
    super(status, code, message);
  }
}
