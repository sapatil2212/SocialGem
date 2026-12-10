# SocialGem AI Creative Engine — audit and implementation plan

Status: **Phases 1–6 done (8 Dec 2026).** `/design` now defaults to a chat designer that paints the whole picture (see AI_IMAGE_GENERATION_AUDIT.md); the layer pipeline of this plan is its "Exact text layers" mode. The new migration must be applied before any creative route is used.
Date: 8 Dec 2026.

The goal is an AI graphic designer, not an image-API wrapper. The AI plans and writes. A
deterministic renderer we own places the real logo, the real product photo and the approved
text on an AI-made background, then checks the result. Every design stays editable as layers.

---

## 1. What exists today (audit)

| Area | What is there | Reuse for the engine |
|---|---|---|
| Stack | Next.js 16.4 (App Router, `proxy`, async params), React 19, TypeScript strict, Tailwind 4, Radix, Zod 4, Prisma 6 on **MySQL**, Vitest 5 | Everything. No new framework |
| Auth and tenancy | `guardWorkspace()` in `src/server/guard.ts`: session, workspace membership, writer roles, same-origin check, Zod body, 64 KB body cap, DB rate limits | Every new route goes through it |
| Storage | `src/server/storage.ts`: local disk (`STORAGE_PATH`), random 32-hex names, served at `/m/<name>`, bytes sniffed and re-encoded | Background, renders and exports stored here. `MediaAsset` rows point at them |
| Media library | `MediaAsset` + `MediaFolder`, folders, tags, the "AI images" folder | Uploaded logos, products and references are `MediaAsset`s. Finished designs are saved into the library |
| Brand kit | `BrandProfile` (one per workspace, `data` JSON: name, voice, pillars, colours, fonts, imageStyle, logoNotes, facts, assumptions, hashtags; `approvedAt`). Edited in the AI studio, Brand tab | The Brand Context Builder reads it. **Missing: logo file, product photos, contact details, social handles** |
| Knowledge base | No separate module. `facts`, `ContentResearch` and `ContentPlan` hold business knowledge | Facts are the only claims the engine may print |
| LLM | `src/server/ai/client.ts`: Claude via `askJson()` (structured output, Zod re-check, picture input), budget check per call (`requireBudget`), usage and cost recorded per call (`AiUsage`). Haiku writes, Sonnet researches, Opus strategises | Creative Director, content, planning, vision QA and the edit interpreter all use `askJson` |
| Images | `src/server/ai/images.ts`: Gemini (`gemini-nano-banana-2.1`, Interactions API, reference images, 4:5 hard-coded, 1K/2K, cost recorded); MuAPI Flux Schnell (text only, 1024×1280, no references). `engineFor()` picks one | Wrapped behind a provider interface, not rewritten |
| Background jobs | `AiJob` table + Next `after()`: one running job per workspace (`activeKey` unique), heartbeat every 30 s, stale after 3 min, cancellable via the `step()` check. No Redis or BullMQ anywhere | The creative pipeline runs the same way (section 4.9) |
| Existing AI creation | Compose page chat (`create.ts creativeTurn`): Gemini draws the whole post *including text and logo*; Media page bulk creator (`bulk.ts`) | Kept as they are. After Phase 6 both get an "Open in Design studio" path |
| Tests | Vitest, `tests/*.test.ts`. DB tests run only against a local `*_test` MySQL; AI and Gemini replaced by a local stand-in HTTP server (`studio.test.ts`) | Same pattern for the engine. No Playwright installed |

### Known limits found
1. Gemini is asked to draw text and logos itself. That is why spelling, Devanagari and logos drift today.
2. Aspect ratio is fixed at 4:5 in `images.ts`.
3. MuAPI Flux cannot take a logo or product photo, so it can only make backgrounds.
4. The brand kit has no files: no logo, no product photos.
5. One brand per workspace. Agencies use one workspace per client.

### Proven during the audit: Devanagari rendering
sharp 0.35.5 already bundles libvips 8.18 with **Pango 1.58 + HarfBuzz 14 + fontconfig**. A test render of
Marathi and Hindi (`क्ष`, `ज्ञ`, `श्र`, `द्व`, `स्त्री`, reph in `आयुर्वेदिक`, nukta in `ख़ज़ाना`, mixed Latin) came out
correctly shaped using `sharp({ text: { fontfile } })`. So the typography engine needs **no new dependency**.
Satori is ruled out: it does not do complex-script shaping for Indic text.

