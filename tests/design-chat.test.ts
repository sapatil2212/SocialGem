import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The /design chat without anything real: MuAPI is a fake fetch, Claude is canned answers and the
// database is a small in-memory stand-in. (tests/design-chat.live.test.ts does it for real.)

process.env.STORAGE_PATH = mkdtempSync(join(tmpdir(), "sg-chat-"));
process.env.MEDIA_PUBLIC_URL = "https://app.example.com/m";
process.env.MUAPI_API_KEY = "test-key";
delete process.env.MUAPI_BASE_URL;
delete process.env.GEMINI_API_KEY;

// ---------- Fake database ----------
type Row = Record<string, unknown> & { id: string };
const db = new Map<string, Row[]>();
let ids = 0;
const rows = (t: string) => db.get(t) ?? (db.set(t, []), db.get(t)!);
const matches = (row: Row, where: Record<string, unknown> = {}) =>
  Object.entries(where).every(([k, v]) => {
    if (v && typeof v === "object" && "in" in v) return (v as { in: unknown[] }).in.includes(row[k]);
    if (v && typeof v === "object" && "startsWith" in v) return String(row[k] ?? "").startsWith((v as { startsWith: string }).startsWith);
    if (v && typeof v === "object" && "lt" in v) return (row[k] as Date) < (v as { lt: Date }).lt;
    if (v && typeof v === "object") return true; // other ranges and relations: not needed here
    return k in row ? row[k] === v : v === null;
  });
const table = (t: string) => ({
  findFirst: async ({ where }: { where?: Record<string, unknown> } = {}) => withMedia(t, rows(t).find((r) => matches(r, where)) ?? null),
  findFirstOrThrow: async (a: { where?: Record<string, unknown> }) => (await table(t).findFirst(a))!,
  findUnique: async (a: { where?: Record<string, unknown> }) => table(t).findFirst(a),
  findMany: async ({ where }: { where?: Record<string, unknown> } = {}) => rows(t).filter((r) => matches(r, where)).map((r) => withMedia(t, r)!),
  count: async ({ where }: { where?: Record<string, unknown> } = {}) => rows(t).filter((r) => matches(r, where)).length,
  create: async ({ data }: { data: Record<string, unknown> }) => {
    const row = { id: `${t}${++ids}`, deletedAt: null, createdAt: new Date(), ...data } as Row;
    rows(t).push(row);
    return row;
  },
  update: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => Object.assign(rows(t).find((r) => matches(r, where))!, data),
  updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
    const hit = rows(t).filter((r) => matches(r, where));
    hit.forEach((r) => Object.assign(r, data));
    return { count: hit.length };
  },
  aggregate: async () => ({ _sum: { costUsd: rows(t).reduce((n, r) => n + Number(r.costUsd ?? 0), 0) } }),
});
const withMedia = (t: string, r: Row | null) => (r && t === "creativeAsset" ? { ...r, media: rows("mediaAsset").find((m) => m.id === r.mediaId) } : r);
vi.mock("@/lib/prisma", () => ({ prisma: new Proxy({}, { get: (_, t: string) => table(t) }) }));
vi.mock("@/server/plan", () => ({ aiAllowance: async () => ({ limit: 5, spent: 0, shared: false }) }));
// AI posts are tested against a real database in plan.test.ts.
vi.mock("@/server/credits", () => ({ withAiPost: (_actor: unknown, _kind: string, work: () => Promise<unknown>) => work() }));

// ---------- Fake Claude ----------
const askJson = vi.fn();
vi.mock("@/server/ai/client", async (original) => ({ ...(await original<typeof import("../src/server/ai/client")>()), askJson: (...a: unknown[]) => askJson(...a), claudeReady: () => true }));

