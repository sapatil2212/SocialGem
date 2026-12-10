import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

// Phase 4 of the creative engine: fonts, typography and the layer compositor.
// Set RENDER_OUT to a folder to keep the sample designs; RENDER_BACKGROUNDS to a folder holding
// gemini-9x16-1K.jpg, gemini-16x9-1K.jpg and gemini-1x1-2K.jpg (from scripts/creative-probe.mjs)
// to render them on real backgrounds instead of plain colours.

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
const { ensureFonts, fontDescription, nearestWeight, allFontFiles } = await import("../src/server/creative/render/fonts");
const { renderText, markupFor } = await import("../src/server/creative/render/typography");
const { renderDesign } = await import("../src/server/creative/render/compose");
const { specFrom } = await import("../src/server/creative/planner");
const { FONT_FAMILIES } = await import("../src/server/creative/schema");
type Spec = import("../src/server/creative/schema").DesignSpec;
type TextLayer = import("../src/server/creative/schema").TextLayer;
type Brief = import("../src/server/creative/schema").CreativeBrief;
type Content = import("../src/server/creative/schema").Content;

const out = process.env.RENDER_OUT;
if (out) mkdirSync(out, { recursive: true });
const keep = (name: string, buf: Buffer) => out && writeFileSync(join(out, name), buf);
const real = (name: string) => {
  const dir = process.env.RENDER_BACKGROUNDS;
  return dir && existsSync(join(dir, name)) ? readFileSync(join(dir, name)) : null;
};

const text = (over: Partial<TextLayer>): TextLayer => ({
  id: "t", name: "", type: "text", role: "headline", text: "Hello", font: "Mukta", weight: 700, size: 60, minSize: 30, lineHeight: 1.3, letterSpacing: 0, align: "left", vAlign: "top",
  color: "#111111", shadow: null, outline: null, background: null, x: 0, y: 0, w: 600, h: 200, rotation: 0, opacity: 1, visible: true, locked: false, z: 1, ...over,
});
const widthOf = async (markup: string) => (await sharp({ text: { text: markup, dpi: 72, rgba: true } }).png().toBuffer({ resolveWithObject: true })).info.width;

// A synthetic product (opaque, patterned so any change shows) and a transparent logo.
const productPng = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#f4efe2"/><rect x="60" y="20" width="80" height="40" fill="#3b2a1a"/><rect x="30" y="60" width="140" height="220" rx="24" fill="#2f6b3a"/><rect x="45" y="130" width="110" height="80" fill="#f4efe2"/><circle cx="100" cy="170" r="22" fill="#c9a24a"/></svg>`)).png().toBuffer();
const cutout = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect x="140" y="30" width="120" height="70" rx="10" fill="#3b2a1a"/><rect x="80" y="100" width="240" height="470" rx="50" fill="#2f6b3a"/><rect x="110" y="250" width="180" height="140" rx="8" fill="#f4efe2"/><circle cx="200" cy="320" r="40" fill="#c9a24a"/></svg>`)).png().toBuffer();
const logoPng = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="140"><circle cx="70" cy="70" r="56" fill="#c9a24a"/><path d="M70 30 C95 55 95 90 70 110 C45 90 45 55 70 30Z" fill="#14110d"/><rect x="150" y="45" width="220" height="18" rx="9" fill="#f5efe0"/><rect x="150" y="80" width="150" height="14" rx="7" fill="#c9a24a"/></svg>`)).png().toBuffer();

