import sharp from "sharp";
import type { DesignSpec, ImageLayer, Layer } from "../schema";
import { rgbOf } from "../color";
import { compositeAll } from "./place";
import { softShadow } from "./effects";
import { renderText, type TextReport } from "./typography";
import { decorationSvg, iconSvg, shapeSvg } from "./vector";

// The composition engine: draws a DesignSpec layer by layer, in z order, onto one canvas.
// Pictures are scaled in proportion and never redrawn; product photos and logos keep every
// pixel, only resized (and transparent edges trimmed). The output is exactly width × height
// times `scale`, so a 2× export of a 1080×1350 design is 2160×2700.

export type ImageReport = { id: string; type: ImageLayer["type"] | "background"; assetId: string | null; found: boolean; sourceWidth: number; sourceHeight: number; drawn: { x: number; y: number; w: number; h: number }; upscale: number };
export type RenderReport = { width: number; height: number; scale: number; texts: TextReport[]; images: ImageReport[]; missingAssets: string[] };
export type RenderOptions = { scale?: number; format?: "png" | "jpeg"; quality?: number };

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };
const blank = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 4, background: TRANSPARENT } });

/** Multiplies a PNG's alpha by `opacity`. */
async function withOpacity(png: Buffer, opacity: number) {
  if (opacity >= 1) return png;
  const { data, info } = await sharp(png).ensureAlpha().raw({ depth: "uchar" }).toBuffer({ resolveWithObject: true });
  for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * opacity);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

/** Rotates around the layer's centre; returns the new image and how far its corner moved. */
async function rotated(png: Buffer, degrees: number, w: number, h: number) {
  if (!degrees) return { png, dx: 0, dy: 0 };
  const { data, info } = await sharp(png).rotate(degrees, { background: TRANSPARENT }).png().toBuffer({ resolveWithObject: true });
  return { png: data, dx: (w - info.width) / 2, dy: (h - info.height) / 2 };
}

async function shadowOf(png: Buffer, shadow: NonNullable<ImageLayer["shadow"]>, scale: number) {
  const s = await softShadow(png, shadow.color, shadow.opacity, shadow.blur * scale);
  return { input: s.png, pad: s.pad };
}

/** True when a picture really has see-through pixels (a cut-out), not just an alpha channel. */
export async function isCutout(png: Buffer) {
  // stats() reads the file as it is, so a picture without an alpha channel has only three.
  const alpha = (await sharp(png).stats()).channels[3];
  return alpha !== undefined && alpha.min < 250;
}

/** Draws a picture layer (image, product, logo) as a box-sized PNG. */
async function drawPicture(layer: ImageLayer, bytes: Buffer | undefined, scale: number) {
  const W = Math.max(1, Math.round(layer.w * scale));
  const H = Math.max(1, Math.round(layer.h * scale));
  if (!bytes) return null;
  let img = sharp(bytes, { limitInputPixels: 60_000_000 }).rotate();
  const meta = await sharp(bytes).metadata();
  const sw = meta.autoOrient?.width ?? meta.width ?? 1;
  const sh = meta.autoOrient?.height ?? meta.height ?? 1;
  if (layer.crop) img = img.extract({ left: Math.round(layer.crop.x * sw), top: Math.round(layer.crop.y * sh), width: Math.max(1, Math.round(layer.crop.w * sw)), height: Math.max(1, Math.round(layer.crop.h * sh)) });
  // Transparent edges of a cut-out are trimmed so it sits where the layout put it. Photos keep every edge.
  let src = await img.png().toBuffer();
  if (meta.hasAlpha && layer.type !== "image" && (await isCutout(src))) src = await sharp(src).trim({ background: TRANSPARENT, threshold: 1 }).png().toBuffer().catch(() => src);
  const pad = layer.card ? Math.round(layer.card.padding * scale) : 0;
  const innerW = Math.max(1, W - 2 * pad);
  const innerH = Math.max(1, H - 2 * pad);
  const resized = await sharp(src)
    .resize(innerW, innerH, { fit: layer.fit === "cover" ? "cover" : "inside", kernel: "lanczos3" })
    .png()
    .toBuffer({ resolveWithObject: true });
  let pic = resized.data;
  const pw = resized.info.width;
  const ph = resized.info.height;
  if (layer.radius > 0) {
    const r = Math.min(layer.radius * scale, pw / 2, ph / 2);
    pic = await sharp(pic).ensureAlpha().composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}"><rect width="${pw}" height="${ph}" rx="${r}" ry="${r}"/></svg>`), blend: "dest-in" }]).png().toBuffer();
  }
  const px = Math.round((W - pw) / 2);
  const py = Math.round((H - ph) / 2);
  const parts: Array<{ input: Buffer; left: number; top: number }> = [];
  if (layer.card) {
    const r = Math.min(layer.card.radius * scale, W / 2, H / 2);
    const card = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" rx="${r}" ry="${r}" fill="${layer.card.color}"/></svg>`);
    if (layer.shadow) {
      const s = await shadowOf(await sharp(card).png().toBuffer(), layer.shadow, scale);
      parts.push({ input: s.input, left: -s.pad + layer.shadow.x * scale, top: -s.pad + layer.shadow.y * scale });
    }
    parts.push({ input: card, left: 0, top: 0 });
  } else if (layer.shadow) {
    const s = await shadowOf(pic, layer.shadow, scale);
    parts.push({ input: s.input, left: px - s.pad + layer.shadow.x * scale, top: py - s.pad + layer.shadow.y * scale });
  }
  parts.push({ input: pic, left: px, top: py });
  const png = await (await compositeAll(blank(W, H), W, H, parts)).png().toBuffer();
  return { png, sourceWidth: sw, sourceHeight: sh, drawn: { x: layer.x + px / scale, y: layer.y + py / scale, w: pw / scale, h: ph / scale } };
}

