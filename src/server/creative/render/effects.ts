import sharp from "sharp";
import { rgbOf } from "../color";
import { compositeAll } from "./place";

// Glyph and picture effects, done on full RGBA images. (libvips turns one-channel images into
// three-channel ones in blur, linear and dilate, so alpha masks are never handled on their own.)

const TRANSPARENT = { r: 0, g: 0, b: 0, alpha: 0 };

/** The image's shape, filled with one colour at `opacity`, padded by `pad` on every side. */
export async function silhouette(png: Buffer, color: string, opacity: number, pad: number) {
  const { data, info } = await sharp(png).ensureAlpha().extend({ top: pad, bottom: pad, left: pad, right: pad, background: TRANSPARENT }).raw({ depth: "uchar" }).toBuffer({ resolveWithObject: true });
  const [r, g, b] = rgbOf(color);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = Math.round(data[i + 3] * opacity);
  }
  return { png: await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer(), width: info.width, height: info.height };
}

/** A soft shadow of the image's shape. Its top-left sits `pad` pixels up and left of the image. */
export async function softShadow(png: Buffer, color: string, opacity: number, blur: number) {
  const sigma = Math.max(0.3, blur);
  const pad = Math.ceil(sigma * 2.5);
  const shape = await silhouette(png, color, opacity, pad);
  return { png: await sharp(shape.png).blur(sigma).png().toBuffer(), pad };
}

/** The image with an outline `width` pixels thick around its shape. Grows by `width` on every side. */
export async function outlined(png: Buffer, color: string, width: number) {
  const ring = Math.max(1, Math.round(width));
  const shape = await silhouette(png, color, 1, 0);
  const meta = await sharp(png).metadata();
  const W = (meta.width ?? 1) + 2 * ring;
  const H = (meta.height ?? 1) + 2 * ring;
  // Copies of the shape stamped round a circle, then the image itself on top.
  const steps = Math.max(12, Math.min(48, ring * 6));
  const stamps = Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return { input: shape.png, left: ring + Math.round(Math.cos(a) * ring), top: ring + Math.round(Math.sin(a) * ring) };
  });
  const base = sharp({ create: { width: W, height: H, channels: 4, background: TRANSPARENT } });
  const ringPng = await (await compositeAll(base, W, H, stamps)).png().toBuffer();
  const out = await sharp(ringPng).composite([{ input: png, left: ring, top: ring }]).png().toBuffer();
  return { png: out, width: W, height: H };
}