---

## 2. Architecture

```
request ──► Creative Director ──► Brand Context ──► Content Engine ──(person approves text)──►
            Design Planner ──► Image Prompt Builder ──► Image Provider (background / scene only)
            ──► Composition Engine (sharp: layers, real logo, real product, exact text)
            ──► Quality Assurance ──(fix only the failed layer, max 2 rounds)──► Revision saved
            ──► Studio editor (layers + chat edits, undo/redo) ──► Export / Media library / Post
```

Rules that hold at every step:
- The raw prompt never goes to an image model. Only the Prompt Builder's output does, and it **never contains marketing text**: backgrounds are asked for with "no text, no letters, no logos".
- All text on the design is rendered by us from the approved content. So the words are right by construction; QA checks fit, overlap and contrast, not spelling-by-OCR.
- The logo and product photos are composited pixel-for-pixel: scaled proportionally, never redrawn, never sent to an image model as something to re-create.
- Every AI answer is checked against a Zod schema (`askJson` already does this).

### Code layout
Follows the repo's convention (`src/server/<area>`), not a new `modules/` root:

```
src/server/creative/
  README.md                 how the pipeline fits together, APIs
  schema.ts                 Zod: CreativeBrief, Content, DesignSpec, Layer types, EditOps, QA report
  formats.ts                canvas presets (px), safe areas
  director.ts               intent → CreativeBrief (+ clarifying question only if essential)
  brand-context.ts          BrandProfile + brand assets → compact context; facts allow-list
  content.ts                headline/subtitle/body/CTA/contact/hashtags in mr/hi/en/…
  planner.ts                brief + content + assets → DesignSpec (layout choice + AI tuning)
  layouts.ts                deterministic layout templates (hero-product, split, centered-text, …)
  prompt-builder.ts         DesignSpec → background prompt (no text, negative instructions)
  providers/
    types.ts                ImageProvider interface + capabilities
    gemini.ts               wraps existing Gemini call: refs, aspect ratios, sizes
    muapi.ts                wraps Flux: text-only backgrounds
    registry.ts             pick by capability (needs refs? → Gemini)
  render/
    typography.ts           Pango markup, fontfile per family, auto-fit (shrink to box), measure
    compose.ts              layer stack → PNG/JPEG via sharp; crop, radius, opacity, rotation, shadow
    fonts.ts                bundled font registry (Latin + Devanagari)
  qa/
    layout.ts               overflow, overlap, out-of-canvas, safe area, min sizes
    contrast.ts             WCAG contrast of each text box against the pixels under it
    brand.ts                logo present and unchanged (hash), product unchanged, colours used, contact matches brand
    vision.ts               Claude looks at the background: distortion, stray text, relevance
    run.ts                  runs checks, decides fix: re-layout / scrim / regenerate one asset
  editor/
    interpret.ts            chat instruction + spec → validated EditOps
    apply.ts                pure function: spec + ops → new spec
    revisions.ts            save, list, undo/redo pointer
  pipeline.ts               the job: stages, statuses, idempotency, cancellation
src/app/api/w/[wid]/creative/...   routes (section 6)
src/app/(studio)/design/...        Design studio pages
src/components/creative/...        studio UI
assets/fonts/                      bundled OFL fonts (decision 9.1)
```

---

## 3. Data model (one migration, additive only)

Fewer tables than the brief lists. Brief, content and spec are JSON documents that only make sense together, so they live on the revision. Nothing existing is altered except one optional column.

