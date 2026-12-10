import sharp from "sharp";
import type { BrandContext } from "../brand-context";
import { contrast, isDark, readableOn } from "../color";
import { safeAreaFor, type FormatKey } from "../formats";
import { fitInside, panel } from "../layouts";
import { isCutout } from "../render/compose";
import type { DesignSpec, Layer, PlacedAsset } from "../schema";
import type { Place } from "./art-director";

// Finishing a painted picture: the real logo file and (if asked) the real product photo are pasted
// on as their own layers, with every original pixel kept. The result is an ordinary design spec, so
// the layer editor, undo and export work on it.

const base = { rotation: 0, opacity: 1, visible: true, locked: false } as const;
const LOGO_WIDTH = { small: 0.16, medium: 0.22, large: 0.3 } as const;

export type Finish = {
  width: number;
  height: number;
  format: FormatKey;
  ctx: BrandContext;
  backgroundAssetId: string;
  prompt: string;
  logo?: PlacedAsset | null;
  logoPlace: Place;
  logoSize: keyof typeof LOGO_WIDTH;
  /** Put a soft backing behind the logo so it can be seen. */
  logoBacking?: string | null;
  product?: PlacedAsset | null;
  productPlace: "left" | "center" | "right";
};

export function logoBox(o: Pick<Finish, "width" | "height" | "format" | "logoPlace" | "logoSize">, logo: { width: number; height: number }) {
  const S = safeAreaFor(o.width, o.height, o.format);
  const r = fitInside(logo, { x: 0, y: 0, w: Math.round(o.width * LOGO_WIDTH[o.logoSize]), h: Math.round(o.height * LOGO_WIDTH[o.logoSize] * 0.6) });
  const x = o.logoPlace.endsWith("left") ? S : o.logoPlace.endsWith("right") ? o.width - S - r.w : (o.width - r.w) / 2;
  const y = o.logoPlace.startsWith("top") ? S : o.height - S - r.h;
  return { x: Math.round(x), y: Math.round(y), w: r.w, h: r.h };
}

export function productBox(o: Pick<Finish, "width" | "height" | "format" | "productPlace">, product: { width: number; height: number }) {
  const S = safeAreaFor(o.width, o.height, o.format);
  const area = { x: 0, y: 0, w: Math.round(o.width * (o.productPlace === "center" ? 0.5 : 0.4)), h: Math.round(o.height * 0.55) };
  const r = fitInside(product, area);
  const x = o.productPlace === "left" ? S : o.productPlace === "right" ? o.width - S - r.w : (o.width - r.w) / 2;
  return { x: Math.round(x), y: Math.round(o.height - S - r.h), w: r.w, h: r.h };
}

export function chatSpec(o: Finish): DesignSpec {
  const dark = o.ctx.colors.find((c) => isDark(c.hex))?.hex ?? "#111418";
  const accent = o.ctx.colors.find((c) => c.hex !== dark)?.hex ?? "#c9a24a";
  const layers: Layer[] = [{ ...base, id: "background", name: "AI picture", type: "background", color: dark, assetId: o.backgroundAssetId, focusX: 0.5, focusY: 0.5, x: 0, y: 0, w: o.width, h: o.height, z: 0 }];
  if (o.product) {
    const r = productBox(o, o.product);
    layers.push({
      ...base, ...r, id: "product", name: o.product.name.slice(0, 60) || "Product", type: "product", assetId: o.product.id, fit: "contain", crop: null, radius: 0, z: 20,
      shadow: { color: "#000000", opacity: 0.35, blur: Math.round(r.w * 0.06), x: 0, y: Math.round(r.h * 0.02) },
      // A photo that could not be cut out sits on a clean card instead.
      card: o.product.transparent ? null : { color: "#ffffff", radius: Math.round(r.w * 0.05), padding: Math.round(r.w * 0.04) },
    });
  }
  if (o.logo) {
    const r = logoBox(o, o.logo);
    if (o.logoBacking) {
      const pad = Math.round(r.h * 0.18);
      layers.push({ ...panel({ x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), w: r.w + 2 * pad, h: r.h + 2 * pad }, o.logoBacking, Math.round(pad * 1.2), 0.92), id: "logo_backing", name: "Logo backing", z: 40 });
    }
    layers.push({ ...base, ...r, id: "logo", name: "Logo", type: "logo", assetId: o.logo.id, fit: "contain", crop: null, radius: 0, shadow: null, card: null, z: 50 });
  }
  return {
    version: 1,
    width: o.width,
    height: o.height,
    template: "ai_picture",
    style: "realistic_photo",
    palette: { background: dark, surface: "#ffffff", text: readableOn(dark), muted: readableOn(dark), accent, onAccent: readableOn(accent) },
    fonts: { heading: "Poppins", body: "Inter" },
    safeArea: safeAreaFor(o.width, o.height, o.format),
    background: { prompt: o.prompt.slice(0, 4000), emptySpace: "none" },
    layers,
  };
}

const mean = (pixels: Buffer, channels: number, alphaFrom?: boolean) => {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < pixels.length; i += channels) {
    if (alphaFrom && pixels[i + 3] < 128) continue;
    r += pixels[i];
    g += pixels[i + 1];
    b += pixels[i + 2];
    n++;
  }
  return n ? ([r / n, g / n, b / n] as [number, number, number]) : null;
};

/**
 * The colour of a backing plate if the logo would not be seen on this part of the picture, else null.
 * Only logos with a clear background need it; a logo with its own box already stands out.
 */
export async function logoBacking(picture: Buffer, logo: Buffer, box: { x: number; y: number; w: number; h: number }, width: number, height: number) {
  if (!(await isCutout(await sharp(logo).png().toBuffer()))) return null;
  const ink = await sharp(logo).resize(96, 96, { fit: "inside" }).ensureAlpha().raw({ depth: "uchar" }).toBuffer();
  // Two steps: one sharp pipeline holds only one resize.
  const canvas = await sharp(picture).resize(width, height, { fit: "cover" }).png().toBuffer();
  const behind = await sharp(canvas).extract({ left: box.x, top: box.y, width: box.w, height: box.h }).resize(48, 48, { fit: "fill" }).removeAlpha().raw({ depth: "uchar" }).toBuffer();
  const a = mean(ink, 4, true);
  const b = mean(behind, 3);
  if (!a || !b || contrast(a, b) >= 2.4) return null;
  return contrast(a, [255, 255, 255]) >= contrast(a, [17, 20, 24]) ? "#ffffff" : "#111418";
}

/**
 * Applies a cut-out mask to the ORIGINAL photo, so the product keeps every one of its pixels:
 * the background remover's picture is only used for its transparency.
 */
export async function maskOriginal(original: Buffer, cutout: Buffer) {
  const src = await sharp(original).rotate().ensureAlpha().raw({ depth: "uchar" }).toBuffer({ resolveWithObject: true });
  const { width, height } = src.info;
  const mask = await sharp(cutout).ensureAlpha().resize(width, height, { fit: "fill" }).raw({ depth: "uchar" }).toBuffer();
  let clear = 0;
  for (let i = 3; i < src.data.length; i += 4) {
    src.data[i] = Math.min(src.data[i], mask[i]);
    if (src.data[i] < 128) clear++;
  }
  const share = clear / (width * height);
  // A mask that removes nothing or nearly everything is wrong; the photo is then used as it is.
  if (share < 0.02 || share > 0.97) return null;
  return sharp(src.data, { raw: { width, height, channels: 4 } }).png().toBuffer();
}
