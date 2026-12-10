import { z } from "zod";

// What the quality checks find. Stored with each revision (CreativeRevision.qa).

export const CHECKS = [
  // layout
  "text_fit", "text_overlap", "covered_picture", "outside_canvas", "outside_safe_area", "small_text",
  // readability
  "contrast",
  // brand
  "missing_logo", "logo_too_small", "logo_altered", "missing_product", "product_altered", "missing_file", "low_resolution", "brand_colours", "invented_contact", "missing_exact_text", "text_mismatch",
  // the picture, judged by vision
  "wrong_text", "subject_mismatch", "stray_text", "distortion", "unwanted_elements", "relevance", "image_quality", "balance",
] as const;
export type CheckId = (typeof CHECKS)[number];

/** error: must be fixed before the design is final. warning: shown to the person. */
export const issue = z.object({
  check: z.enum(CHECKS),
  severity: z.enum(["error", "warning"]),
  layerId: z.string().nullable(),
  message: z.string(),
  /** What was done about it: a layer fix, a new background, or nothing (left for the person). */
  fix: z.enum(["none", "layer", "background", "review"]).default("none"),
  fixed: z.boolean().default(false),
});
export type Issue = z.infer<typeof issue>;

export const qaReport = z.object({
  /** passed: nothing left to fix. needs_review: a person should look (unsure checks or warnings that cannot be fixed). failed: errors remain. */
  status: z.enum(["passed", "needs_review", "failed"]),
  rounds: z.number().int(),
  backgroundsMade: z.number().int(),
  issues: z.array(issue),
  checkedAt: z.string(),
});
export type QaReport = z.infer<typeof qaReport>;

export const problem = (check: CheckId, severity: Issue["severity"], layerId: string | null, message: string, fix: Issue["fix"] = "none"): Issue => ({ check, severity, layerId, message, fix, fixed: false });