| Model | Fields (all with `workspaceId`, timestamps) | Why |
|---|---|---|
| `BrandAsset` | id, mediaId → MediaAsset, kind (`logo` `logo_light` `product` `reference`), name, notes, sortOrder | The brand kit's real files. Logo and products are picked from here automatically |
| `CreativeProject` | id, userId, title, format (`ig_portrait`…/`custom`), width, height, status, currentRevisionId, headRevisionId, coverMediaId, requestKey (unique per workspace, idempotency) | One design. List and history |
| `CreativeRevision` | id, projectId, parentId, number, source (`generate` `edit` `manual` `qa_fix`), instruction, brief JSON, content JSON, spec JSON, renderMediaId, qa JSON, createdById | Every version kept. Undo/redo moves `currentRevisionId` |
| `CreativeAsset` | id, projectId, mediaId, role (`background` `product` `logo` `reference_style` `reference_layout` `edit_source`), preserve (bool), provider, model, prompt, costUsd | What each layer image is, and how it may be used |
| `AiJob` (existing) | `kind = "creative"`, `activeKey = projectId` | Statuses and progress, reusing heartbeat and stale handling |
| `BrandProfile.data` (existing JSON) | add `contact { phone, email, website, address, whatsapp }`, `handles {…}`, `languages[]`, `fontsLatin`, `fontsDevanagari` | Never invented: only printed when set here |

Usage and cost keep going to `AiUsage` with `jobId`. Images stay on disk; the DB stores URL, size, dimensions, MIME and prompt.

---

## 4. The stages in detail

### 4.1 Creative Director (`director.ts`, Claude Haiku → Sonnet if the request is complex)
Input: request text, chosen format (or "let AI choose"), language, uploaded assets with the role the person gave each, brand context.
Output: `CreativeBrief` (Zod): projectType, category (promo, product ad, festival, educational, offer, restaurant, real estate, healthcare, service, event, awareness, motivational), objective, platform, format, language, audience, style (premium luxury, minimal, corporate, cinematic, photo-real, editorial, traditional Indian, festive, vibrant commercial, healthcare, food, infographic, product photo), backgroundNeeds, assetsToUse, mustSayExactly[], constraints, negatives, `question` (only when something essential is missing, e.g. "Which product?" when there are 6 and none was named).

### 4.2 Brand context (`brand-context.ts`)
Builds a compact, typed context from `BrandProfile` + `BrandAsset`: name, one-liner, colours (hex), fonts mapped to bundled families, voice, facts (the **only** claims allowed), contact (only if stored), logo asset(s) with luminance (to pick light/dark version), products with names. Workspace-scoped queries only.

### 4.3 Content engine (`content.ts`)
Writes headline, subtitle, body, benefits (from facts only), CTA, contact line, caption, hashtags, in the brief's language. Exact wording given by the person is kept verbatim. Length budgets per format (e.g. headline ≤ 8 words). **The person reviews and can edit content before rendering** ("Approve text" step); the approved content is stored separately from any image prompt.

### 4.4 Design planner (`planner.ts` + `layouts.ts`)
Deterministic templates do the geometry; the AI picks and tunes. Each template defines boxes in canvas-relative units with padding, safe area and alignment, e.g. `hero-product-bottom-text`, `split-left-text`, `centered-headline`, `product-on-podium`, `festive-frame`, `info-card-list`, `thumbnail-bold`. The AI chooses a template, colour roles (from brand colours), font pairing, emphasis, and the background brief (where the empty space must be so text stays readable). Output: `DesignSpec` with layers (background, image, product, logo, text, shape, icon, cta, decoration), each with x, y, w, h, rotation, opacity, visible, z, crop, align, colour, font, size, radius, shadow/outline/background. Validated, then clamped to the canvas.

### 4.5 Image prompt builder + providers
`ImageProvider { id; capabilities(): { references, edit, aspectRatios, sizes, textSafe }; generate(); edit?(); variations? }`. Gemini (primary: references, edits, aspect ratios) and MuAPI Flux (text-only backgrounds). Model names live in one config object per provider. The builder writes: subject, setting, lighting, lens/perspective, palette, where the empty space is, plus negatives ("no text, letters, numbers, logos, watermarks, packaging"). Reference images go in with their role: style or layout references only as "inspiration"; product photos are **not** sent when the product will be composited, so the model cannot re-create packaging.
**Verified in Phase 3 (8 Dec 2026):** Gemini supports 14 ratios, 1K ≈ 1376 px and 2K ≈ 2048–2752 px long side, edits keep composition; MuAPI Flux honours any 64-px size up to at least 1344 px. Still unverified: Gemini's maximum number of references (capped at 3).

