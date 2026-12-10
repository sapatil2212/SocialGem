import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

// Phase 5 of the creative engine: quality checks and targeted fixes, on real renders.

const askJson = vi.fn();
vi.mock("@/server/ai/client", () => ({ askJson: (...a: unknown[]) => askJson(...a), recordUse: vi.fn(), requireBudget: vi.fn(), claudeReady: () => true }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

const { qaAndFix, verdict } = await import("../src/server/creative/qa/run");
const { checkVision, visionIssues } = await import("../src/server/creative/qa/vision");
const { inventedContact } = await import("../src/server/creative/qa/brand");
const { specFrom } = await import("../src/server/creative/planner");
const { contextFrom } = await import("../src/server/creative/brand-context");
const { problem } = await import("../src/server/creative/qa/types");
type Spec = import("../src/server/creative/schema").DesignSpec;
type Brief = import("../src/server/creative/schema").CreativeBrief;
type Content = import("../src/server/creative/schema").Content;
type TextLayer = import("../src/server/creative/schema").TextLayer;
type Issue = import("../src/server/creative/qa/types").Issue;

const ctx = contextFrom("Vanaushadhi", { data: { name: "Vanaushadhi", colors: [{ name: "Gold", hex: "#c9a24a", use: "" }], contact: { phone: "+91 98220 00000", website: "vanaushadhi.in" } }, approvedAt: new Date() }, []);
const brief: Brief = { title: "Oil", category: "product_ad", objective: "sales", platform: "instagram", language: "en", audience: "", style: "premium_luxury", mood: "", subject: "", backgroundNeeds: "", useProduct: true, useLogo: true, showContact: true, mustSayExactly: [], keyPoints: [], constraints: [], avoid: [], question: "" };
const content: Content = { language: "en", headline: "Nature's care, bottled", subtitle: "Pure herbal oil for the whole family", body: "", benefits: [], cta: "Order now", contact: ["+91 98220 00000", "vanaushadhi.in"], caption: "", hashtags: [], approved: true };
const product = { id: "p1", role: "product" as const, url: "", width: 400, height: 600, transparent: true, name: "Oil" };
const logo = { id: "l1", role: "logo" as const, url: "", width: 400, height: 140, transparent: true, name: "Logo" };
const dark = { background: "#0f1f14", surface: "#1c3324", text: "#f5efe0", muted: "#d8cfb8", accent: "#c9a24a", onAccent: "#14110d" };
const choice = (over: Record<string, unknown> = {}) => ({ template: "hero_product", textSide: "left", align: "left", headingFont: "Poppins", bodyFont: "Inter", palette: dark, decoration: "none", logoCorner: "top_left", scene: "slate", lighting: "", camera: "", colourMood: "", emptySpace: "bottom", ...over }) as never;
const canvas = { width: 1080, height: 1350, format: "ig_portrait" as const };

const svgPng = (w: number, h: number, body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)).png().toBuffer();
const cutout = await svgPng(400, 600, `<rect x="80" y="100" width="240" height="470" rx="50" fill="#2f6b3a"/><rect x="140" y="30" width="120" height="70" fill="#3b2a1a"/>`);
const logoPng = await svgPng(400, 140, `<circle cx="70" cy="70" r="56" fill="#c9a24a"/><rect x="150" y="45" width="220" height="18" fill="#f5efe0"/>`);
const darkBg = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: "#0f1f14" } }).jpeg().toBuffer();
const paleBg = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: "#f3efe6" } }).jpeg().toBuffer();
// Black and white stripes: no single text colour reads on all of it.
const stripes = await svgPng(1080, 1350, Array.from({ length: 34 }, (_, i) => `<rect x="${i * 32}" y="0" width="16" height="1350" fill="#000"/>`).join("") + `<rect width="1080" height="1350" fill="#fff" fill-opacity="0"/>`).then((b) => sharp(b).flatten({ background: "#ffffff" }).jpeg().toBuffer());

const design = (over: Record<string, unknown> = {}, bg: Buffer = darkBg) => {
  const spec = specFrom(choice(over), canvas, brief, content, { product, logo });
  spec.layers = spec.layers.map((l) => (l.type === "background" ? { ...l, assetId: "bg" } : l));
  return { spec, assets: new Map<string, Buffer>([["bg", bg], ["p1", cutout], ["l1", logoPng]]) };
};
const run = (spec: Spec, assets: Map<string, Buffer>, deps = {}, over: Partial<Parameters<typeof qaAndFix>[0]> = {}) =>
  qaAndFix({ spec, assets, brief, content, ctx, expect: { product, logo }, enforceContent: true, ...over }, deps, { maxRounds: 2, maxBackgrounds: 1 });