// ---------- Fake MuAPI ----------
type Sent = { path: string; body: Record<string, unknown> | null };
const sent: Sent[] = [];
const muapi = { submit: 200, result: "completed" };
const picture = await sharp({ create: { width: 928, height: 1152, channels: 3, background: "#1f4d2b" } }).jpeg().toBuffer();
const realFetch = globalThis.fetch;
const fake = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
  if (url.host === "cdn.muapi.ai") return new Response(new Uint8Array(picture));
  if (url.host !== "api.muapi.ai") throw new Error(`unexpected call to ${url.host}`);
  sent.push({ path: url.pathname, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
  expect((init?.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
  if (url.pathname === "/api/v1/upload_file") return reply(200, { url: `https://cdn.muapi.ai/outputs/ref${sent.length}.jpg` });
  if (url.pathname.endsWith("/result")) return reply(200, { status: muapi.result, outputs: ["https://cdn.muapi.ai/outputs/made.jpg"] });
  return muapi.submit === 200 ? reply(200, { request_id: `req-${sent.length}`, status: "processing", cost: { amount_usd: 0.04 } }) : reply(muapi.submit, { detail: "no" });
};
const submits = () => sent.filter((s) => /^\/api\/v1\/(nano|ai-)/.test(s.path));

const { selectModel, payloadFor } = await import("../src/server/creative/providers/muapi-models");
const { POLL, runModel } = await import("../src/server/creative/providers/muapi-client");
const { compilePrompt, tidy } = await import("../src/server/creative/chat/art-director");
const { issuesFrom, missingWords } = await import("../src/server/creative/chat/evaluate");
const { chatSpec, logoBacking, logoBox, maskOriginal } = await import("../src/server/creative/chat/finish");
const { startTurn, turnInput } = await import("../src/server/creative/chat/turn");
const pipeline = await import("../src/server/creative/pipeline");
const { contextFrom } = await import("../src/server/creative/brand-context");
const { storeBytes } = await import("../src/server/storage");
const { designSpec } = await import("../src/server/creative/schema");
type Direction = import("../src/server/creative/chat/art-director").Direction;

POLL.everyMs = 1;
const ctx = contextFrom("Vanam", null, []);
const direction = (over: Partial<Direction> = {}): Direction => ({
  reply: "Here is your design.", action: "create", category: "product_advertisement", prompt: 'A woman with long black hair among ferns, bold headline "केसांची काळजी"', words: ["केसांची काळजी"],
  logoPlace: "top_left", logoSize: "small", productPlace: "right", references: [], caption: "Care.", hashtags: ["#care"], ...over,
});
const passing = { textSeen: ["केसांची", "काळजी"], checks: [], fix: "" };
const claude = { directions: [direction()], evaluations: [passing] as unknown[] };
const png = (w: number, h: number, body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)).png().toBuffer();

beforeEach(() => {
  db.clear();
  sent.length = 0;
  Object.assign(muapi, { submit: 200, result: "completed" });
  claude.directions = [direction()];
  claude.evaluations = [passing];
  askJson.mockReset();
  askJson.mockImplementation(async (_a: unknown, _t: string, system: string) => {
    if (system.includes("art director")) return claude.directions.length > 1 ? claude.directions.shift() : claude.directions[0];
    if (system.includes("quality reviewer")) return claude.evaluations.length > 1 ? claude.evaluations.shift() : claude.evaluations[0];
    if (system.includes("You plan a set of")) return { ideas: [{ title: "Herbs", angle: "Fresh herbs on slate." }, { title: "Morning", angle: "A woman combing her hair by a window." }] };
    throw new Error("unexpected prompt");
  });
  globalThis.fetch = fake as typeof fetch;
});
afterEach(() => void (globalThis.fetch = realFetch));

describe("MuAPI models and client", () => {
  it("picks the edit model when pictures are sent, and sends only the fields the model has", () => {
    const create = selectModel({ references: 0, width: 1080, height: 1350 });
    expect(create).toMatchObject({ aspectRatio: "4:5", resolution: "1k", usd: 0.04, model: { id: "nano-banana-2-1" } });
    expect(payloadFor(create, "p", [])).toEqual({ prompt: "p", aspect_ratio: "4:5", resolution: "1k", output_format: "jpg" });
    const edit = selectModel({ references: 2, width: 1080, height: 1920 });
    expect(edit).toMatchObject({ aspectRatio: "9:16", resolution: "2k", usd: 0.06, model: { id: "nano-banana-2-1-edit" } });
    expect(payloadFor(edit, "p", ["https://a/1.jpg"])).toMatchObject({ images_list: ["https://a/1.jpg"] });
  });
  it("submits, polls until done, downloads, and reports the real charge", async () => {
    const done = await runModel("nano-banana-2-1", { prompt: "x" });
    expect(done).toMatchObject({ costUsd: 0.04, requestId: "req-1" });
    expect(done.bytes.equals(picture)).toBe(true);
    expect(sent.map((s) => s.path)).toEqual(["/api/v1/nano-banana-2-1", "/api/v1/predictions/req-1/result"]);
  });
  it("tells apart a bad key, no credits and a failed job, and never resends an accepted job", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    muapi.submit = 401;
    await expect(runModel("nano-banana-2-1", {})).rejects.toMatchObject({ code: "AI_KEY", transient: false });
    muapi.submit = 402;
    await expect(runModel("nano-banana-2-1", {})).rejects.toMatchObject({ code: "AI_CREDITS" });
    Object.assign(muapi, { submit: 200, result: "failed" });
    await expect(runModel("nano-banana-2-1", {})).rejects.toMatchObject({ code: "IMAGE_REFUSED", transient: false, charged: 0.04 });
  });
});

describe("art direction, prompt and checks", () => {
  it("keeps an answer within what is possible", () => {
    expect(tidy(direction({ action: "edit" }), { hasPicture: false }).action).toBe("create");
    expect(tidy(direction({ action: "create", prompt: " " }), { hasPicture: false }).action).toBe("ask");
    expect(tidy(direction({ hashtags: ["# केसांची काळजी"] }), { hasPicture: false }).hashtags).toEqual(["#केसांचीकाळजी"]);
  });
  it("never lets the model draw the logo or the kept product, and quotes the exact words", () => {
    const p = compilePrompt({ direction: direction(), ctx, hasLogo: true, keepProduct: true, sent: ["style"], editing: false });
    expect(p).toContain("Draw no logo, brand mark or watermark anywhere");
    expect(p).toContain("top left corner area calm");
    expect(p).toContain("Do not draw the product");
    expect(p).toContain('Render exactly these words, spelled exactly as written, crisp and fully legible, and no other text: "केसांची काळजी".');
    expect(p).toContain("Attached picture 1 is style inspiration only");
    const blend = compilePrompt({ direction: direction({ words: [] }), ctx, hasLogo: false, keepProduct: false, sent: ["product"], editing: true });
    expect(blend).toContain("Attached picture 2 is the person's actual product");
    expect(blend).toContain("No text, letters or numbers");
  });
  it("compares the words it can read with the words asked for", () => {
    expect(missingWords(["केसांची काळजी", "Order now!"], ["केसांची", "काळजी", "ORDER NOW"])).toEqual([]);
    expect(missingWords(["सात्विक आणि शुद्ध"], ["मात्विक आणि शुद्ध"])).toEqual(["सात्विक आणि शुद्ध"]);
    expect(issuesFrom({ textSeen: ["SALE"], checks: [], fix: "" }, [])[0]).toMatchObject({ check: "wrong_text", severity: "error" });
    expect(issuesFrom({ textSeen: [], checks: [{ check: "balance", verdict: "unsure", note: "tight" }], fix: "" }, [])[0]).toMatchObject({ severity: "warning", fix: "review" });
  });
});

describe("finishing", () => {
  it("places logo and product as exact layers, never stretched", () => {
    const logo = { id: "l", role: "logo" as const, url: "", width: 420, height: 140, transparent: true, name: "Logo" };
    const product = { id: "p", role: "product" as const, url: "", width: 600, height: 900, transparent: false, name: "Oil" };
    const spec = chatSpec({ width: 1080, height: 1350, format: "ig_portrait", ctx, backgroundAssetId: "bg", prompt: "x", logo, logoPlace: "top_right", logoSize: "medium", product, productPlace: "left" });
    expect(designSpec.safeParse(spec).success).toBe(true);
    const l = spec.layers.find((x) => x.id === "logo")!;
    const p = spec.layers.find((x) => x.id === "product")!;
    expect(l.w / l.h).toBeCloseTo(3, 1);
    expect(l.x + l.w).toBe(1080 - spec.safeArea);
    expect(p.x).toBe(spec.safeArea);
    expect(p.type === "product" && p.card).toBeTruthy(); // not a cut-out: a clean card
  });
  it("adds a backing only when the logo would be invisible", async () => {
    const dark = await png(200, 80, `<circle cx="40" cy="40" r="36" fill="#102018"/>`);
    const onDark = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: "#0f1f14" } }).jpeg().toBuffer();
    const onPale = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: "#f4f1e8" } }).jpeg().toBuffer();
    const box = logoBox({ width: 1080, height: 1350, format: "ig_portrait", logoPlace: "top_left", logoSize: "small" }, { width: 200, height: 80 });
    expect(await logoBacking(onDark, dark, box, 1080, 1350)).toBe("#ffffff");
    expect(await logoBacking(onPale, dark, box, 1080, 1350)).toBeNull();
  });
  it("cuts out a product using only the remover's transparency, keeping the original pixels", async () => {
    const original = await png(100, 100, `<rect width="100" height="100" fill="#ffffff"/><rect x="20" y="20" width="60" height="60" fill="#1f4d2b"/>`);
    // The remover returns different colours; they must not be used.
    const remover = await png(100, 100, `<rect x="20" y="20" width="60" height="60" fill="#ff0000"/>`);
    const out = (await maskOriginal(original, remover))!;
    const at = async (x: number, y: number) => [...(await sharp(out).extract({ left: x, top: y, width: 1, height: 1 }).raw().toBuffer())];
    expect(await at(50, 50)).toEqual([31, 77, 43, 255]);
    expect((await at(5, 5))[3]).toBe(0);
    expect(await maskOriginal(original, original)).toBeNull(); // removes nothing: not usable
  });
});

