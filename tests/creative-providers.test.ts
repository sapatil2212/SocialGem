import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Phase 3 of the creative engine: image providers, retries, costs and the background prompt.
// Gemini is replaced by a local stand-in server; MuAPI's call is replaced in code.

const recordUse = vi.fn(async () => ({}));
const requireBudget = vi.fn(async () => {});
vi.mock("@/server/ai/client", () => ({ recordUse, requireBudget, askJson: vi.fn(), claudeReady: () => true }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const muapiImage = vi.fn();
vi.mock("@/server/muapi", async (original) => ({ ...(await original<typeof import("../src/server/muapi")>()), generateImage: (...a: unknown[]) => muapiImage(...a) }));

type Seen = { body: { model: string; input: unknown; response_format: { aspect_ratio: string; image_size: string } } };
const seen: Seen[] = [];
const replies: Array<{ status: number; body: unknown }> = [];
const read = async (q: IncomingMessage) => {
  let s = "";
  for await (const c of q) s += c;
  return s;
};
const server = createServer(async (q, r) => {
  seen.push({ body: JSON.parse(await read(q)) });
  const next = replies.shift() ?? { status: 500, body: {} };
  r.statusCode = next.status;
  r.setHeader("content-type", "application/json");
  r.end(JSON.stringify(next.body));
});
const jpeg = await sharp({ create: { width: 64, height: 96, channels: 3, background: "#2f6b3a" } }).jpeg().toBuffer();
const picture = { outputs: [{ type: "image", mime_type: "image/jpeg", data: jpeg.toString("base64") }] };

let reg: typeof import("../src/server/creative/providers/registry");
let config: typeof import("../src/server/creative/providers/config");
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  process.env.GEMINI_BASE_URL_TEST = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  // No test may reach the real MuAPI.
  process.env.MUAPI_BASE_URL = "http://127.0.0.1:9";
  delete process.env.MUAPI_API_KEY;
  delete process.env.MUAPIAPP_API_KEY;
  reg = await import("../src/server/creative/providers/registry");
  config = await import("../src/server/creative/providers/config");
  config.RETRY.delaysMs = [5, 5];
});
afterAll(() => server.close());
beforeEach(() => {
  seen.length = 0;
  replies.length = 0;
  recordUse.mockClear();
  requireBudget.mockClear();
  muapiImage.mockReset();
});
const actor = { workspaceId: "w1", userId: "u1" };

describe("Gemini provider", () => {
  it("asks for the nearest supported shape and a size big enough for the canvas", async () => {
    replies.push({ status: 200, body: picture }, { status: 200, body: picture }, { status: 200, body: picture });
    const story = await reg.produceImage(actor, { prompt: "slate and leaves", width: 1080, height: 1920 });
    await reg.produceImage(actor, { prompt: "x", width: 1080, height: 1350 });
    await reg.produceImage(actor, { prompt: "x", width: 1200, height: 627 });
    expect(seen.map((s) => [s.body.response_format.aspect_ratio, s.body.response_format.image_size])).toEqual([["9:16", "2K"], ["4:5", "1K"], ["16:9", "1K"]]);
    expect(seen[0].body.model).toBe("gemini-nano-banana-2.1");
    const meta = await sharp(story.jpeg).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1080, 1920, "jpeg"]);
    expect(requireBudget).toHaveBeenCalledWith("w1", 0.0504);
    expect(recordUse).toHaveBeenCalledWith(actor, expect.objectContaining({ provider: "gemini", task: "image", images: 1, costUsd: 0.0504 }));
  });

  it("tries again after a busy or failing service, but not after a refused request", async () => {
    replies.push({ status: 503, body: {} }, { status: 429, body: {} }, { status: 200, body: picture });
    await reg.produceImage(actor, { prompt: "x", width: 1080, height: 1080 });
    expect(seen).toHaveLength(3);
    expect(recordUse).toHaveBeenCalledTimes(1);
    recordUse.mockClear();

    seen.length = 0;
    replies.push({ status: 400, body: { error: "bad" } });
    await expect(reg.produceImage(actor, { prompt: "x", width: 1080, height: 1080 })).rejects.toMatchObject({ code: "IMAGE_PROVIDER", transient: false });
    expect(seen).toHaveLength(1);

    seen.length = 0;
    replies.push({ status: 429, body: {} }, { status: 429, body: {} }, { status: 429, body: {} }, { status: 200, body: picture });
    await expect(reg.produceImage(actor, { prompt: "x", width: 1080, height: 1080 })).rejects.toMatchObject({ code: "AI_BUSY" });
    expect(seen).toHaveLength(3);
    expect(recordUse).not.toHaveBeenCalled();
  });

  it("records the cost of an answer with no picture, and does not retry it", async () => {
    replies.push({ status: 200, body: { outputs: [{ type: "text", text: "I can't make that" }] } });
    await expect(reg.produceImage(actor, { prompt: "x", width: 1080, height: 1080 })).rejects.toMatchObject({ code: "IMAGE_REFUSED" });
    expect(seen).toHaveLength(1);
    expect(recordUse).toHaveBeenCalledWith(actor, expect.objectContaining({ provider: "gemini", costUsd: 0.0336 }));
  });

  it("sends inspiration pictures with a do-not-copy note, and edits with the source attached", async () => {
    replies.push({ status: 200, body: picture }, { status: 200, body: picture });
    const ref = { mimeType: "image/jpeg" as const, data: jpeg.toString("base64"), purpose: "style" as const };
    await reg.produceImage(actor, { prompt: "slate", width: 1080, height: 1080, references: [ref] });
    const input = seen[0].body.input as Array<{ type: string; text?: string }>;
    expect(input[0].text).toContain("inspiration only");
    expect(input[0].text).toContain("Do not copy any text, logo, product");
    expect(input.filter((p) => p.type === "image")).toHaveLength(1);

    await reg.produceImage(actor, { prompt: "slate", width: 1080, height: 1080 }, { engine: "muapi", edit: { source: { ...ref, purpose: "edit_source" }, instruction: "warmer light" } });
    const edit = seen[1].body.input as Array<{ type: string; text?: string }>;
    expect(edit[0].text).toMatch(/^Edit the first attached picture: warmer light/);
    expect(edit[0].text).toContain("Keep everything else exactly as it is");
    expect(muapiImage).not.toHaveBeenCalled();
  });
});

