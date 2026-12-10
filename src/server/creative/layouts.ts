import type { CreativeBrief, Content, DesignSpec, FontFamily, Layer, Palette, PlacedAsset, TextLayer } from "./schema";
import { DEVANAGARI, DEVANAGARI_FONTS } from "./schema";
import type { FormatKey, Orientation } from "./formats";
import { orientationOf, safeAreaFor } from "./formats";
import { contrast, ensureReadable, isDark, readableOn, shade } from "./color";

// Deterministic layout templates. The AI chooses a template and its colours and fonts; the
// geometry always comes from here, so nothing is placed at random and every box stays on
// the canvas. Coordinates are canvas pixels, origin top-left.

export const TEMPLATES = {
  hero_product: "Product as the hero in the upper part, words on a soft fade at the bottom",
  split: "Words on one side, product or picture on the other",
  centered: "A strong headline in the middle on a clean panel, no product",
  top_text: "Headline at the top, product large at the bottom, like product photography",
  festive_frame: "A decorative festive frame with centred words",
  info_list: "Headline, then a short list of points with ticks, for tips and information",
  thumbnail: "Very large bold headline on one side, picture on the other, for video thumbnails",
} as const;
export type TemplateKey = keyof typeof TEMPLATES;

export type Rect = { x: number; y: number; w: number; h: number };
export type LogoCorner = "top_left" | "top_right" | "top_center" | "bottom_center" | "bottom_right";
export type Decoration = "none" | "frame" | "corners" | "dots" | "rangoli_corners" | "diya_row" | "leaf_corners";

export type BuildInput = {
  width: number;
  height: number;
  format: FormatKey;
  brief: Pick<CreativeBrief, "style" | "category" | "language">;
  content: Content;
  template: TemplateKey;
  palette: Palette;
  fonts: { heading: FontFamily; body: FontFamily };
  align: "left" | "center";
  /** For side-by-side templates: which side the words go. */
  textSide?: "left" | "right";
  logoCorner: LogoCorner;
  decoration: Decoration;
  background: DesignSpec["background"];
  product?: PlacedAsset | null;
  image?: PlacedAsset | null;
  logo?: PlacedAsset | null;
};

/** Which templates suit this design. The first is the default when the AI does not choose. */
export function eligibleTemplates(o: { orientation: Orientation; format: FormatKey; hasProduct: boolean; hasImage: boolean; benefits: number; category: string }): TemplateKey[] {
  const visual = o.hasProduct || o.hasImage;
  if (o.format === "youtube_thumbnail") return ["thumbnail", "split"];
  if (o.orientation === "landscape") return visual ? ["split", "thumbnail", "centered"] : ["centered", "info_list", "thumbnail"];
  const list: TemplateKey[] = [];
  if (o.category === "festival") list.push("festive_frame");
  if (visual) list.push("hero_product", "top_text", "split");
  if (o.benefits >= 3 || o.category === "educational" || o.category === "informational") list.push("info_list");
  list.push("centered");
  if (!visual && o.category !== "festival") list.push("festive_frame");
  return [...new Set(list)];
}

// ---- Text measurement (an estimate; the renderer measures for real and shrinks to fit) ----

const devanagari = (s: string) => /[ऀ-ॿ]/.test(s);
/** Average glyph advance as a share of the font size. Devanagari runs wider than Latin. */
const advance = (s: string) => (devanagari(s) ? 0.6 : 0.54);
export const lineHeightFor = (text: string, role: TextLayer["role"]) => (devanagari(text) ? (role === "headline" ? 1.3 : 1.45) : role === "headline" ? 1.12 : 1.3);

/** Lines the text is likely to wrap to at this width. */
export function estimateLines(text: string, size: number, width: number) {
  const perLine = Math.max(1, Math.floor(width / (size * advance(text))));
  return text.split("\n").reduce((n, para) => {
    const words = para.split(/\s+/).filter(Boolean);
    let lines = 1;
    let used = 0;
    for (const w of words) {
      const len = [...w].length;
      if (used && used + 1 + len > perLine) {
        lines++;
        used = len;
      } else used += (used ? 1 : 0) + len;
    }
    return n + Math.max(1, lines);
  }, 0);
}

