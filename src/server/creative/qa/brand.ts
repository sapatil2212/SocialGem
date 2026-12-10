import type { BrandContext } from "../brand-context";
import { contactLines } from "../brand-context";
import { rgbOf } from "../color";
import type { RenderReport } from "../render/compose";
import type { Content, CreativeBrief, DesignSpec, PlacedAsset, TextLayer } from "../schema";
import { problem, type Issue } from "./types";

// Brand checks: the real logo and product are there, whole and unaltered; nothing printed that the
// brand kit does not hold (contact details); the approved words are the words on the design.

export type BrandExpect = { logo?: PlacedAsset | null; product?: PlacedAsset | null };
export type BrandCheckInput = { spec: DesignSpec; report: RenderReport; ctx: BrandContext; brief: CreativeBrief; content: Content; expect: BrandExpect; enforceContent: boolean };

const PHONE = /\+?\d[\d\s().-]{7,}\d/g;
const WEB = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|in|co|org|net|io|shop|store|biz|info|app)(?:\/\S*)?\b/gi;
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/gi;
const digits = (s: string) => s.replace(/\D/g, "");
const host = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");

/** Every phone number, web address and email printed must be one the brand kit holds. */
export function inventedContact(text: string, ctx: BrandContext) {
  const c = ctx.contact;
  const phones = [c.phone, c.whatsapp].filter(Boolean).map(digits);
  const sites = [c.website, c.email.split("@")[1] ?? ""].filter(Boolean).map(host);
  const emails = [c.email.toLowerCase()].filter(Boolean);
  const found: string[] = [];
  for (const m of text.match(PHONE) ?? []) if (digits(m).length >= 8 && !phones.some((p) => p.endsWith(digits(m).slice(-10)) || digits(m).endsWith(p.slice(-10)))) found.push(m.trim());
  const withoutEmails = text.replace(EMAIL, (e) => {
    if (!emails.includes(e.toLowerCase())) found.push(e);
    return " ";
  });
  for (const m of withoutEmails.match(WEB) ?? []) if (!sites.includes(host(m))) found.push(m);
  return found;
}

const near = (a: string, b: string) => {
  const [r1, g1, b1] = rgbOf(a);
  const [r2, g2, b2] = rgbOf(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2) < 48;
};

const CONTENT_FIELD: Partial<Record<TextLayer["role"], keyof Content>> = { headline: "headline", subtitle: "subtitle", body: "body", cta: "cta" };

export function checkBrand({ spec, report, ctx, brief, content, expect, enforceContent }: BrandCheckInput): Issue[] {
  const issues: Issue[] = [];
  const visible = spec.layers.filter((l) => l.visible);
  const found = new Map(report.images.map((i) => [i.id, i]));

  // Logo
  if (brief.useLogo && expect.logo) {
    const logo = visible.find((l) => l.type === "logo");
    if (!logo || logo.type !== "logo") issues.push(problem("missing_logo", "error", null, "The brand logo is missing.", "layer"));
    else {
      const d = found.get(logo.id)?.drawn ?? logo;
      if (d.w < spec.width * 0.06 && d.h < spec.height * 0.03) issues.push(problem("logo_too_small", "warning", logo.id, "The logo is too small to recognise.", "layer"));
      if (logo.opacity < 0.9 || logo.rotation !== 0 || logo.crop) issues.push(problem("logo_altered", "warning", logo.id, "The logo is faded, turned or cropped. Brand logos should appear as supplied.", "layer"));
    }
  }
  // Product
  if (brief.useProduct && expect.product) {
    const product = visible.find((l) => l.type === "product");
    if (!product || product.type !== "product") issues.push(problem("missing_product", "error", null, "The product photo is missing.", "review"));
    else if (product.opacity < 1 || product.rotation !== 0 || product.crop) issues.push(problem("product_altered", "warning", product.id, "The product photo is faded, turned or cropped.", "layer"));
  }
  // Files
  for (const img of report.images) {
    if (img.assetId && !img.found) issues.push(problem("missing_file", "error", img.id, img.type === "background" ? "The background picture could not be found." : `The ${img.type} picture could not be found.`, img.type === "background" ? "background" : "review"));
    else if (img.type !== "background" && img.upscale > 1.6) issues.push(problem("low_resolution", "warning", img.id, `The ${img.type} picture is enlarged ${img.upscale.toFixed(1)}× and may look soft. Upload a larger file.`, "review"));
  }
  // Brand colours: at least one of the design's colours should be the brand's.
  if (ctx.colors.length && !Object.values(spec.palette).some((p) => ctx.colors.some((c) => near(p, c.hex)))) issues.push(problem("brand_colours", "warning", null, "None of the brand colours are used.", "none"));

  // Words
  const texts = visible.filter((l): l is TextLayer => l.type === "text");
  for (const t of texts) {
    const invented = inventedContact(t.text, ctx);
    if (invented.length) issues.push(problem("invented_contact", "error", t.id, `“${invented.join(", ")}” is not in the brand kit's contact details.`, t.role === "contact" ? "layer" : "review"));
  }
  const printed = texts.map((t) => t.text).join("\n");
  for (const exact of brief.mustSayExactly) if (!printed.includes(exact)) issues.push(problem("missing_exact_text", "error", null, `“${exact}” must appear exactly as written.`, "review"));
  if (enforceContent) {
    for (const t of texts) {
      const field = CONTENT_FIELD[t.role];
      if (field && typeof content[field] === "string" && content[field] && t.text !== content[field]) issues.push(problem("text_mismatch", "error", t.id, `The ${t.role} is not the approved wording.`, "layer"));
      if (t.role === "benefit" && !content.benefits.includes(t.text)) issues.push(problem("text_mismatch", "error", t.id, "A point is not one of the approved points.", "review"));
    }
  }
  return issues;
}

/** The contact line the brand kit allows, for replacing an invented one. */
export const allowedContact = (ctx: BrandContext) => contactLines(ctx, 2).join("   ·   ");
