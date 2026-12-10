import sharp from "sharp";
import type { DesignSpec, TextLayer } from "../schema";
import { contrast, rgbOf } from "../color";
import { renderDesign, type RenderReport } from "../render/compose";
import { inkRect, legibleSize } from "./layout";
import { problem, type Issue } from "./types";

// Readability: each line of text against the real pixels behind it (the design rendered without
// its words). A busy photo is judged by its worst parts, not its average.

export type Pixels = { data: Buffer; width: number; height: number; scale: number };

/** The design without its text, as raw RGB, for measuring what each text sits on. */
export async function pixelsBehindText(spec: DesignSpec, assets: Map<string, Buffer>, scale = 0.5): Promise<Pixels> {
  const bare: DesignSpec = { ...spec, layers: spec.layers.map((l) => (l.type === "text" ? { ...l, visible: false } : l)) };
  const { buffer } = await renderDesign(bare, assets, { scale, format: "png" });
  const { data, info } = await sharp(buffer).removeAlpha().raw({ depth: "uchar" }).toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, scale };
}

/** Text this big (or bold and nearly this big) needs 3:1; everything else 4.5:1 (WCAG). */
export const needFor = (spec: Pick<DesignSpec, "width" | "height">, size: number, weight: number) => {
  const large = size >= Math.min(spec.width, spec.height) * 0.045 || (weight >= 700 && size >= Math.min(spec.width, spec.height) * 0.035);
  return large ? 3 : 4.5;
};

/** Up to ~600 samples of the pixels inside a rect. */
export function sample(px: Pixels, r: { x: number; y: number; w: number; h: number }) {
  const x0 = Math.max(0, Math.floor(r.x * px.scale));
  const y0 = Math.max(0, Math.floor(r.y * px.scale));
  const x1 = Math.min(px.width, Math.ceil((r.x + r.w) * px.scale));
  const y1 = Math.min(px.height, Math.ceil((r.y + r.h) * px.scale));
  const step = Math.max(1, Math.round(Math.sqrt(((x1 - x0) * (y1 - y0)) / 600)));
  const out: [number, number, number][] = [];
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * px.width + x) * 3;
    out.push([px.data[i], px.data[i + 1], px.data[i + 2]]);
  }
  return out;
}

/** The contrast the worst 10 % of the area behind the text gets. */
export function worstContrast(color: string, behind: [number, number, number][]) {
  if (!behind.length) return 21;
  const ratios = behind.map((p) => contrast(color, p)).sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length * 0.1)];
}

/** What a text layer is read against: its own button colour, or the picture behind it. */
export function readability(spec: DesignSpec, layer: TextLayer, px: Pixels, measured?: RenderReport["texts"][number], color = layer.color) {
  const need = needFor(spec, measured?.size ?? layer.size, layer.weight);
  if (layer.background && layer.background.opacity >= 0.85) return { ratio: contrast(color, layer.background.color), need };
  const behind = sample(px, inkRect(layer, measured));
  let ratio = worstContrast(color, behind);
  // A solid outline of a strongly different colour carries the letters on any background.
  if (layer.outline && layer.outline.width >= 2 && contrast(layer.outline.color, color) >= 4.5) ratio = Math.max(ratio, need);
  return { ratio, need };
}

export function checkContrast(spec: DesignSpec, report: RenderReport, px: Pixels): Issue[] {
  const measured = new Map(report.texts.map((t) => [t.id, t]));
  const issues: Issue[] = [];
  for (const layer of spec.layers) {
    if (layer.type !== "text" || !layer.visible || !layer.text.trim()) continue;
    const { ratio, need } = readability(spec, layer, px, measured.get(layer.id));
    if (ratio < need) issues.push(problem("contrast", "error", layer.id, `The ${layer.role} is hard to read: contrast ${(Math.floor(ratio * 10) / 10).toFixed(1)}:1, needs ${need}:1.`, "layer"));
  }
  return issues;
}

/** The mean colour behind a text layer, for choosing a better text colour or panel. */
export function meanBehind(spec: DesignSpec, layer: TextLayer, px: Pixels): [number, number, number] {
  const s = sample(px, inkRect(layer));
  if (!s.length) return rgbOf(spec.palette.background);
  const sum = s.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]);
  return [sum[0] / s.length, sum[1] / s.length, sum[2] / s.length];
}

export { legibleSize };
