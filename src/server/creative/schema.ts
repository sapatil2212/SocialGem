import { z } from "zod";

// The documents the creative engine passes between its stages. Every AI answer is checked
// against one of these before it is used. See README.md in this folder.

export const LANGUAGES = { en: "English", mr: "Marathi", hi: "Hindi", gu: "Gujarati", ta: "Tamil", te: "Telugu", kn: "Kannada", bn: "Bengali" } as const;
export type Language = keyof typeof LANGUAGES;
/** Languages written in Devanagari, which need a Devanagari-capable font. */
export const DEVANAGARI: readonly Language[] = ["mr", "hi"];

export const CATEGORIES = [
  "promotion", "product_ad", "festival", "educational", "informational", "motivational", "brand_awareness",
  "offer", "restaurant", "real_estate", "healthcare", "service", "event",
] as const;
export const STYLES = [
  "premium_luxury", "minimalist", "modern_corporate", "cinematic", "realistic_photo", "editorial", "traditional_indian",
  "festive", "vibrant_commercial", "professional_healthcare", "food_advertising", "educational_infographic", "product_photography",
] as const;
export const OBJECTIVES = ["sales", "awareness", "engagement", "education", "announcement", "traffic", "leads"] as const;

/** How an uploaded or brand image may be used. Preserved images are composited, never redrawn. */
export const ASSET_ROLES = ["product", "logo", "image", "subject", "reference_style", "reference_layout", "background", "edit_source"] as const;
export type AssetRole = (typeof ASSET_ROLES)[number];
export const PRESERVED_ROLES: readonly AssetRole[] = ["product", "logo", "image"];

const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
export const isHex = (v: string) => /^#[0-9a-f]{6}$/i.test(v);

// ---------- Creative brief (Creative Director output) ----------

export const briefShape = z.object({
  title: z.string(),
  category: z.enum(CATEGORIES),
  objective: z.enum(OBJECTIVES),
  platform: z.string(),
  language: z.enum(Object.keys(LANGUAGES) as [Language, ...Language[]]),
  audience: z.string(),
  style: z.enum(STYLES),
  mood: z.string(),
  subject: z.string(),
  backgroundNeeds: z.string(),
  useProduct: z.boolean(),
  useLogo: z.boolean(),
  showContact: z.boolean(),
  mustSayExactly: z.array(z.string()),
  keyPoints: z.array(z.string()),
  constraints: z.array(z.string()),
  avoid: z.array(z.string()),
  question: z.string(),
});
export type CreativeBrief = z.infer<typeof briefShape>;

// ---------- Content (Content Engine output, approved by the person) ----------

export const contentShape = z.object({
  headline: z.string(),
  subtitle: z.string(),
  body: z.string(),
  benefits: z.array(z.string()),
  cta: z.string(),
  caption: z.string(),
  hashtags: z.array(z.string()),
});
/** What is printed on the design, plus the post caption. Contact lines come from the brand kit only. */
export const content = z.object({
  language: z.enum(Object.keys(LANGUAGES) as [Language, ...Language[]]),
  headline: z.string().trim().max(160),
  subtitle: z.string().trim().max(240).default(""),
  body: z.string().trim().max(600).default(""),
  benefits: z.array(z.string().trim().max(120)).max(6).default([]),
  cta: z.string().trim().max(60).default(""),
  contact: z.array(z.string().trim().max(120)).max(4).default([]),
  caption: z.string().trim().max(2200).default(""),
  hashtags: z.array(z.string().trim().max(40)).max(15).default([]),
  approved: z.boolean().default(false),
});
export type Content = z.infer<typeof content>;

// ---------- Design specification (Design Planner output, edited in the studio) ----------

export const FONT_FAMILIES = [
  "Poppins", "Inter", "Montserrat", "Playfair Display",
  "Noto Sans Devanagari", "Mukta", "Hind", "Tiro Devanagari Marathi", "Tiro Devanagari Hindi",
] as const;
export type FontFamily = (typeof FONT_FAMILIES)[number];
/** Families that carry Devanagari glyphs as well as Latin ones. */
export const DEVANAGARI_FONTS: readonly FontFamily[] = ["Poppins", "Noto Sans Devanagari", "Mukta", "Hind", "Tiro Devanagari Marathi", "Tiro Devanagari Hindi"];

const box = {
  id: z.string().min(1).max(40),
  name: z.string().max(60).default(""),
  x: z.number(),
  y: z.number(),
  w: z.number().positive(),
  h: z.number().positive(),
  rotation: z.number().min(-180).max(180).default(0),
  opacity: z.number().min(0).max(1).default(1),
  visible: z.boolean().default(true),
  locked: z.boolean().default(false),
  z: z.number().int().default(0),
};
const crop = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1), w: z.number().min(0.01).max(1), h: z.number().min(0.01).max(1) });
const shadow = z.object({ color: hex, opacity: z.number().min(0).max(1), blur: z.number().min(0).max(80), x: z.number(), y: z.number() });

