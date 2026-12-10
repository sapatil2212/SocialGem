import type { DesignSpec, Layer, TextLayer } from "../schema";
import type { RenderReport } from "../render/compose";
import type { TextReport } from "../render/typography";
import { problem, type Issue } from "./types";

// Layout checks from the spec and what the renderer measured: text that does not fit,
// words over words or over pictures, things off the canvas or out of the safe area.

export type Rect = { x: number; y: number; w: number; h: number };
export const intersect = (a: Rect, b: Rect) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y), w, h } : null;
};

/** Where the words of a text layer really are: its measured text block placed as the layer aligns it. */
export function inkRect(layer: TextLayer, measured?: Pick<TextReport, "textWidth" | "textHeight">): Rect {
  if (layer.background) return { x: layer.x, y: layer.y, w: layer.w, h: layer.h };
  const tw = Math.min(layer.w, measured?.textWidth ?? layer.w);
  const th = Math.min(layer.h, measured?.textHeight ?? layer.h);
  const x = layer.align === "left" ? layer.x : layer.align === "right" ? layer.x + layer.w - tw : layer.x + (layer.w - tw) / 2;
  const y = layer.vAlign === "top" ? layer.y : layer.vAlign === "bottom" ? layer.y + layer.h - th : layer.y + (layer.h - th) / 2;
  return { x, y, w: tw, h: th };
}

/** The smallest text that reads on a phone, in canvas pixels. */
export const legibleSize = (spec: Pick<DesignSpec, "width" | "height">, role: TextLayer["role"]) => Math.max(14, Math.min(spec.width, spec.height) * (role === "contact" ? 0.018 : 0.022));

const visibleText = (spec: DesignSpec) => spec.layers.filter((l): l is TextLayer => l.type === "text" && l.visible && l.text.trim() !== "");
const pictures = (spec: DesignSpec) => spec.layers.filter((l) => (l.type === "product" || l.type === "logo" || l.type === "image") && l.visible);

export function checkLayout(spec: DesignSpec, report: RenderReport): Issue[] {
  const issues: Issue[] = [];
  const measured = new Map(report.texts.map((t) => [t.id, t]));
  const texts = visibleText(spec);
  const ink = new Map(texts.map((t) => [t.id, inkRect(t, measured.get(t.id))]));
  const drawn = new Map(report.images.map((i) => [i.id, i.drawn]));

  for (const t of texts) {
    const m = measured.get(t.id);
    if (m && !m.fits) issues.push(problem("text_fit", "error", t.id, `The ${t.role} does not fit its space even at its smallest size.`, "layer"));
    if (m && m.size < legibleSize(spec, t.role)) issues.push(problem("small_text", "warning", t.id, `The ${t.role} is ${m.size}px, small on a phone screen. Shorten the words or give them more room.`, "review"));
  }

  // Words over words: the lower layer on the canvas is the one moved.
  for (const [i, a] of texts.entries()) {
    for (const b of texts.slice(i + 1)) {
      const hit = intersect(ink.get(a.id)!, ink.get(b.id)!);
      if (hit && hit.h > 2 && hit.w > 2) {
        const lower = ink.get(a.id)!.y >= ink.get(b.id)!.y ? a : b;
        const upper = lower === a ? b : a;
        issues.push(problem("text_overlap", "error", lower.id, `The ${lower.role} runs into the ${upper.role}.`, "layer"));
      }
    }
    for (const p of pictures(spec)) {
      const hit = intersect(ink.get(a.id)!, drawn.get(p.id) ?? p);
      if (hit && hit.w * hit.h > 0.04 * ink.get(a.id)!.w * ink.get(a.id)!.h) issues.push(problem("text_overlap", "error", a.id, `The ${a.role} covers the ${p.type}.`, "layer"));
    }
  }

  // A logo or product hidden under a solid shape or another picture placed above it.
  for (const p of pictures(spec).filter((p) => p.type !== "image")) {
    const r = drawn.get(p.id) ?? p;
    for (const above of spec.layers.filter((l) => l.visible && l.z > p.z && (l.type === "shape" || l.type === "image" || l.type === "product") && l.id !== p.id && l.opacity > 0.5)) {
      const hit = intersect(r, above);
      if (hit && hit.w * hit.h > 0.2 * r.w * r.h) issues.push(problem("covered_picture", "warning", p.id, `The ${p.type} is partly hidden under “${above.name || above.id}”.`, "review"));
    }
  }

  const S = spec.safeArea;
  for (const l of spec.layers.filter((l) => l.visible && l.type !== "background" && l.type !== "decoration" && !(l.type === "shape" && (l.shape === "gradient" || l.id === "panel")))) {
    const r: Rect = l.type === "text" ? ink.get(l.id) ?? l : (drawn.get(l.id) ?? l);
    if (r.x < -1 || r.y < -1 || r.x + r.w > spec.width + 1 || r.y + r.h > spec.height + 1) issues.push(problem("outside_canvas", "error", l.id, `“${l.name || l.id}” goes off the edge of the design.`, "layer"));
    else if ((l.type === "text" || l.type === "logo") && (r.x < S - 4 || r.y < S - 4 || r.x + r.w > spec.width - S + 4 || r.y + r.h > spec.height - S + 4))
      issues.push(problem("outside_safe_area", "warning", l.id, `“${l.name || l.id}” is too close to the edge; phones and apps may cover it.`, "layer"));
  }
  return issues;
}

export const layerById = (spec: DesignSpec, id: string | null) => (id ? spec.layers.find((l) => l.id === id) : undefined) as Layer | undefined;
