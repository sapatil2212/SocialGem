import { z } from "zod";
import { askJson, type Actor } from "../ai/client";
import type { BrandContext } from "./brand-context";
import { RULES } from "./director";
import { orientationOf, type FormatKey } from "./formats";
import { buildSpec, eligibleTemplates, fontsFor, readablePalette, STYLE_PRESETS, TEMPLATES, type Decoration, type LogoCorner, type TemplateKey } from "./layouts";
import { designSpec, FONT_FAMILIES, isHex, type Content, type CreativeBrief, type DesignSpec, type FontFamily, type Palette, type PlacedAsset } from "./schema";

// The Design Planner: an AI art director chooses the layout, colours, fonts and the
// background scene; the geometry comes from the deterministic templates in layouts.ts.

const DECORATIONS = ["none", "frame", "corners", "dots", "rangoli_corners", "diya_row", "leaf_corners"] as const;
const CORNERS = ["top_left", "top_right", "top_center", "bottom_center", "bottom_right"] as const;
const EMPTY = ["top", "bottom", "left", "right", "center", "none"] as const;

export const planShape = z.object({
  template: z.string(),
  textSide: z.enum(["left", "right"]),
  align: z.enum(["left", "center"]),
  headingFont: z.enum(FONT_FAMILIES),
  bodyFont: z.enum(FONT_FAMILIES),
  palette: z.object({ background: z.string(), surface: z.string(), text: z.string(), muted: z.string(), accent: z.string(), onAccent: z.string() }),
  decoration: z.enum(DECORATIONS),
  logoCorner: z.enum(CORNERS),
  scene: z.string(),
  lighting: z.string(),
  camera: z.string(),
  colourMood: z.string(),
  emptySpace: z.enum(EMPTY),
});
export type PlanChoice = z.infer<typeof planShape>;

export type PlanAssets = { product?: PlacedAsset | null; image?: PlacedAsset | null; logo?: PlacedAsset | null };
type Canvas = { width: number; height: number; format: FormatKey };

/** Where the background must stay calm so the words read, by template. */
const EMPTY_FOR: Record<TemplateKey, (typeof EMPTY)[number]> = { hero_product: "bottom", split: "left", centered: "center", top_text: "top", festive_frame: "center", info_list: "center", thumbnail: "left" };

/** Pure: turns the AI's choices (or none) into a valid, readable spec. Anything invalid falls back to the style preset. */
export function specFrom(choice: PlanChoice | null, canvas: Canvas, brief: CreativeBrief, content: Content, assets: PlanAssets): DesignSpec {
  const preset = STYLE_PRESETS[brief.style];
  const orientation = orientationOf(canvas.width, canvas.height);
  const eligible = eligibleTemplates({ orientation, format: canvas.format, hasProduct: Boolean(assets.product), hasImage: Boolean(assets.image), benefits: content.benefits.length, category: brief.category });
  const template = eligible.includes(choice?.template as TemplateKey) ? (choice!.template as TemplateKey) : eligible[0];
  const pick = (v: string | undefined, fallback: string) => (v && isHex(v) ? v.toLowerCase() : fallback);
  const palette: Palette = readablePalette({
    background: pick(choice?.palette.background, preset.palette.background),
    surface: pick(choice?.palette.surface, preset.palette.surface),
    text: pick(choice?.palette.text, preset.palette.text),
    muted: pick(choice?.palette.muted, preset.palette.muted),
    accent: pick(choice?.palette.accent, preset.palette.accent),
    onAccent: pick(choice?.palette.onAccent, preset.palette.onAccent),
  });
  const fonts = fontsFor(content.language, (choice?.headingFont ?? preset.heading) as FontFamily, (choice?.bodyFont ?? preset.body) as FontFamily);
  const textSide = choice?.textSide ?? "left";
  let emptySpace = choice?.emptySpace ?? EMPTY_FOR[template];
  if (template === "split" || template === "thumbnail") emptySpace = textSide;
  const decoration: Decoration = choice?.decoration ?? preset.decoration;
  const scene = choice ? [choice.scene, choice.lighting && `Lighting: ${choice.lighting}`, choice.camera && `Camera: ${choice.camera}`, choice.colourMood && `Colours: ${choice.colourMood}`].filter(Boolean).join(". ") : brief.backgroundNeeds || brief.subject;
  const spec = buildSpec({
    width: canvas.width, height: canvas.height, format: canvas.format, brief, content, template, palette, fonts,
    align: choice?.align ?? (template === "centered" || template === "festive_frame" ? "center" : "left"),
    textSide,
    logoCorner: choice?.logoCorner ?? (template === "festive_frame" ? "bottom_center" : "top_left"),
    decoration: template === "festive_frame" && decoration === "none" ? "rangoli_corners" : decoration,
    background: { prompt: scene.trim().slice(0, 4000), emptySpace },
    product: brief.useProduct ? assets.product : null,
    image: assets.image,
    logo: brief.useLogo ? assets.logo : null,
  });
  return designSpec.parse(spec);
}

