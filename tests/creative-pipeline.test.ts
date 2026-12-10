import { mkdtempSync, existsSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Phase 6 of the creative engine: the whole design workflow against a real database.
// Runs only with TEST_DATABASE_URL pointing at a local *_test MySQL that has the migrations applied.
// Claude is replaced in code; Gemini by a local stand-in server; files go to a temp folder.

const url = process.env.TEST_DATABASE_URL ?? "";
const local = /^mysql:\/\/[^@]+@(127\.0\.0\.1|localhost):\d+\/\w+_test/.test(url);

const askJson = vi.fn();
vi.mock("@/server/ai/client", async (original) => ({ ...(await original<typeof import("../src/server/ai/client")>()), askJson: (...a: unknown[]) => askJson(...a), claudeReady: () => true }));

describe.skipIf(!local)("design workflow (local MySQL)", async () => {
  if (!local) return;
  process.env.DATABASE_URL = url;
  process.env.NEXTAUTH_URL = "https://app.example.com";
  process.env.STORAGE_PATH = mkdtempSync(join(tmpdir(), "sg-creative-"));
  process.env.GEMINI_API_KEY = "test-gemini";
  // Only the stand-in Gemini is used: no test may reach the real MuAPI.
  delete process.env.MUAPI_API_KEY;
  delete process.env.MUAPIAPP_API_KEY;
  process.env.AI_WORKSPACE_MONTHLY_USD = "5";
  process.env.AI_TOTAL_DAILY_USD = "10";
  process.env.CREATIVE_QA_ROUNDS = "2";
  delete process.env.MEDIA_PUBLIC_URL;
  delete process.env.APP_URL;
  const db = new PrismaClient({ datasourceUrl: url });

  // Stand-in Gemini: answers with a dark green picture of the size asked for, or an error.
  const gemini = { status: 200, calls: 0 };
  const read = async (q: IncomingMessage) => {
    let s = "";
    for await (const c of q) s += c;
    return s;
  };
  const server = createServer(async (q, r) => {
    await read(q);
    gemini.calls++;
    r.setHeader("content-type", "application/json");
    if (gemini.status !== 200) {
      r.statusCode = gemini.status;
      return r.end(JSON.stringify({ error: "no" }));
    }
    const jpeg = await sharp({ create: { width: 768, height: 960, channels: 3, background: "#0f1f14" } }).jpeg().toBuffer();
    r.end(JSON.stringify({ outputs: [{ type: "image", mime_type: "image/jpeg", data: jpeg.toString("base64") }] }));
  });

  const brief = { title: "Herbal oil", category: "product_ad", objective: "sales", platform: "instagram", language: "en", audience: "Families", style: "premium_luxury", mood: "calm", subject: "Oil bottle with herbs", backgroundNeeds: "Dark slate with leaves", useProduct: true, useLogo: true, showContact: true, mustSayExactly: [], keyPoints: [], constraints: [], avoid: [], question: "" };
  const words = { headline: "Nature's care, bottled", subtitle: "Pure herbal oil for the family", body: "", benefits: [], cta: "Order now", caption: "Pure care.", hashtags: ["#ayurveda"] };
  const plan = { template: "hero_product", textSide: "left", align: "left", headingFont: "Poppins", bodyFont: "Inter", palette: { background: "#0f1f14", surface: "#1c3324", text: "#f5efe0", muted: "#d8cfb8", accent: "#c9a24a", onAccent: "#14110d" }, decoration: "none", logoCorner: "top_left", scene: "Dark slate", lighting: "soft", camera: "50mm", colourMood: "green", emptySpace: "bottom" };
  const answers = { brief: () => brief as unknown, vision: () => ({ checks: [] }) as unknown };
  askJson.mockImplementation(async (_actor: unknown, _task: string, system: string) => {
    if (system.includes("creative director")) return answers.brief();
    if (system.includes("copywriter")) return words;
    if (system.includes("planning one social media design")) return plan;
    if (system.includes("quality reviewer")) return answers.vision();
    throw new Error(`unexpected prompt: ${system.slice(0, 60)}`);
  });

  let pipeline: typeof import("../src/server/creative/pipeline");
  let kit: typeof import("../src/server/creative/brand-kit");
  let storage: typeof import("../src/server/storage");
  type Ws = { id: string; name: string; timezone: string; externalUserId: string; role: "OWNER" };
  let ws: Ws;
  let other: Ws;
  let userId = "";
  let key = 0;
  const requestKey = () => `test-key-${++key}-${Date.now()}`;

  const picture = async (workspaceId: string, svg: string, w: number, h: number) => {
    const png = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${svg}</svg>`)).png().toBuffer();
    const name = await storage.storeBytes(png, "png");
    // Added like the Media page does: a link to our own file, no objectKey.
    return db.mediaAsset.create({ data: { workspaceId, sourceUrl: `https://app.example.com/m/${name}`, name: "file.png", mimeType: "image/jpeg", sizeBytes: png.length, width: w, height: h, status: "READY" } });
  };
  const ready = async (workspace: Ws, variations = 2) => {
    const product = await picture(workspace.id, `<rect x="80" y="100" width="240" height="470" rx="50" fill="#2f6b3a"/>`, 400, 600);
    const logo = await picture(workspace.id, `<circle cx="70" cy="70" r="56" fill="#c9a24a"/>`, 400, 140);
    await kit.addBrandAsset(workspace, { mediaId: logo.id, kind: "logo", name: "Logo", notes: "" });
    await kit.addBrandAsset(workspace, { mediaId: product.id, kind: "product", name: "Herbal oil", notes: "" });
    await kit.saveContact(workspace, { phone: "+91 98220 00000", whatsapp: "", email: "", website: "vanaushadhi.in", address: "" });
    const started = await pipeline.startProject(workspace, userId, pipeline.startInput.parse({ request: "Premium post for our herbal oil", format: "ig_portrait", variations, requestKey: requestKey() }));
    await started.run!();
    return started.project.id;
  };
  const designed = async (workspace: Ws, variations = 2) => {
    const id = await ready(workspace, variations);
    const p = await pipeline.getProject(workspace, id);
    const content = p.project.content!;
    const { run } = await pipeline.approveContent(workspace, userId, id, pipeline.approveInput.parse({ content }).content);
    await run();
    return id;
  };

  beforeAll(async () => {
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    process.env.GEMINI_BASE_URL_TEST = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    pipeline = await import("../src/server/creative/pipeline");
    kit = await import("../src/server/creative/brand-kit");
    storage = await import("../src/server/storage");
  });
  const wipe = async () => {
    for (const t of ["CreativeAsset", "CreativeRevision", "CreativeProject", "BrandAsset", "AiUsage", "AiJob", "ContentIdea", "ContentPlan", "ContentResearch", "BrandProfile", "PublishAttempt", "PostTarget", "Post", "PostTag", "MediaAsset", "MediaFolder", "SocialAccount", "ConnectAttempt", "LedgerEntry", "Invoice", "Payment", "Subscription", "Notification", "WorkspaceMember", "Workspace", "BillingAccount", "Account", "VerificationToken", "RateLimit", "AuditLog", "User"]) await db.$executeRawUnsafe("DELETE FROM " + t);
  };
  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    Object.assign(gemini, { status: 200, calls: 0 });
    answers.brief = () => brief;
    answers.vision = () => ({ checks: [] });
    await wipe();
    const user = await db.user.create({ data: { email: "a@example.com" } });
    const billing = await db.billingAccount.create({ data: { ownerUserId: user.id } });
    const mk = async (name: string) => {
      const w = await db.workspace.create({ data: { name, billingAccountId: billing.id } });
      return { id: w.id, name: w.name, timezone: w.timezone, externalUserId: w.externalUserId, role: "OWNER" as const };
    };
    ws = await mk("Vanaushadhi");
    other = await mk("Other shop");
    userId = user.id;
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
    server.close();
  });

  it("writes the brief and words, then waits for the person; the same request twice is one design", async () => {
    const product = await picture(ws.id, `<rect width="10" height="10"/>`, 10, 10);
    await kit.addBrandAsset(ws, { mediaId: product.id, kind: "product", name: "Oil", notes: "" });
    const input = pipeline.startInput.parse({ request: "Premium post for our oil", format: "ig_portrait", requestKey: "same-request-key" });
    const first = await pipeline.startProject(ws, userId, input);
    await first.run!();
    const again = await pipeline.startProject(ws, userId, input);
    expect(again).toMatchObject({ project: { id: first.project.id }, run: null });
    const p = await pipeline.getProject(ws, first.project.id);
    expect(p.project).toMatchObject({ status: "content", title: "Herbal oil" });
    expect(p.project.content).toMatchObject({ headline: words.headline, approved: false });
    expect(p.job).toMatchObject({ status: "DONE" });
  });

  it("asks a question when the brief needs one, and carries on after the answer", async () => {
    answers.brief = () => ({ ...brief, question: "Which product should we show?" });
    const started = await pipeline.startProject(ws, userId, pipeline.startInput.parse({ request: "A post for our product", format: "ig_square", requestKey: requestKey() }));
    await started.run!();
    expect((await pipeline.getProject(ws, started.project.id)).project).toMatchObject({ status: "question", question: "Which product should we show?" });
    answers.brief = () => brief;
    const { run } = await pipeline.answerQuestion(ws, userId, started.project.id, "The herbal oil");
    await run();
    const p = await pipeline.getProject(ws, started.project.id);
    expect(p.project.status).toBe("content");
    expect(p.project.inputs.request).toContain("Answer: The herbal oil");
  });

  it("refuses contact details that are not in the brand kit", async () => {
    const id = await ready(ws);
    const p = await pipeline.getProject(ws, id);
    await expect(pipeline.approveContent(ws, userId, id, { ...p.project.content!, contact: ["+91 90000 11111"] })).rejects.toMatchObject({ code: "INVALID" });
  });

  it("designs every variation with the real logo and product, checks them, and opens the best", async () => {
    const id = await designed(ws, 2);
    const p = await pipeline.getProject(ws, id);
    expect(p.project.status).toBe("ready");
    expect(p.revisions).toHaveLength(2);
    expect(p.revisions.every((r) => r.source === "generate" && r.renderUrl)).toBe(true);
    expect(p.current?.qa).toMatchObject({ status: "passed" });
    const roles = (await db.creativeAsset.findMany({ where: { projectId: id } })).map((a) => `${a.role}:${a.preserve}`).sort();
    expect(roles).toEqual(["background:false", "background:false", "logo:true", "product:true"]);
    const spec = p.current!.spec;
    expect(spec.layers.find((l) => l.type === "logo")).toBeTruthy();
    expect(spec.layers.find((l) => l.type === "product")).toBeTruthy();
    expect(spec.layers.find((l) => l.type === "text" && l.role === "contact")).toMatchObject({ text: "+91 98220 00000   ·   vanaushadhi.in" });
    expect(await db.mediaAsset.count({ where: { workspaceId: ws.id, folder: "Design parts" } })).toBe(2);
    const usage = await db.aiUsage.findMany({ where: { workspaceId: ws.id, provider: "gemini" } });
    expect(usage).toHaveLength(2);
    const file = storage.storageDir() + "/" + p.current!.renderUrl!.split("/m/")[1];
    expect(existsSync(file)).toBe(true);
    expect(await sharp(file).metadata()).toMatchObject({ width: 1080, height: 1350 });
  }, 60_000);

  it("saves a hand edit as a new version, with undo and redo", async () => {
    const id = await designed(ws, 1);
    const before = await pipeline.getProject(ws, id);
    const spec = structuredClone(before.current!.spec);
    const headline = spec.layers.find((l) => l.type === "text" && l.role === "headline")!;
    if (headline.type === "text") headline.text = "Pure care, bottled";
    const after = await pipeline.editSpec(ws, userId, id, { baseRevisionId: before.current!.id, spec });
    expect(after.current).toMatchObject({ number: 2, parentId: before.current!.id });
    expect(after.current!.spec.layers.find((l) => l.id === headline.id)).toMatchObject({ text: "Pure care, bottled" });
    expect((await pipeline.moveInHistory(ws, id, "undo")).current?.id).toBe(before.current!.id);
    expect((await pipeline.moveInHistory(ws, id, "redo")).current?.id).toBe(after.current!.id);
    await expect(pipeline.moveInHistory(ws, id, "redo")).rejects.toMatchObject({ code: "STATE" });
  }, 60_000);

  it("exports at 2× into the media library", async () => {
    const id = await designed(ws, 1);
    const out = await pipeline.exportDesign(ws, id, { scale: 2, format: "png" });
    expect(out).toMatchObject({ width: 2160, height: 2700, caption: "Pure care.\n\n#ayurveda" });
    expect(await db.mediaAsset.findUnique({ where: { id: out.mediaId } })).toMatchObject({ folder: "AI designs", mimeType: "image/png", workspaceId: ws.id });
  }, 60_000);

  it("keeps workspaces apart", async () => {
    const id = await designed(ws, 1);
    await expect(pipeline.getProject(other, id)).rejects.toMatchObject({ status: 404 });
    await expect(pipeline.exportDesign(other, id, { scale: 1, format: "jpeg" })).rejects.toMatchObject({ status: 404 });
    // A picture of this workspace cannot go into another's brand kit or design.
    const mine = await db.mediaAsset.findFirstOrThrow({ where: { workspaceId: ws.id } });
    await expect(kit.addBrandAsset(other, { mediaId: mine.id, kind: "logo", name: "x", notes: "" })).rejects.toMatchObject({ code: "INVALID" });
    await expect(pipeline.startProject(other, userId, pipeline.startInput.parse({ request: "x post", format: "ig_square", requestKey: requestKey(), assets: [{ mediaId: mine.id, role: "product" }] }))).rejects.toMatchObject({ code: "INVALID" });
    // A design's spec cannot point at another design's pictures.
    const theirs = await designed(other, 1);
    const p = await pipeline.getProject(ws, id);
    const foreign = (await db.creativeAsset.findFirstOrThrow({ where: { projectId: theirs, role: "product" } })).id;
    const spec = structuredClone(p.current!.spec);
    const product = spec.layers.find((l) => l.type === "product")!;
    if (product.type === "product") product.assetId = foreign;
    await expect(pipeline.editSpec(ws, userId, id, { baseRevisionId: p.current!.id, spec })).rejects.toMatchObject({ code: "INVALID" });
  }, 90_000);

  it("reports a provider failure and keeps the approved words", async () => {
    gemini.status = 401;
    const id = await designed(ws, 1);
    const p = await pipeline.getProject(ws, id);
    expect(p.project).toMatchObject({ status: "content", error: "The Gemini key was not accepted, or billing is off." });
    expect(p.job).toMatchObject({ status: "FAILED" });
    expect(p.project.content).toMatchObject({ headline: words.headline, approved: true });
  }, 60_000);

  it("replaces a background the vision check rejects, once, and still finishes", async () => {
    let n = 0;
    answers.vision = () => ({ checks: [{ check: "stray_text", verdict: n++ === 0 ? "fail" : "pass", note: "Letters on the wall." }] });
    const id = await designed(ws, 1);
    const p = await pipeline.getProject(ws, id);
    expect(p.current?.qa).toMatchObject({ status: "passed", backgroundsMade: 1 });
    expect(gemini.calls).toBe(2);
  }, 60_000);

  it("deletes an account that has designs", async () => {
    await designed(ws, 1);
    const { deleteAccount } = await import("../src/server/profile");
    await deleteAccount(userId, { confirm: "DELETE" });
    expect(await db.creativeProject.count()).toBe(0);
    expect(await db.workspace.count()).toBe(0);
  }, 60_000);
});