describe("choosing a provider", () => {
  const withMuapi = <T,>(fn: () => T) => {
    process.env.MUAPI_API_KEY = "test-muapi-key";
    try {
      return fn();
    } finally {
      delete process.env.MUAPI_API_KEY;
    }
  };
  it("prefers MuAPI, falls back to Gemini, and uses Flux only when asked", () =>
    withMuapi(() => {
      expect(reg.candidates().map((p) => p.id)).toEqual(["muapi", "gemini"]);
      expect(reg.pickProvider({ engine: "flux" }).id).toBe("flux");
      expect(reg.pickProvider({ engine: "gemini" }).id).toBe("gemini");
      expect(reg.pickProvider({ engine: "flux", references: 1 }).id).toBe("muapi");
      expect(reg.candidates({ edit: true, references: 4 }).map((p) => p.id)).toEqual(["muapi"]);
    }));
  it("says what is missing when no provider can", () => {
    const key = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      withMuapi(() => expect(reg.pickProvider().id).toBe("muapi"));
      expect(() => reg.pickProvider()).toThrow(/No image provider/);
    } finally {
      process.env.GEMINI_API_KEY = key;
    }
  });
});

describe("MuAPI Flux provider", () => {
  beforeEach(() => void (process.env.MUAPI_API_KEY = "test-muapi-key"));
  afterEach(() => void delete process.env.MUAPI_API_KEY);
  it("asks for the canvas shape in 64-pixel steps within the verified maximum", async () => {
    const { fluxSize } = await import("../src/server/creative/providers/muapi");
    expect(fluxSize(1080, 1920)).toEqual({ width: 768, height: 1344 });
    expect(fluxSize(1280, 720)).toEqual({ width: 1344, height: 768 });
    expect(fluxSize(1080, 1350)).toEqual({ width: 1088, height: 1344 });
    const png = await sharp({ create: { width: 768, height: 1344, channels: 3, background: "#123456" } }).png().toBuffer();
    muapiImage.mockResolvedValueOnce(png.toString("base64"));
    const made = await reg.produceImage(actor, { prompt: "x", width: 1080, height: 1920 }, { engine: "flux" });
    expect(muapiImage).toHaveBeenCalledWith("x", { width: 768, height: 1344 });
    expect((await sharp(made.jpeg).metadata()).width).toBe(1080);
    expect(recordUse).toHaveBeenCalledWith(actor, expect.objectContaining({ provider: "flux", model: "flux-schnell", costUsd: 0.003 }));
  });
  it("retries a service failure but not a refusal", async () => {
    const { HttpError } = await import("../src/server/errors");
    muapiImage.mockRejectedValueOnce(new HttpError(502, "PROVIDER", "down")).mockResolvedValueOnce(jpeg.toString("base64"));
    await reg.produceImage(actor, { prompt: "x", width: 1080, height: 1080 }, { engine: "flux" });
    expect(muapiImage).toHaveBeenCalledTimes(2);
    muapiImage.mockReset().mockRejectedValue(new HttpError(422, "IMAGE_REFUSED", "no"));
    await expect(reg.produceImage(actor, { prompt: "x", width: 1080, height: 1080 }, { engine: "flux" })).rejects.toMatchObject({ code: "IMAGE_REFUSED" });
    expect(muapiImage).toHaveBeenCalledTimes(1);
  });
});

