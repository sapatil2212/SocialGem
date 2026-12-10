import { z } from "zod";
import { askJson, type Actor, type Picture } from "../../ai/client";
import { brandPromptText, contactLines, type BrandContext } from "../brand-context";
import { RULES } from "../director";
import { onceMore } from "./retry";

// The art director behind the /design chat. It reads the conversation and every attached picture,
// decides what kind of change is wanted, and describes the whole picture the way the Create post
// designer does (which is what makes those results good).

export const PLACES = ["top_left", "top_center", "top_right", "bottom_left", "bottom_center", "bottom_right"] as const;
export type Place = (typeof PLACES)[number];
export const CATEGORIES = [
  "product_advertisement", "product_photography", "food_photography", "lifestyle_photography", "people_photography", "festival_creative", "marketing_poster",
  "offer", "announcement", "educational", "infographic", "illustration", "3d_render", "cinematic_scene", "background", "other",
] as const;

export const directionShape = z.object({
  reply: z.string(),
  action: z.enum(["ask", "create", "edit", "layout"]),
  category: z.enum(CATEGORIES),
  /** create: the whole picture. edit: only the change to make. */
  prompt: z.string(),
  /** Every piece of text that must appear in the picture, exactly. */
  words: z.array(z.string()),
  logoPlace: z.enum(PLACES),
  logoSize: z.enum(["small", "medium", "large"]),
  productPlace: z.enum(["left", "center", "right"]),
  references: z.array(z.object({ number: z.number(), seen: z.string() })),
  caption: z.string(),
  hashtags: z.array(z.string()),
});
export type Direction = z.infer<typeof directionShape>;

/** A picture the art director looks at, and what it is for. */
export type Attached = { role: "product" | "subject" | "reference_style" | "reference_layout" | "logo" | "current"; name: string; picture: Picture };

const ROLE_TEXT: Record<Attached["role"], string> = {
  product: "the person's actual product",
  subject: "a person or subject whose appearance must be kept",
  reference_style: "style inspiration only (mood, colours, lighting)",
  reference_layout: "composition inspiration only (where things sit)",
  logo: "their logo (the app pastes the real file onto the picture afterwards)",
  current: "the current picture, as the person sees it now",
};

export type DirectInput = {
  messages: { role: "user" | "assistant"; text: string }[];
  ctx: BrandContext;
  format: string;
  hasLogo: boolean;
  keepProduct: boolean;
  hasPicture: boolean;
  attached: Attached[];
  /** The business's time zone, e.g. Asia/Kolkata, so people and places look local. */
  region?: string;
};

export async function direct(actor: Actor, input: DirectInput): Promise<Direction> {
  const { ctx } = input;
  const contact = contactLines(ctx, 2);
  const transcript = input.messages.slice(-16).map((m) => `${m.role === "user" ? "Person" : "You"}: ${m.text}`).join("\n");
  const answer = await onceMore(() => askJson(
    actor,
    "write",
    "You are SocialGem's senior designer and art director. You help a small business make one finished social media picture. " +
      "Talk like a helpful designer in reply: short, warm, plain English, at most 3 sentences; never describe the prompt itself. " +
      "action: create (a new picture), edit (change the current picture), layout (ONLY move or resize the logo or the product that was pasted on; nothing in the picture changes), " +
      "or ask (a question, only when you truly cannot tell what to show). When you know what the post is about, create it straight away. " +
      "Use edit for changes to the picture itself (lighting, background, colours, objects, wording); use create again only when the person wants something quite different. " +
      "prompt for create: a detailed description of the WHOLE picture for an image model, in flowing sentences, covering what is relevant: main subject and its characteristics (include the people, food or objects asked for, as the hero), " +
      "environment, composition and where each thing sits, camera angle and lens, lighting, materials and textures, colour palette, depth of field, photographic or illustration style, mood, and a layout that suits the format. " +
      "Make it look like work from a top advertising studio: one clear focal point, rich realistic detail, deliberate negative space, never an empty or generic backdrop. " +
      "prompt for edit: only the change, stated precisely. The current picture you see has the real logo and any product photo pasted on afterwards: never mention them in an edit prompt, or the model will draw copies. " +
      "words: text appears only when the person asks for it (a headline, tagline, offer, greeting or call to action) or asks for a poster, offer or greeting without asking you to leave space for text. " +
      "Use their exact wording when given; otherwise write it yourself, short and punchy (headline up to 8 words, call to action up to 5), in the language asked for. " +
      "In prompt, put each piece of text in double quotes, spelled exactly, and say where it goes and its type style. words must list exactly those pieces; after an edit, list every piece the picture should still have. " +
      "If the person asks to leave space for text, words is empty and the prompt says which area stays calm. " +
      "Never invent prices, phone numbers, addresses or web addresses. " +
      "When people or places appear and the request does not say who, describe people and settings typical of the business's region (for example Indian people for a business in Asia/Kolkata), and say so in the prompt. " +
      "logoPlace and logoSize: where the real logo will be pasted; keep that area calm in the prompt and never describe or draw a logo. " +
      "productPlace: the side the product stands on. references: for each attached picture by its number, one sentence on what you see and will use from it. " +
      "caption: the post caption in the same language, 1 to 3 sentences; hashtags: 3 to 6. " +
      RULES,
    [
      brandPromptText(ctx),
      contact.length ? `Contact details that may appear if asked: ${contact.join(", ")}` : "",
      `Format: ${input.format}`,
      `Business region: ${input.region || "Asia/Kolkata"}`,
      `Logo available: ${input.hasLogo ? "yes" : "no"}. There ${input.hasPicture ? "is" : "is not yet"} a current picture.`,
      input.keepProduct ? "The person wants their product kept exactly: the app pastes the real product photo on afterwards, so the prompt must leave a natural place for it (a surface and soft light on the productPlace side) and must not draw the product." : "",
      input.attached.length ? `Attached pictures:\n${input.attached.map((a, i) => `${i + 1}. ${ROLE_TEXT[a.role]}${a.name ? ` (${a.name})` : ""}`).join("\n")}` : "No pictures attached.",
      `Conversation so far:\n${transcript}`,
    ].filter(Boolean).join("\n\n"),
    directionShape,
    input.attached.length ? input.attached.map((a) => a.picture) : undefined
  ));
  return tidy(answer, input);
}

