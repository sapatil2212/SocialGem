import type { BrandContext } from "./brand-context";
import { orientationOf } from "./formats";
import type { Content, CreativeBrief, DesignSpec } from "./schema";

// The Image Prompt Builder: turns the design plan into a prompt for the background picture.
// The words of the design are rendered by us, so they never go to the image model, and the
// real product and logo are placed afterwards, so the model is told to leave room, not draw them.

const STYLE: Record<CreativeBrief["style"], string> = {
  premium_luxury: "premium, luxurious photograph with rich textures, refined materials and elegant, restrained styling",
  minimalist: "minimal, airy photograph with clean surfaces, soft shadows and generous calm negative space",
  modern_corporate: "modern, professional setting with clean architecture, glass and soft daylight",
  cinematic: "cinematic photograph with dramatic directional light, depth and atmosphere",
  realistic_photo: "realistic, natural photograph",
  editorial: "editorial magazine-style photograph with considered styling and natural light",
  traditional_indian: "warm traditional Indian setting with handcrafted textures, brass, wood and natural fabrics",
  festive: "festive Indian celebration scene with warm glowing lights, marigolds, diyas and rich colours",
  vibrant_commercial: "bold, vibrant commercial backdrop with saturated colour blocks and crisp light",
  professional_healthcare: "clean, calm, trustworthy healthcare setting with soft daylight and white and teal tones",
  food_advertising: "appetising food-photography setting with natural textures, warm light and fresh ingredients",
  educational_infographic: "simple, uncluttered backdrop with a soft gradient and subtle texture, suitable behind information",
  product_photography: "studio product-photography set with a seamless backdrop, a plinth or surface, and soft, even light",
};

const AREA: Record<DesignSpec["background"]["emptySpace"], string> = {
  top: "the top third",
  bottom: "the bottom third",
  left: "the left half",
  right: "the right half",
  center: "the centre",
  none: "",
};

/** Where on the canvas a box sits, in words. */
export function regionOf(box: { x: number; y: number; w: number; h: number }, width: number, height: number) {
  const cx = (box.x + box.w / 2) / width;
  const cy = (box.y + box.h / 2) / height;
  const v = cy < 0.36 ? "upper" : cy > 0.64 ? "lower" : "middle";
  const h = cx < 0.36 ? "left" : cx > 0.64 ? "right" : "centre";
  return v === "middle" ? h : `${v} ${h}`;
}

/** Removes anything that would make the model draw words: quoted text and every printed phrase. */
export function scrubText(text: string, printed: string[]) {
  let out = text.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|«[^»]*»/g, " ");
  for (const p of printed.map((s) => s.trim()).filter((s) => s.length >= 3).sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), " ");
  }
  out = out
    // "text that says Welcome", "a headline reading ..."
    .replace(/\b(text|words?|headline|caption|title|slogan|tagline|label|lettering)s?\s+(that\s+)?(says?|reads?|saying|reading|spelling)\b[^.,;]*/gi, " ")
    // things that invite lettering, and leftovers like "reading" once the quote is gone
    .replace(/\b(banners?|signs?|signage|signboards?|posters?|placards?|billboards?|name ?plates?)\b/gi, " ")
    .replace(/\b(that\s+)?(says|reads|reading|saying|written|lettering|spelling out)\b/gi, " ");
  // Words left dangling at the end of a clause ("with a ,"), removed until none are left.
  for (let before = ""; before !== out; ) {
    before = out;
    out = out.replace(/\b(for|with|of|and|a|an|the|in|on)\s*(?=[,.;]|$)/gi, " ").replace(/\s+([,.;])/g, "$1");
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

export type BackgroundPromptInput = { spec: DesignSpec; brief: CreativeBrief; content: Content; ctx: BrandContext; change?: string };

/** The full prompt for the background picture. Pure: the same plan always gives the same prompt. */
export function backgroundPrompt({ spec, brief, content, ctx, change }: BackgroundPromptInput) {
  const printed = [content.headline, content.subtitle, content.body, content.cta, ...content.benefits, ...content.contact, ...brief.mustSayExactly, ctx.name];
  const scene = scrubText(spec.background.prompt || brief.backgroundNeeds || brief.subject, printed);
  const orientation = orientationOf(spec.width, spec.height);
  const product = spec.layers.find((l) => l.type === "product" || l.type === "image");
  const empty = AREA[spec.background.emptySpace];
  const avoid = brief.avoid.map((a) => scrubText(a, printed)).filter(Boolean);

  return [
    `A ${STYLE[spec.style]} for a ${orientation} social media advertisement (${spec.width}×${spec.height} pixels), shot like a top advertising studio's work with one clear focal point.`,
    brief.subject && `Main subject: ${scrubText(brief.subject, printed)}.`,
    scene && `Scene: ${scene}.`,
    ctx.imageStyle && `Visual style of the brand: ${scrubText(ctx.imageStyle, printed)}.`,
    `Colour palette: built around ${spec.palette.background} with accents of ${spec.palette.accent}${ctx.colors.length ? `, in harmony with the brand colours ${ctx.colors.slice(0, 4).map((c) => c.hex).join(", ")}` : ""}.`,
    empty && `Composition: keep ${empty} calm, softly lit and low in detail, with an even tone, because words will be placed there afterwards.`,
    product
      ? `Leave the ${regionOf(product, spec.width, spec.height)} area free for a product: show a natural place for it to sit (a surface, plinth or soft pool of light) but no product there; the real product photo is added afterwards.`
      : "",
    change && `Change asked for: ${scrubText(change, printed)}.`,
    "Rich realistic detail, natural skin and materials, believable light and shadows, correct anatomy, no distorted or duplicated objects.",
    `Absolutely no text, letters, numbers, words, signs, captions, labels, logos, watermarks or brand marks anywhere in the picture${product ? ", and no products, bottles, jars, boxes or packaging" : ""}.`,
    avoid.length ? `Also avoid: ${avoid.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