describe("background prompt", async () => {
  const { backgroundPrompt, scrubText, regionOf } = await import("../src/server/creative/prompt-builder");
  const { specFrom } = await import("../src/server/creative/planner");
  const { contextFrom } = await import("../src/server/creative/brand-context");
  const ctx = contextFrom("Vanaushadhi", { data: { name: "Vanaushadhi", colors: [{ name: "Leaf", hex: "#2f6b3a", use: "" }], imageStyle: "natural light" }, approvedAt: new Date() }, []);
  const brief = {
    title: "Oil", category: "product_ad", objective: "sales", platform: "instagram", language: "mr", audience: "", style: "premium_luxury", mood: "", subject: "Herbal oil",
    backgroundNeeds: "", useProduct: true, useLogo: false, showContact: false, mustSayExactly: ["शुद्धतेची खात्री"], keyPoints: [], constraints: [], avoid: ["plastic look", 'a sign that says "SALE"'], question: "",
  } as const;
  const content = { language: "mr", headline: "निसर्गाची काळजी", subtitle: "शुद्ध आयुर्वेदिक तेल", body: "", benefits: [], cta: "आजच ऑर्डर करा", contact: ["+91 98220 00000"], caption: "", hashtags: [], approved: true } as const;
  const product = { id: "p1", role: "product" as const, url: "", width: 600, height: 900, transparent: true, name: "Oil" };
  const choice = {
    template: "hero_product", textSide: "left" as const, align: "left" as const, headingFont: "Mukta" as const, bodyFont: "Hind" as const,
    palette: { background: "#0f1f14", surface: "#1c3324", text: "#f5efe0", muted: "#d8cfb8", accent: "#c9a24a", onAccent: "#14110d" }, decoration: "none" as const, logoCorner: "top_left" as const,
    scene: `Dark slate with tulsi leaves and a banner reading "निसर्गाची काळजी" for Vanaushadhi`, lighting: "soft window light", camera: "50mm", colourMood: "deep green", emptySpace: "bottom" as const,
  };
  const spec = specFrom(choice, { width: 1080, height: 1350, format: "ig_portrait" }, { ...brief, mustSayExactly: [...brief.mustSayExactly], avoid: [...brief.avoid], keyPoints: [], constraints: [] }, { ...content, benefits: [], contact: [...content.contact], hashtags: [] }, { product });

  it("never carries the words of the design, quoted text or the brand name", () => {
    const prompt = backgroundPrompt({ spec, brief: { ...brief, mustSayExactly: [...brief.mustSayExactly], avoid: [...brief.avoid], keyPoints: [], constraints: [] }, content: { ...content, benefits: [], contact: [...content.contact], hashtags: [] }, ctx });
    for (const words of ["निसर्गाची काळजी", "शुद्ध आयुर्वेदिक तेल", "आजच ऑर्डर करा", "शुद्धतेची खात्री", "+91 98220 00000", "Vanaushadhi", "SALE", "reading"]) expect(prompt).not.toContain(words);
    expect(prompt).toContain("Dark slate with tulsi leaves");
    expect(prompt).toContain("keep the bottom third calm");
    expect(prompt).toContain("Leave the upper centre area free for a product");
    expect(prompt).toContain("Absolutely no text, letters, numbers");
    expect(prompt).toContain("no products, bottles, jars, boxes or packaging");
    expect(prompt).toContain("Also avoid: plastic look");
    expect(prompt).toContain("#2f6b3a");
  });
  it("scrubs text requests in any form", () => {
    expect(scrubText(`a wall with text that says Welcome home, warm light`, [])).toBe("a wall, warm light");
    expect(scrubText(`a shop front with a signboard reading "Sharma Sweets", marigolds`, [])).toBe("a shop front, marigolds");
    expect(scrubText("Grand Opening celebration lights", ["grand opening"])).toBe("celebration lights");
    expect(regionOf({ x: 0, y: 0, w: 100, h: 100 }, 1000, 1000)).toBe("upper left");
    expect(regionOf({ x: 450, y: 450, w: 100, h: 100 }, 1000, 1000)).toBe("centre");
  });
});
