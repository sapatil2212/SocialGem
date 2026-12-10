import type { BrandContext } from "../brand-context";
import { renderDesign, type RenderReport } from "../render/compose";
import type { Content, CreativeBrief, DesignSpec } from "../schema";
import { checkBrand, type BrandExpect } from "./brand";
import { checkContrast, pixelsBehindText } from "./contrast";
import { applyLayerFixes } from "./fixes";
import { checkLayout } from "./layout";
import type { Issue, QaReport } from "./types";

// The quality loop: render, check, fix only what failed, render again.
// Layer problems are fixed in the spec; a bad background is replaced on its own; everything else
// (and anything still failing after the last round) is left for the person, never hidden.

export type QaInput = { spec: DesignSpec; assets: Map<string, Buffer>; brief: CreativeBrief; content: Content; ctx: BrandContext; expect: BrandExpect; enforceContent?: boolean };
export type QaDeps = {
  /** Looks at the background and the finished design. Left out: no vision check. */
  vision?: (input: { background: Buffer | null; final: Buffer; spec: DesignSpec }) => Promise<Issue[]>;
  /** Makes a new background for these reasons. Left out: background problems go to the person. */
  newBackground?: (spec: DesignSpec, reasons: Issue[]) => Promise<{ spec: DesignSpec; assetId: string; bytes: Buffer }>;
};
const envInt = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isInteger(v) && v >= 0 ? v : fallback;
};
export const qaLimits = () => ({ maxRounds: envInt("CREATIVE_QA_ROUNDS", 2), maxBackgrounds: envInt("CREATIVE_QA_BACKGROUNDS", 1) });

const keyOf = (i: Issue) => `${i.check}:${i.layerId ?? ""}`;
const backgroundOf = (spec: DesignSpec, assets: Map<string, Buffer>) => {
  const bg = spec.layers.find((l) => l.type === "background");
  return bg?.type === "background" && bg.assetId ? (assets.get(bg.assetId) ?? null) : null;
};

/** Pure: the overall verdict from the issues still open. */
export function verdict(open: Issue[]): QaReport["status"] {
  if (open.some((i) => i.severity === "error" && i.fix !== "review")) return "failed";
  if (open.some((i) => i.fix === "review" || i.severity === "error")) return "needs_review";
  return "passed";
}

export async function qaAndFix(input: QaInput, deps: QaDeps = {}, limits = qaLimits()) {
  let spec = input.spec;
  const assets = new Map(input.assets);
  let backgroundsMade = 0;
  let visionFound: Issue[] = [];
  let visionStale = true;
  const attempted = new Map<string, Issue>();
  let round = 0;
  let rendered: { buffer: Buffer; report: RenderReport };
  let open: Issue[];

  for (;;) {
    round++;
    rendered = await renderDesign(spec, assets);
    const px = await pixelsBehindText(spec, assets);
    open = [
      ...checkLayout(spec, rendered.report),
      ...checkContrast(spec, rendered.report, px),
      ...checkBrand({ spec, report: rendered.report, ctx: input.ctx, brief: input.brief, content: input.content, expect: input.expect, enforceContent: input.enforceContent ?? true }),
    ];
    if (deps.vision && visionStale) {
      visionFound = await deps.vision({ background: backgroundOf(spec, assets), final: rendered.buffer, spec });
      visionStale = false;
    }
    open.push(...visionFound);
    if (round > limits.maxRounds) break;

    // A bad background first: it changes what every readability check sees.
    const bgIssues = open.filter((i) => i.fix === "background" && i.severity === "error");
    if (bgIssues.length && deps.newBackground && backgroundsMade < limits.maxBackgrounds) {
      const made = await deps.newBackground(spec, bgIssues);
      spec = made.spec;
      assets.set(made.assetId, made.bytes);
      backgroundsMade++;
      visionStale = true;
      for (const i of bgIssues) attempted.set(keyOf(i), i);
      continue;
    }
    const fixable = open.filter((i) => i.fix === "layer");
    if (!fixable.length) break;
    const fixed = applyLayerFixes(spec, fixable, { px, report: rendered.report, content: input.content, ctx: input.ctx, expect: input.expect });
    if (!fixed.acted.length) break;
    spec = fixed.spec;
    for (const i of fixed.acted) attempted.set(keyOf(i), i);
  }

  // What was fixed (tried earlier and gone now), then what is still open.
  const stillOpen = new Set(open.map(keyOf));
  const resolved = [...attempted.values()].filter((i) => !stillOpen.has(keyOf(i))).map((i) => ({ ...i, fixed: true }));
  const qa: QaReport = { status: verdict(open), rounds: round, backgroundsMade, issues: [...resolved, ...open], checkedAt: new Date().toISOString() };
  return { spec, assets, buffer: rendered.buffer, report: rendered.report, qa };
}

export type { BrandExpect };