export const TEXT_ROLES = ["headline", "subtitle", "body", "benefit", "cta", "contact", "label"] as const;

export const backgroundLayer = z.object({
  ...box,
  type: z.literal("background"),
  color: hex,
  assetId: z.string().max(40).nullable().default(null),
  focusX: z.number().min(0).max(1).default(0.5),
  focusY: z.number().min(0).max(1).default(0.5),
});
export const imageLayer = z.object({
  ...box,
  type: z.enum(["image", "product", "logo"]),
  assetId: z.string().max(40),
  fit: z.enum(["contain", "cover"]).default("contain"),
  crop: crop.nullable().default(null),
  radius: z.number().min(0).default(0),
  shadow: shadow.nullable().default(null),
  /** Product photos without transparency are placed on a card, never cut out. */
  card: z.object({ color: hex, radius: z.number().min(0), padding: z.number().min(0) }).nullable().default(null),
});
export const textLayer = z.object({
  ...box,
  type: z.literal("text"),
  role: z.enum(TEXT_ROLES),
  text: z.string().max(600),
  font: z.enum(FONT_FAMILIES),
  weight: z.number().int().min(100).max(900).default(400),
  size: z.number().min(8).max(400),
  minSize: z.number().min(8).max(400),
  lineHeight: z.number().min(0.8).max(2.5).default(1.2),
  letterSpacing: z.number().min(-5).max(40).default(0),
  align: z.enum(["left", "center", "right"]).default("left"),
  vAlign: z.enum(["top", "middle", "bottom"]).default("top"),
  color: hex,
  shadow: shadow.nullable().default(null),
  outline: z.object({ color: hex, width: z.number().min(0).max(20) }).nullable().default(null),
  background: z.object({ color: hex, opacity: z.number().min(0).max(1), radius: z.number().min(0), paddingX: z.number().min(0), paddingY: z.number().min(0) }).nullable().default(null),
});
export const shapeLayer = z.object({
  ...box,
  type: z.literal("shape"),
  shape: z.enum(["rect", "ellipse", "line", "gradient"]),
  fill: hex,
  /** For "gradient": solid `fill` at the opposite edge, fading to transparent towards `direction`. */
  direction: z.enum(["up", "down", "left", "right"]).default("down"),
  stroke: hex.nullable().default(null),
  strokeWidth: z.number().min(0).max(40).default(0),
  radius: z.number().min(0).default(0),
});
export const ICONS = ["phone", "mail", "globe", "location", "whatsapp", "check", "star", "leaf", "sparkle", "arrow"] as const;
export const iconLayer = z.object({ ...box, type: z.literal("icon"), icon: z.enum(ICONS), color: hex });
export const decorationLayer = z.object({
  ...box,
  type: z.literal("decoration"),
  pattern: z.enum(["frame", "corners", "dots", "rangoli_corners", "diya_row", "leaf_corners"]),
  color: hex,
});

export const layer = z.discriminatedUnion("type", [backgroundLayer, imageLayer.extend({ type: z.literal("image") }), imageLayer.extend({ type: z.literal("product") }), imageLayer.extend({ type: z.literal("logo") }), textLayer, shapeLayer, iconLayer, decorationLayer]);
export type Layer = z.infer<typeof layer>;
export type TextLayer = z.infer<typeof textLayer>;
export type ImageLayer = Extract<Layer, { type: "image" | "product" | "logo" }>;

export const palette = z.object({ background: hex, surface: hex, text: hex, muted: hex, accent: hex, onAccent: hex });
export type Palette = z.infer<typeof palette>;

export const designSpec = z.object({
  version: z.literal(1),
  width: z.number().int().min(320).max(4096),
  height: z.number().int().min(320).max(4096),
  template: z.string().max(40),
  style: z.enum(STYLES),
  palette,
  fonts: z.object({ heading: z.enum(FONT_FAMILIES), body: z.enum(FONT_FAMILIES) }),
  safeArea: z.number().min(0),
  /** What the background picture must show, kept so only the background can be remade. */
  background: z.object({ prompt: z.string().max(4000), emptySpace: z.enum(["top", "bottom", "left", "right", "center", "none"]) }),
  layers: z.array(layer).max(60),
});
export type DesignSpec = z.infer<typeof designSpec>;

/** An asset the planner may place, already resolved to a stored file. */
export type PlacedAsset = { id: string; role: AssetRole; url: string; width: number; height: number; transparent: boolean; name: string };