describe("fonts", () => {
  it("has every bundled font file and registers them", async () => {
    expect(allFontFiles().every((f) => existsSync(f))).toBe(true);
    await ensureFonts();
  });
  it("uses real weights, never a faked bold", async () => {
    expect(nearestWeight("Hind", 800)).toBe(700);
    expect(nearestWeight("Tiro Devanagari Marathi", 700)).toBe(400);
    expect(fontDescription("Mukta", 600, 48)).toBe("Mukta Semi-Bold 48");
    for (const family of ["Poppins", "Inter", "Montserrat", "Mukta", "Noto Sans Devanagari"] as const) {
      const regular = await widthOf(markupFor({ text: "Herbal care आयुर्वेद", font: family, weight: 400, color: "#000000", lineHeight: 1.2, letterSpacing: 0 }, 60));
      const bold = await widthOf(markupFor({ text: "Herbal care आयुर्वेद", font: family, weight: 800, color: "#000000", lineHeight: 1.2, letterSpacing: 0 }, 60));
      expect(bold, family).toBeGreaterThan(regular);
    }
  });
  it("shapes Devanagari: conjuncts join, not drawn as separate letters", async () => {
    for (const family of FONT_FAMILIES.filter((f) => f !== "Inter" && f !== "Montserrat" && f !== "Playfair Display")) {
      const style = { font: family, weight: 400, color: "#000000", lineHeight: 1.2, letterSpacing: 0 };
      const joined = await widthOf(markupFor({ ...style, text: "क्ष" }, 100));
      const parts = (await widthOf(markupFor({ ...style, text: "क्" }, 100))) + (await widthOf(markupFor({ ...style, text: "ष" }, 100)));
      expect(joined, family).toBeLessThan(parts * 0.8);
    }
  });
});

describe("typography", () => {
  it("fits text inside its box at full size when there is room", async () => {
    const r = (await renderText(text({ text: "निसर्गाची काळजी, आता बाटलीत", w: 900, h: 220 })))!;
    expect(r.report).toMatchObject({ fits: true, size: 60 });
    expect(r.report.textWidth).toBeLessThanOrEqual(900);
    expect((await sharp(r.png).metadata()).width).toBe(900);
  });
  it("shrinks long text, and reports it when even the smallest size does not fit", async () => {
    const shrunk = (await renderText(text({ text: "आयुर्वेदिक तेल संपूर्ण कुटुंबासाठी", w: 500, h: 180, size: 80, minSize: 30 })))!;
    expect(shrunk.report.fits).toBe(true);
    expect(shrunk.report.size).toBeLessThan(80);
    const stuck = (await renderText(text({ text: "This sentence is far too long for such a small box at any size we allow", w: 200, h: 40, size: 40, minSize: 30 })))!;
    expect(stuck.report).toMatchObject({ fits: false, size: 30 });
    expect(await sharp(stuck.png).metadata()).toMatchObject({ width: 200, height: 40 });
  });
  it("draws a button background, outline and shadow inside the box", async () => {
    const r = (await renderText(text({ role: "cta", text: "आजच ऑर्डर करा", align: "center", vAlign: "middle", w: 420, h: 100, size: 36, minSize: 28, color: "#14110d", background: { color: "#c9a24a", opacity: 1, radius: 30, paddingX: 40, paddingY: 18 }, shadow: { color: "#000000", opacity: 0.4, blur: 6, x: 0, y: 3 }, outline: { color: "#ffffff", width: 2 } })))!;
    expect(r.report.fits).toBe(true);
    const corner = await sharp(r.png).extract({ left: 210, top: 2, width: 1, height: 1 }).raw().toBuffer();
    expect([...corner]).toEqual([0xc9, 0xa2, 0x4a, 255]);
  });
});

describe("text effects", () => {
  it("outlines and shadows only around the glyphs, leaving empty space clear", async () => {
    const r = (await renderText(text({ text: "grandma swore by", font: "Montserrat", weight: 800, size: 80, w: 700, h: 300, color: "#ffffff", outline: { color: "#ff0000", width: 5 }, shadow: { color: "#000000", opacity: 0.6, blur: 8, x: 0, y: 6 } })))!;
    // Right of the short last line ("by") there must be nothing at all.
    const empty = await sharp(r.png).extract({ left: 260, top: 110, width: 400, height: 90 }).extractChannel(3).raw({ depth: "uchar" }).toBuffer();
    expect(Math.max(...empty)).toBe(0);
    // The outline is really there: red pixels just outside the white glyphs.
    const { data } = await sharp(r.png).raw({ depth: "uchar" }).toBuffer({ resolveWithObject: true });
    let red = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] < 60 && data[i + 3] > 200) red++;
    expect(red).toBeGreaterThan(2000);
  });
});

