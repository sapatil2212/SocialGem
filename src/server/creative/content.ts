import { HttpError } from "../errors";
import { askJson, type Actor } from "../ai/client";
import { brandPromptText, contactLines, type BrandContext } from "./brand-context";
import { RULES } from "./director";
import { contentShape, DEVANAGARI, LANGUAGES, type Content, type CreativeBrief } from "./schema";
import type { FormatKey } from "./formats";

// The Content Engine writes the words on the design and the post caption, separately from
// any picture. The person reviews and approves them before anything is rendered.

/** How much text each format can carry before it stops being readable. */
export function budgetFor(format: FormatKey, style: CreativeBrief["style"]) {
  const tight = format === "youtube_thumbnail" || format === "ig_story" || style === "minimalist";
  return { headlineWords: tight ? 5 : 8, subtitleWords: tight ? 10 : 16, bodyWords: tight ? 0 : 28, benefits: style === "educational_infographic" ? 5 : 4 };
}

const devanagariShare = (s: string) => {
  const letters = [...s].filter((ch) => /\p{L}/u.test(ch));
  return letters.length ? letters.filter((ch) => /[ऀ-ॿ]/.test(ch)).length / letters.length : 0;
};
const tag = (t: string) => `#${t.replace(/^#+/, "").replace(/[^\p{L}\p{M}\p{N}_]/gu, "")}`;

/**
 * Pure: trims to the schema, puts back any exact wording the AI dropped, and adds contact lines
 * from the brand kit only.
 */
export function tidyContent(raw: { headline: string; subtitle: string; body: string; benefits: string[]; cta: string; caption: string; hashtags: string[] }, brief: CreativeBrief, ctx: BrandContext): Content {
  const out: Content = {
    language: brief.language,
    headline: raw.headline.trim().slice(0, 160),
    subtitle: raw.subtitle.trim().slice(0, 240),
    body: raw.body.trim().slice(0, 600),
    benefits: raw.benefits.map((b) => b.trim().slice(0, 120)).filter(Boolean).slice(0, 6),
    cta: raw.cta.trim().slice(0, 60),
    contact: brief.showContact ? contactLines(ctx) : [],
    caption: raw.caption.trim().slice(0, 2200),
    hashtags: [...new Set(raw.hashtags.map(tag).filter((t) => t.length > 1))].slice(0, 15),
    approved: false,
  };
  const printed = () => [out.headline, out.subtitle, out.body, out.cta, ...out.benefits].join("\n");
  for (const exact of brief.mustSayExactly) {
    if (printed().includes(exact)) continue;
    if (exact.length <= 80 && !brief.mustSayExactly.some((e) => e !== exact && out.headline === e)) {
      // The first missing exact phrase becomes the headline; the old headline moves down.
      if (out.headline && !out.subtitle) out.subtitle = out.headline.slice(0, 240);
      out.headline = exact;
    } else out.body = [out.body, exact].filter(Boolean).join("\n").slice(0, 600);
  }
  return out;
}

/** Checks the words are in the language asked for. Returns a reason, or "" when fine. */
export function languageProblem(c: Content) {
  const printed = [c.headline, c.subtitle, c.cta].join(" ");
  if (DEVANAGARI.includes(c.language) && devanagariShare(printed) < 0.5) return `The words are not in ${LANGUAGES[c.language]}.`;
  if (c.language === "en" && devanagariShare(printed) > 0.5) return "The words are not in English.";
  return "";
}

export async function writeContent(actor: Actor, ctx: BrandContext, brief: CreativeBrief, format: FormatKey): Promise<Content> {
  const b = budgetFor(format, brief.style);
  const language = LANGUAGES[brief.language];
  const ask = (extra = "") =>
    askJson(
      actor,
      "write",
      `You are a senior copywriter for Indian small businesses. Write the words that go on one social media design, and its post caption, in ${language}. ` +
        (brief.language === "en" ? "" : `Write natural, correctly spelled ${language} in its own script, as a native copywriter would; keep brand and product names as they are. `) +
        `headline: at most ${b.headlineWords} words, the one idea that stops the scroll. subtitle: at most ${b.subtitleWords} words. ` +
        (b.bodyWords ? `body: optional, at most ${b.bodyWords} words, empty if the headline and subtitle say enough. ` : "body: empty. ") +
        `benefits: 0 to ${b.benefits} short points, only from the confirmed facts or the request; empty if there are none. ` +
        "cta: 1 to 4 words, an action (e.g. Order now, Book a table); empty for festival greetings and motivational posts. " +
        "caption: the post caption, 2 to 4 short sentences, same language; hashtags: 3 to 8, single words, in hashtags only. " +
        "Every phrase in 'Print exactly' must appear unchanged (same spelling and script) in headline, subtitle, body or cta. " +
        "Less text is better: a design is not a paragraph. " +
        RULES +
        extra,
      [
        brandPromptText(ctx),
        `Brief:\n${JSON.stringify({ title: brief.title, category: brief.category, objective: brief.objective, audience: brief.audience, style: brief.style, mood: brief.mood, subject: brief.subject, keyPoints: brief.keyPoints, avoid: brief.avoid })}`,
        brief.mustSayExactly.length ? `Print exactly:\n${brief.mustSayExactly.map((t) => `- ${t}`).join("\n")}` : "",
      ].filter(Boolean).join("\n\n"),
      contentShape
    );
  let content = tidyContent(await ask(), brief, ctx);
  if (languageProblem(content)) {
    content = tidyContent(await ask(` IMPORTANT: the last answer was not in ${language}. Write headline, subtitle, body, benefits, cta and caption in ${language}.`), brief, ctx);
    const problem = languageProblem(content);
    if (problem) throw new HttpError(502, "AI_LANGUAGE", `${problem} Please try again.`);
  }
  if (!content.headline) throw new HttpError(502, "AI_SHAPE", "The AI did not write a headline. Please try again.");
  return content;
}
