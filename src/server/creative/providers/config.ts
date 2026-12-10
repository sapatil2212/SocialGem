// Image model settings in one place. Values marked "verified" were checked with real calls by
// scripts/creative-probe.mjs on 8 Dec 2026; re-run it when a model changes.

export const GEMINI = {
  model: () => process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-2.1",
  apiRevision: "2026-05-20",
  baseUrl: () => process.env.GEMINI_BASE_URL_TEST || "https://generativelanguage.googleapis.com",
  /** Verified: the API lists exactly these when given another value. */
  aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9", "1:8", "8:1", "1:4", "4:1"] as const,
  /** Verified: 1K gives 1376 px on the long side (9:16 → 768×1376), 2K gives 2048 px for 1:1. */
  sizes: { "1K": { longSide: 1376, usd: 0.0336 }, "2K": { longSide: 2752, usd: 0.0504 } } as const,
  /** Not yet verified beyond one reference; kept low on purpose. */
  maxReferences: 3,
  /** Verified: generation took 16–23 s, an edit 33 s. */
  timeoutMs: 150_000,
};

export const MUAPI_FLUX = {
  model: "flux-schnell",
  path: "/api/v1/flux-schnell-image",
  /** Verified: 768×1344 and 1344×768 come back exactly as asked, as PNG. Sizes must be multiples of 64. */
  step: 64,
  maxSide: 1344,
  /** MuAPI charges per picture (estimate-cost, 8 Dec 2026). */
  usd: 0.003,
};

/** Tries for a transient failure (first try included), and the wait before each retry. */
export const RETRY = { tries: 3, delaysMs: [1500, 5000] };