// ---------- A whole turn ----------
const ws = { id: "w1", name: "Vanam", timezone: "Asia/Kolkata", externalUserId: "x", role: "OWNER" as const };
let key = 0;
const say = async (message: string, over: Record<string, unknown> = {}) => {
  const started = await startTurn(ws, "u1", turnInput.parse({ message, requestKey: `request-key-${++key}`, ...over }));
  await started.run!();
  return pipeline.getProject(ws, started.project.id);
};
const upload = async (bytes: Buffer, ext: "png" | "jpg") => {
  const name = await storeBytes(bytes, ext);
  const media = await table("mediaAsset").create({ data: { workspaceId: ws.id, objectKey: name, sourceUrl: `https://app.example.com/m/${name}`, mimeType: ext === "png" ? "image/png" : "image/jpeg", name } });
  return { id: media.id, url: `https://app.example.com/m/${name}` };
};

describe("a chat turn", () => {
  it("paints with MuAPI, pastes the real logo, checks the result and saves a version", async () => {
    const logo = await upload(await png(420, 140, `<circle cx="70" cy="70" r="56" fill="#c9a24a"/>`), "png");
    const p = await say("An ad for our hair oil with the headline", { logoUrl: logo.url });
    expect(p.mode).toBe("chat");
    expect(p.project.status).toBe("ready");
    expect(p.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(p.messages[1].revisionId).toBe(p.current!.id);
    expect(p.current!.qa).toMatchObject({ status: "passed" });
    expect(p.current!.spec.layers.map((l) => l.id)).toEqual(["background", "logo"]);
    expect(submits().map((s) => s.path)).toEqual(["/api/v1/nano-banana-2-1"]);
    expect(String(submits()[0].body!.prompt)).toContain("Draw no logo");
    expect(sent.some((s) => s.path === "/api/v1/upload_file")).toBe(false); // the logo is never sent to the model
    const brief = rows("creativeRevision")[0].brief as { image: Record<string, unknown> };
    expect(brief.image).toMatchObject({ model: "nano-banana-2-1", provider: "muapi", costUsd: 0.04, requestId: "req-1" });
    expect(rows("aiUsage").map((u) => Number(u.costUsd))).toEqual([0.04]);
  }, 30_000);

  it("changes the current picture by editing it, and rearranges without painting at all", async () => {
    const first = await say("An ad for our hair oil");
    sent.length = 0;
    claude.directions = [direction({ action: "edit", prompt: "Warmer golden light" })];
    const second = await say("warmer light", { projectId: first.project.id });
    expect(submits().map((s) => s.path)).toEqual(["/api/v1/nano-banana-2-1-edit"]);
    expect(submits()[0].body!.images_list).toHaveLength(1);
    expect(String(submits()[0].body!.prompt)).toMatch(/^Edit the first attached picture: Warmer golden light/);
    expect(second.current).toMatchObject({ number: 2, parentId: first.current!.id });

    sent.length = 0;
    claude.directions = [direction({ action: "layout" })];
    const third = await say("move the logo", { projectId: first.project.id });
    expect(sent).toEqual([]);
    expect(third.current!.number).toBe(3);
    expect((await pipeline.moveInHistory(ws, first.project.id, "undo")).current!.number).toBe(2);
  }, 30_000);

  it("corrects wrong wording once and keeps the better picture", async () => {
    claude.evaluations = [{ textSeen: ["केसाची काळजी"], checks: [], fix: "Correct the headline spelling." }, passing];
    const p = await say("An ad with a Marathi headline");
    expect(submits().map((s) => s.path)).toEqual(["/api/v1/nano-banana-2-1", "/api/v1/nano-banana-2-1-edit"]);
    expect(p.current!.qa).toMatchObject({ status: "passed", rounds: 2 });
    expect(p.current!.qa!.issues).toEqual([expect.objectContaining({ check: "wrong_text", fixed: true })]);
  }, 30_000);

  it("asks a question without painting anything", async () => {
    claude.directions = [direction({ action: "ask", reply: "Which product is it?", prompt: "" })];
    const p = await say("make a post");
    expect(sent).toEqual([]);
    expect(p.project.status).toBe("chat");
    expect(p.messages[1]).toMatchObject({ role: "assistant", text: "Which product is it?" });
  });

  it("reports a failure plainly and keeps the conversation", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    muapi.submit = 402;
    const p = await say("An ad for our hair oil");
    expect(p.project).toMatchObject({ status: "chat", error: "The MuAPI account is out of credits. Top it up at muapi.ai." });
    expect(p.job).toMatchObject({ status: "FAILED" });
    expect(p.current).toBeNull();
    expect(rows("aiUsage")).toEqual([]);
  }, 30_000);

  it("refuses another workspace's pictures and a logo that is not ours", async () => {
    await expect(startTurn(ws, "u1", turnInput.parse({ message: "post", requestKey: "request-key-x1", attachments: [{ mediaId: "someone-elses", role: "product" }] }))).rejects.toMatchObject({ code: "INVALID" });
    await expect(startTurn(ws, "u1", turnInput.parse({ message: "post", requestKey: "request-key-x2", logoUrl: "https://evil.example/logo.png" }))).rejects.toMatchObject({ code: "LOGO" });
  });
});