describe("composition", () => {
  const plainSpec = (layers: Spec["layers"], w = 400, h = 500): Spec => ({
    version: 1, width: w, height: h, template: "centered", style: "minimalist", fonts: { heading: "Mukta", body: "Hind" }, safeArea: 20,
    palette: { background: "#ffffff", surface: "#ffffff", text: "#111111", muted: "#444444", accent: "#2f6b3a", onAccent: "#ffffff" }, background: { prompt: "", emptySpace: "none" },
    layers: [{ id: "background", name: "", type: "background", color: "#ffffff", assetId: null, focusX: 0.5, focusY: 0.5, x: 0, y: 0, w, h, rotation: 0, opacity: 1, visible: true, locked: false, z: 0 }, ...layers],
  });
  const productLayer = (over: Record<string, unknown> = {}) => ({ id: "product", name: "", type: "product" as const, assetId: "p1", fit: "contain" as const, crop: null, radius: 0, shadow: null, card: null, x: 100, y: 100, w: 200, h: 300, rotation: 0, opacity: 1, visible: true, locked: false, z: 5, ...over });

  it("keeps every pixel of a product photo that fits its box", async () => {
    const { buffer } = await renderDesign(plainSpec([productLayer()]), new Map([["p1", productPng]]), { format: "png" });
    const drawn = await sharp(buffer).extract({ left: 100, top: 100, width: 200, height: 300 }).removeAlpha().raw().toBuffer();
    const source = await sharp(productPng).removeAlpha().raw().toBuffer();
    expect(drawn.equals(source)).toBe(true);
  });
  it("never stretches a picture, and reports upscaling", async () => {
    const { report } = await renderDesign(plainSpec([productLayer({ w: 300, h: 300 })]), new Map([["p1", productPng]]));
    const img = report.images.find((i) => i.id === "product")!;
    expect(img.drawn.w / img.drawn.h).toBeCloseTo(200 / 300, 2);
    expect(img.upscale).toBe(1);
  });
  it("exports at exactly the canvas size, and at 2×", async () => {
    const spec = plainSpec([productLayer(), text({ text: "Hi", x: 20, y: 20, w: 200, h: 80 })], 1080, 1350);
    for (const [scale, w, h] of [[1, 1080, 1350], [2, 2160, 2700]] as const) {
      const { buffer, report } = await renderDesign(spec, new Map([["p1", productPng]]), { scale });
      expect(await sharp(buffer).metadata()).toMatchObject({ width: w, height: h, format: "jpeg" });
      expect(report.texts[0].fits).toBe(true);
    }
  });
  it("reports a missing picture instead of failing", async () => {
    const { report } = await renderDesign(plainSpec([productLayer({ assetId: "gone" })]), new Map());
    expect(report.missingAssets).toEqual(["gone"]);
    expect(report.images.find((i) => i.id === "product")?.found).toBe(false);
  });
  it("draws hidden layers not at all, and see-through layers faintly", async () => {
    const box = { id: "s", name: "", type: "shape" as const, shape: "rect" as const, fill: "#000000", direction: "down" as const, stroke: null, strokeWidth: 0, radius: 0, x: 0, y: 0, w: 100, h: 100, rotation: 0, locked: false, z: 3 };
    const pixel = async (spec: Spec) => [...(await sharp((await renderDesign(spec, new Map(), { format: "png" })).buffer).extract({ left: 50, top: 50, width: 1, height: 1 }).removeAlpha().raw().toBuffer())];
    expect(await pixel(plainSpec([{ ...box, opacity: 1, visible: false }]))).toEqual([255, 255, 255]);
    const faint = await pixel(plainSpec([{ ...box, opacity: 0.5, visible: true }]));
    expect(faint[0]).toBeGreaterThan(110);
    expect(faint[0]).toBeLessThan(145);
  });
});