type Scale = { headline: number; subtitle: number; body: number; cta: number; contact: number };
function scaleFor(width: number, height: number, template: TemplateKey): Scale {
  const m = Math.min(width, height);
  const k = template === "thumbnail" ? 1.45 : template === "centered" || template === "festive_frame" ? 1.1 : 1;
  return { headline: Math.round(m * 0.082 * k), subtitle: Math.round(m * 0.04), body: Math.round(m * 0.031), cta: Math.round(m * 0.034), contact: Math.round(m * 0.026) };
}

type Piece = { role: TextLayer["role"]; text: string; size: number; weight: number; font: FontFamily; maxLines: number; gapBefore: number };

/** Stacks text in a column and returns the layers, placed top-down inside `area` and aligned vertically. */
function stack(pieces: Piece[], area: Rect, align: "left" | "center", vAlign: "top" | "middle" | "bottom", palette: Palette) {
  const layers: TextLayer[] = [];
  const planned = pieces
    .filter((p) => p.text.trim())
    .map((p) => {
      const lh = lineHeightFor(p.text, p.role);
      const isCta = p.role === "cta";
      const padX = isCta ? Math.round(p.size * 1.1) : 0;
      const padY = isCta ? Math.round(p.size * 0.55) : 0;
      const ctaW = isCta ? Math.min(area.w, Math.round([...p.text].length * p.size * advance(p.text) + padX * 2 + p.size)) : area.w;
      const lines = Math.min(p.maxLines, estimateLines(p.text, p.size, ctaW - padX * 2));
      const h = Math.ceil(lines * p.size * lh + padY * 2 + p.size * 0.15);
      return { p, lh, h, w: ctaW, padX, padY };
    });
  const total = planned.reduce((t, x, i) => t + x.h + (i ? x.p.gapBefore : 0), 0);
  let y = vAlign === "top" ? area.y : vAlign === "bottom" ? area.y + area.h - total : area.y + (area.h - total) / 2;
  y = Math.max(area.y, y);
  planned.forEach(({ p, lh, h, w, padX, padY }, i) => {
    if (i) y += p.gapBefore;
    const x = align === "center" ? area.x + (area.w - w) / 2 : area.x;
    const isCta = p.role === "cta";
    layers.push({
      id: `${p.role}${p.role === "benefit" ? i : ""}`,
      name: p.role,
      type: "text",
      role: p.role,
      text: p.text,
      font: p.font,
      weight: p.weight,
      size: p.size,
      minSize: Math.max(12, Math.round(p.size * (p.role === "headline" ? 0.55 : 0.7))),
      lineHeight: lh,
      letterSpacing: p.role === "cta" ? 0.5 : 0,
      align: isCta ? "center" : align,
      vAlign: isCta ? "middle" : "top",
      color: isCta ? palette.onAccent : p.role === "subtitle" || p.role === "body" || p.role === "contact" || p.role === "benefit" ? palette.muted : palette.text,
      x: Math.round(x),
      y: Math.round(y),
      w: Math.round(w),
      h: Math.round(h),
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      z: 30 + i,
      shadow: null,
      outline: null,
      background: isCta ? { color: palette.accent, opacity: 1, radius: Math.round(p.size * 0.6), paddingX: padX, paddingY: padY } : null,
    });
    y += h;
  });
  return { layers, height: total, overflow: total > area.h + 1 };
}

