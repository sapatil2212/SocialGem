import sharp from "sharp";
import type { TextLayer } from "../schema";
import { ensureFonts, fontDescription } from "./fonts";
import { compositeAll } from "./place";
import { outlined, softShadow } from "./effects";

// The typography engine: Pango (through libvips) shapes and wraps the text, including
// Devanagari conjuncts and vowel signs; we fit it to its box and add the effects.
// Text is never clipped: it shrinks down to `minSize`, and if it still does not fit the
// report says so and QA fails it.

export type TextReport = { id: string; fits: boolean; size: number; textWidth: number; textHeight: number; box: { x: number; y: number; w: number; h: number } };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Pango markup for one text layer at a given size. The line height is absolute (in 1/1024 pt):
 * a factor would multiply the font's own line height, which for Devanagari fonts is already tall.
 */
export function markupFor(layer: Pick<TextLayer, "text" | "font" | "weight" | "color" | "lineHeight" | "letterSpacing">, size: number, scale = 1) {
  const spacing = Math.round(layer.letterSpacing * scale * 1024);
  return `<span font_desc="${fontDescription(layer.font, layer.weight, size)}" foreground="${layer.color}" line_height="${Math.round(size * layer.lineHeight * 1024)}"${spacing ? ` letter_spacing="${spacing}"` : ""}>${escape(layer.text)}</span>`;
}

/** Shapes and wraps text at one size. Returns the tight text image and its size. */
async function shape(layer: TextLayer, size: number, width: number, scale: number) {
  const { data, info } = await sharp({
    text: { text: markupFor(layer, size, scale), width: Math.max(1, Math.floor(width)), align: layer.align === "center" ? "centre" : layer.align, wrap: "word", dpi: 72, rgba: true },
  }).png().toBuffer({ resolveWithObject: true });
  return { png: data, width: info.width, height: info.height };
}

function roundedRect(w: number, h: number, radius: number, color: string, opacity: number) {
  const r = Math.min(radius, w / 2, h / 2);
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="${color}" fill-opacity="${opacity}"/></svg>`);
}

/**
 * Renders one text layer as a transparent PNG exactly the size of its box (times `scale`),
 * with the text fitted inside it. Rotation and opacity are applied by the compositor.
 */
export async function renderText(layer: TextLayer, scale = 1): Promise<{ png: Buffer; report: TextReport } | null> {
  if (!layer.text.trim()) return null;
  await ensureFonts();
  const W = Math.max(1, Math.round(layer.w * scale));
  const H = Math.max(1, Math.round(layer.h * scale));
  const bg = layer.background;
  const padX = bg ? bg.paddingX * scale : 0;
  const padY = bg ? bg.paddingY * scale : 0;
  const ring = layer.outline ? Math.ceil(layer.outline.width * scale) : 0;
  const innerW = Math.max(1, W - 2 * padX - 2 * ring);
  const innerH = Math.max(1, H - 2 * padY - 2 * ring);

  // Shrink in small steps until the text fits its box, never below minSize.
  let size = layer.size * scale;
  const floor = Math.min(layer.minSize, layer.size) * scale;
  let shaped = await shape(layer, size, innerW, scale);
  let fits = shaped.width <= innerW + 1 && shaped.height <= innerH + 1;
  while (!fits && size > floor) {
    size = Math.max(floor, size * 0.94);
    shaped = await shape(layer, size, innerW, scale);
    fits = shaped.width <= innerW + 1 && shaped.height <= innerH + 1;
  }

  // Effects around the glyphs: outline first (under the text), then the shadow under both.
  const parts: Array<{ input: Buffer; left: number; top: number }> = [];
  let text = shaped.png;
  let tw = shaped.width;
  let th = shaped.height;
  if (layer.outline && ring) {
    const o = await outlined(text, layer.outline.color, ring);
    text = o.png;
    tw = o.width;
    th = o.height;
  }
  const visibleW = Math.min(tw, W);
  const visibleH = Math.min(th, H);
  const x = Math.round(layer.align === "left" ? padX : layer.align === "right" ? W - padX - visibleW : (W - visibleW) / 2);
  const y = Math.round(layer.vAlign === "top" ? padY : layer.vAlign === "bottom" ? H - padY - visibleH : (H - visibleH) / 2);
  if (bg) parts.push({ input: roundedRect(W, H, bg.radius * scale, bg.color, bg.opacity), left: 0, top: 0 });
  if (layer.shadow) {
    const s = await softShadow(text, layer.shadow.color, layer.shadow.opacity, layer.shadow.blur * scale);
    parts.push({ input: s.png, left: Math.round(x - s.pad + layer.shadow.x * scale), top: Math.round(y - s.pad + layer.shadow.y * scale) });
  }
  // A text image bigger than its box (only when it did not fit) is cut to the box by compositeAll; QA reports it.
  parts.push({ input: text, left: x, top: y });

  const canvas = sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  const png = await (await compositeAll(canvas, W, H, parts)).png().toBuffer();
  return {
    png,
    report: { id: layer.id, fits, size: Math.round((size / scale) * 10) / 10, textWidth: Math.round(tw / scale), textHeight: Math.round(th / scale), box: { x: layer.x, y: layer.y, w: layer.w, h: layer.h } },
  };
}