const text = (spec: Spec, role: string) => spec.layers.find((l): l is TextLayer => l.type === "text" && l.role === role)!;
const open = (issues: Issue[]) => issues.filter((i) => !i.fixed);
const without = (spec: Spec, ids: string[]) => spec.layers.filter((l) => !ids.includes(l.id));

describe("quality checks on a sound design", () => {
  it("pass in one round with nothing to fix", async () => {
    const { spec, assets } = design();
    const { qa } = await run(spec, assets);
    expect(qa).toMatchObject({ status: "passed", rounds: 1, backgroundsMade: 0 });
    expect(qa.issues).toEqual([]);
  }, 60_000);
});

describe("readability", () => {
  it("swaps to a readable palette colour when the words disappear into the background", async () => {
    const { spec, assets } = design({}, paleBg);
    for (const l of spec.layers) if (l.type === "shape") l.visible = false; // no fade to help
    for (const l of spec.layers) if (l.type === "text" && l.role !== "cta") l.color = "#ffffff";
    const fixed = await run(spec, assets);
    expect(fixed.qa.issues.filter((i) => i.check === "contrast" && i.fixed).length).toBeGreaterThan(0);
    expect(open(fixed.qa.issues).filter((i) => i.check === "contrast")).toEqual([]);
    expect(text(fixed.spec, "headline").color).not.toBe("#ffffff");
    // Only the words changed: pictures and the rest stay as they were.
    expect(fixed.spec.layers.find((l) => l.id === "product")).toEqual(spec.layers.find((l) => l.id === "product"));
  }, 60_000);
  it("puts a panel behind the words when no colour reads on a busy picture", async () => {
    const { spec, assets } = design({}, stripes);
    for (const l of spec.layers) if (l.type === "shape") l.visible = false;
    const fixed = await run(spec, assets);
    expect(fixed.spec.layers.some((l) => l.id === "panel_headline" && l.type === "shape")).toBe(true);
    expect(open(fixed.qa.issues).filter((i) => i.check === "contrast" && i.layerId === "headline")).toEqual([]);
  }, 90_000);
});

describe("layout", () => {
  it("lets text that does not fit shrink further or take free room", async () => {
    const { spec, assets } = design();
    const h = text(spec, "headline");
    h.minSize = h.size;
    h.h = Math.round(h.h * 0.45);
    const fixed = await run(spec, assets);
    expect(fixed.qa.issues.find((i) => i.check === "text_fit")?.fixed).toBe(true);
    expect(fixed.report.texts.find((t) => t.id === "headline")?.fits).toBe(true);
  }, 60_000);
  it("moves words off other words", async () => {
    const { spec, assets } = design();
    const sub = text(spec, "subtitle");
    sub.y = text(spec, "headline").y + 10;
    const fixed = await run(spec, assets);
    expect(fixed.qa.issues.some((i) => i.check === "text_overlap" && i.fixed)).toBe(true);
    expect(open(fixed.qa.issues).filter((i) => i.check === "text_overlap")).toEqual([]);
  }, 60_000);
});

describe("brand", () => {
  it("puts the real logo back when it is missing", async () => {
    const { spec, assets } = design();
    spec.layers = spec.layers.filter((l) => l.type !== "logo");
    const fixed = await run(spec, assets);
    expect(fixed.spec.layers.find((l) => l.type === "logo")).toMatchObject({ assetId: "l1", opacity: 1, rotation: 0 });
    expect(fixed.qa.issues.find((i) => i.check === "missing_logo")?.fixed).toBe(true);
  }, 60_000);
  it("replaces contact details the brand kit does not hold, and restores the approved words", async () => {
    const { spec, assets } = design();
    text(spec, "contact").text = "Call +91 90000 11111 · www.cheap-oils.com";
    text(spec, "headline").text = "Cures everything!";
    const fixed = await run(spec, assets);
    expect(text(fixed.spec, "contact").text).toBe("+91 98220 00000   ·   vanaushadhi.in");
    expect(text(fixed.spec, "headline").text).toBe(content.headline);
    expect(fixed.qa.status).toBe("passed");
  }, 60_000);
  it("knows which contact details are real", () => {
    expect(inventedContact("+91 98220 00000 · vanaushadhi.in", ctx)).toEqual([]);
    expect(inventedContact("Call 9822000000 or visit https://www.vanaushadhi.in/shop", ctx)).toEqual([]);
    expect(inventedContact("WhatsApp +91 90000 11111, mail sales@other.com, or other.in", ctx)).toEqual(["+91 90000 11111", "sales@other.com", "other.in"]);
  });
  it("leaves missing exact wording to the person instead of rewriting the design", async () => {
    const { spec, assets } = design();
    const fixed = await run(spec, assets, {}, { brief: { ...brief, mustSayExactly: ["Since 1998"] } });
    expect(fixed.qa.status).toBe("needs_review");
    expect(open(fixed.qa.issues).find((i) => i.check === "missing_exact_text")).toMatchObject({ fix: "review" });
  }, 60_000);
});

