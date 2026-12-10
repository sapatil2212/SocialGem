import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// Media library folders: create, rename, delete, move. Always inside one workspace.
const url = process.env.TEST_DATABASE_URL ?? "";
const local = /^mysql:\/\/[^@]+@(127\.0\.0\.1|localhost):\d+\/\w+_test/.test(url);
const box = vi.hoisted(() => ({ user: null as null | { id: string; email: string } }));
vi.mock("next-auth/next", () => ({ getServerSession: async () => (box.user ? { user: box.user } : null) }));

describe.skipIf(!local)("media folders (local MySQL)", async () => {
  if (!local) return;
  process.env.DATABASE_URL = url;
  const db = new PrismaClient({ datasourceUrl: url });
  const foldersRoute = await import("../src/app/api/w/[wid]/media/folders/route");
  const moveRoute = await import("../src/app/api/w/[wid]/media/move/route");
  const mediaRoute = await import("../src/app/api/w/[wid]/media/route");

  type Side = { user: { id: string; email: string }; ws: string };
  let a: Side;
  let b: Side;

  const make = async (name: string, role: "OWNER" | "VIEWER" = "OWNER"): Promise<Side> => {
    const user = await db.user.create({ data: { email: `${name}@example.com`, emailVerified: new Date() } });
    const billing = await db.billingAccount.create({ data: { ownerUserId: user.id } });
    const ws = await db.workspace.create({ data: { name, billingAccountId: billing.id, members: { create: { userId: user.id, role } } } });
    return { user: { id: user.id, email: user.email! }, ws: ws.id };
  };
  const file = (ws: string, name: string, folder = "All Media", mimeType = "image/jpeg") =>
    db.mediaAsset.create({ data: { workspaceId: ws, sourceUrl: `https://cdn.example.com/${ws}/${name}`, name, mimeType, sizeBytes: 1, folder, status: "READY" } });

  type Handler = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
  const call = async (handler: Handler, method: string, ws: string, body?: object, query = "") => {
    const request = new Request(`http://app.test/api${query}`, { method, headers: { host: "app.test", origin: "http://app.test", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const response = await handler(request, { params: Promise.resolve({ wid: ws }) });
    return { status: response.status, json: await response.json() };
  };
  const listOf = async (ws: string) => (await call(foldersRoute.GET, "GET", ws)).json;
  const names = async (ws: string) => (await listOf(ws)).folders.map((f: { name: string }) => f.name);
  const folderOf = async (id: string) => (await db.mediaAsset.findUniqueOrThrow({ where: { id } })).folder;

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const t of ["AiUsage", "AiJob", "ContentIdea", "ContentPlan", "ContentResearch", "BrandProfile", "PublishAttempt", "PostTarget", "Post", "PostTag", "MediaFolder", "MediaAsset", "SocialAccount", "ConnectAttempt", "LedgerEntry", "WorkspaceMember", "Workspace", "BillingAccount", "Account", "VerificationToken", "RateLimit", "AuditLog", "User"]) await db.$executeRawUnsafe("DELETE FROM " + t);
    a = await make("alice");
    b = await make("bob");
    box.user = a.user;
  });
  afterAll(() => db.$disconnect());

  describe("creating", () => {
    it("makes a folder that is listed while empty", async () => {
      const made = await call(foldersRoute.POST, "POST", a.ws, { name: "  Summer   launch " });
      expect(made.status).toBe(200);
      expect(made.json.folder).toEqual({ name: "Summer launch", count: 0 });
      expect(await listOf(a.ws)).toMatchObject({ folders: [{ name: "Summer launch", count: 0 }], total: 0, unfiled: 0 });
    });
    it("refuses a duplicate, ignoring case, including folders that only exist through files", async () => {
      await call(foldersRoute.POST, "POST", a.ws, { name: "Logos" });
      expect((await call(foldersRoute.POST, "POST", a.ws, { name: "logos" })).json.code).toBe("FOLDER_EXISTS");
      await file(a.ws, "x.jpg", "Campaigns");
      expect((await call(foldersRoute.POST, "POST", a.ws, { name: "CAMPAIGNS" })).status).toBe(409);
      await file(a.ws, "ai.jpg", "AI images");
      expect((await call(foldersRoute.POST, "POST", a.ws, { name: "ai IMAGES" })).status).toBe(409);
    });
    it("refuses empty, long, reserved and odd names", async () => {
      for (const name of ["", "   ", "x".repeat(61), "a/b", "<b>", "All Media", "unfiled"]) {
        expect((await call(foldersRoute.POST, "POST", a.ws, { name })).status, name).toBe(400);
      }
      expect(await names(a.ws)).toEqual([]);
    });
    it("lets the same name exist in two workspaces", async () => {
      await call(foldersRoute.POST, "POST", a.ws, { name: "Logos" });
      box.user = b.user;
      expect((await call(foldersRoute.POST, "POST", b.ws, { name: "Logos" })).status).toBe(200);
    });
  });

  describe("renaming", () => {
    it("renames the folder and moves its files", async () => {
      const one = await file(a.ws, "1.jpg", "Old");
      const two = await file(a.ws, "2.jpg", "Old");
      const other = await file(a.ws, "3.jpg", "Keep");
      const res = await call(foldersRoute.PATCH, "PATCH", a.ws, { name: "Old", newName: "New" });
      expect(res.json).toMatchObject({ success: true, name: "New", moved: 2 });
      expect([await folderOf(one.id), await folderOf(two.id), await folderOf(other.id)]).toEqual(["New", "New", "Keep"]);
      expect(await names(a.ws)).toEqual(["Keep", "New"]);
    });
    it("renames an empty folder, and allows a change of case only", async () => {
      await call(foldersRoute.POST, "POST", a.ws, { name: "logos" });
      expect((await call(foldersRoute.PATCH, "PATCH", a.ws, { name: "logos", newName: "Logos" })).status).toBe(200);
      expect(await names(a.ws)).toEqual(["Logos"]);
    });
    it("refuses a name already in use and a missing folder", async () => {
      await call(foldersRoute.POST, "POST", a.ws, { name: "One" });
      await call(foldersRoute.POST, "POST", a.ws, { name: "Two" });
      expect((await call(foldersRoute.PATCH, "PATCH", a.ws, { name: "One", newName: "two" })).status).toBe(409);
      expect((await call(foldersRoute.PATCH, "PATCH", a.ws, { name: "Nope", newName: "Three" })).status).toBe(404);
      expect(await names(a.ws)).toEqual(["One", "Two"]);
    });
    it("renames and deletes the folders the app saves into, like any other", async () => {
      const ai = await file(a.ws, "ai.jpg", "AI images");
      await file(a.ws, "up.jpg", "Post Uploads");
      expect((await call(foldersRoute.PATCH, "PATCH", a.ws, { name: "AI images", newName: "Robots" })).json.moved).toBe(1);
      expect(await folderOf(ai.id)).toBe("Robots");
      expect((await call(foldersRoute.DELETE, "DELETE", a.ws, { name: "Post Uploads", files: "unfile" })).status).toBe(200);
      expect(await names(a.ws)).toEqual(["Robots"]);
    });
  });

  describe("deleting", () => {
    it("can move the files to unfiled", async () => {
      const one = await file(a.ws, "1.jpg", "Trip");
      const res = await call(foldersRoute.DELETE, "DELETE", a.ws, { name: "Trip", files: "unfile" });
      expect(res.json).toMatchObject({ deleted: 0, unfiled: 1, kept: 0 });
      expect(await folderOf(one.id)).toBe("All Media");
      expect(await names(a.ws)).toEqual([]);
      expect((await listOf(a.ws)).unfiled).toBe(1);
    });
    it("can delete the files, keeping any a waiting post still uses", async () => {
      const free = await file(a.ws, "free.jpg", "Trip");
      const used = await file(a.ws, "used.jpg", "Trip");
      const outside = await file(a.ws, "outside.jpg", "Other");
      const post = await db.post.create({ data: { workspaceId: a.ws, createdById: a.user.id, requestKey: "k1", caption: "hi", mediaId: used.id } });
      await db.postTarget.create({ data: { workspaceId: a.ws, postId: post.id, platform: "FACEBOOK", options: {}, status: "SCHEDULED" } });
      const res = await call(foldersRoute.DELETE, "DELETE", a.ws, { name: "Trip", files: "delete" });
      expect(res.json).toMatchObject({ deleted: 1, kept: 1 });
      const rows = await db.mediaAsset.findMany({ where: { id: { in: [free.id, used.id, outside.id] } } });
      const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
      expect(byId[free.id].deletedAt).not.toBeNull();
      expect(byId[used.id]).toMatchObject({ deletedAt: null, folder: "All Media" });
      expect(byId[outside.id]).toMatchObject({ deletedAt: null, folder: "Other" });
      expect(await names(a.ws)).toEqual(["Other"]);
    });
    it("deletes an empty folder and refuses a missing one", async () => {
      await call(foldersRoute.POST, "POST", a.ws, { name: "Empty" });
      expect((await call(foldersRoute.DELETE, "DELETE", a.ws, { name: "empty", files: "unfile" })).status).toBe(200);
      expect(await names(a.ws)).toEqual([]);
      expect((await call(foldersRoute.DELETE, "DELETE", a.ws, { name: "Gone", files: "unfile" })).status).toBe(404);
    });
  });

  describe("moving files", () => {
    it("moves files into a folder and back to unfiled", async () => {
      await call(foldersRoute.POST, "POST", a.ws, { name: "Logos" });
      const one = await file(a.ws, "1.jpg");
      const two = await file(a.ws, "2.mp4", "All Media", "video/mp4");
      expect((await call(moveRoute.POST, "POST", a.ws, { ids: [one.id, two.id], folder: "logos" })).json).toMatchObject({ moved: 2, folder: "Logos" });
      expect(await listOf(a.ws)).toMatchObject({ folders: [{ name: "Logos", count: 2 }], total: 2, unfiled: 0, images: 1, videos: 1 });
      expect((await call(moveRoute.POST, "POST", a.ws, { ids: [one.id], folder: "All Media" })).json.moved).toBe(1);
      expect(await folderOf(one.id)).toBe("All Media");
    });
    it("refuses a folder that does not exist", async () => {
      const one = await file(a.ws, "1.jpg");
      expect((await call(moveRoute.POST, "POST", a.ws, { ids: [one.id], folder: "Nowhere" })).status).toBe(404);
      expect(await folderOf(one.id)).toBe("All Media");
    });
    it("filters the library by folder and by unfiled", async () => {
      await file(a.ws, "in.jpg", "Logos");
      await file(a.ws, "loose.jpg");
      const pick = async (q: string) => (await call(mediaRoute.GET, "GET", a.ws, undefined, q)).json.assets.map((x: { name: string }) => x.name);
      expect(await pick("?folder=Logos")).toEqual(["in.jpg"]);
      expect(await pick("?folder=__unfiled")).toEqual(["loose.jpg"]);
      expect((await pick("")).sort()).toEqual(["in.jpg", "loose.jpg"]);
    });
  });

  describe("workspaces", () => {
    it("never touches another workspace's folders or files", async () => {
      await call(foldersRoute.POST, "POST", a.ws, { name: "Secret" });
      const mine = await file(a.ws, "mine.jpg", "Secret");
      box.user = b.user;
      // Not a member of alice's workspace: it looks like it does not exist.
      expect((await call(foldersRoute.GET, "GET", a.ws)).status).toBe(404);
      expect((await call(foldersRoute.PATCH, "PATCH", a.ws, { name: "Secret", newName: "Mine" })).status).toBe(404);
      expect((await call(foldersRoute.DELETE, "DELETE", a.ws, { name: "Secret", files: "delete" })).status).toBe(404);
      // In bob's own workspace, alice's folder and file don't exist.
      expect((await call(foldersRoute.PATCH, "PATCH", b.ws, { name: "Secret", newName: "Mine" })).status).toBe(404);
      await call(foldersRoute.POST, "POST", b.ws, { name: "Bob" });
      expect((await call(moveRoute.POST, "POST", b.ws, { ids: [mine.id], folder: "Bob" })).json.moved).toBe(0);
      expect(await folderOf(mine.id)).toBe("Secret");
      expect(await names(b.ws)).toEqual(["Bob"]);
    });
    it("lets viewers look but not change folders", async () => {
      const viewer = await make("vera");
      await db.workspaceMember.create({ data: { workspaceId: a.ws, userId: viewer.user.id, role: "VIEWER" } });
      await call(foldersRoute.POST, "POST", a.ws, { name: "Logos" });
      box.user = viewer.user;
      expect((await call(foldersRoute.GET, "GET", a.ws)).status).toBe(200);
      expect((await call(foldersRoute.POST, "POST", a.ws, { name: "Mine" })).status).toBe(403);
      expect((await call(foldersRoute.DELETE, "DELETE", a.ws, { name: "Logos", files: "unfile" })).status).toBe(403);
    });
    it("rejects requests from another site", async () => {
      const request = new Request("http://app.test/api", { method: "POST", headers: { host: "app.test", origin: "http://evil.test", "content-type": "application/json" }, body: JSON.stringify({ name: "X" }) });
      expect((await foldersRoute.POST(request, { params: Promise.resolve({ wid: a.ws }) })).status).toBe(403);
    });
  });
});
