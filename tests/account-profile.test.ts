import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Account settings: profile photo, changing the password, deleting the account,
// the notification bell and the AI usage meter.
const url = process.env.TEST_DATABASE_URL ?? "";
const local = /^mysql:\/\/[^@]+@(127\.0\.0\.1|localhost):\d+\/\w+_test/.test(url);
const box = vi.hoisted(() => ({ user: null as null | { id: string; email: string } }));
vi.mock("next-auth/next", () => ({ getServerSession: async () => (box.user ? { user: box.user } : null) }));

describe.skipIf(!local)("account settings (local MySQL)", async () => {
  if (!local) return;
  process.env.DATABASE_URL = url;
  process.env.NEXTAUTH_SECRET ||= "test-secret";
  const storage = mkdtempSync(join(tmpdir(), "sg-media-"));
  process.env.STORAGE_PATH = storage;
  process.env.MEDIA_PUBLIC_URL = "https://app.example.com/m";
  const db = new PrismaClient({ datasourceUrl: url });
  const { hashPassword, verifyPassword } = await import("../src/server/password");
  const photoRoute = await import("../src/app/api/me/photo/route");
  const passwordRoute = await import("../src/app/api/me/password/route");
  const deleteRoute = await import("../src/app/api/me/delete/route");
  const noticeRoute = await import("../src/app/api/w/[wid]/notifications/route");
  const usageRoute = await import("../src/app/api/w/[wid]/ai/usage/route");

  type Who = { user: { id: string; email: string }; ws: string; billing: string; account: string };
  const PASSWORD = "Correct horse 42!";

  const make = async (name: string, withPassword = true): Promise<Who> => {
    const user = await db.user.create({ data: { name, email: `${name}@example.com`, emailVerified: new Date(), passwordHash: withPassword ? await hashPassword(PASSWORD) : null } });
    const billing = await db.billingAccount.create({ data: { ownerUserId: user.id } });
    const ws = await db.workspace.create({ data: { name: `${name} brand`, billingAccountId: billing.id, members: { create: { userId: user.id, role: "OWNER" } } } });
    const account = await db.socialAccount.create({ data: { workspaceId: ws.id, platform: "FACEBOOK", name: `${name} page`, claimKey: `facebook:${name}` } });
    return { user: { id: user.id, email: user.email! }, ws: ws.id, billing: billing.id, account: account.id };
  };

  type Handler = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
  const call = async (handler: Handler, method: string, params: Record<string, string> = {}, body?: object | FormData) => {
    const form = body instanceof FormData;
    const headers: Record<string, string> = { host: "app.test", origin: "http://app.test" };
    if (body && !form) headers["content-type"] = "application/json";
    const request = new Request("http://app.test/api", { method, headers, body: form ? body : body ? JSON.stringify(body) : undefined });
    const response = await handler(request, { params: Promise.resolve(params) });
    return { status: response.status, json: await response.json() };
  };
  const png = async () => sharp({ create: { width: 400, height: 300, channels: 3, background: "#6d28d9" } }).png().toBuffer();
  const photoForm = async (bytes?: Buffer) => {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(bytes ?? (await png()))], "me.png", { type: "image/png" }));
    return form;
  };

  let a: Who;
  let b: Who;

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const t of ["AiUsage", "AiJob", "ContentIdea", "ContentPlan", "ContentResearch", "BrandProfile", "PublishAttempt", "PostTarget", "Post", "PostTag", "MediaFolder", "MediaAsset", "SocialAccount", "ConnectAttempt", "LedgerEntry", "Invoice", "Payment", "Subscription", "Notification", "WorkspaceMember", "Workspace", "BillingAccount", "Account", "VerificationToken", "RateLimit", "AuditLog", "User"]) await db.$executeRawUnsafe("DELETE FROM " + t);
    a = await make("alice");
    b = await make("bob");
    box.user = a.user;
  });
  afterAll(async () => {
    for (const t of ["Invoice", "Payment", "Subscription", "LedgerEntry"]) await db.$executeRawUnsafe("DELETE FROM " + t);
    await db.$disconnect();
    rmSync(storage, { recursive: true, force: true });
  });

  describe("profile photo", () => {
    it("stores a square photo, replaces it, and removes the old file", async () => {
      const first = await call(photoRoute.POST, "POST", {}, await photoForm());
      expect(first.status).toBe(200);
      expect(first.json.image).toMatch(/^https:\/\/app\.example\.com\/m\/[a-f0-9]{32}\.webp$/);
      const name = first.json.image.split("/").pop();
      const meta = await sharp(readFileSync(join(storage, name))).metadata();
      expect([meta.width, meta.height, meta.format]).toEqual([256, 256, "webp"]);
      expect((await db.user.findUniqueOrThrow({ where: { id: a.user.id } })).image).toBe(first.json.image);

      const second = await call(photoRoute.POST, "POST", {}, await photoForm());
      expect(existsSync(join(storage, name))).toBe(false);
      expect(existsSync(join(storage, second.json.image.split("/").pop()))).toBe(true);

      expect((await call(photoRoute.DELETE, "DELETE")).json.image).toBeNull();
      expect(existsSync(join(storage, second.json.image.split("/").pop()))).toBe(false);
      expect((await db.user.findUniqueOrThrow({ where: { id: a.user.id } })).image).toBeNull();
    });
    it("refuses files that are not photos, and anyone signed out", async () => {
      expect((await call(photoRoute.POST, "POST", {}, await photoForm(Buffer.from("<svg></svg>")))).status).toBe(415);
      box.user = null;
      expect((await call(photoRoute.POST, "POST", {}, await photoForm())).status).toBe(401);
    });
  });

  describe("changing the password", () => {
    it("needs the right current password and two matching new ones", async () => {
      expect((await call(passwordRoute.POST, "POST", {}, { current: "nope", password: "Brand new pass 7", confirm: "Brand new pass 7" })).json.code).toBe("PASSWORD");
      expect((await call(passwordRoute.POST, "POST", {}, { current: PASSWORD, password: "Brand new pass 7", confirm: "Brand new pass 8" })).json.fields.confirm).toBeTruthy();
      expect((await call(passwordRoute.POST, "POST", {}, { current: PASSWORD, password: "short", confirm: "short" })).status).toBe(400);
    });
    it("saves the new password and ends every session", async () => {
      const before = await db.user.findUniqueOrThrow({ where: { id: a.user.id } });
      expect((await call(passwordRoute.POST, "POST", {}, { current: PASSWORD, password: "Brand new pass 7", confirm: "Brand new pass 7" })).status).toBe(200);
      const after = await db.user.findUniqueOrThrow({ where: { id: a.user.id } });
      expect(await verifyPassword("Brand new pass 7", after.passwordHash)).toBe(true);
      expect(after.sessionVersion).toBe(before.sessionVersion + 1);
    });
    it("tells a Google-only account it has no password", async () => {
      const g = await make("gina", false);
      box.user = g.user;
      expect((await call(passwordRoute.POST, "POST", {}, { current: "x", password: "Brand new pass 7", confirm: "Brand new pass 7" })).json.code).toBe("NO_PASSWORD");
    });
  });

  describe("deleting the account", () => {
    const fill = async (w: Who) => {
      const media = await db.mediaAsset.create({ data: { workspaceId: w.ws, sourceUrl: `https://cdn.example.com/${w.ws}.jpg`, name: "x", mimeType: "image/jpeg", sizeBytes: 1, status: "READY" } });
      const post = await db.post.create({ data: { workspaceId: w.ws, createdById: w.user.id, requestKey: `k-${w.ws}`, caption: "hi", mediaId: media.id } });
      const target = await db.postTarget.create({ data: { workspaceId: w.ws, postId: post.id, platform: "FACEBOOK", socialAccountId: w.account, options: {}, status: "PUBLISHED" } });
      await db.publishAttempt.create({ data: { targetId: target.id, number: 1 } });
      await db.contentPlan.create({ data: { workspaceId: w.ws, title: "p", goal: "", strategy: "s", startDay: "2026-12-01", days: 7, platforms: ["facebook"], ideas: { create: { position: 0, scheduledAt: new Date(), platforms: [], format: "text", pillar: "p", topic: "t", angle: "a", mediaId: media.id } } } });
      await db.mediaFolder.create({ data: { workspaceId: w.ws, name: "Logos" } });
      await db.postTag.create({ data: { workspaceId: w.ws, name: "promo" } });
      await db.aiUsage.create({ data: { workspaceId: w.ws, userId: w.user.id, provider: "anthropic", model: "m", task: "write", costUsd: "0.01" } });
      await db.notification.create({ data: { userId: w.user.id, workspaceId: w.ws, type: "t", data: {}, dedupeKey: `n-${w.ws}` } });
    };
    const counts = (ws: string) =>
      Promise.all([db.post.count({ where: { workspaceId: ws } }), db.mediaAsset.count({ where: { workspaceId: ws } }), db.socialAccount.count({ where: { workspaceId: ws } }), db.contentIdea.count({ where: { workspaceId: ws } }), db.workspace.count({ where: { id: ws } })]);

    it("shows what will go before asking", async () => {
      await fill(a);
      expect((await call(deleteRoute.GET, "GET")).json).toEqual({ workspaces: ["alice brand"], posts: 1, media: 1, channels: 1, joined: 0 });
    });
    it("needs DELETE typed and the password, and changes nothing otherwise", async () => {
      await fill(a);
      expect((await call(deleteRoute.POST, "POST", {}, { confirm: "delete me" })).json.code).toBe("CONFIRM");
      expect((await call(deleteRoute.POST, "POST", {}, { confirm: "DELETE", password: "wrong" })).json.code).toBe("PASSWORD");
      expect(await counts(a.ws)).toEqual([1, 1, 1, 1, 1]);
    });
    it("removes the account and everything it owns, and leaves other people's work alone", async () => {
      await fill(a);
      await fill(b);
      // Alice also helps in Bob's workspace.
      await db.workspaceMember.create({ data: { workspaceId: b.ws, userId: a.user.id, role: "EDITOR" } });
      const res = await call(deleteRoute.POST, "POST", {}, { confirm: "delete", password: PASSWORD });
      expect(res.json).toMatchObject({ deleted: true, keptBillingRecords: false });
      expect(await counts(a.ws)).toEqual([0, 0, 0, 0, 0]);
      expect(await db.user.count({ where: { id: a.user.id } })).toBe(0);
      expect(await db.billingAccount.count({ where: { id: a.billing } })).toBe(0);
      expect(await db.notification.count({ where: { userId: a.user.id } })).toBe(0);
      expect(await counts(b.ws)).toEqual([1, 1, 1, 1, 1]);
      expect(await db.workspaceMember.count({ where: { workspaceId: b.ws } })).toBe(1);
      expect(await db.auditLog.count({ where: { action: "user.deleted_self", entityId: a.user.id } })).toBe(1);
    });
    it("deletes a Google-only account with the typed confirmation alone", async () => {
      const g = await make("gina", false);
      box.user = g.user;
      expect((await call(deleteRoute.POST, "POST", {}, { confirm: "DELETE" })).status).toBe(200);
      expect(await db.user.count({ where: { id: g.user.id } })).toBe(0);
    });
    it("keeps payments as an anonymous record, and refuses while a paid plan is running", async () => {
      await db.subscription.create({ data: { billingAccountId: a.billing, provider: "RAZORPAY", providerRef: "sub_1", planKey: "pro", planSnapshot: {}, status: "ACTIVE", periodStart: new Date(), periodEnd: new Date(Date.now() + 864e5) } });
      expect((await call(deleteRoute.POST, "POST", {}, { confirm: "DELETE", password: PASSWORD })).json.code).toBe("SUBSCRIBED");
      await db.subscription.updateMany({ data: { status: "CANCELLED" } });
      await db.payment.create({ data: { billingAccountId: a.billing, provider: "RAZORPAY", providerRef: "pay_1", amountMinor: 49900, currency: "INR", status: "PAID", planKey: "pro" } });
      const res = await call(deleteRoute.POST, "POST", {}, { confirm: "DELETE", password: PASSWORD });
      expect(res.json.keptBillingRecords).toBe(true);
      const ghost = await db.user.findUniqueOrThrow({ where: { id: a.user.id } });
      expect(ghost).toMatchObject({ email: null, name: "Deleted user", passwordHash: null });
      expect(ghost.disabledAt).not.toBeNull();
      expect(await db.payment.count({ where: { billingAccountId: a.billing } })).toBe(1);
      expect(await db.workspace.count({ where: { id: a.ws } })).toBe(0);
    });
  });

  describe("notifications", () => {
    const published = async (w: Who, status: "PUBLISHED" | "FAILED" = "PUBLISHED") => {
      const post = await db.post.create({ data: { workspaceId: w.ws, createdById: w.user.id, requestKey: `r-${Math.random()}`, caption: "Fresh bread today" } });
      return db.postTarget.create({ data: { workspaceId: w.ws, postId: post.id, platform: "FACEBOOK", socialAccountId: w.account, options: {}, status, publishedAt: status === "PUBLISHED" ? new Date() : null, errorMessage: status === "FAILED" ? "Token expired" : null } });
    };

    it("lists what happened once, and marks it read", async () => {
      await published(a);
      await published(a, "FAILED");
      await db.socialAccount.update({ where: { id: a.account }, data: { status: "NEEDS_RECONNECT" } });
      const first = await call(noticeRoute.GET, "GET", { wid: a.ws });
      expect(first.json.unread).toBe(3);
      expect(first.json.items.map((n: { data: { kind: string } }) => n.data.kind).sort()).toEqual(["failed", "published", "reconnect"]);
      expect((await call(noticeRoute.GET, "GET", { wid: a.ws })).json.items).toHaveLength(3);

      const one = first.json.items[0].id;
      expect((await call(noticeRoute.POST, "POST", { wid: a.ws }, { ids: [one] })).json.marked).toBe(1);
      expect((await call(noticeRoute.GET, "GET", { wid: a.ws })).json.unread).toBe(2);
      expect((await call(noticeRoute.POST, "POST", { wid: a.ws }, {})).json.marked).toBe(2);
      expect((await call(noticeRoute.GET, "GET", { wid: a.ws })).json.unread).toBe(0);
    });
    it("keeps read and unread per person, lets viewers clear theirs, and hides other workspaces", async () => {
      await published(a);
      const vera = await db.user.create({ data: { email: "vera@example.com", emailVerified: new Date() } });
      await db.workspaceMember.create({ data: { workspaceId: a.ws, userId: vera.id, role: "VIEWER" } });
      await call(noticeRoute.POST, "POST", { wid: a.ws }, {});
      box.user = { id: vera.id, email: vera.email! };
      expect((await call(noticeRoute.GET, "GET", { wid: a.ws })).json.unread).toBe(1);
      expect((await call(noticeRoute.POST, "POST", { wid: a.ws }, {})).status).toBe(200);
      box.user = b.user;
      expect((await call(noticeRoute.GET, "GET", { wid: a.ws })).status).toBe(404);
      expect((await call(noticeRoute.GET, "GET", { wid: b.ws })).json.items).toHaveLength(0);
    });
  });

  describe("AI usage meter", () => {
    it("adds up this month for this workspace only", async () => {
      const row = { provider: "anthropic", model: "m", task: "write", inputTokens: 1000, outputTokens: 500, costUsd: "0.25" };
      await db.aiUsage.create({ data: { ...row, workspaceId: a.ws, userId: a.user.id } });
      await db.aiUsage.create({ data: { ...row, workspaceId: a.ws, userId: a.user.id, task: "strategy", costUsd: "0.50", images: 2 } });
      await db.aiUsage.create({ data: { ...row, workspaceId: a.ws, userId: a.user.id, createdAt: new Date(Date.now() - 62 * 864e5) } });
      await db.aiUsage.create({ data: { ...row, workspaceId: b.ws, userId: b.user.id, costUsd: "3" } });
      const res = (await call(usageRoute.GET, "GET", { wid: a.ws })).json;
      expect(res).toMatchObject({ spent: 0.75, tokens: 3000, images: 2, calls: 2 });
      expect(res.tasks.map((t: { task: string }) => t.task)).toEqual(["strategy", "write"]);
      box.user = b.user;
      expect((await call(usageRoute.GET, "GET", { wid: a.ws })).status).toBe(404);
    });
  });
});
