import sharp, { type Blend, type OverlayOptions, type Sharp } from "sharp";

// sharp's composite needs every overlay to lie inside the base image. A layer may overhang
// (a shadow's blur, a rotated corner): this keeps only the part that is on the canvas.

export type Placed = { input: Buffer; left: number; top: number };

export async function placeOn(input: Buffer, left: number, top: number, W: number, H: number): Promise<Placed | null> {
  const meta = await sharp(input).metadata();
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  const x0 = Math.max(0, Math.round(left));
  const y0 = Math.max(0, Math.round(top));
  const x1 = Math.min(W, Math.round(left) + w);
  const y1 = Math.min(H, Math.round(top) + h);
  if (x1 <= x0 || y1 <= y0) return null;
  if (x0 === Math.round(left) && y0 === Math.round(top) && x1 - x0 === w && y1 - y0 === h) return { input, left: x0, top: y0 };
  const cut = await sharp(input).extract({ left: x0 - Math.round(left), top: y0 - Math.round(top), width: x1 - x0, height: y1 - y0 }).png().toBuffer();
  return { input: cut, left: x0, top: y0 };
}

/** Composites overlays onto a transparent or given base, cropping each to the canvas. */
export async function compositeAll(base: Sharp, W: number, H: number, overlays: Array<{ input: Buffer; left: number; top: number; blend?: Blend }>) {
  const placed: OverlayOptions[] = [];
  for (const o of overlays) {
    const p = await placeOn(o.input, o.left, o.top, W, H);
    if (p) placed.push({ ...p, ...(o.blend ? { blend: o.blend } : {}) });
  }
  return placed.length ? base.composite(placed) : base;
}