// Full sample designs: the planner's layouts, our fonts, the real backgrounds when given.
describe("sample designs", () => {
  const brief = (over: Partial<Brief>): Brief => ({ title: "Sample", category: "product_ad", objective: "sales", platform: "instagram", language: "en", audience: "", style: "premium_luxury", mood: "", subject: "", backgroundNeeds: "", useProduct: true, useLogo: true, showContact: true, mustSayExactly: [], keyPoints: [], constraints: [], avoid: [], question: "", ...over });
  const words = (over: Partial<Content>): Content => ({ language: "en", headline: "", subtitle: "", body: "", benefits: [], cta: "", contact: [], caption: "", hashtags: [], approved: true, ...over });
  const dark = { background: "#0f1f14", surface: "#1c3324", text: "#f5efe0", muted: "#d8cfb8", accent: "#c9a24a", onAccent: "#14110d" };
  const choice = (over: Record<string, unknown>) => ({ template: "hero_product", textSide: "left", align: "left", headingFont: "Mukta", bodyFont: "Hind", palette: dark, decoration: "none", logoCorner: "top_left", scene: "", lighting: "", camera: "", colourMood: "", emptySpace: "bottom", ...over }) as never;
  const assets = (bg: Buffer | null) => new Map<string, Buffer>([["p1", cutout], ["l1", logoPng], ...(bg ? [["bg", bg] as [string, Buffer]] : [])]);
  const product = { id: "p1", role: "product" as const, url: "", width: 400, height: 600, transparent: true, name: "Herbal oil" };
  const logo = { id: "l1", role: "logo" as const, url: "", width: 400, height: 140, transparent: true, name: "Logo" };
  const withBg = (spec: Spec, bg: Buffer | null) => ({ ...spec, layers: spec.layers.map((l) => (l.type === "background" && bg ? { ...l, assetId: "bg" } : l)) });

  const samples: Array<[string, Spec, Buffer | null]> = [
    ["marathi-story-hero", specFrom(choice({}), { width: 1080, height: 1920, format: "ig_story" }, brief({ language: "mr" }), words({ language: "mr", headline: "निसर्गाची काळजी, आता बाटलीत", subtitle: "संपूर्ण कुटुंबासाठी शुद्ध आयुर्वेदिक तेल", cta: "आजच ऑर्डर करा", contact: ["+91 98220 00000", "vanaushadhi.in"] }), { product, logo }), real("gemini-9x16-1K.jpg")],
    ["hindi-square-festive", specFrom(choice({ template: "festive_frame", headingFont: "Tiro Devanagari Hindi", bodyFont: "Hind", palette: { background: "#5a0f1d", surface: "#6d1a2a", text: "#fff4e0", muted: "#f3dcc0", accent: "#f6a623", onAccent: "#2a0a10" }, decoration: "rangoli_corners", logoCorner: "bottom_center" }), { width: 1080, height: 1080, format: "ig_square" }, brief({ language: "hi", category: "festival", style: "festive", useProduct: false, showContact: false }), words({ language: "hi", headline: "शुभ दीपावली", subtitle: "आपके घर में सुख, समृद्धि और स्वास्थ्य की रोशनी हो" }), { logo }), real("gemini-1x1-2K.jpg")],
    ["english-thumbnail", specFrom(choice({ template: "thumbnail", headingFont: "Montserrat", bodyFont: "Inter", palette: { background: "#0b0d12", surface: "#161a22", text: "#ffffff", muted: "#d6d9e0", accent: "#e8b04b", onAccent: "#0b0d12" } }), { width: 1280, height: 720, format: "youtube_thumbnail" }, brief({ style: "cinematic", showContact: false }), words({ headline: "5 herbs your grandma swore by" }), { product, logo }), real("gemini-16x9-1K.jpg")],
    ["english-info-list", specFrom(choice({ template: "info_list", headingFont: "Poppins", bodyFont: "Inter", palette: { background: "#f2f6fc", surface: "#ffffff", text: "#13203a", muted: "#3a4660", accent: "#3b5bdb", onAccent: "#ffffff" } }), { width: 1080, height: 1350, format: "ig_portrait" }, brief({ category: "educational", style: "educational_infographic", useProduct: false }), words({ headline: "3 reasons to choose herbal oil", benefits: ["100% herbal ingredients", "Made in Pune since 1998", "Gentle on sensitive skin"], cta: "Learn more", contact: ["vanaushadhi.in"] }), { logo }), null],
  ];
  for (const [name, spec, bg] of samples) {
    it(`renders ${name} with every text fitting and every picture found`, async () => {
      const { buffer, report } = await renderDesign(withBg(spec, bg), assets(bg));
      keep(`${name}.jpg`, buffer);
      expect(report.missingAssets).toEqual([]);
      for (const t of report.texts) expect(t.fits, `${name}: ${t.id}`).toBe(true);
      expect(await sharp(buffer).metadata()).toMatchObject({ width: spec.width, height: spec.height });
    }, 60_000);
  }
});