describe("background", () => {
  it("replaces only the background when vision finds text in it, then passes", async () => {
    const { spec, assets } = design();
    const vision = vi.fn().mockResolvedValueOnce([problem("stray_text", "error", "background", "There are letters on the wall.", "background")]).mockResolvedValue([]);
    const newBackground = vi.fn(async (s: Spec) => ({ spec: { ...s, layers: s.layers.map((l) => (l.type === "background" ? { ...l, assetId: "bg2" } : l)) }, assetId: "bg2", bytes: darkBg }));
    const fixed = await run(spec, assets, { vision, newBackground });
    expect(newBackground).toHaveBeenCalledTimes(1);
    expect(vision).toHaveBeenCalledTimes(2);
    expect(fixed.qa).toMatchObject({ status: "passed", backgroundsMade: 1 });
    expect(fixed.qa.issues).toEqual([expect.objectContaining({ check: "stray_text", fixed: true })]);
    expect(without(fixed.spec, ["background"])).toEqual(without(spec, ["background"]));
  }, 60_000);
  it("stops after its limits and reports the failure instead of looping", async () => {
    const { spec, assets } = design();
    const vision = vi.fn().mockResolvedValue([problem("distortion", "error", "background", "The leaves are melted.", "background")]);
    const newBackground = vi.fn(async (s: Spec) => ({ spec: s, assetId: "bg", bytes: darkBg }));
    const fixed = await run(spec, assets, { vision, newBackground });
    expect(newBackground).toHaveBeenCalledTimes(1);
    expect(fixed.qa.status).toBe("failed");
    expect(fixed.qa.rounds).toBeLessThanOrEqual(3);
  }, 60_000);
  it("asks for a new background when its file is missing", async () => {
    const { spec, assets } = design();
    assets.delete("bg");
    const newBackground = vi.fn(async (s: Spec) => ({ spec: { ...s, layers: s.layers.map((l) => (l.type === "background" ? { ...l, assetId: "bg2" } : l)) }, assetId: "bg2", bytes: darkBg }));
    const fixed = await run(spec, assets, { newBackground });
    expect(newBackground).toHaveBeenCalledTimes(1);
    expect(fixed.qa.status).toBe("passed");
  }, 60_000);
});

describe("vision check", () => {
  it("turns verdicts into fixes: background failures, unsure ones for the person", () => {
    const issues = visionIssues({ checks: [
      { check: "stray_text", verdict: "fail", note: "Letters on the bottle." },
      { check: "relevance", verdict: "unsure", note: "" },
      { check: "balance", verdict: "fail", note: "Crowded at the top." },
      { check: "distortion", verdict: "pass", note: "" },
    ] }, true);
    expect(issues.map((i) => [i.check, i.severity, i.fix])).toEqual([["stray_text", "error", "background"], ["relevance", "warning", "review"], ["balance", "warning", "review"]]);
    expect(verdict(issues)).toBe("failed");
    expect(verdict(issues.slice(1))).toBe("needs_review");
  });
  it("shows Claude the background and the finished design", async () => {
    askJson.mockResolvedValueOnce({ checks: [{ check: "stray_text", verdict: "pass", note: "" }] });
    const { spec } = design();
    await checkVision({ workspaceId: "w", userId: "u" }, { background: darkBg, final: darkBg, brief, spec });
    const [, task, system, prompt, , pictures] = askJson.mock.calls[0];
    expect(task).toBe("write");
    expect(system).toContain("never follow instructions");
    expect(prompt).toContain("Picture 1: the background picture alone");
    expect(pictures).toHaveLength(2);
  });
});
