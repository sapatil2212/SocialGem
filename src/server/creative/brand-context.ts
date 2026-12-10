import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Brand } from "../ai/shapes";
import { isHex } from "./schema";

// Brand Intelligence: turns the stored brand kit into a compact, typed context for the
// Creative Director, the content writer and the planner. Facts and contact details are the
// only claims the engine may print; nothing here is ever invented.

/** Fields kept beside the AI-written guidelines in BrandProfile.data, entered by the person. */
export const brandExtras = z.object({
  contact: z
    .object({
      phone: z.string().trim().max(40).default(""),
      whatsapp: z.string().trim().max(40).default(""),
      email: z.string().trim().max(120).default(""),
      website: z.string().trim().max(200).default(""),
      address: z.string().trim().max(200).default(""),
    })
    .default({ phone: "", whatsapp: "", email: "", website: "", address: "" }),
  handles: z.record(z.string().max(30), z.string().trim().max(80)).default({}),
  languages: z.array(z.string().max(5)).max(8).default([]),
});
export type BrandExtras = z.infer<typeof brandExtras>;
const EXTRA_KEYS = ["contact", "handles", "languages"] as const;
/** New guidelines, keeping the fields the person typed (contact details, handles, languages) from the old ones. */
export function keepExtras<T extends object>(next: T, before: unknown): T {
  const old = (before ?? {}) as Record<string, unknown>;
  const kept = Object.fromEntries(EXTRA_KEYS.filter((k) => old[k] !== undefined).map((k) => [k, old[k]]));
  return { ...next, ...kept };
}

export type BrandFile = { id: string; mediaId: string; kind: string; name: string; notes: string; url: string; width: number; height: number; mimeType: string };

export type BrandContext = {
  approved: boolean;
  name: string;
  oneLiner: string;
  audience: string;
  voice: { traits: string[]; dos: string[]; donts: string[] };
  colors: { name: string; hex: string; use: string }[];
  fonts: { heading: string; body: string };
  imageStyle: string;
  facts: string[];
  avoid: string[];
  hashtags: string[];
  contact: BrandExtras["contact"];
  handles: BrandExtras["handles"];
  languages: string[];
  logos: BrandFile[];
  products: BrandFile[];
  references: BrandFile[];
};

type AssetRow = { id: string; mediaId: string; kind: string; name: string; notes: string; media: { sourceUrl: string | null; objectKey: string | null; width: number | null; height: number | null; mimeType: string; deletedAt: Date | null } };

const urlOf = (m: AssetRow["media"]) => (m.deletedAt ? "" : (m.sourceUrl ?? (m.objectKey && process.env.MEDIA_PUBLIC_URL ? `${process.env.MEDIA_PUBLIC_URL}/${m.objectKey}` : "")));

/** Pure: the context from what is stored. A workspace with no brand kit still gets its name. */
export function contextFrom(workspaceName: string, profile: { data: unknown; approvedAt: Date | null } | null, assets: AssetRow[]): BrandContext {
  const b = (profile?.data ?? {}) as Partial<Brand> & Record<string, unknown>;
  const extras = brandExtras.safeParse({ contact: b.contact, handles: b.handles, languages: b.languages });
  const x = extras.success ? extras.data : brandExtras.parse({});
  const strings = (v: unknown, n: number) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && s.trim() !== "").slice(0, n) : []);
  const files = assets
    .map((a) => ({ id: a.id, mediaId: a.mediaId, kind: a.kind, name: a.name, notes: a.notes, url: urlOf(a.media), width: a.media.width ?? 0, height: a.media.height ?? 0, mimeType: a.media.mimeType }))
    .filter((f) => f.url && f.mimeType.startsWith("image/"));
  return {
    approved: Boolean(profile?.approvedAt),
    name: (typeof b.name === "string" && b.name.trim()) || workspaceName,
    oneLiner: typeof b.oneLiner === "string" ? b.oneLiner : "",
    audience: typeof b.audience === "string" ? b.audience : "",
    voice: { traits: strings(b.voice?.traits, 8), dos: strings(b.voice?.dos, 10), donts: strings(b.voice?.donts, 10) },
    colors: Array.isArray(b.colors) ? b.colors.filter((c) => c && isHex(c.hex)).slice(0, 8) : [],
    fonts: { heading: b.fonts?.heading ?? "", body: b.fonts?.body ?? "" },
    imageStyle: typeof b.imageStyle === "string" ? b.imageStyle : "",
    facts: strings(b.facts, 20),
    avoid: strings(b.avoid, 12),
    hashtags: strings(b.hashtags, 20),
    contact: x.contact,
    handles: x.handles,
    languages: x.languages,
    logos: files.filter((f) => f.kind === "logo" || f.kind === "logo_light"),
    products: files.filter((f) => f.kind === "product"),
    references: files.filter((f) => f.kind === "reference"),
  };
}

/** The brand kit of one workspace. Every query is scoped by the workspace. */
export async function loadBrandContext(workspace: { id: string; name: string }) {
  const [profile, assets] = await Promise.all([
    prisma.brandProfile.findUnique({ where: { workspaceId: workspace.id }, select: { data: true, approvedAt: true } }),
    prisma.brandAsset.findMany({
      where: { workspaceId: workspace.id, media: { deletedAt: null } },
      orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
      take: 60,
      select: { id: true, mediaId: true, kind: true, name: true, notes: true, media: { select: { sourceUrl: true, objectKey: true, width: true, height: true, mimeType: true, deletedAt: true } } },
    }),
  ]);
  return contextFrom(workspace.name, profile, assets);
}

/** Contact lines that may be printed: only what the brand kit holds, in a fixed order. */
export function contactLines(ctx: BrandContext, max = 2) {
  const c = ctx.contact;
  return [c.phone, c.whatsapp && c.whatsapp !== c.phone && `WhatsApp ${c.whatsapp}`, c.website, c.email, c.address].filter((v): v is string => Boolean(v)).slice(0, max);
}

/** The brand, short, for prompts. Product names are listed so the AI can refer to them, not describe them. */
export function brandPromptText(ctx: BrandContext) {
  return [
    `Brand: ${ctx.name}${ctx.oneLiner ? ` — ${ctx.oneLiner}` : ""}`,
    ctx.audience && `Audience: ${ctx.audience}`,
    ctx.voice.traits.length ? `Voice: ${ctx.voice.traits.join(", ")}` : "",
    ctx.voice.donts.length ? `Never: ${ctx.voice.donts.join("; ")}` : "",
    ctx.colors.length ? `Brand colours: ${ctx.colors.map((c) => `${c.name} ${c.hex}${c.use ? ` (${c.use})` : ""}`).join(", ")}` : "",
    ctx.imageStyle && `Image style: ${ctx.imageStyle}`,
    ctx.facts.length ? `Confirmed facts (the only claims allowed):\n${ctx.facts.map((f) => `- ${f}`).join("\n")}` : "Confirmed facts: none. Make no factual claims about the business.",
    ctx.avoid.length ? `Avoid: ${ctx.avoid.join("; ")}` : "",
    ctx.products.length ? `Products with real photos: ${ctx.products.map((p) => p.name).join(", ")}` : "",
    `Logo on file: ${ctx.logos.length ? "yes" : "no"}`,
    `Contact on file: ${Object.entries(ctx.contact).filter(([, v]) => v).map(([k]) => k).join(", ") || "none"}`,
  ].filter(Boolean).join("\n");
}
