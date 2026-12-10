import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

// The /design chat for real: Claude as art director and reviewer, MuAPI painting. Paid (about $0.20).
// Run: LIVE_DESIGN=1 LIVE_OUT=<folder> npx vitest run tests/design-chat.live.test.ts
// The product bottle and logo are made-up graphics. Nothing is written to a database.

const spend: { model: string; costUsd: number }[] = [];
vi.mock("@/lib/prisma", () => ({ prisma: { aiUsage: { aggregate: async () => ({ _sum: { costUsd: 0 } }), create: async ({ data }: { data: { model: string; costUsd: string } }) => (spend.push({ model: data.model, costUsd: Number(data.costUsd) }), {}) } } }));
vi.mock("@/server/plan", () => ({ aiAllowance: async () => ({ limit: 5, spent: 0, shared: false }) }));
if (process.env.LIVE_DESIGN) process.loadEnvFile(".env");

describe.skipIf(process.env.LIVE_DESIGN !== "1")("live /design chat (acceptance example)", () => {
  it("paints the ad with the real bottle and logo, then adds Marathi text by editing", async () => {
    const out = process.env.LIVE_OUT || "scripts/probe-output";
    mkdirSync(out, { recursive: true });
    const { direct } = await import("../src/server/creative/chat/art-director");
    const { paint } = await import("../src/server/creative/chat/paint");
    const { cutOut } = await import("../src/server/creative/chat/turn");
    const { contextFrom } = await import("../src/server/creative/brand-context");

    const svg = (w: number, h: number, body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`));
    // A product "photo" on a white background, so it has to be cut out.
    const bottle = await svg(600, 900, `<rect width="600" height="900" fill="#ffffff"/><rect x="235" y="90" width="130" height="90" rx="12" fill="#c9a24a"/><rect x="255" y="170" width="90" height="60" fill="#1f4d2b"/><rect x="150" y="220" width="300" height="600" rx="70" fill="#1f4d2b"/><rect x="180" y="400" width="240" height="260" rx="10" fill="#f6efdc"/><text x="300" y="480" font-family="serif" font-size="44" font-weight="bold" fill="#1f4d2b" text-anchor="middle">KESH AMRUT</text><text x="300" y="540" font-family="serif" font-size="28" fill="#7a5a1e" text-anchor="middle">HERBAL HAIR OIL</text><text x="300" y="620" font-family="serif" font-size="22" fill="#1f4d2b" text-anchor="middle">200 ml</text>`).jpeg().toBuffer();
    const logoBytes = await svg(420, 140, `<circle cx="70" cy="70" r="56" fill="#1f4d2b"/><path d="M70 30 C98 55 98 92 70 112 C42 92 42 55 70 30Z" fill="#c9a24a"/><text x="145" y="86" font-family="serif" font-size="46" font-weight="bold" fill="#1f4d2b">VANAM</text>`).png().toBuffer();

    const actor = { workspaceId: "live", userId: "live" };
    const ctx = contextFrom("Vanam", { data: { name: "Vanam", oneLiner: "Ayurvedic hair care", colors: [{ name: "Leaf", hex: "#1f4d2b", use: "" }, { name: "Gold", hex: "#c9a24a", use: "" }] }, approvedAt: new Date() }, []);
    const canvas = { width: 1080, height: 1350, format: "ig_portrait" as const };
    const shot = async (b: Buffer) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: (await sharp(b).resize(900, 900, { fit: "inside" }).flatten({ background: "#808080" }).jpeg().toBuffer()).toString("base64") } });
    const request =
      "Create a premium 4:5 Instagram advertisement for an Indian Ayurvedic hair oil. Show a beautiful Indian woman with long, naturally flowing black hair. Use realistic commercial beauty photography, natural green botanical surroundings, soft cinematic lighting and a premium herbal aesthetic. Keep the original product bottle unchanged and position it on the right side. Leave sufficient negative space for Marathi advertising text.";

    const started = Date.now();
    const cut = await cutOut(actor, bottle);
    writeFileSync(join(out, "cutout.png"), cut);
    const cutMeta = await sharp(cut).metadata();
    const product = { asset: { id: "product", role: "product" as const, url: "", width: cutMeta.width!, height: cutMeta.height!, transparent: cutMeta.hasAlpha ?? false, name: "Hair oil" }, bytes: cut };
    const logo = { asset: { id: "logo", role: "logo" as const, url: "", width: 420, height: 140, transparent: true, name: "Logo" }, bytes: logoBytes };

    const messages: { role: "user" | "assistant"; text: string }[] = [{ role: "user", text: request }];
    const first = await direct(actor, { messages, ctx, format: "Instagram post (4:5)", hasLogo: true, keepProduct: true, hasPicture: false, attached: [{ role: "product", name: "Hair oil", picture: await shot(bottle) }, { role: "logo", name: "", picture: await shot(logoBytes) }] });
    writeFileSync(join(out, "direction-1.json"), JSON.stringify(first, null, 2));
    expect(first.action).toBe("create");
    expect(first.words).toEqual([]);
    expect(first.productPlace).toBe("right");

    const keep = (n: number) => async (jpeg: Buffer) => (writeFileSync(join(out, `painted-${n}.jpg`), jpeg), `bg${n}`);
    const step = async (text: string) => console.log("step:", text);
    const one = await paint(actor, { direction: first, ctx, canvas, request, sharp: false, references: [], logo, product }, { keep: keep(1), step });
    writeFileSync(join(out, "final-1.jpg"), one.final);
    console.log("turn 1", one.result.provider, one.result.model, "qa", one.qa.status, JSON.stringify(one.qa.issues.map((i) => [i.check, i.fixed, i.message])), "cost", one.costUsd, `${((Date.now() - started) / 1000).toFixed(0)}s`);
    expect(one.result.provider).toBe("muapi");

    const ask = 'Add the Marathi headline "केसांची नैसर्गिक काळजी" in the open space and a button "आजच ऑर्डर करा". Keep everything else.';
    messages.push({ role: "assistant", text: first.reply }, { role: "user", text: ask });
    const second = await direct(actor, { messages, ctx, format: "Instagram post (4:5)", hasLogo: true, keepProduct: true, hasPicture: true, attached: [{ role: "current", name: "", picture: await shot(one.final) }] });
    writeFileSync(join(out, "direction-2.json"), JSON.stringify(second, null, 2));
    expect(second.action).toBe("edit");
    expect(second.words).toContain("केसांची नैसर्गिक काळजी");

    const source = { mimeType: "image/jpeg" as const, data: one.painted.toString("base64"), purpose: "edit_source" as const };
    const t2 = Date.now();
    const two = await paint(actor, { direction: { ...second, productPlace: first.productPlace, logoPlace: first.logoPlace, logoSize: first.logoSize }, ctx, canvas, request: `${request}\n${ask}`, sharp: false, source, previous: one.prompt, references: [], logo, product }, { keep: keep(2), step });
    writeFileSync(join(out, "final-2.jpg"), two.final);
    console.log("turn 2", two.result.model, "qa", two.qa.status, JSON.stringify(two.qa.issues.map((i) => [i.check, i.fixed, i.message])), "cost", two.costUsd, `${((Date.now() - t2) / 1000).toFixed(0)}s`);
    expect((await sharp(two.final).metadata()).width).toBe(1080);
    console.log("spend", JSON.stringify(spend), "total", spend.reduce((n, s) => n + s.costUsd, 0).toFixed(3));
  }, 600_000);
});

// LIVE_DESIGN=set: three designs planned from one request, then painted. About $0.15.
describe.skipIf(process.env.LIVE_DESIGN !== "set")("live set of designs", () => {
  it("plans three clearly different posts that keep the quoted words", async () => {
    const out = process.env.LIVE_OUT || "scripts/probe-output";
    mkdirSync(out, { recursive: true });
    const { planIdeas } = await import("../src/server/creative/chat/batch");
    const { direct } = await import("../src/server/creative/chat/art-director");
    const { paint } = await import("../src/server/creative/chat/paint");
    const { contextFrom } = await import("../src/server/creative/brand-context");
    const actor = { workspaceId: "live", userId: "live" };
    const ctx = contextFrom("Filter & Co", { data: { name: "Filter & Co", oneLiner: "South Indian filter coffee cafe in Pune" }, approvedAt: new Date() }, []);
    const request = 'Posts for our filter coffee for the monsoon, warm and inviting. Headline "पावसात गरम कॉफी"';
    const ideas = await planIdeas(actor, ctx, { message: request, count: 3, format: "Instagram post (4:5)" });
    writeFileSync(join(out, "ideas.json"), JSON.stringify(ideas, null, 2));
    expect(new Set(ideas.map((i) => i.angle)).size).toBe(3);
    await Promise.all(
      ideas.map(async (idea, index) => {
        const text = `${request}\n\nMake only ONE picture. It is number ${index + 1} of a set of 3 different posts. This one: ${idea.angle}`;
        const direction = await direct(actor, { messages: [{ role: "user", text }], ctx, format: "Instagram post (4:5)", hasLogo: false, keepProduct: false, hasPicture: false, attached: [], region: "Asia/Kolkata" });
        expect(direction.words).toContain("पावसात गरम कॉफी");
        const made = await paint(actor, { direction, ctx, canvas: { width: 1080, height: 1350, format: "ig_portrait" }, request: text, sharp: false, references: [] }, { keep: async () => "bg", step: async () => {} });
        writeFileSync(join(out, `set-${index + 1}.jpg`), made.final);
      })
    );
    writeFileSync(join(out, "set-spend.txt"), spend.reduce((n, v) => n + v.costUsd, 0).toFixed(3));
  }, 600_000);
});