### 4.6 Composition engine (`render/`)
sharp only. Each text layer is rendered with Pango markup and a bundled `fontfile`, wrapped to its box width, auto-shrunk until it fits the box height (min size floor; if still too long → QA failure, not clipping). Shapes and CTA pills are SVG. Product and logo are trimmed, scaled proportionally with `fit: inside`, never stretched; optional soft shadow. Output: PNG for the editor preview, JPEG/PNG export at the exact format size (and 2× for high-res where the background allows).
Background removal of product photos: only for already-transparent PNGs in v1. Removing backgrounds with an AI model would re-draw pixels, which breaks preservation; a real matting provider can be added later if you want it (needs a provider decision).

### 4.7 Quality assurance (`qa/`)
Deterministic first (cheap, exact): text fits its box, no text overlaps another text/logo/product box, everything inside canvas and safe area, contrast ≥ 4.5:1 (body) / 3:1 (large) measured against the actual pixels under each text box, logo and product pixel hashes unchanged, brand colours present, contact text equals the stored contact.
Then one vision call (Claude with the rendered picture and the background alone): distorted objects, stray text or fake logos in the background, relevance to the brief, overall balance. Returns pass / fail / unsure per check.
Fixes target the failed part only: overflow → shrink or reflow; contrast → add a scrim or switch text colour; overlap → nudge within the template; bad background → regenerate **only** the background (max 2 times, configurable). Anything still unsure is shown to the person as "needs review", never silently passed.

### 4.8 Conversational editor (`editor/`)
Claude gets the spec (layer ids, types, text, positions) and the instruction, and returns `EditOps` (Zod): `setText`, `setStyle`, `move`, `resize`, `setColor`, `setFont`, `toggle`, `reorder`, `replaceAsset { prompt }`, `regenerateBackground { change }`, `applyBrand`. `apply.ts` is a pure function; untouched layers stay byte-identical. Only `replaceAsset`/`regenerateBackground` call an image model. Each edit is a new revision; undo/redo moves the pointer.

### 4.9 Jobs
Same pattern as the AI studio: `AiJob` row with `kind: "creative"`, `activeKey = projectId` (one run per design, several designs at once), `after()` runs the pipeline, heartbeat, stale after 3 min, `step` shows "Analyzing → Planning → Generating assets → Composing → Validating". Idempotent by `requestKey`. Each completed stage is saved before the next starts, so a failure keeps finished work and "Retry" resumes from the failed stage. Redis/BullMQ is **not** added: there is no Redis in this deployment and the existing job pattern already gives status, cancellation and stale recovery. If volume grows, `pipeline.ts` is the only file to move onto a queue.

---

## 5. Design studio UI (`/design`)
Matches the existing app shell and tokens.
- **Left:** New design, My designs (history), Brand kit (logo, products, contact, fonts → links into the AI studio brand tab, which gains file uploads), Templates, Media library.
- **Create:** request box, format picker (Instagram 4:5, 1:1, Story 9:16, Facebook, LinkedIn, YouTube thumbnail, custom px), language (Marathi, Hindi, English, …), uploads with a role per file (keep as is / product / logo / style inspiration / layout reference), number of variations (1–4).
- **Approve text:** generated content, editable, then "Design it".
- **Editor:** central canvas (HTML layers using the same bundled fonts for live dragging; the server render is the source of truth for export and QA), layers panel (show/hide, lock, order), properties (text, font, size, colour, align, position, size, opacity, radius), brand colour swatches, zoom, undo/redo, QA panel with issues and one-click fixes, assistant chat ("make the logo smaller", "background more premium").
- **Variations:** same approved content and brand, different layouts/backgrounds, side by side; pick one to edit.
- **Finish:** export PNG/JPEG at exact size, save to media library, "Use in post" (opens the composer with the image and caption).

## 6. API
All under `/api/w/[wid]/creative`, all through `guardWorkspace`:
`POST /projects` (start: request, format, language, assets, variations, requestKey) · `GET /projects`, `GET /projects/:id` · `POST /projects/:id/content` (approve/edit text) · `POST /projects/:id/render` · `POST /projects/:id/edit` (chat) · `PATCH /projects/:id/spec` (manual layer edits) · `POST /projects/:id/undo` `/redo` · `GET /projects/:id/revisions` · `POST /projects/:id/export` · `GET /jobs/:id` · `GET/POST/DELETE /brand-assets`.