/** Pure: keeps the answer within what is really possible. */
export function tidy(d: Direction, input: Pick<DirectInput, "hasPicture">): Direction {
  const words = [...new Set(d.words.map((w) => w.trim()).filter(Boolean))].slice(0, 8).map((w) => w.slice(0, 160));
  let action = d.action;
  if ((action === "edit" || action === "layout") && !input.hasPicture) action = "create";
  if ((action === "create" || action === "edit") && !d.prompt.trim()) action = "ask";
  return {
    ...d,
    action,
    words,
    reply: d.reply.trim().slice(0, 1200) || "Here is a first version.",
    prompt: d.prompt.trim().slice(0, 5000),
    caption: d.caption.trim().slice(0, 2200),
    hashtags: [...new Set(d.hashtags.map((t) => `#${t.replace(/^#+/, "").replace(/[^\p{L}\p{M}\p{N}_]/gu, "")}`).filter((t) => t.length > 1))].slice(0, 10),
  };
}

export type CompileInput = {
  direction: Direction;
  ctx: BrandContext;
  hasLogo: boolean;
  keepProduct: boolean;
  /** The pictures sent to the image model, in order, after the picture being edited (if any). */
  sent: ("product" | "subject" | "style" | "layout")[];
  editing: boolean;
};

const SENT_TEXT: Record<CompileInput["sent"][number], string> = {
  product: "is the person's actual product: show this exact product, with its shape, label, colours and lettering unchanged",
  subject: "shows the person or subject to feature: keep their appearance",
  style: "is style inspiration only: take its mood, colours and lighting; copy none of its text, logos, products or people",
  layout: "is composition inspiration only: follow where things sit; copy none of its text, logos, products or people",
};

const corner = (p: Place) => p.replace("_", " ").replace("center", "centre");

/** The exact request for the image model. Pure. */
export function compilePrompt({ direction: d, ctx, hasLogo, keepProduct, sent, editing }: CompileInput) {
  const first = editing ? 2 : 1;
  const colours = ctx.colors.slice(0, 4).map((c) => c.hex).join(", ");
  return [
    d.prompt,
    sent.length ? sent.map((s, i) => `Attached picture ${first + i} ${SENT_TEXT[s]}.`).join("\n") : "",
    !editing && ctx.imageStyle ? `Brand visual style: ${ctx.imageStyle}` : "",
    !editing && colours ? `Work in these brand colours as accents: ${colours}.` : "",
    keepProduct ? `Do not draw the product or any bottle, jar, box or pack. Leave a clean, softly lit surface on the ${d.productPlace === "center" ? "centre" : `${d.productPlace} side`}, lower half, where the real product photo will be placed.` : "",
    d.words.length
      ? `Render exactly these words, spelled exactly as written, crisp and fully legible, and no other text: ${d.words.map((w) => `"${w}"`).join(", ")}.`
      : "No text, letters or numbers anywhere in the picture.",
    hasLogo
      ? `Keep the ${corner(d.logoPlace)} corner area calm and uncluttered, with no text or important detail: the real logo is added there afterwards. Draw no logo, brand mark or watermark anywhere.`
      : "Draw no logos, brand marks or watermarks.",
    editing ? "" : "Professional commercial quality: realistic anatomy and proportions, natural skin and materials, believable shadows, no duplicated or distorted objects.",
  ]
    .filter(Boolean)
    .join("\n")
    .slice(0, 8000);
}
