# Creative engine (`src/server/creative`)

The AI graphic designer behind the Design studio. The full plan, decisions and phase status are in
[docs/CREATIVE_ENGINE_PLAN.md](../../../docs/CREATIVE_ENGINE_PLAN.md).

The rule throughout: **the AI plans and writes; code we own places and renders.** Image models
only make backgrounds and scenes. Text, logos and product photos are composited by our renderer,
so wording is exact, Devanagari is shaped correctly and brand files are never redrawn.

## Pipeline

```
request ─► director.ts ─► content.ts ─(person approves words)─► planner.ts + layouts.ts
        ─► prompt builder + image provider (Phase 3) ─► render (Phase 4) ─► QA (Phase 5)
        ─► revisions + chat edits (Phase 7)
```

## Modules (Phase 2, done)

| File | What it does | AI? |
|---|---|---|
| `schema.ts` | Zod shapes: `CreativeBrief`, `Content`, `DesignSpec` and its layers (background, image, product, logo, text, shape, icon, decoration), fonts, styles, languages, asset roles | – |
| `formats.ts` | Canvas presets in real pixels (Instagram 4:5, 1:1, 9:16, Facebook, LinkedIn, YouTube thumbnail, custom 320–4096 px), nearest supported ratio, safe area | – |
| `brand-context.ts` | Reads `BrandProfile` + `BrandAsset` for one workspace into a typed `BrandContext`; contact details and facts are the only claims allowed; `brandPromptText()` for prompts | – |
| `director.ts` | Request → `CreativeBrief`. Quoted wording is extracted in code, so exact text never depends on the AI noticing. `tidyBrief()` drops product/logo/contact use when none is on file | Claude Haiku (`write`) |
| `content.ts` | Brief → headline, subtitle, body, benefits, CTA, caption, hashtags in the brief's language. Puts back any exact wording the AI dropped; contact lines come only from the brand kit; checks the script (asks once more if Marathi/Hindi came back in English) | Claude Haiku |
| `layouts.ts` | Seven deterministic templates (`hero_product`, `split`, `centered`, `top_text`, `festive_frame`, `info_list`, `thumbnail`), style presets, Devanagari font swaps, readable palettes. Steps the type scale down until text fits; never stretches a picture | – |
| `planner.ts` | The AI art director picks template, palette, fonts, decoration, logo corner and the background scene (no text, no product, no logo). `specFrom()` validates everything and falls back to the style preset | Claude Haiku |
| `color.ts` | WCAG luminance/contrast, readable text colour, shading | – |

All AI calls go through `askJson()` in `src/server/ai/client.ts`, so every call is budget-checked,
schema-validated and recorded in `AiUsage`.

## Modules (Phase 3, done)

| File | What it does |
|---|---|
| `providers/types.ts` | `ImageProvider` contract (`capabilities`, `estimate`, `generate`, `edit`), `ProviderError` with a `transient` flag |
| `providers/config.ts` | Model names, prices, aspect ratios, sizes, timeouts and retry policy in one place. Values marked *verified* come from `scripts/creative-probe.mjs` |
| `providers/gemini.ts` | Primary provider: nearest of 14 supported ratios, 1K or 2K by canvas size, inspiration references with a do-not-copy note, edits with the source attached. Shares its HTTP call with the compose page (`geminiRequest` in `ai/images.ts`) |
| `providers/muapi.ts` | MuAPI Flux Schnell: text only, canvas shape in 64 px steps with a 1344 px long side |
| `providers/registry.ts` | `pickProvider()` by need (references or edits → Gemini), `withRetry()` (transient errors only, 3 tries), `produceImage()` (budget check, call, cost recorded even for billed refusals, cropped to the exact canvas) |
| `prompt-builder.ts` | `backgroundPrompt()`: style, scene, brand look, palette, where text goes, where the product will stand, quality and negatives. `scrubText()` removes quoted text, every printed phrase, the brand name and words that invite lettering (signs, banners, "reading …") |
| `background.ts` | `makeBackground()`: makes or edits only the background, stores it in the "Design parts" folder, records a `CreativeAsset`, and returns the spec with just the background layer changed. `referenceFor()` loads a workspace picture as a reference |

