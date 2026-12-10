# AI image generation audit

Date: 8 Dec 2026. Evidence: the images stored by this app today, MuAPI's own OpenAPI spec
(`https://api.muapi.ai/openapi.json`), its free `estimate-cost` endpoint, and real calls.

## 1. The question

`/compose` makes professional pictures. `/design` does not. Why?

## 2. Root causes (found in the stored output, then confirmed in code)

| # | Cause | Where | Effect seen |
|---|---|---|---|
| 1 | The image model is asked for an **empty background**: "no products", "no people unless the scene asks", "keep the centre calm". The art director is told to "describe ONLY the background" | `creative/prompt-builder.ts`, `creative/planner.ts` | Designs of an empty office or a few leaves. No hero subject |
| 2 | Words are pasted on afterwards in fixed templates, usually a translucent panel over the middle | `creative/layouts.ts` | Looks like a presentation slide, not an advertisement |
| 3 | The logo is placed at a fixed small size without checking what is behind it | `creative/layouts.ts` | A dark-blue logo on a dark background, unreadable |
| 4 | MuAPI is only used through **Flux Schnell**, the fast draft model, with no reference pictures | `muapi.ts`, `creative/providers/muapi.ts` | Generic stock-like pictures that ignore the brief; no logo or product possible |
| 5 | MuAPI image cost is recorded as **$0** ("covered by subscription"). The account is pay-per-use | `ai/images.ts`, `creative/providers/config.ts` | Usage meter and budget are wrong |
| 6 | Changes to a picture re-plan and re-roll it instead of editing it | `/compose` chat | "Make it warmer" can change everything |

`/compose` works because one capable model (Nano Banana 2.1) is given a designer's description of the
**whole** composition, including the words in quotes and the logo as a reference.

Not causes: prompt truncation (4,000 characters, never reached), URL fetching and storage (files are
decoded, re-encoded and stored correctly), authentication.

## 3. MuAPI, verified

- Auth: `x-api-key` header (spec also allows `Authorization: Bearer`).
- Submit `POST /api/v1/<model>` → `{ request_id, status, cost: { amount_usd } }`.
- Poll `GET /api/v1/predictions/{id}/result` → `{ status, outputs: [url] }`. A `webhook_url` is also accepted;
  polling is used because local servers cannot receive webhooks.
- Reference pictures must be URLs. `POST /api/v1/upload_file` (multipart `file`) returns a
  `cdn.muapi.ai` URL; this is needed because local `/m/` links are not reachable from outside.
- `GET /api/v1/models/{name}/estimate-cost` and `GET /api/v1/account/balance` are free.

| Model | Use | References | Aspect ratios | Sizes | Price (verified) |
|---|---|---|---|---|---|
| `nano-banana-2-1` | text to image | – | 14, incl. 4:5 | 1k, 2k, 4k | $0.04 (1k), $0.06 (2k) |
| `nano-banana-2-1-edit` | edit, compose with references | up to 14 | same + Auto | 1k, 2k, 4k | $0.04 (1k) |
| `nano-banana-pro` / `-edit` | highest quality | list | 10, incl. 4:5 | 1k, 2k, 4k | $0.12 |
| `bytedance-seedream-5.0-pro` | photography | edit variant | 7, **no 4:5** | 1K, 2K | $0.045 |
| `gpt-image-2-text-to-image` | layout-aware design | edit variant | 5, **no 4:5** | 1K, 2K, 4K | $0.03 (medium) |
| `ideogram-v4` | typography posters | – | 5, **no 4:5** | 1K, 2K | $0.06 |
| `flux-schnell` | fast drafts | – | width × height | 64 px steps | – |
| `ai-background-remover` | cut-outs | one image | – | – | $0.01 |

No MuAPI image model in this list documents a negative-prompt, seed or reference-strength parameter, so
the app must not offer those controls.

Real call, `nano-banana-2-1-edit`, 4:5, with the गौरव logo as reference: 45 s, $0.04, 928×1152. The scene
and the Marathi headline and button were exact. **The logo was redrawn and its small tagline came out
wrong** (मात्विक for सात्विक). Gemini direct is the same model family at $0.0336.

## 4. Decisions

1. **`/design` works like `/compose`**: a conversation with a designer; the model paints the whole design.
2. **MuAPI `nano-banana-2-1` is the primary model** (`-edit` when there are references or a change).
   Gemini direct is the fallback. `/compose` itself is left as it is, because it works.
3. **Logos are never drawn by the model.** It is told to keep a calm corner, and the app pastes the real
   logo file there, with a soft backing only when the logo would not be visible.
4. **Product photos** are given to the model as a reference by default; with "keep my product exactly" the
   model leaves room and the app pastes the original pixels.
5. **Changes edit the current picture** (`-edit` with it as source) instead of starting again.
6. **The finished picture is looked at** by Claude: wrong or missing words, subject, composition, faults.
   One targeted fix is made, and the better of the two is kept. Older versions are never overwritten.
7. Exact-text, layer-editable designs (the existing renderer) stay available as a second mode, for people
   who need every character guaranteed.

Trade-off to know: in the default mode the words are painted by the model. It was exact in the test, and
the check reads them back, but only the layer mode can guarantee them.

## 5. Database

No new tables. A chat design is a `CreativeProject` (`inputs.mode = "chat"`), each picture a
`CreativeRevision` (prompt, model, provider request id, cost and check report in its JSON), each uploaded
or generated file a `CreativeAsset`. Jobs use `AiJob`, usage `AiUsage`. Redis and BullMQ are not in this
deployment.

## 6. Testing

Stand-in provider tests for payloads, polling, errors, fallback and costs; compositor tests for exact logo
and product pixels; a live script for real generation and the benchmark set in `scripts/benchmark/`.
Database tests need a local MySQL login Prisma can use (the current test account uses `sha256_password`).

## 7. Results after the change (real runs, 8 Dec 2026, total $0.42)

| Run | Model | Cost | Time | Outcome |
|---|---|---|---|---|
| Acceptance example, turn 1 (hair oil, bottle kept, logo) | nano-banana-2-1 + background remover | – | – | Professional beauty scene; bottle and logo pasted from the original files; space left for text |
| Acceptance example, turn 2 ("add the Marathi headline and button") | nano-banana-2-1-edit | – | – | Exact Marathi; woman and scene unchanged |
| health-2 (dental camp) | create + one fix | $0.083 | 108 s | Check found the child missing; fixed |
| fest-1 (Ganesh, Marathi headline) | create + one fix | $0.082 | 136 s | Check found the idol missing; fixed |
| beauty-2 (serum splash) | create | $0.042 | 48 s | Passed |
| corp-1 (booking software) | create | $0.041 | 68 s | Headline exact; layout placed differently from the benchmark's wish |

Found by the real runs and fixed: a JPG product photo crashed the transparency check; the logo
backing check failed on a double resize; Devanagari hashtags lost their vowel signs; people did not
look local (the business region is now given to the art director); a dropped Claude reply is retried once.

Not done: only 4 of the 30 benchmark cases have been run, with no cross-model comparison (about
$1.50 for all 30 on one model). The bottle in the acceptance run was a made-up graphic, not a photograph.
Inpainting masks and outpainting are not offered: none of the verified models documents a mask input.

