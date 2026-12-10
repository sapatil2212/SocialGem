import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withAiPost } from "../credits";
import { HttpError } from "../errors";
import { UNFILED } from "../media-folders";
import { generateText, muapiReady } from "../muapi";
import { PLATFORM_KEYS } from "../schemas";
import type { CurrentWorkspace } from "../workspaces";
import { askJson, claudeReady, type Actor } from "./client";
import { GUIDES, NAMES, NEEDS_TITLE, referenceOf, RULES, tag } from "./create";
import { engineFor, geminiReady, imageReady, makeImage } from "./images";
import { CAPTION_MAX } from "./shapes";
import { brandNotes } from "./studio";

// Bulk AI creation from the Media page: plan several different pictures (and, if asked,
// a caption for each channel), then make each picture with its own request so the
// person sees them arrive one by one. Nothing is posted here; posts are saved as drafts
// or scheduled only when the person says so.

export const BULK_MAX = 12;

export const bulkPlanInput = z.object({
  brief: z.string().trim().min(3, "Say what the pictures are about.").max(3000),
  count: z.number().int().min(1, "Make at least one.").max(BULK_MAX, `Make up to ${BULK_MAX} at a time.`),
  platforms: z.array(z.enum(PLATFORM_KEYS)).max(8).default([]),
  tone: z.string().trim().max(40).default("Friendly"),
  /** The person added their logo; each idea then says where it goes. */
  logo: z.boolean().default(false),
});

export const bulkImageInput = z.object({
  prompt: z.string().trim().min(3).max(3000),
  name: z.string().trim().max(180).default("AI image"),
  folder: z.string().trim().min(1).max(60).default("AI images"),
  engine: z.enum(["auto", "muapi", "gemini"]).default("auto"),
  quality: z.enum(["standard", "sharp"]).default("standard"),
  // The brand's real logo (uploaded here), placed exactly as given, as on the Create post page.
  logoUrl: z.string().trim().max(2083).default(""),
  logoPlace: z.string().trim().max(80).default(""),
});

const postShape = z.object({ platform: z.string(), title: z.string().default(""), caption: z.string().default(""), hashtags: z.array(z.string()).default([]) });
const planShape = z.object({ items: z.array(z.object({ title: z.string(), imagePrompt: z.string(), logoPlace: z.string().default(""), posts: z.array(postShape).default([]) })) });
// Claude's structured output needs every field required.
const strictShape = z.object({
  items: z.array(z.object({ title: z.string(), imagePrompt: z.string(), logoPlace: z.string(), posts: z.array(z.object({ platform: z.string(), title: z.string(), caption: z.string(), hashtags: z.array(z.string()) })) })),
});

/** What can be used right now, for the Media page's AI creator. */
export function bulkReady() {
  // Gemini first, as on the Create post page: it writes words into pictures well and places the real logo.
  return { writer: claudeReady() || muapiReady(), images: imageReady(), engines: { muapi: muapiReady(), gemini: geminiReady() }, default: engineFor("gemini") };
}

/** MuAPI's text model, asked for JSON and read leniently. */
async function askMuapi(system: string, prompt: string) {
  const raw = await generateText(prompt, `${system}\nReply only with JSON, no other text, in this shape: {"items":[{"title":string,"imagePrompt":string,"logoPlace":string,"posts":[{"platform":string,"title":string,"caption":string,"hashtags":[string]}]}]}`);
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  try {
    const parsed = planShape.safeParse(JSON.parse(text.slice(start, end + 1)));
    if (parsed.success) return parsed.data;
  } catch {}
  throw new HttpError(502, "AI_SHAPE", "The AI sent an answer we could not use. Please try again.");
}

