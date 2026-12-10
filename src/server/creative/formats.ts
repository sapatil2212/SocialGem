import { z } from "zod";

// Canvas sizes in real pixels. The image model is asked for the nearest ratio it supports and
// the result is cover-cropped to the exact size, so every export has the advertised dimensions.

export const FORMATS = {
  ig_portrait: { label: "Instagram post (4:5)", width: 1080, height: 1350, platform: "instagram" },
  ig_square: { label: "Square post (1:1)", width: 1080, height: 1080, platform: "instagram" },
  ig_story: { label: "Story or Reel cover (9:16)", width: 1080, height: 1920, platform: "instagram" },
  facebook_post: { label: "Facebook post (4:5)", width: 1080, height: 1350, platform: "facebook" },
  facebook_landscape: { label: "Facebook link post (1.91:1)", width: 1200, height: 630, platform: "facebook" },
  linkedin_post: { label: "LinkedIn post (1.91:1)", width: 1200, height: 627, platform: "linkedin" },
  linkedin_square: { label: "LinkedIn square (1:1)", width: 1200, height: 1200, platform: "linkedin" },
  youtube_thumbnail: { label: "YouTube thumbnail (16:9)", width: 1280, height: 720, platform: "youtube" },
  custom: { label: "Custom size", width: 1080, height: 1080, platform: "any" },
} as const;
export type FormatKey = keyof typeof FORMATS;
export const FORMAT_KEYS = Object.keys(FORMATS) as [FormatKey, ...FormatKey[]];

export const MIN_SIDE = 320;
export const MAX_SIDE = 4096;

export const formatInput = z
  .object({
    format: z.enum(FORMAT_KEYS),
    width: z.number().int().min(MIN_SIDE).max(MAX_SIDE).optional(),
    height: z.number().int().min(MIN_SIDE).max(MAX_SIDE).optional(),
  })
  .refine((f) => f.format !== "custom" || (f.width && f.height), "Give a width and height for a custom size.");

/** The canvas for a format. A custom size keeps exactly what was asked for. */
export function canvasFor(format: FormatKey, width?: number, height?: number) {
  const preset = FORMATS[format];
  if (format === "custom" && width && height) return { format, width, height, platform: preset.platform };
  return { format, width: preset.width, height: preset.height, platform: preset.platform };
}

export type Orientation = "portrait" | "square" | "landscape";
export const orientationOf = (w: number, h: number): Orientation => (Math.abs(w / h - 1) < 0.08 ? "square" : w > h ? "landscape" : "portrait");

/** The supported ratio closest to the canvas, compared on a log scale so 2:1 and 1:2 are equally far from 1:1. */
export function nearestRatio(width: number, height: number, supported: readonly string[]) {
  const target = Math.log(width / height);
  let best = supported[0];
  let gap = Infinity;
  for (const r of supported) {
    const [a, b] = r.split(":").map(Number);
    const d = Math.abs(Math.log(a / b) - target);
    if (d < gap) {
      gap = d;
      best = r;
    }
  }
  return best;
}

/** A margin that keeps text off the edges and away from platform UI (story bars, thumbnails' timestamp). */
export function safeAreaFor(width: number, height: number, format: FormatKey) {
  const base = Math.round(Math.min(width, height) * 0.065);
  return format === "ig_story" ? Math.max(base, Math.round(height * 0.07)) : base;
}