## 7. Security and cost
Keys stay server-side (already so). Uploads keep the existing sniff/re-encode/size limits. Every query is filtered by `workspaceId`; a tenancy test covers every route (like `studio-tenancy.test.ts`). Rate limits per route; each image and LLM call goes through `requireBudget` and `AiUsage`, so the monthly AI budget and the AI meter already cover the engine. A per-user daily generation cap is added. Prompts and usage are logged without keys or tokens.

## 8. Phases

| Phase | Delivers | Proven by |
|---|---|---|
| 1 ✅ | This audit and plan; Devanagari render test | Done |
| 2 ✅ | `schema.ts`, `formats.ts`, `brand-context.ts`, `director.ts`, `content.ts`, `planner.ts`, `layouts.ts`, `color.ts`; `BrandAsset`, `CreativeProject`, `CreativeRevision`, `CreativeAsset`; migration `20261208000000_creative_engine` | `tests/creative-engine.test.ts` (18 tests). Brand-context tenancy against MySQL moves to Phase 8 with the routes |
| 3 ✅ | `providers/` (types, config, gemini, muapi, registry), `prompt-builder.ts`, `background.ts`; Gemini call shared with the compose page; capabilities verified with `scripts/creative-probe.mjs` | `tests/creative-providers.test.ts` (10 tests) + live test run once (1080×1920 story background, clean) |
| 4 ✅ | `render/` (fonts, typography, effects, vector, place, compose, assets); 9 OFL font families in `assets/fonts` (7.3 MB) | `tests/creative-render.test.ts` (16 tests). Pixel-exact golden images were replaced by measurable checks (fit, shaping, exact pixels of products, sizes), because font rasterising differs between Windows and Linux; four sample designs inspected by eye |
| 5 ✅ | `qa/` (types, layout, contrast, brand, vision, fixes, run) | `tests/creative-qa.test.ts` (14 tests, real renders); QA also run on the Phase 4 samples over real Gemini backgrounds: dark designs passed first time, a light design over a dark photo had two low-contrast lines found and fixed |
| 6 | `/design` studio: create, approve text, editor, layers, variations, export, brand kit uploads | Manual pass in the browser on every format |
| 7 | Chat editing, revisions, undo/redo | "Edit only the headline", "change background only" keep other layers identical |
| 8 | Hardening: tenancy tests for all routes, quotas, cost reports, docs, load of 4 variations | Full test run, typecheck, lint |

Each phase ends with `npm run typecheck`, `npm run lint`, `npm test`, a browser check where there is UI, and an update to `src/server/creative/README.md`.

Rough size: phases 2–5 are the engine (largest risk, no UI); phase 6 is the biggest single piece of UI in the app so far.

## 9. Decisions (taken 8 Dec 2026)

| # | Decision |
|---|---|
| 1 | Fonts: download the OFL Google fonts listed below into `assets/fonts/` |
| 2 | One brand per workspace |
| 3 | Vitest unit/integration tests + manual browser checks; no Playwright |
| 4 | No background removal in v1; non-transparent product photos go in a frame/card |

The questions as asked:


1. **Fonts.** The server needs font files it can rely on (the Windows font used in the test is not on a Linux VPS). Proposal: bundle open-licence (OFL) Google fonts in `assets/fonts/`: Noto Sans Devanagari, Mukta, Hind, Tiro Devanagari Marathi/Hindi (Devanagari); Poppins, Inter, Playfair Display, Montserrat (Latin). ~6–8 MB. This means downloading them from Google Fonts' GitHub.
2. **Brands.** Keep **one brand per workspace** (agencies already use a workspace per client) or add several brands inside one workspace (a `Brand` table and a brand picker everywhere).
3. **End-to-end tests.** The repo has no browser test runner. Add Playwright as a dev dependency for the studio's E2E tests, or keep to Vitest unit/integration tests plus manual browser checks.
4. **Background removal** for product photos that are not already transparent: leave out of v1 (recommended), or pick a matting provider to research.