/** The background: a colour, with the picture cover-cropped around its focus point. */
async function drawBackground(spec: DesignSpec, layer: Extract<Layer, { type: "background" }>, bytes: Buffer | undefined, W: number, H: number) {
  const [r, g, b] = rgbOf(layer.color);
  const base = sharp({ create: { width: W, height: H, channels: 4, background: { r, g, b, alpha: 1 } } });
  if (!bytes) return { base, sourceWidth: 0, sourceHeight: 0 };
  const meta = await sharp(bytes).metadata();
  const sw = meta.width ?? W;
  const sh = meta.height ?? H;
  const k = Math.max(W / sw, H / sh);
  const rw = Math.max(W, Math.round(sw * k));
  const rh = Math.max(H, Math.round(sh * k));
  const picture = await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().resize(rw, rh).extract({ left: Math.round((rw - W) * layer.focusX), top: Math.round((rh - H) * layer.focusY), width: W, height: H }).png().toBuffer();
  return { base: sharp(await base.png().composite([{ input: picture, left: 0, top: 0 }]).png().toBuffer()), sourceWidth: sw, sourceHeight: sh };
}

/**
 * Renders a design. `assets` maps a layer's assetId to the picture's bytes.
 * Returns the encoded image and a report the QA stage reads (text fit, upscaling, missing files).
 */
export async function renderDesign(spec: DesignSpec, assets: Map<string, Buffer>, options: RenderOptions = {}) {
  const scale = options.scale ?? 1;
  const W = Math.round(spec.width * scale);
  const H = Math.round(spec.height * scale);
  const report: RenderReport = { width: W, height: H, scale, texts: [], images: [], missingAssets: [] };
  const layers = [...spec.layers].filter((l) => l.visible).sort((a, b) => a.z - b.z);
  const need = (id: string | null) => {
    if (!id) return undefined;
    const bytes = assets.get(id);
    if (!bytes && !report.missingAssets.includes(id)) report.missingAssets.push(id);
    return bytes;
  };

  const bgLayer = layers.find((l) => l.type === "background");
  let canvas = blank(W, H);
  if (bgLayer && bgLayer.type === "background") {
    const bg = await drawBackground(spec, bgLayer, need(bgLayer.assetId), W, H);
    canvas = bg.base;
    report.images.push({ id: bgLayer.id, type: "background", assetId: bgLayer.assetId, found: Boolean(bgLayer.assetId && assets.get(bgLayer.assetId)), sourceWidth: bg.sourceWidth, sourceHeight: bg.sourceHeight, drawn: { x: 0, y: 0, w: spec.width, h: spec.height }, upscale: bg.sourceWidth ? Math.max(W / bg.sourceWidth, H / bg.sourceHeight) : 0 });
  }

  const overlays: Array<{ input: Buffer; left: number; top: number }> = [];
  for (const layer of layers) {
    if (layer.type === "background") continue;
    const w = Math.max(1, Math.round(layer.w * scale));
    const h = Math.max(1, Math.round(layer.h * scale));
    let png: Buffer | null = null;
    switch (layer.type) {
      case "text": {
        const t = await renderText(layer, scale);
        if (t) {
          png = t.png;
          report.texts.push(t.report);
        }
        break;
      }
      case "image":
      case "product":
      case "logo": {
        const bytes = need(layer.assetId);
        const p = await drawPicture(layer, bytes, scale);
        report.images.push({ id: layer.id, type: layer.type, assetId: layer.assetId, found: Boolean(bytes), sourceWidth: p?.sourceWidth ?? 0, sourceHeight: p?.sourceHeight ?? 0, drawn: p?.drawn ?? { x: layer.x, y: layer.y, w: 0, h: 0 }, upscale: p ? (p.drawn.w * scale) / p.sourceWidth : 0 });
        png = p?.png ?? null;
        break;
      }
      case "shape":
        png = await sharp(shapeSvg(layer, w, h, scale)).png().toBuffer();
        break;
      case "icon":
        png = await sharp(iconSvg(layer, w, h)).png().toBuffer();
        break;
      case "decoration":
        png = await sharp(decorationSvg(layer, w, h)).png().toBuffer();
        break;
    }
    if (!png) continue;
    png = await withOpacity(png, layer.opacity);
    const turned = await rotated(png, layer.rotation, w, h);
    overlays.push({ input: turned.png, left: Math.round(layer.x * scale + turned.dx), top: Math.round(layer.y * scale + turned.dy) });
  }

  const out = (await compositeAll(canvas, W, H, overlays)).flatten({ background: rgbOf(spec.palette.background).reduce((o, v, i) => ({ ...o, ["rgb"[i]]: v }), {} as { r: number; g: number; b: number }) });
  const buffer = options.format === "png" ? await out.png({ compressionLevel: 8 }).toBuffer() : await out.jpeg({ quality: options.quality ?? 92, mozjpeg: true, chromaSubsampling: "4:4:4" }).toBuffer();
  return { buffer, report, mimeType: options.format === "png" ? "image/png" : "image/jpeg" };
}