/** Asks the AI art director for the layout choices, then builds the spec. Several calls give variations. */
export async function planDesign(actor: Actor, ctx: BrandContext, brief: CreativeBrief, content: Content, canvas: Canvas, assets: PlanAssets, variation = 0): Promise<{ spec: DesignSpec; choice: PlanChoice }> {
  const orientation = orientationOf(canvas.width, canvas.height);
  const eligible = eligibleTemplates({ orientation, format: canvas.format, hasProduct: Boolean(assets.product && brief.useProduct), hasImage: Boolean(assets.image), benefits: content.benefits.length, category: brief.category });
  const preset = STYLE_PRESETS[brief.style];
  const choice = await askJson(
    actor,
    "write",
    "You are a senior graphic designer planning one social media design. You choose; a layout engine places everything precisely. " +
      `template: one of ${eligible.join(", ")}. ` +
      "palette: six 6-digit hex colours. Prefer the brand colours; background is the base tone the background picture should sit in, surface is for text panels, text must read on background and surface, accent is for the call-to-action button and highlights, onAccent reads on accent. " +
      `headingFont and bodyFont: from ${FONT_FAMILIES.join(", ")}.` +
      (content.language === "mr" || content.language === "hi" ? " The words are in Devanagari: use Poppins, Mukta, Hind, Noto Sans Devanagari or Tiro Devanagari only. " : " ") +
      "decoration: none unless it fits (rangoli_corners or diya_row for Indian festivals, leaf_corners for herbal or organic, corners or frame for premium). " +
      "scene, lighting, camera, colourMood: describe the hero photograph or illustration that fills the design: the people, food, place or objects the request is about, as one clear focal point, " +
      "placed away from emptySpace, with setting, props, light, lens and palette. Never an empty or generic backdrop. " +
      "It must contain no text, letters, numbers, logos or packaging: the words, logo and any real product photo are placed on top afterwards. " +
      "emptySpace: where the background must stay calm and uncluttered for the words. " +
      (variation ? `This is alternative number ${variation + 1}: choose a clearly different template, palette balance or scene from the obvious one. ` : "") +
      RULES,
    [
      `Brand: ${ctx.name}. Colours: ${ctx.colors.map((c) => `${c.name} ${c.hex}${c.use ? ` (${c.use})` : ""}`).join(", ") || "none set"}. Fonts in the guidelines: ${ctx.fonts.heading || "-"} / ${ctx.fonts.body || "-"}. Image style: ${ctx.imageStyle || "-"}.`,
      `Templates:\n${eligible.map((t) => `- ${t}: ${TEMPLATES[t]}`).join("\n")}`,
      `Style default for ${brief.style}: background ${preset.palette.background}, accent ${preset.palette.accent}, fonts ${preset.heading} / ${preset.body}.`,
      `Canvas: ${canvas.width}x${canvas.height} (${orientation}).`,
      `Brief: ${JSON.stringify({ category: brief.category, objective: brief.objective, style: brief.style, mood: brief.mood, subject: brief.subject, backgroundNeeds: brief.backgroundNeeds, avoid: brief.avoid })}`,
      `Words: ${JSON.stringify({ headline: content.headline, subtitle: content.subtitle, benefits: content.benefits.length, cta: content.cta })}`,
      `Real product photo to place: ${assets.product && brief.useProduct ? `yes (${assets.product.transparent ? "cut out" : "rectangular photo"})` : "no"}. Logo: ${assets.logo && brief.useLogo ? "yes" : "no"}.`,
    ].join("\n\n"),
    planShape
  );
  return { spec: specFrom(choice, canvas, brief, content, assets), choice };
}