/** The biggest rect of the asset's own shape inside `area`, centred. Never stretched. */
export function fitInside(asset: { width: number; height: number }, area: Rect, anchor: "center" | "bottom" | "top" = "center"): Rect {
  const ratio = asset.width && asset.height ? asset.width / asset.height : 1;
  let w = area.w;
  let h = w / ratio;
  if (h > area.h) {
    h = area.h;
    w = h * ratio;
  }
  const x = area.x + (area.w - w) / 2;
  const y = anchor === "bottom" ? area.y + area.h - h : anchor === "top" ? area.y : area.y + (area.h - h) / 2;
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

const base = { rotation: 0, opacity: 1, visible: true, locked: false } as const;

function picture(kind: "product" | "image", asset: PlacedAsset, area: Rect, palette: Palette, anchor: "center" | "bottom" | "top" = "center"): Layer {
  const card = kind === "product" && !asset.transparent;
  const pad = card ? Math.round(Math.min(area.w, area.h) * 0.04) : 0;
  const inner = fitInside(asset, { x: area.x + pad, y: area.y + pad, w: area.w - pad * 2, h: area.h - pad * 2 }, anchor);
  const r = { x: inner.x - pad, y: inner.y - pad, w: inner.w + pad * 2, h: inner.h + pad * 2 };
  return {
    ...base, ...r, id: kind, name: asset.name.slice(0, 60) || kind, type: kind, assetId: asset.id, fit: "contain", crop: null, z: 20,
    radius: kind === "image" ? Math.round(Math.min(r.w, r.h) * 0.04) : 0,
    shadow: { color: "#000000", opacity: card ? 0.18 : 0.28, blur: Math.round(Math.min(r.w, r.h) * 0.05), x: 0, y: Math.round(Math.min(r.w, r.h) * 0.025) },
    card: card ? { color: palette.surface, radius: Math.round(Math.min(r.w, r.h) * 0.05), padding: pad } : null,
  };
}

export function logoLayer(asset: PlacedAsset, corner: LogoCorner, W: number, H: number, S: number): Layer {
  const maxW = Math.round(W * 0.2);
  const maxH = Math.round(H * (W > H ? 0.14 : 0.075));
  const r = fitInside(asset, { x: 0, y: 0, w: maxW, h: maxH });
  const x = corner === "top_left" ? S : corner === "top_right" || corner === "bottom_right" ? W - S - r.w : (W - r.w) / 2;
  const y = corner.startsWith("top") ? S : H - S - r.h;
  return { ...base, id: "logo", name: "Logo", type: "logo", assetId: asset.id, fit: "contain", crop: null, radius: 0, shadow: null, card: null, x: Math.round(x), y: Math.round(y), w: r.w, h: r.h, z: 50 };
}

function scrim(direction: "up" | "down" | "left" | "right", rect: Rect, color: string, opacity = 0.92): Layer {
  return { ...base, ...rect, id: `scrim_${direction}`, name: "Readability fade", type: "shape", shape: "gradient", direction, fill: color, stroke: null, strokeWidth: 0, radius: 0, opacity, z: 10 };
}
export function panel(rect: Rect, color: string, radius: number, opacity = 0.9): Layer {
  return { ...base, ...rect, id: "panel", name: "Text panel", type: "shape", shape: "rect", direction: "down", fill: color, stroke: null, strokeWidth: 0, radius, opacity, z: 12 };
}

/**
 * Builds the full layer spec for a template. Pure: the same input always gives the same design.
 * The type scale steps down until every text block fits its area and the picture keeps a usable
 * size; if even the smallest step does not fit, the last attempt is returned and QA flags it.
 */
export function buildSpec(input: BuildInput): DesignSpec {
  let built = attempt(input, 1);
  for (const k of [0.9, 0.8, 0.72, 0.64]) {
    if (built.ok) break;
    built = attempt(input, k);
  }
  return built.spec;
}

function attempt(input: BuildInput, k: number): { spec: DesignSpec; ok: boolean } {
  const { width: W, height: H, content: c, palette, fonts, template } = input;
  const S = safeAreaFor(W, H, input.format);
  const full = scaleFor(W, H, template);
  const sc: Scale = { headline: Math.round(full.headline * k), subtitle: Math.round(full.subtitle * Math.max(k, 0.8)), body: Math.round(full.body * Math.max(k, 0.85)), cta: Math.round(full.cta * Math.max(k, 0.85)), contact: full.contact };
  let ok = true;
  const check = <T extends { overflow: boolean }>(r: T) => {
    if (r.overflow) ok = false;
    return r;
  };
  const minVisual = Math.round(Math.min(W, H) * 0.28);
  const align = template === "centered" || template === "festive_frame" ? "center" : input.align;
  const layers: Layer[] = [{ ...base, id: "background", name: "Background", type: "background", color: palette.background, assetId: null, focusX: 0.5, focusY: 0.5, x: 0, y: 0, w: W, h: H, z: 0 }];
  const visual = input.product ? { kind: "product" as const, asset: input.product } : input.image ? { kind: "image" as const, asset: input.image } : null;
  const logoTop = input.logo && input.logoCorner.startsWith("top");
  const logoBand = input.logo ? Math.round(H * (W > H ? 0.14 : 0.075)) + Math.round(S * 0.6) : 0;
  const top = S + (logoTop ? logoBand : 0);
  const bottom = H - S - (input.logo && !logoTop ? logoBand : 0);
  const contactText = c.contact.join("   ·   ");

  const pieces = (o: { headline?: number; benefits?: boolean; body?: boolean; maxHeadline?: number } = {}): Piece[] => [
    { role: "headline", text: c.headline, size: o.headline ?? sc.headline, weight: 800, font: fonts.heading, maxLines: o.maxHeadline ?? 3, gapBefore: 0 },
    { role: "subtitle", text: c.subtitle, size: sc.subtitle, weight: 500, font: fonts.body, maxLines: 3, gapBefore: Math.round(sc.subtitle * 0.5) },
    ...(o.body !== false ? [{ role: "body" as const, text: c.body, size: sc.body, weight: 400, font: fonts.body, maxLines: 4, gapBefore: Math.round(sc.body * 0.6) }] : []),
    ...(o.benefits ? c.benefits.slice(0, 5).map((b) => ({ role: "benefit" as const, text: b, size: sc.body, weight: 500, font: fonts.body, maxLines: 2, gapBefore: Math.round(sc.body * 0.55) })) : []),
    { role: "cta", text: c.cta, size: sc.cta, weight: 700, font: fonts.body, maxLines: 1, gapBefore: Math.round(sc.cta * 0.9) },
  ];
  const contactPiece: Piece = { role: "contact", text: contactText, size: sc.contact, weight: 500, font: fonts.body, maxLines: 2, gapBefore: 0 };
  const contactH = (w: number) => (contactText ? Math.ceil(estimateLines(contactText, sc.contact, w) * sc.contact * lineHeightFor(contactText, "contact") + sc.contact * 0.15) + Math.round(S * 0.4) : 0);
  const contact = (area: Rect) => (contactText ? check(stack([contactPiece], area, align, "bottom", palette)).layers : []);

  switch (template) {
    case "hero_product":
    case "top_text": {
      // The words take the room they need; the picture gets the rest, at least `minVisual` tall.
      const cH = contactH(W - 2 * S);
      const reserve = visual ? minVisual + Math.round(S * 0.6) : 0;
      const textArea = template === "top_text" ? { x: S, y: top, w: W - 2 * S, h: bottom - top - cH - reserve } : { x: S, y: top + reserve, w: W - 2 * S, h: bottom - top - cH - reserve };
      const text = check(stack(pieces({ body: false }), textArea, align, template === "top_text" ? "top" : "bottom", palette));
      const gap = Math.round(S * 0.6);
      if (template === "top_text") {
        const below = top + text.height + gap;
        if (visual) layers.push(picture(visual.kind, visual.asset, { x: S, y: below, w: W - 2 * S, h: bottom - cH - below }, palette, "bottom"));
      } else {
        const textTop = text.layers[0]?.y ?? bottom;
        if (visual) layers.push(picture(visual.kind, visual.asset, { x: S, y: top, w: W - 2 * S, h: textTop - gap - top }, palette));
        layers.push(scrim("up", { x: 0, y: Math.max(0, textTop - S * 2), w: W, h: H - Math.max(0, textTop - S * 2) }, palette.background));
      }
      layers.push(...text.layers, ...contact({ x: S, y: bottom - cH, w: W - 2 * S, h: cH }));
      break;
    }
    case "split":
    case "thumbnail": {
      const thumb = template === "thumbnail";
      const textW = Math.round((W - 3 * S) * (thumb ? 0.58 : 0.5));
      const textLeft = input.textSide !== "right";
      const tx = textLeft ? S : W - S - textW;
      const vx = textLeft ? tx + textW + S : S;
      const vw = W - 3 * S - textW;
      const cH = contactH(textW);
      const text = check(stack(pieces({ headline: thumb ? sc.headline : Math.round(sc.headline * 0.9), body: !thumb, maxHeadline: thumb ? 3 : 4 }).filter((p) => !(thumb && p.role === "cta")), { x: tx, y: top, w: textW, h: bottom - top - cH }, "left", "middle", palette));
      if (thumb) for (const l of text.layers) if (l.role === "headline") l.outline = { color: shade(palette.background, -0.6), width: Math.max(2, Math.round(l.size * 0.05)) };
      layers.push(scrim(textLeft ? "right" : "left", { x: textLeft ? 0 : W - (textW + 2 * S), y: 0, w: textW + 2 * S, h: H }, palette.background, 0.88));
      if (visual) layers.push(picture(visual.kind, visual.asset, { x: vx, y: top, w: vw, h: bottom - top }, palette));
      layers.push(...text.layers, ...contact({ x: tx, y: bottom - cH, w: textW, h: cH }));
      break;
    }
    case "info_list": {
      const cH = contactH(W - 2 * S);
      const area = { x: S, y: top, w: W - 2 * S, h: bottom - top - cH };
      // The panel ends where the contact line's area begins, so the two never touch.
      layers.push(panel({ x: Math.round(S * 0.5), y: Math.round(top - S * 0.5), w: W - S, h: Math.round(bottom - cH - (top - S * 0.5)) }, palette.surface, Math.round(S * 0.6), 0.92));
      const text = check(stack(pieces({ benefits: true, body: c.benefits.length < 2 }), area, "left", "middle", palette));
      for (const l of text.layers) {
        if (l.role !== "benefit") continue;
        const icon = Math.round(l.size * 1.1);
        layers.push({ ...base, id: `${l.id}_icon`, name: "Tick", type: "icon", icon: "check", color: palette.accent, x: l.x, y: Math.round(l.y + l.size * 0.15), w: icon, h: icon, z: l.z });
        l.x += icon + Math.round(l.size * 0.5);
        l.w -= icon + Math.round(l.size * 0.5);
      }
      layers.push(...text.layers, ...contact({ x: S, y: bottom - cH, w: W - 2 * S, h: cH }));
      break;
    }
    case "festive_frame":
    case "centered": {
      const festive = template === "festive_frame";
      const inset = festive ? Math.round(S * 1.6) : S;
      const cH = contactH(W - 2 * inset);
      const visualH = visual ? Math.max(minVisual, Math.round((bottom - top) * 0.3)) : 0;
      const area = { x: inset, y: top + (festive ? S * 0.4 : 0), w: W - 2 * inset, h: bottom - top - visualH - cH - (festive ? S * 0.8 : 0) - (visual ? Math.round(S * 0.6) : 0) };
      const text = check(stack(pieces({ headline: Math.round(sc.headline * (festive ? 0.95 : 1)) }), area, "center", "middle", palette));
      const first = text.layers[0];
      if (!festive && first) {
        const pad = Math.round(S * 0.7);
        layers.push(panel({ x: inset - pad, y: first.y - pad, w: W - 2 * inset + 2 * pad, h: text.height + 2 * pad }, palette.surface, Math.round(S * 0.5), 0.86));
      }
      if (festive && input.decoration !== "none") {
        layers.push({ ...base, id: "decoration", name: "Decoration", type: "decoration", pattern: input.decoration === "dots" ? "dots" : input.decoration, color: palette.accent, x: Math.round(S * 0.5), y: Math.round(S * 0.5), w: W - S, h: H - S, z: 15 });
        layers.push(panel({ x: inset - Math.round(S * 0.4), y: Math.round((first?.y ?? top) - S * 0.5), w: W - 2 * inset + Math.round(S * 0.8), h: text.height + S }, palette.background, Math.round(S * 0.4), 0.72));
      }
      layers.push(...text.layers);
      if (visual) layers.push(picture(visual.kind, visual.asset, { x: inset, y: bottom - cH - visualH, w: W - 2 * inset, h: visualH }, palette, "bottom"));
      layers.push(...contact({ x: inset, y: bottom - cH, w: W - 2 * inset, h: cH }));
      break;
    }
  }
  if (input.decoration !== "none" && template !== "festive_frame") {
    layers.push({ ...base, id: "decoration", name: "Decoration", type: "decoration", pattern: input.decoration, color: palette.accent, x: Math.round(S * 0.4), y: Math.round(S * 0.4), w: W - Math.round(S * 0.8), h: H - Math.round(S * 0.8), z: 14, opacity: 0.85 });
  }
  if (input.logo) layers.push(logoLayer(input.logo, input.logoCorner, W, H, S));

  // Nothing leaves the canvas.
  for (const l of layers) {
    l.w = Math.max(1, Math.min(l.w, W));
    l.h = Math.max(1, Math.min(l.h, H));
    l.x = Math.round(Math.min(Math.max(0, l.x), W - l.w));
    l.y = Math.round(Math.min(Math.max(0, l.y), H - l.h));
  }
  layers.sort((a, b) => a.z - b.z);

  return {
    ok,
    spec: { version: 1, width: W, height: H, template, style: input.brief.style, palette, fonts, safeArea: S, background: input.background, layers },
  };
}

// ---- Styles: sensible defaults the AI may override with brand colours ----

type StylePreset = { palette: Palette; heading: FontFamily; body: FontFamily; decoration: Decoration };
const p = (background: string, accent: string, heading: FontFamily, body: FontFamily, decoration: Decoration = "none", surface?: string): StylePreset => {
  const dark = isDark(background);
  const text = readableOn(background);
  return {
    palette: { background, surface: surface ?? (dark ? shade(background, 0.12) : "#ffffff"), text, muted: dark ? shade(text, -0.18) : shade(text, 0.28), accent, onAccent: readableOn(accent) },
    heading, body, decoration,
  };
};
export const STYLE_PRESETS: Record<CreativeBrief["style"], StylePreset> = {
  premium_luxury: p("#14110d", "#c9a24a", "Playfair Display", "Montserrat", "corners"),
  minimalist: p("#f6f4f0", "#1d1d1f", "Inter", "Inter"),
  modern_corporate: p("#0f2742", "#2f80ed", "Montserrat", "Inter"),
  cinematic: p("#0b0d12", "#e8b04b", "Montserrat", "Inter"),
  realistic_photo: p("#101317", "#ffffff", "Poppins", "Poppins"),
  editorial: p("#f3efe7", "#b3261e", "Playfair Display", "Inter"),
  traditional_indian: p("#fff4e0", "#b5361d", "Tiro Devanagari Hindi", "Hind", "rangoli_corners"),
  festive: p("#5a0f1d", "#f6a623", "Poppins", "Poppins", "rangoli_corners"),
  vibrant_commercial: p("#1b1035", "#ff3d6e", "Poppins", "Poppins"),
  professional_healthcare: p("#eef6f8", "#167a8b", "Poppins", "Hind"),
  food_advertising: p("#1b120c", "#e8572a", "Montserrat", "Poppins"),
  educational_infographic: p("#f2f6fc", "#3b5bdb", "Poppins", "Inter"),
  product_photography: p("#f1ede6", "#2b2b2b", "Montserrat", "Inter"),
};

/** A Devanagari-capable stand-in for each family, used for Marathi and Hindi. */
const DEVANAGARI_SWAP: Record<string, FontFamily> = { Inter: "Hind", Montserrat: "Mukta", "Playfair Display": "Tiro Devanagari Marathi" };
export function fontsFor(language: string, heading: FontFamily, body: FontFamily) {
  if (!DEVANAGARI.includes(language as never)) return { heading, body };
  const fix = (f: FontFamily) => {
    if (!DEVANAGARI_FONTS.includes(f)) f = DEVANAGARI_SWAP[f] ?? "Mukta";
    if (language === "hi" && f === "Tiro Devanagari Marathi") return "Tiro Devanagari Hindi";
    if (language === "mr" && f === "Tiro Devanagari Hindi") return "Tiro Devanagari Marathi";
    return f;
  };
  return { heading: fix(heading), body: fix(body) };
}

/**
 * Makes a palette readable: text and muted text on both the background and the panel
 * colour, and the words on the accent (the call-to-action button).
 */
export function readablePalette(pl: Palette): Palette {
  const text = ensureReadable(pl.text, pl.background, 4.5);
  const surface = contrast(text, pl.surface) >= 4.5 ? pl.surface : isDark(text) ? "#ffffff" : "#111111";
  const okMuted = (m: string) => contrast(m, pl.background) >= 4.5 && contrast(m, surface) >= 4.5;
  const softer = shade(text, isDark(text) ? 0.22 : -0.12);
  return { ...pl, text, surface, muted: okMuted(pl.muted) ? pl.muted : okMuted(softer) ? softer : text, onAccent: ensureReadable(pl.onAccent, pl.accent, 4.5) };
}
