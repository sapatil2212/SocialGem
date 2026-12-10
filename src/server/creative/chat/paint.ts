import type { Actor } from "../../ai/client";
import type { BrandContext } from "../brand-context";
import type { FormatKey } from "../formats";
import { produceImage, type Engine } from "../providers/registry";
import type { ImageResult, ProviderReference } from "../providers/types";
import type { QaReport } from "../qa/types";
import { renderDesign } from "../render/compose";
import type { DesignSpec, PlacedAsset } from "../schema";
import { compilePrompt, type CompileInput, type Direction } from "./art-director";
import { evaluate, report, seriousCount } from "./evaluate";
import { chatSpec, logoBacking, logoBox } from "./finish";
import { onceMore } from "./retry";

// Paint → paste the real logo and product → look at the result → correct once if it is wrong,
// keeping whichever version is better.

export type PaintInput = {
  direction: Direction;
  ctx: BrandContext;
  canvas: { width: number; height: number; format: FormatKey };
  request: string;
  sharp: boolean;
  engine?: Engine;
  /** The picture being changed, when this is an edit, and how it was described. */
  source?: ProviderReference | null;
  previous?: string;
  references: { picture: ProviderReference; as: CompileInput["sent"][number] }[];
  logo?: { asset: PlacedAsset; bytes: Buffer } | null;
  /** The real product, pasted on exactly. */
  product?: { asset: PlacedAsset; bytes: Buffer } | null;
  /** The product photo given to the model to blend in, kept for the comparison. */
  blendedProduct?: Buffer | null;
};

export type PaintDeps = {
  /** Keeps the painted picture and returns the id the design spec uses for it. */
  keep: (jpeg: Buffer, prompt: string, result: ImageResult) => Promise<string>;
  step: (text: string) => Promise<void>;
};

const maxFixes = () => {
  const v = Number(process.env.IMAGE_AUTO_FIXES);
  return Number.isInteger(v) && v >= 0 && v <= 3 ? v : 1;
};

export type Painted = { spec: DesignSpec; final: Buffer; painted: Buffer; assetId: string; prompt: string; result: ImageResult; qa: QaReport; costUsd: number };

export async function paint(actor: Actor, input: PaintInput, deps: PaintDeps): Promise<Painted> {
  const { direction, canvas } = input;
  const editing = Boolean(input.source);
  const prompt = compilePrompt({ direction, ctx: input.ctx, hasLogo: Boolean(input.logo), keepProduct: Boolean(input.product), sent: input.references.map((r) => r.as), editing });
  const request = { prompt, width: canvas.width, height: canvas.height, sharp: input.sharp, references: input.references.map((r) => r.picture), referencesExplained: true };
  let costUsd = 0;

  const finish = async (jpeg: Buffer, usedPrompt: string, result: ImageResult) => {
    const assetId = await deps.keep(jpeg, usedPrompt, result);
    const backing = input.logo ? await logoBacking(jpeg, input.logo.bytes, logoBox({ ...canvas, logoPlace: direction.logoPlace, logoSize: direction.logoSize }, input.logo.asset), canvas.width, canvas.height) : null;
    const spec = chatSpec({
      ...canvas, ctx: input.ctx, backgroundAssetId: assetId, prompt: usedPrompt,
      logo: input.logo?.asset, logoPlace: direction.logoPlace, logoSize: direction.logoSize, logoBacking: backing,
      product: input.product?.asset, productPlace: direction.productPlace,
    });
    const files = new Map<string, Buffer>([[assetId, jpeg]]);
    if (input.logo) files.set(input.logo.asset.id, input.logo.bytes);
    if (input.product) files.set(input.product.asset.id, input.product.bytes);
    const { buffer } = await renderDesign(spec, files);
    return { spec, final: buffer, painted: jpeg, assetId, prompt: usedPrompt, result };
  };
  const check = async (v: { painted: Buffer; final: Buffer }) => {
    await deps.step("Checking the result");
    // A picture that cannot be checked is still shown; the person is told to look.
    return onceMore(() => evaluate(actor, { painted: v.painted, final: v.final, request: input.request, words: direction.words, product: input.blendedProduct })).catch(() => ({
      issues: [{ check: "image_quality" as const, severity: "warning" as const, layerId: null, message: "The automatic check could not run. Please look it over.", fix: "review" as const, fixed: false }],
      fix: "",
    }));
  };

  await deps.step(editing ? "Making your change" : "Painting your design");
  // An edit sends the change as the instruction, with the earlier description as context.
  const whole = input.source ? (input.previous || input.request).split("\n\nChange: ")[0] : prompt;
  const made = await produceImage(actor, { ...request, prompt: whole }, { engine: input.engine, ...(input.source ? { edit: { source: input.source, instruction: prompt } } : {}) });
  costUsd += made.result.costUsd;
  let best = await finish(made.jpeg, input.source ? `${whole}\n\nChange: ${prompt}`.slice(0, 8000) : prompt, made.result);
  let judged = await check(best);
  let attempts = 1;

  while (attempts <= maxFixes() && seriousCount(judged.issues) > 0 && judged.fix) {
    await deps.step("Fixing what the check found");
    const instruction = `${judged.fix}${direction.words.length ? ` The text must read exactly: ${direction.words.map((w) => `"${w}"`).join(", ")}.` : ""}`;
    attempts++;
    let next;
    try {
      const again = await produceImage(actor, { ...request, prompt: best.prompt.slice(0, 5000) }, { engine: input.engine, edit: { source: { mimeType: "image/jpeg", data: best.painted.toString("base64"), purpose: "edit_source" }, instruction } });
      costUsd += again.result.costUsd;
      next = await finish(again.jpeg, `${best.prompt}\n\nCorrection: ${instruction}`.slice(0, 8000), again.result);
    } catch {
      break; // The first version is kept.
    }
    const second = await check(next);
    if (seriousCount(second.issues) >= seriousCount(judged.issues)) break;
    const fixed = judged.issues.filter((i) => i.severity === "error" && !second.issues.some((j) => j.check === i.check)).map((i) => ({ ...i, fixed: true }));
    best = next;
    judged = { issues: [...fixed, ...second.issues], fix: second.fix };
  }

  const open = judged.issues.filter((i) => !i.fixed);
  const qa = report(open, attempts);
  qa.issues = judged.issues;
  return { ...best, qa, costUsd };
}