describe("several designs from one request", () => {
  const batch = async (over: Record<string, unknown> = {}) => {
    const { batchInput, startBatch } = await import("../src/server/creative/chat/batch");
    return startBatch(ws, "u1", batchInput.parse({ message: "Posts for our hair oil", count: 3, batchKey: "set-key-0001", ...over }));
  };

  it("fills the set to the number asked for, whatever the planner sends", async () => {
    const { tidyIdeas, batchInput } = await import("../src/server/creative/chat/batch");
    expect(tidyIdeas([{ title: "", angle: "One" }, { title: "x", angle: " " }], 3).map((i) => i.title)).toEqual(["Design 1", "Design 2", "Design 3"]);
    expect(batchInput.safeParse({ message: "post", count: 11, batchKey: "set-key-0001" }).success).toBe(false);
    expect(batchInput.safeParse({ message: "post", count: 3, batchKey: "has_under_score" }).success).toBe(false);
  });

  it("makes each one as its own design with its own idea, and shows them as a set", async () => {
    const { getBatch } = await import("../src/server/creative/chat/batch");
    const { run } = await batch();
    const waiting = await getBatch(ws.id, "set-key-0001");
    expect(waiting.designs.map((d) => [d.title, d.status, d.step])).toEqual([["Herbs", "designing", "Waiting its turn"], ["Morning", "designing", "Waiting its turn"], ["Design 3", "designing", "Waiting its turn"]]);
    await run!();
    const done = await getBatch(ws.id, "set-key-0001");
    expect(done.request).toBe("Posts for our hair oil");
    expect(done.designs.every((d) => d.status === "ready" && d.coverUrl && d.revisionId)).toBe(true);
    expect(submits()).toHaveLength(3);
    // The art director is told which one of the set it is making; the conversation shows only the request.
    const asked = askJson.mock.calls.filter((c) => String(c[2]).includes("art director")).map((c) => String(c[3]));
    expect(asked.some((p) => p.includes("number 1 of a set of 3") && p.includes("Fresh herbs on slate."))).toBe(true);
    const one = await pipeline.getProject(ws, done.designs[1].id);
    expect(one.messages[0].text).toBe("Posts for our hair oil");
  }, 60_000);

  it("keeps the others going when one fails, and never makes the same set twice", async () => {
    const { getBatch } = await import("../src/server/creative/chat/batch");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const first = claude.directions[0];
    askJson.mockImplementation(async (_a: unknown, _t: string, system: string, prompt: string) => {
      if (system.includes("You plan a set of")) return { ideas: [{ title: "A", angle: "a" }, { title: "B", angle: "BROKEN" }, { title: "C", angle: "c" }] };
      if (system.includes("art director")) {
        if (prompt.includes("BROKEN")) throw new Error("boom");
        return first;
      }
      return passing;
    });
    const { run } = await batch();
    await run!();
    const set = await getBatch(ws.id, "set-key-0001");
    expect(set.designs.map((d) => d.status)).toEqual(["ready", "chat", "ready"]);
    expect(set.designs[1].error).toBeTruthy();
    sent.length = 0;
    expect((await batch()).run).toBeNull();
    expect(sent).toEqual([]);
    expect(rows("creativeProject")).toHaveLength(3);
    await expect(getBatch("another-workspace", "set-key-0001")).rejects.toMatchObject({ status: 404 });
  }, 60_000);
});