Verified with real calls on 8 Dec 2026 (`node scripts/creative-probe.mjs <folder>`):
Gemini ratios `1:1 2:3 3:2 3:4 4:3 4:5 5:4 9:16 16:9 21:9 1:8 8:1 1:4 4:1`; 1K long side 1376 px, 2K 2048 px
for 1:1; edits keep the composition; MuAPI Flux returns exactly the 64-px sizes asked for, as PNG.
`tests/creative-providers.live.test.ts` (off unless `LIVE_PROVIDERS=1`) runs one planned design through
the real adapter.

## Modules (Phase 4, done)

| File | What it does |
|---|---|
| `render/fonts.ts` | The bundled font families (`assets/fonts`, OFL), their real weights, Pango font descriptions; `ensureFonts()` registers every file once per process. `FONTS_DIR` overrides the folder |
| `render/typography.ts` | Shapes and wraps text with Pango (Devanagari conjuncts, reph, vowel signs), absolute line height, letter spacing, alignment; shrinks in 6 % steps down to `minSize`; reports `fits: false` instead of clipping; button backgrounds, outline and shadow |
| `render/effects.ts` | Silhouette, soft shadow and outline on full RGBA images |
| `render/vector.ts` | SVG shapes (rect, ellipse, line, fade gradient), 10 line icons, 6 decorative patterns (frame, corners, dots, rangoli corners, diya row, leaf corners) |
| `render/place.ts` | Crops any overlay to the canvas before compositing |
| `render/compose.ts` | `renderDesign(spec, assets, { scale, format })`: layers in z order; background cover-cropped at its focus point; pictures scaled in proportion, never redrawn (cut-outs trimmed of transparent edges only), card, radius, shadow; opacity and rotation; JPEG 4:4:4 or PNG at exactly width × height × scale. Returns a report for QA: text fit per layer, picture upscaling, missing files |
| `render/assets.ts` | Loads a design's pictures from storage, scoped to the workspace |

Found and fixed while rendering real samples: Pango's line-height factor multiplies the font's own
(tall) Devanagari line height, so the height is passed in absolute units; one-channel images come back
three-channel from libvips blur/linear/dilate, so effects work on RGBA; opaque PNG photos were being
trimmed by colour, so only real cut-outs are trimmed.

## Modules (Phase 5, done)

| File | What it does |
|---|---|
| `qa/types.ts` | 24 checks; an `Issue` has a severity (error, warning), the layer, a message and its fix kind (`layer`, `background`, `review`, `none`); `QaReport` (passed, needs_review, failed) is stored on each revision |
| `qa/layout.ts` | Text that does not fit, words over words or over pictures (using where the words really are, not their boxes), logo or product covered, off the canvas, out of the safe area, too small to read on a phone |
| `qa/contrast.ts` | Renders the design without its words and measures each text against the pixels really behind it, judging busy photos by their worst 10 %. WCAG 4.5:1, or 3:1 for large text; a button's own colour or a strong outline counts |
| `qa/brand.ts` | Logo there, big enough and unaltered; product there and unaltered; files found; pictures not enlarged past 1.6×; a brand colour used; every phone number, web address and email printed is in the brand kit; exact wording present; the words are the approved words |
| `qa/vision.ts` | One Claude call with the background alone and the finished design: stray text, distortion, unwanted objects, relevance, image quality, balance. pass / fail / unsure per check |
| `qa/fixes.ts` | One-layer fixes: let text shrink to the legible floor or take free room; move words off words, or make a picture give way; pull into the safe area; a readable palette colour, else a panel behind the words; put the real logo back in a free corner; enlarge or reset the logo; replace contact details not in the brand kit; restore approved wording |
| `qa/run.ts` | `qaAndFix()`: render → checks → (vision when the background is new) → a new background if it is the problem, else layer fixes → render again. At most `CREATIVE_QA_ROUNDS` fix rounds (default 2) and `CREATIVE_QA_BACKGROUNDS` new backgrounds (default 1). Never remakes the whole design; what it cannot fix is reported, not hidden |

Missing exact wording, a missing product photo, low-resolution uploads, small text and anything the vision
check is unsure about go to the person (`needs_review`): fixing those automatically would mean guessing.

## The /design chat (default mode)

