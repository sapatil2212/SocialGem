import { mkdtempSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The Media page's bulk AI creator makes pictures by the same rules as the Create post page:
// Gemini, the real logo attached and placed as given, words only in quotes and spelled exactly.

const askJson = vi.fn();
vi.mock("@/server/ai/client", async (original) => ({ ...(await original<typeof import("../src/server/ai/client")>()), askJson: (...a: unknown[]) => askJson(...a), claudeReady: () => true, requireBudget: vi.fn(), recordUse: vi.fn() }));
vi.mock("@/server/credits", () => ({ withAiPost: (_actor: unknown, _kind: string, work: () => Promise<unknown>) => work() }));
vi.mock("@/server/ai/studio", () => ({ brandNotes: async () => ({ text: "", imageStyle: "Warm natural light", colours: "Gold #c9a24a" }) }));
const created: Record<string, unknown>[] = [];
vi.mock("@/lib/prisma", () => ({ prisma: { mediaAsset: { create: async ({ data }: { data: Record<string, unknown> }) => (created.push(data), { id: "m1", createdAt: new Date(), ...data }) } } }));

process.env.STORAGE_PATH = mkdtempSync(join(tmpdir(), "sg-bulk-"));
process.env.GEMINI_API_KEY = "test-gemini";
process.env.MUAPI_API_KEY = "test-muapi";
process.env.MEDIA_PUBLIC_URL = "https://app.example.com/m";

const bodies: { input: unknown; response_format: { aspect_ratio: string; image_size: string } }[] = [];
const read = async (q: IncomingMessage) => {
  let s = "";
  for await (const c of q) s += c;
  return s;
};
const server = createServer(async (q, r) => {
  bodies.push(JSON.parse(await read(q)));
  const jpeg = await sharp({ create: { width: 64, height: 80, channels: 3, background: "#123" } }).jpeg().toBuffer();
  r.setHeader("content-type", "application/json");
  r.end(JSON.stringify({ outputs: [{ type: "image", mime_type: "image/jpeg", data: jpeg.toString("base64") }] }));
});

let bulk: typeof import("../src/server/ai/bulk");
let logoUrl = "";
const ws = { id: "w1", name: "Vanaushadhi", timezone: "Asia/Kolkata", externalUserId: "x", role: "OWNER" as const };
beforeAll(async () => {
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  process.env.GEMINI_BASE_URL_TEST = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  bulk = await import("../src/server/ai/bulk");
  const { storeBytes } = await import("../src/server/storage");
  const png = await sharp({ create: { width: 200, height: 80, channels: 4, background: { r: 200, g: 160, b: 70, alpha: 1 } } }).png().toBuffer();
  logoUrl = `https://app.example.com/m/${await storeBytes(png, "png")}`;
});
afterAll(() => server.close());
beforeEach(() => {
  bodies.length = 0;
  created.length = 0;
  askJson.mockReset();
});

describe("bulk AI pictures follow the Create post rules", () => {
  it("defaults to Gemini", () => {
    expect(bulk.bulkReady().default).toBe("gemini");
  });

  it("plans with the designer's text rules and asks where the logo goes", async () => {
    askJson.mockResolvedValueOnce({ items: [{ title: "Oil on slate", imagePrompt: 'Bottle on slate, bold headline "Pure care" in the upper third', logoPlace: "top-left corner, small", posts: [] }] });
    const plan = await bulk.planBulk(ws, "u1", bulk.bulkPlanInput.parse({ brief: 'Herbal oil post with the headline "Pure care"', count: 1, logo: true }));
    const system = askJson.mock.calls[0][2] as string;
    expect(system).toContain("Use the person's exact wording when they give it");
    expect(system).toContain("put each piece of text in double quotes");
    expect(system).toContain("real logo is attached separately");
    expect(plan.items[0]).toMatchObject({ logoPlace: "top-left corner, small" });
  });

  it("sends the real logo to Gemini with the same placement rules, even when Flux was chosen", async () => {
    const out = await bulk.makeBulkImage(ws, "u1", bulk.bulkImageInput.parse({ prompt: 'Bottle on slate, headline "Pure care"', engine: "muapi", quality: "sharp", logoUrl, logoPlace: "top-left corner, small" }));
    expect(out.engine).toBe("gemini");
    expect(bodies).toHaveLength(1);
    const input = bodies[0].input as Array<{ type: string; text?: string; mime_type?: string }>;
    expect(input[0].text).toContain("The attached image is the brand's real logo. Place it top-left corner, small, exactly as given");
    expect(input[0].text).toContain("Render any text in double quotes exactly as written");
    expect(input[0].text).toContain("Style: Warm natural light");
    expect(input[1]).toMatchObject({ type: "image", mime_type: "image/png" });
    expect(bodies[0].response_format).toMatchObject({ aspect_ratio: "4:5", image_size: "2K" });
    expect(created[0]).toMatchObject({ folder: "AI images", tags: "ai" });
  });

  it("without a logo, draws none", async () => {
    await bulk.makeBulkImage(ws, "u1", bulk.bulkImageInput.parse({ prompt: "Bottle on slate", engine: "gemini" }));
    const input = bodies[0].input;
    expect(typeof input).toBe("string");
    expect(input).toContain("Draw no logos, brand marks or watermarks.");
  });

  it("refuses a logo that is not a picture uploaded here", async () => {
    await expect(bulk.makeBulkImage(ws, "u1", bulk.bulkImageInput.parse({ prompt: "x picture", logoUrl: "https://evil.example/logo.png" }))).rejects.toMatchObject({ code: "LOGO" });
    expect(bodies).toHaveLength(0);
  });
});
