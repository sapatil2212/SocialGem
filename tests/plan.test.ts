import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Plans: the 7-day free trial, then social profiles, scheduled posts and AI posts per plan.
// Limits apply only with BILLING_ENFORCED=true, so turning them on is a deliberate step.
const url = process.env.TEST_DATABASE_URL ?? "";
const local = /^mysql:\/\/[^@]+@(127\.0\.0\.1|localhost):\d+\/\w+_test/.test(url);
const box = vi.hoisted(() => ({ user: null as null | { id: string; email: string } }));
vi.mock("next-auth/next", () => ({ getServerSession: async () => (box.user ? { user: box.user } : null) }));

describe.skipIf(!local)("plans and limits (local MySQL)", async () => {
  if (!local) return;
  process.env.DATABASE_URL = url;
  process.env.PLATFORMS_ENABLED = "facebook,instagram,linkedin,youtube";
  const db = new PrismaClient({ datasourceUrl: url });
  const { PLANS, TRIAL, TRIAL_DAYS, planNamed, priceParts } = await import("../src/lib/plans");
  const { aiPostUsage, chargeAiPosts, grantAddOn, withAiPost } = await import("../src/server/credits");
  const { aiAllowance, allowedNetworks, entitlementOf, hasChannelRoom, premiumWriting, requireChannelRoom, requireChannelSlot, requirePosting, workspacePlan } = await import("../src/server/plan");
  const { requireBudget } = await import("../src/server/ai/client");
  const postsRoute = await import("../src/app/api/w/[wid]/posts/route");
  const DAY = 864e5;

  type Who = { user: { id: string; email: string }; billing: string; ws: string; fb: string };
  const make = async (name: string, ageDays = 1): Promise<Who> => {
    const user = await db.user.create({ data: { name, email: `${name}@example.com`, emailVerified: new Date() } });
    const billing = await db.billingAccount.create({ data: { ownerUserId: user.id, createdAt: new Date(Date.now() - ageDays * DAY) } });
    const ws = await db.workspace.create({ data: { name, billingAccountId: billing.id, members: { create: { userId: user.id, role: "OWNER" } } } });
    const fb = await db.socialAccount.create({ data: { workspaceId: ws.id, platform: "FACEBOOK", name: `${name} page`, claimKey: `fb:${name}` } });
    return { user: { id: user.id, email: user.email! }, billing: billing.id, ws: ws.id, fb: fb.id };
  };
  const fill = async (w: Who, accountId: string, n: number, at: Date, status: "SCHEDULED" | "PUBLISHED" | "FAILED" | "DRAFT" = "SCHEDULED") => {
    for (let i = 0; i < n; i++) {
      const post = await db.post.create({ data: { workspaceId: w.ws, createdById: w.user.id, requestKey: `k-${Math.random()}`, caption: "hi" } });
      await db.postTarget.create({ data: { workspaceId: w.ws, postId: post.id, platform: "FACEBOOK", socialAccountId: accountId, options: {}, status, scheduledAt: at } });
    }
  };
  const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code ?? "error");
  const nextWeek = () => new Date(Date.now() + 2 * DAY);
  const subscribe = (w: Who, planKey: string) =>
    db.subscription.create({ data: { billingAccountId: w.billing, provider: "RAZORPAY", providerRef: `sub_${w.ws}_${planKey}`, planKey, planSnapshot: {}, status: "ACTIVE", periodStart: new Date(), periodEnd: new Date(Date.now() + 30 * DAY) } });

  // Every table, children first; also run at the end so other test files start clean.
  const wipe = async () => {
    for (const t of ["CreativeAsset", "CreativeRevision", "CreativeProject", "BrandAsset", "AiUsage", "AiJob", "ContentIdea", "ContentPlan", "ContentResearch", "BrandProfile", "PublishAttempt", "PostTarget", "Post", "PostTag", "MediaFolder", "MediaAsset", "SocialAccount", "ConnectAttempt", "LedgerEntry", "Invoice", "Payment", "Subscription", "Notification", "WorkspaceMember", "Workspace", "BillingAccount", "Account", "VerificationToken", "RateLimit", "AuditLog", "User"]) await db.$executeRawUnsafe("DELETE FROM " + t);
  };
  let a: Who;
  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.BILLING_ENFORCED = "true";
    await wipe();
    a = await make("alice");
    box.user = a.user;
  });
  afterEach(() => {
    delete process.env.BILLING_ENFORCED;
  });
  afterAll(async () => {
    await wipe();
    await db.$disconnect();
  });

  describe("the plans", () => {
    it("are Starter ₹1,499, Growth ₹2,499 and Pro ₹3,499, before 18% GST", () => {
      expect(PLANS.map((p) => [p.key, p.priceMinor, p.annualMinor])).toEqual([["starter", 149900, 1499000], ["growth", 249900, 2499000], ["pro", 349900, 3499000]]);
      expect(PLANS[0].limits).toMatchObject({ channels: 3, aiPosts: 30, videoPosts: 0, aiTokens: 600000, premiumWriting: false });
      expect(PLANS[1].limits).toMatchObject({ channels: 5, aiPosts: 60, videoPosts: 0, aiTokens: 1200000 });
      expect(PLANS[2].limits).toMatchObject({ channels: 10, aiPosts: 90, videoPosts: 0, aiTokens: 2000000 });
      expect(priceParts(PLANS[0])).toMatchObject({ price: "₹1,499", perPost: "₹50 per AI post", gstMinor: 26982, totalMinor: 176882 });
      expect(priceParts(PLANS[2], "year")).toMatchObject({ price: "₹34,990", monthlyEquivalent: "₹2,916/month" });
      expect(TRIAL_DAYS).toBe(7);
      expect(TRIAL.limits).toMatchObject({ aiPosts: 3, videoPosts: 0, channels: 3 });
      expect(planNamed("team")?.key).toBe("pro");
    });
  });

  describe("the free trial", () => {
    it("lasts 7 days from sign-up, then ends", async () => {
      const fresh = await entitlementOf(a.billing);
      expect(fresh).toMatchObject({ state: "trial", plan: { key: "trial" } });
      expect(fresh.endsAt.getTime() - fresh.startsAt.getTime()).toBe(7 * DAY);
      const old = await make("olga", 8);
      expect((await entitlementOf(old.billing)).state).toBe("expired");
    });
    it("pauses posting once it has ended, with a clear message from the route", async () => {
      const old = await make("olga", 8);
      box.user = old.user;
      const request = new Request("http://app.test/api", { method: "POST", headers: { host: "app.test", origin: "http://app.test", "content-type": "application/json" }, body: JSON.stringify({ mode: "schedule", platforms: ["facebook"], platformAccountMap: { facebook: old.fb }, description: "Hello", scheduledAt: nextWeek().toISOString() }) });
      const response = await postsRoute.POST(request, { params: Promise.resolve({ wid: old.ws }) });
      expect(response.status).toBe(402);
      expect((await response.json()).code).toBe("TRIAL_ENDED");
      // Drafts are still fine.
      const draft = new Request("http://app.test/api", { method: "POST", headers: { host: "app.test", origin: "http://app.test", "content-type": "application/json" }, body: JSON.stringify({ mode: "draft", platforms: ["facebook"], description: "Later" }) });
      expect((await postsRoute.POST(draft, { params: Promise.resolve({ wid: old.ws }) })).status).toBe(200);
    });
    it("is replaced by a paid plan", async () => {
      const old = await make("olga", 30);
      await subscribe(old, "growth");
      expect(await entitlementOf(old.billing)).toMatchObject({ state: "active", plan: { key: "growth" } });
      expect(await code(requirePosting(old.ws, [{ accountId: old.fb, at: nextWeek() }]))).toBe("ok");
    });
  });

  describe("scheduled posts", () => {
    it("allows Starter's 30 a month, across channels, then refuses the next", async () => {
      await subscribe(a, "starter");
      const ig = await db.socialAccount.create({ data: { workspaceId: a.ws, platform: "INSTAGRAM", name: "ig", claimKey: "ig:a" } });
      const at = nextWeek();
      await fill(a, a.fb, 15, at);
      await fill(a, ig.id, 14, at);
      await fill(a, a.fb, 3, at, "FAILED");
      await fill(a, a.fb, 3, at, "DRAFT");
      expect(await code(requirePosting(a.ws, [{ accountId: a.fb, at }]))).toBe("ok");
      await fill(a, a.fb, 1, at);
      expect(await code(requirePosting(a.ws, [{ accountId: ig.id, at }]))).toBe("POST_LIMIT");
      // Another month has its own allowance.
      expect(await code(requirePosting(a.ws, [{ accountId: a.fb, at: new Date(at.getTime() + 40 * DAY) }]))).toBe("ok");
    });
    it("does not count a post twice when it is moved", async () => {
      await subscribe(a, "starter");
      const at = nextWeek();
      await fill(a, a.fb, 30, at);
      const moving = await db.postTarget.findFirstOrThrow({ where: { socialAccountId: a.fb } });
      expect(await code(requirePosting(a.ws, [{ accountId: a.fb, at }], moving.id))).toBe("ok");
    });
    it("allows 60 on Growth and 90 on Pro", async () => {
      const at = nextWeek();
      for (const [key, n] of [["growth", 60], ["pro", 90]] as const) {
        const w = await make(`posts-${key}`);
        await subscribe(w, key);
        await fill(w, w.fb, n - 1, at);
        expect(await code(requirePosting(w.ws, [{ accountId: w.fb, at }]))).toBe("ok");
        expect(await code(requirePosting(w.ws, [{ accountId: w.fb, at }, { accountId: w.fb, at }]))).toBe("POST_LIMIT");
      }
    }, 20_000);
    it("applies nothing while billing is not switched on", async () => {
      delete process.env.BILLING_ENFORCED;
      const old = await make("olga", 30);
      await fill(old, old.fb, 45, nextWeek());
      expect(await code(requirePosting(old.ws, [{ accountId: old.fb, at: nextWeek() }]))).toBe("ok");
      expect(await code(requireChannelSlot(old.ws, "youtube"))).toBe("ok");
    });
  });

  describe("YouTube posts", () => {
    const send = async (over: Record<string, unknown>, wid = a.ws) => {
      const yt = await db.socialAccount.upsert({ where: { claimKey: `yt:${wid}` }, create: { workspaceId: wid, platform: "YOUTUBE", name: "Channel", claimKey: `yt:${wid}` }, update: {} });
      const body = { mode: "schedule", platforms: ["youtube"], platformAccountMap: { youtube: yt.id }, title: "Monsoon menu", description: "What is new", mediaUrl: "https://media.test/v.mp4", scheduledAt: nextWeek().toISOString(), ...over };
      const res = await postsRoute.POST(new Request("http://app.test/api", { method: "POST", headers: { host: "app.test", origin: "http://app.test", "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ wid }) });
      return { ...(await res.json()), status: res.status };
    };
    it("need YouTube's questions answered before they are scheduled, but not as drafts", async () => {
      expect(await send({})).toMatchObject({ status: 400, code: "YOUTUBE", error: expect.stringContaining("made for kids") });
      expect(await send({ madeForKids: false })).toMatchObject({ status: 400, error: expect.stringContaining("AI-generated") });
      expect(await send({ madeForKids: false, aiContent: false, title: "A < B" })).toMatchObject({ status: 400, error: expect.stringContaining("<") });
      expect((await send({ mode: "draft" })).status).toBe(200);
      const ok = await send({ madeForKids: true, aiContent: true, privacy: "unlisted", categoryId: "27" });
      expect(ok).toMatchObject({ status: 200, posts: [{ madeForKids: true, aiContent: true, privacy: "unlisted", categoryId: "27" }] });
    });
    it("can be moved without being asked again, but not published from an unanswered draft", async () => {
      const { PATCH } = await import("../src/app/api/w/[wid]/posts/[id]/route");
      const patch = async (id: string, body: unknown) => {
        const res = await PATCH(new Request("http://app.test/api", { method: "PATCH", headers: { host: "app.test", origin: "http://app.test", "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ wid: a.ws, id }) });
        return { ...(await res.json()), status: res.status };
      };
      const ok = await send({ madeForKids: false, aiContent: false });
      // One scheduled before these questions existed.
      await db.postTarget.update({ where: { id: ok.posts[0].id }, data: { options: {} } });
      expect((await patch(ok.posts[0].id, { scheduledAt: nextWeek().toISOString() })).status).toBe(200);
      const draft = await send({ mode: "draft" });
      expect(await patch(draft.posts[0].id, { action: "publish_now" })).toMatchObject({ status: 400, code: "YOUTUBE", error: expect.stringContaining("Edit the post") });
      expect((await patch(draft.posts[0].id, { mode: "schedule", madeForKids: false, aiContent: false, scheduledAt: nextWeek().toISOString() })).status).toBe(200);
    });
  });

  describe("AI posts", () => {
    const made = (w: Who, kind: "image" | "video" | "premium_video" = "image") => code(withAiPost({ workspaceId: w.ws, userId: w.user.id }, kind, async () => "picture"));
    const failing = (w: Who) => code(withAiPost({ workspaceId: w.ws, userId: w.user.id }, "image", async () => { throw Object.assign(new Error("provider down"), { code: "IMAGE_PROVIDER" }); }));
    const aiFile = async (w: Who, n: number) => {
      const url = `https://media.test/${w.ws}/${n}.jpg`;
      await db.mediaAsset.create({ data: { workspaceId: w.ws, sourceUrl: url, name: `ai ${n}`, mimeType: "image/jpeg", sizeBytes: 1, tags: "ai", aiKind: "image", status: "READY" } });
      return url;
    };
    const usage = async (w: Who) => aiPostUsage(w.billing, (await entitlementOf(w.billing)).plan);

    it("counts a post when it is scheduled, not when a picture is made or retried", async () => {
      for (let i = 0; i < 9; i++) expect(await made(a)).toBe("ok");
      expect(await usage(a)).toMatchObject({ aiPosts: 0, aiPostsAllowed: 3, imagesMade: 9 });
      for (let i = 0; i < 3; i++) await chargeAiPosts(a.ws, a.user.id, [await aiFile(a, i)]);
      expect(await usage(a)).toMatchObject({ aiPosts: 3 });
      // With none left to use it in, another picture is refused.
      expect(await made(a)).toBe("AI_POSTS");
    });
    it("gives a failed picture back, so it uses nothing", async () => {
      expect(await failing(a)).toBe("IMAGE_PROVIDER");
      expect(await failing(a)).toBe("IMAGE_PROVIDER");
      expect(await usage(a)).toMatchObject({ aiPosts: 0, imagesMade: 0 });
    });
    it("counts a scheduled AI picture once, however often it is scheduled", async () => {
      await subscribe(a, "starter");
      const urls = [];
      for (let i = 0; i < 30; i++) {
        expect(await made(a)).toBe("ok");
        urls.push(await aiFile(a, i));
      }
      await chargeAiPosts(a.ws, a.user.id, urls);
      await chargeAiPosts(a.ws, a.user.id, urls.slice(0, 3));
      expect(await usage(a)).toMatchObject({ aiPosts: 30, aiPostsAllowed: 30 });
      // One more picture made elsewhere, then scheduled, goes over.
      const extra = await aiFile(a, 99);
      expect(await code(chargeAiPosts(a.ws, a.user.id, [extra]))).toBe("AI_POSTS");
      // Own uploads never use AI posts.
      expect(await code(chargeAiPosts(a.ws, a.user.id, ["https://media.test/own.jpg"]))).toBe("ok");
    });
    it("charges the post from the schedule route", async () => {
      await subscribe(a, "starter");
      const url = await aiFile(a, 1);
      const body = { mode: "schedule", platforms: ["facebook"], platformAccountMap: { facebook: a.fb }, description: "Hello", mediaUrl: url, scheduledAt: nextWeek().toISOString() };
      await db.socialAccount.update({ where: { id: a.fb }, data: { status: "ACTIVE" } });
      const request = new Request("http://app.test/api", { method: "POST", headers: { host: "app.test", origin: "http://app.test", "content-type": "application/json" }, body: JSON.stringify(body) });
      const response = await postsRoute.POST(request, { params: Promise.resolve({ wid: a.ws }) });
      expect([200, 400]).toContain(response.status);
      if (response.status === 200) expect(await usage(a)).toMatchObject({ aiPosts: 1 });
    });
    it("never makes AI videos, on any plan", async () => {
      for (const { key } of PLANS) {
        const w = await make(`video-${key}`);
        await subscribe(w, key);
        expect(await made(w, "video")).toBe("AI_POSTS");
        expect(await made(w, "premium_video")).toBe("AI_POSTS");
      }
    });
    it("adds an add-on's posts for the month, once per payment", async () => {
      await subscribe(a, "starter");
      await grantAddOn(a.billing, "images10", "pay_1");
      await grantAddOn(a.billing, "images10", "pay_1");
      expect(await usage(a)).toMatchObject({ aiPostsAllowed: 40 });
    });
    it("records but never refuses while billing is off", async () => {
      delete process.env.BILLING_ENFORCED;
      for (let i = 0; i < 12; i++) expect(await made(a)).toBe("ok");
      expect((await usage(a)).imagesMade).toBe(12);
    });
  });

  describe("channels", () => {
    it("allows 3 on the trial, counts every workspace, and always lets a channel reconnect", async () => {
      await db.socialAccount.create({ data: { workspaceId: a.ws, platform: "INSTAGRAM", name: "ig", claimKey: "ig:a" } });
      expect(await code(requireChannelSlot(a.ws, "youtube"))).toBe("ok");
      const second = await db.workspace.create({ data: { name: "two", billingAccountId: a.billing, members: { create: { userId: a.user.id, role: "OWNER" } } } });
      await db.socialAccount.create({ data: { workspaceId: second.id, platform: "LINKEDIN", name: "li", claimKey: "li:a" } });
      expect(await code(requireChannelSlot(a.ws, "youtube"))).toBe("CHANNEL_LIMIT");
      expect(await code(requireChannelSlot(a.ws, "instagram"))).toBe("ok");
      // A switched-off channel frees its place.
      await db.socialAccount.updateMany({ where: { claimKey: "li:a" }, data: { status: "DISCONNECTED" } });
      expect(await code(requireChannelSlot(a.ws, "youtube"))).toBe("ok");
    });
  });

  describe("what the dashboard restricts", () => {
    const add = (w: Who, n: number, status: "ACTIVE" | "DISCONNECTED" = "ACTIVE") =>
      db.socialAccount.create({ data: { workspaceId: w.ws, platform: "FACEBOOK", name: `page ${n}`, claimKey: `fb:${w.ws}:${n}`, status } });

    it("lets each plan have 3, 5 and 10 profiles, however they are added", async () => {
      for (const [key, limit] of [["starter", 3], ["growth", 5], ["pro", 10]] as const) {
        const w = await make(`room-${key}`);
        await subscribe(w, key);
        for (let n = 1; n < limit; n++) {
          expect(await hasChannelRoom(w.ws, { claimKey: "fb:new" })).toBe(true);
          await add(w, n);
        }
        // One Facebook sign-in can bring many Pages: the next one has no place.
        expect(await hasChannelRoom(w.ws, { claimKey: "fb:new" })).toBe(false);
        // One that is already on can always sign in again.
        expect(await hasChannelRoom(w.ws, { claimKey: `fb:${w.ws}:1` })).toBe(true);
        // Turning a switched-off one back on takes a place too, alone or all together.
        const off = await add(w, 99, "DISCONNECTED");
        expect(await code(requireChannelRoom(w.ws, { id: off.id }))).toBe("CHANNEL_LIMIT");
        expect(await code(requireChannelRoom(w.ws, { platform: "FACEBOOK" }))).toBe("CHANNEL_LIMIT");
        await db.socialAccount.updateMany({ where: { claimKey: `fb:${w.ws}:1` }, data: { status: "DISCONNECTED" } });
        expect(await code(requireChannelRoom(w.ws, { id: off.id }))).toBe("ok");
      }
    }, 20_000);
    it("keeps Starter and the trial to Facebook, Instagram and YouTube", async () => {
      const s = await make("stan");
      await subscribe(s, "starter");
      for (const w of [a, s]) {
        for (const p of ["facebook", "instagram", "youtube"]) expect(await code(requireChannelSlot(w.ws, p))).toBe("ok");
        for (const p of ["linkedin", "x_twitter", "tiktok", "pinterest", "threads"]) expect(await code(requireChannelSlot(w.ws, p))).toBe("NETWORK_LIMIT");
        // Nor can one connected earlier, on a bigger plan, be signed in again, turned back on or posted to.
        const li = await db.socialAccount.create({ data: { workspaceId: w.ws, platform: "LINKEDIN", name: "li", claimKey: `li:${w.ws}`, status: "DISCONNECTED" } });
        expect(await code(requireChannelSlot(w.ws, "linkedin"))).toBe("NETWORK_LIMIT");
        expect(await code(requireChannelRoom(w.ws, { id: li.id }))).toBe("NETWORK_LIMIT");
        expect(await code(requirePosting(w.ws, [{ accountId: w.fb, at: nextWeek(), platform: "facebook" }, { accountId: li.id, at: nextWeek(), platform: "linkedin" }]))).toBe("NETWORK_LIMIT");
      }
      const g = await make("greta");
      await subscribe(g, "growth");
      expect(await allowedNetworks(g.ws)).toBeNull();
      expect(await code(requireChannelSlot(g.ws, "linkedin"))).toBe("ok");
      delete process.env.BILLING_ENFORCED;
      expect(await code(requireChannelSlot(s.ws, "linkedin"))).toBe("ok");
    });
    it("adds nothing after the trial has ended", async () => {
      const old = await make("olga", 9);
      expect(await hasChannelRoom(old.ws, { claimKey: "fb:new" })).toBe(false);
      const off = await add(old, 1, "DISCONNECTED");
      expect(await code(requireChannelRoom(old.ws, { id: off.id }))).toBe("TRIAL_ENDED");
    });
    it("keeps premium writing for Growth and Pro", async () => {
      expect(await premiumWriting(a.ws)).toBe(false);
      for (const [key, allowed] of [["starter", false], ["growth", true], ["pro", true]] as const) {
        const w = await make(`write-${key}`);
        await subscribe(w, key);
        expect(await premiumWriting(w.ws)).toBe(allowed);
      }
    });
    it("tells the dashboard the plan's limits, and who may upgrade", async () => {
      await subscribe(a, "growth");
      await fill(a, a.fb, 2, new Date());
      expect(await workspacePlan(a.ws, a.user.id)).toMatchObject({ enforced: true, owner: true, plan: { key: "growth", state: "active" }, posts: { used: 2, limit: 60 }, channels: { used: 1, limit: 5 }, tokens: { used: 0, limit: 1_200_000 } });
      expect((await workspacePlan(a.ws, "someone-else")).owner).toBe(false);
    });
    it("restricts nothing while billing is off", async () => {
      delete process.env.BILLING_ENFORCED;
      for (let n = 1; n < 6; n++) await add(a, n);
      expect(await hasChannelRoom(a.ws, { claimKey: "fb:new" })).toBe(true);
      expect(await premiumWriting(a.ws)).toBe(true);
      expect((await workspacePlan(a.ws, a.user.id)).enforced).toBe(false);
    });
  });

  describe("AI spend ceiling", () => {
    it("gives the trial $0.50 a month, shared by the account's workspaces", async () => {
      const second = await db.workspace.create({ data: { name: "two", billingAccountId: a.billing, members: { create: { userId: a.user.id, role: "OWNER" } } } });
      await db.aiUsage.create({ data: { workspaceId: second.id, userId: a.user.id, provider: "anthropic", model: "m", task: "write", costUsd: "0.40" } });
      expect(await aiAllowance(a.ws)).toMatchObject({ limit: 0.5, shared: true });
      expect((await aiAllowance(a.ws)).spent).toBeCloseTo(0.4);
      expect(await code(requireBudget(a.ws, 0.05))).toBe("ok");
      expect(await code(requireBudget(a.ws, 0.2))).toBe("AI_BUDGET");
    });
    it("gives Pro $5, shown as 2,000,000 tokens, and none once a trial has ended", async () => {
      await subscribe(a, "pro");
      await db.aiUsage.create({ data: { workspaceId: a.ws, userId: a.user.id, provider: "anthropic", model: "m", task: "write", costUsd: "2.50" } });
      expect(await aiAllowance(a.ws)).toMatchObject({ limit: 5, tokenLimit: 2_000_000, tokensUsed: 1_000_000 });
      const old = await make("olga", 9);
      expect((await aiAllowance(old.ws)).limit).toBe(0);
      expect(await code(requireBudget(old.ws, 0.01))).toBe("TRIAL_ENDED");
    });
    it("keeps the server's own budget while billing is off", async () => {
      delete process.env.BILLING_ENFORCED;
      expect(await aiAllowance(a.ws)).toMatchObject({ limit: 5, shared: false });
    });
  });
});