Why and how: [docs/AI_IMAGE_GENERATION_AUDIT.md](../../../docs/AI_IMAGE_GENERATION_AUDIT.md).

| File | What it does |
|---|---|
| `chat/art-director.ts` | Reads the conversation and every attached picture (by role); decides ask, create, edit or layout; describes the whole picture; `compilePrompt()` writes the exact request (words quoted, never a logo, reference roles) |
| `chat/paint.ts` | Paint → paste → check → at most `IMAGE_AUTO_FIXES` (default 1) targeted edits, keeping the better one |
| `chat/finish.ts` | The design spec: painted picture + real product + real logo (backing only if it would be invisible). `maskOriginal()` cuts a product out using only the remover's transparency |
| `chat/evaluate.ts` | Claude reads back the words and judges the picture; the word comparison is done in code |
| `chat/turn.ts` | `startTurn()`: one message as a background job, saved as a revision, so undo, layers and export work |
| `providers/muapi-models.ts`, `muapi-client.ts` | Verified model registry and selector; upload, submit, poll, download. An accepted job is never resent |
| `chat/batch.ts` | Several designs (2 to 10) from one request: one call plans how they differ, each becomes its own chat design, painted three at a time. Routes `creative/batch` and `creative/batch/[key]` |

Providers in order: MuAPI Nano Banana 2.1, Gemini direct (fallback), Flux (drafts, only when asked).
Tests: `tests/design-chat.test.ts` (fake MuAPI, Claude and database), `tests/design-chat.live.test.ts`
(`LIVE_DESIGN=1`), `tests/image-benchmark.live.test.ts` (`BENCHMARK=ids|all`, set in `scripts/benchmark/`).

## Coordinates

Canvas pixels, origin top-left. Every layer has `x, y, w, h, rotation, opacity, visible, locked, z`.
Text layers carry `minSize`: the renderer shrinks to fit down to it, and anything still too long
is a QA failure, never clipped.

## Database

Migration `20261208000000_creative_engine` adds `BrandAsset`, `CreativeProject`,
`CreativeRevision` and `CreativeAsset`. All links are workspace-scoped composite keys, like
`ContentIdea`. Contact details, handles and languages live in `BrandProfile.data` beside the
AI-written guidelines (`brandExtras` in `brand-context.ts`).

## Tests

`tests/creative-qa.test.ts` (real renders; vision and new backgrounds stubbed): a sound design passes in
one round with no issues; white words on a pale picture get a readable colour; words on black-and-white
stripes get a panel; text that does not fit is fixed; overlapping words are separated; a missing logo is put
back; invented contact details and changed wording are replaced; missing exact wording goes to review;
text in the background → only the background is replaced (every other layer identical) and the design
passes; a background that keeps failing stops at the limit and reports `failed`; a missing background file
gets a new one; vision verdicts map to fixes; Claude is shown both pictures.

`tests/creative-render.test.ts`: every font file present; bold is really bolder (no fake bold) for five
families; Devanagari conjuncts join in all six Devanagari-capable families; text fits or shrinks or
reports `fits: false`; button, outline and shadow stay inside the box with nothing beside the glyphs;
a product photo keeps every pixel; pictures never stretched; 1× and 2× exports exact; missing files
reported; hidden and see-through layers; four complete sample designs (Marathi story, Hindi festive
square, English thumbnail, English info list) with every text fitting. `RENDER_OUT=<folder>` keeps the
samples; `RENDER_BACKGROUNDS=<folder>` uses the probe's real Gemini backgrounds.

`tests/creative-providers.test.ts` (stand-in Gemini server, MuAPI replaced in code): ratio and size
choice, exact output size, retry on 503/429 but not 400, give up after 3 tries, billed refusal
recorded, references and edits sent correctly, provider choice and missing-key messages, Flux sizes,
and that the background prompt never carries the design's words, quoted text or the brand name.

`tests/creative-engine.test.ts` (no database, AI replaced by canned answers): formats, brand context,
quoted wording, honest briefs, exact wording and contact rules, language check and retry, and for
every format × template × (product / transparent product / no product / Marathi festival / info list):
schema-valid, inside the canvas, no text overlapping text or pictures, readable palette, Devanagari
fonts for Marathi, logo present, product never stretched; long copy shrinks instead of spilling.
