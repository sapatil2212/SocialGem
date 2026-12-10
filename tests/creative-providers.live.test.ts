import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

// One real, paid call through the creative engine's Gemini adapter (about $0.05).
// Off by default. Run: LIVE_PROVIDERS=1 npx vitest run tests/creative-providers.live.test.ts
// Set LIVE_OUT to a file path to keep the picture.

vi.mock("@/server/ai/client", () => ({ recordUse: vi.fn(async () => ({})), requireBudget: vi.fn(async () => {}), askJson: vi.fn(), claudeReady: () => true }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
if (process.env.LIVE_PROVIDERS) process.loadEnvFile(".env");

describe.skipIf(!process.env.LIVE_PROVIDERS)("live Gemini background", () => {
  it("makes a story background at the exact canvas size from a planned design", async () => {
    const { produceImage } = await import("../src/server/creative/providers/registry");
    const { backgroundPrompt } = await import("../src/server/creative/prompt-builder");
    const { specFrom } = await import("../src/server/creative/planner");
    const { contextFrom } = await import("../src/server/creative/brand-context");
    const ctx = contextFrom("Vanaushadhi", { data: { name: "Vanaushadhi", colors: [{ name: "Leaf", hex: "#2f6b3a", use: "" }] }, approvedAt: null }, []);
    const brief = { title: "Oil", category: "product_ad", objective: "sales", platform: "instagram", language: "mr", audience: "", style: "premium_luxury", mood: "calm", subject: "Herbal oil", backgroundNeeds: "", useProduct: true, useLogo: false, showContact: false, mustSayExactly: [], keyPoints: [], constraints: [], avoid: [], question: "" } as const;
    const content = { language: "mr" as const, headline: "निसर्गाची काळजी", subtitle: "शुद्ध आयुर्वेदिक तेल", body: "", benefits: [], cta: "आजच ऑर्डर करा", contact: [], caption: "", hashtags: [], approved: true };
    const spec = specFrom(
      { template: "hero_product", textSide: "left", align: "left", headingFont: "Mukta", bodyFont: "Hind", palette: { background: "#0f1f14", surface: "#1c3324", text: "#f5efe0", muted: "#d8cfb8", accent: "#c9a24a", onAccent: "#14110d" }, decoration: "none", logoCorner: "top_left", scene: "Dark slate surface with fresh tulsi and neem leaves around the edges", lighting: "soft window light from the left", camera: "50mm, slightly above", colourMood: "deep greens and warm gold", emptySpace: "bottom" },
      { width: 1080, height: 1920, format: "ig_story" }, { ...brief, mustSayExactly: [], keyPoints: [], constraints: [], avoid: [] }, content,
      { product: { id: "p", role: "product", url: "", width: 600, height: 900, transparent: true, name: "Oil" } }
    );
    const prompt = backgroundPrompt({ spec, brief: { ...brief, mustSayExactly: [], keyPoints: [], constraints: [], avoid: [] }, content, ctx });
    const made = await produceImage({ workspaceId: "live", userId: "live" }, { prompt, width: spec.width, height: spec.height }, { engine: "gemini" });
    const meta = await sharp(made.jpeg).metadata();
    expect([meta.width, meta.height]).toEqual([1080, 1920]);
    expect(made.result).toMatchObject({ provider: "gemini", aspectRatio: "9:16" });
    if (process.env.LIVE_OUT) writeFileSync(process.env.LIVE_OUT, made.jpeg);
  }, 200_000);
});