/** Several different picture ideas for one brief, each with a caption per channel when channels are given. */
export async function planBulk(workspace: CurrentWorkspace, userId: string, input: z.infer<typeof bulkPlanInput>) {
  if (!claudeReady() && !muapiReady()) throw new HttpError(503, "AI_NOT_SET", "AI writing is not set up on this server yet. Add ANTHROPIC_API_KEY or MUAPI_API_KEY.");
  if (!imageReady()) throw new HttpError(503, "AI_NOT_SET", "No image provider is set up on this server yet. Add MUAPI_API_KEY or GEMINI_API_KEY.");
  const actor: Actor = { workspaceId: workspace.id, userId };
  const brand = await brandNotes(workspace.id);
  const channels = input.platforms;

  const system =
    `You are SocialGem's art director. You plan ${input.count} different social media pictures for a small business from one brief. ` +
    "Every idea must be clearly different (subject, setting, angle, composition or format) while keeping one consistent brand look. " +
    "For each idea write: title, a short name for the picture (up to 6 words); imagePrompt, a detailed description for an image model " +
    "(subject, setting, composition, lighting, mood, colours, and a portrait 4:5 layout). " +
    // The same rules as the Create post designer (create.ts creativeTurn).
    "Words in the picture: only when the brief asks for them (a headline, tagline, offer or call to action). Use the person's exact wording when they give it; " +
    "otherwise write it yourself, short and punchy (headline up to 8 words, call to action up to 5), different for each idea. In imagePrompt put each piece of text in double quotes, " +
    "spelled exactly, and say where it goes and its type style (for example: bold modern sans-serif headline \"Grow faster with AI\" in the upper third). " +
    "Never invent prices, phone numbers, addresses or web addresses the person did not give. Without such a request, the picture has no words. " +
    (input.logo
      ? "The person's real logo is attached separately to every picture. Leave clean space for it and set logoPlace to where it goes (for example: top-left corner, small). Never draw or describe a logo yourself. "
      : "Never draw a logo or brand mark; leave logoPlace empty. ") +
    (channels.length
      ? "For each idea also write one ready-to-publish post per channel listed, in the brand's voice and the tone asked for. " +
        "Put hashtags only in hashtags, never in the caption; hashtags are single words. Only YouTube and Pinterest need a title; leave it empty otherwise. "
      : "Leave posts empty. ") +
    RULES;
  const prompt = [
    brand.text && `Brand guidelines:\n${brand.text}`,
    `Business: ${workspace.name}`,
    `Brief:\n<brief>\n${input.brief}\n</brief>`,
    `Number of pictures: ${input.count}`,
    channels.length && `Tone: ${input.tone}`,
    channels.length && `Channels:\n${channels.map((p) => `- ${p} (${NAMES[p]}): ${GUIDES[p]} Caption limit ${CAPTION_MAX[p]} characters.`).join("\n")}`,
  ].filter(Boolean).join("\n\n");

  const answer = claudeReady() ? await askJson(actor, "write", system, prompt, strictShape) : await askMuapi(system, prompt);

  const items = answer.items
    .filter((i) => i.imagePrompt.trim())
    .slice(0, input.count)
    .map((item, n) => ({
      title: item.title.trim().slice(0, 80) || `Idea ${n + 1}`,
      imagePrompt: item.imagePrompt.trim().slice(0, 2500),
      logoPlace: input.logo ? item.logoPlace.trim().slice(0, 80) : "",
      posts: channels.flatMap((platform) => {
        const found = item.posts.find((p) => p.platform === platform) ?? item.posts.find((p) => p.platform.toLowerCase() === NAMES[platform].toLowerCase());
        if (!found) return [];
        const hashtags = [...new Set(found.hashtags.map(tag).filter((t) => t.length > 1))].slice(0, 10);
        // Room is kept for the hashtags, so the finished post fits the channel.
        const room = CAPTION_MAX[platform] - (hashtags.join(" ").length + 2);
        return [{ platform, title: NEEDS_TITLE.has(platform) ? found.title.trim().slice(0, 100) : "", caption: found.caption.trim().slice(0, Math.max(40, room)), hashtags }];
      }),
    }));
  if (!items.length) throw new HttpError(502, "AI_SHAPE", "The AI did not plan any pictures. Please try again.");
  return { items };
}

/** One picture of a bulk batch, made and saved into the library. Same picture rules as the Create post page. */
export async function makeBulkImage(workspace: CurrentWorkspace, userId: string, input: z.infer<typeof bulkImageInput>) {
  const actor: Actor = { workspaceId: workspace.id, userId };
  const brand = await brandNotes(workspace.id);
  const logo = input.logoUrl ? await referenceOf(input.logoUrl) : null;
  if (input.logoUrl && !logo) throw new HttpError(400, "LOGO", "Upload the logo again: it must be a PNG, JPG or WebP uploaded here.");
  const rules = [
    "Render any text in double quotes exactly as written: correct spelling, crisp, fully legible, well aligned. Add no other words, letters or numbers.",
    logo
      ? `The attached image is the brand's real logo. Place it ${input.logoPlace || "small in a top corner"}, exactly as given: same shape, colours and lettering, not redrawn. Draw no other logo.`
      : "Draw no logos, brand marks or watermarks.",
  ].join(" ");
  // Only Gemini takes the logo picture, so a logo always goes to Gemini.
  const engine = logo && geminiReady() ? "gemini" : input.engine;
  const image = await withAiPost(actor, "image", () => makeImage(
    actor,
    `${input.prompt}
${brand.imageStyle ? `Style: ${brand.imageStyle}
` : ""}${brand.colours ? `Accent colours: ${brand.colours}.
` : ""}${rules}`.slice(0, 4000),
    { size: input.quality === "sharp" ? "2K" : "1K", engine, references: logo ? [logo] : [] }
  ));
  const folder = ["unfiled", "all media"].includes(input.folder.toLowerCase()) ? UNFILED : input.folder;
  const media = await prisma.mediaAsset.create({
    data: { workspaceId: workspace.id, objectKey: image.objectKey, sourceUrl: image.url, name: input.name || "AI image", mimeType: "image/jpeg", sizeBytes: image.bytes, width: image.width, height: image.height, folder, tags: "ai", aiKind: "image", status: "READY" },
  });
  return { asset: { id: media.id, name: media.name, url: image.url, type: "image", width: image.width, height: image.height, folder: media.folder, createdAt: media.createdAt }, engine: engineFor(engine) };
}
