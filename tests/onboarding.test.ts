import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The first days of an account: plan picked at sign-up, welcome pop-up and email,
// no sign-in once a trial has ended, and the reminder 5 days before it does.
const url = process.env.TEST_DATABASE_URL ?? "";
const local = /^mysql:\/\/[^@]+@(127\.0\.0\.1|localhost):\d+\/\w+_test/.test(url);
const box = vi.hoisted(() => ({ user: null as null | { id: string; email: string }, mail: [] as { kind: string; to: string; args: unknown[] }[] }));
vi.mock("next-auth/next", () => ({ getServerSession: async () => (box.user ? { user: box.user } : null) }));
vi.mock("../src/server/mail", async (original) => ({
  ...(await original<typeof import("../src/server/mail")>()),
  mailReady: () => true,
  sendWelcome: async (to: string, ...args: unknown[]) => void box.mail.push({ kind: "welcome", to, args }),
  sendReminder: async (to: string, ...args: unknown[]) => void box.mail.push({ kind: "reminder", to, args }),
}));

describe.skipIf(!local)("onboarding (local MySQL)", async () => {
  if (!local) return;
  process.env.DATABASE_URL = url;
  process.env.NEXTAUTH_SECRET ||= "test-secret";
  process.env.APP_URL = "https://app.example.com";
  const db = new PrismaClient({ datasourceUrl: url });
  const { hashPassword } = await import("../src/server/password");
  const { loginAllowed, paymentLink, sendExpiryReminders, welcomeNewUser } = await import("../src/server/onboarding");
  const welcomeRoute = await import("../src/app/api/me/welcome/route");
  const { authOptions } = await import("../src/lib/auth");
  const DAY = 864e5;
  const PASSWORD = "Correct horse 42!";

  type Who = { user: { id: string; email: string }; billing: string; ws: string };
  const make = async (name: string, ageDays = 0): Promise<Who> => {
    const created = new Date(Date.now() - ageDays * DAY);
    const user = await db.user.create({ data: { name, email: `${name}@example.com`, emailVerified: new Date(), passwordHash: await hashPassword(PASSWORD), createdAt: created } });
    const billing = await db.billingAccount.create({ data: { ownerUserId: user.id, createdAt: created } });
    const ws = await db.workspace.create({ data: { name, billingAccountId: billing.id, members: { create: { userId: user.id, role: "OWNER" } } } });
    return { user: { id: user.id, email: user.email! }, billing: billing.id, ws: ws.id };
  };
  const credentials = authOptions.providers.find((p) => p.id === "credentials") as unknown as { options: { authorize: (c: object, r: object) => Promise<unknown> } };
  const login = (email: string) => credentials.options.authorize({ email, password: PASSWORD }, { headers: {} }).then(() => "ok", (e: Error) => e.message);

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.BILLING_ENFORCED = "true";
    box.mail = [];
    for (const t of ["AiUsage", "AiJob", "ContentIdea", "ContentPlan", "ContentResearch", "BrandProfile", "PublishAttempt", "PostTarget", "Post", "PostTag", "MediaFolder", "MediaAsset", "SocialAccount", "ConnectAttempt", "LedgerEntry", "Invoice", "Payment", "Subscription", "Notification", "WorkspaceMember", "Workspace", "BillingAccount", "Account", "VerificationToken", "RateLimit", "AuditLog", "User"]) await db.$executeRawUnsafe("DELETE FROM " + t);
  });
  afterEach(() => {
    delete process.env.BILLING_ENFORCED;
    for (const k of ["PAYMENT_LINK_URL", "PAYMENT_LINK_GROWTH"]) delete process.env[k];
  });
  afterAll(async () => {
    await db.$executeRawUnsafe("DELETE FROM Subscription");
    await db.$disconnect();
  });

  describe("welcome", () => {
    it("greets a new account once, with the plan it picked, by pop-up and email", async () => {
      const a = await make("alice");
      expect(await welcomeNewUser(a.user.id, "growth")).toBe(true);
      expect(await welcomeNewUser(a.user.id, "growth")).toBe(false);
      expect(box.mail.map((m) => [m.kind, m.to, m.args[1]])).toEqual([["welcome", "alice@example.com", "Growth"]]);

      box.user = a.user;
      const shown = await (await welcomeRoute.GET(new Request("http://app.test/api"), { params: Promise.resolve({}) })).json();
      expect(shown).toMatchObject({ show: true, plan: { key: "growth", name: "Growth" } });
      expect(new Date(shown.trialEndsAt).getTime()).toBeGreaterThan(Date.now() + 6 * DAY);
      const post = new Request("http://app.test/api", { method: "POST", headers: { host: "app.test", origin: "http://app.test" } });
      expect((await welcomeRoute.POST(post, { params: Promise.resolve({}) })).status).toBe(200);
      expect((await (await welcomeRoute.GET(new Request("http://app.test/api"), { params: Promise.resolve({}) })).json()).show).toBe(false);
    });
    it("leaves older accounts alone, and picks Starter for an unknown plan", async () => {
      const old = await make("olga", 3);
      expect(await welcomeNewUser(old.user.id, "growth")).toBe(false);
      const b = await make("bob");
      await welcomeNewUser(b.user.id, "<script>");
      expect((await db.notification.findUniqueOrThrow({ where: { dedupeKey: `${b.user.id}:welcome` } })).data).toEqual({ plan: "starter" });
      expect(box.mail).toHaveLength(1);
    });
  });

  describe("signing in after the trial", () => {
    it("is allowed during the trial and refused after it, at the real login", async () => {
      await make("alice", 2);
      await make("olga", 8);
      expect(await login("alice@example.com")).toBe("ok");
      expect(await login("olga@example.com")).toBe("TrialEnded");
    });
    it("is allowed again once paid, for admins, and for members of a workspace still on a plan", async () => {
      const olga = await make("olga", 8);
      const bob = await make("bob", 1);
      await db.workspaceMember.create({ data: { workspaceId: bob.ws, userId: olga.user.id, role: "EDITOR" } });
      expect(await loginAllowed(olga.user.id)).toBe(true);
      await db.workspaceMember.deleteMany({ where: { workspaceId: bob.ws, userId: olga.user.id } });
      expect(await loginAllowed(olga.user.id)).toBe(false);
      await db.user.update({ where: { id: olga.user.id }, data: { isSuperAdmin: true } });
      expect(await loginAllowed(olga.user.id)).toBe(true);
      await db.user.update({ where: { id: olga.user.id }, data: { isSuperAdmin: false } });
      await db.subscription.create({ data: { billingAccountId: olga.billing, provider: "RAZORPAY", providerRef: "sub_o", planKey: "starter", planSnapshot: {}, status: "ACTIVE", periodStart: new Date(), periodEnd: new Date(Date.now() + 30 * DAY) } });
      expect(await loginAllowed(olga.user.id)).toBe(true);
    });
    it("never locks anyone out while billing is switched off", async () => {
      delete process.env.BILLING_ENFORCED;
      await make("olga", 30);
      expect(await login("olga@example.com")).toBe("ok");
    });
  });

  describe("reminders", () => {
    it("emails once when a trial has 5 days or less left, with a link to pay for the chosen plan", async () => {
      process.env.PAYMENT_LINK_GROWTH = "https://rzp.io/l/socialgem-growth";
      const soon = await make("sam", 2.5);
      // Sam picked Growth when signing up 2.5 days ago.
      await db.notification.create({ data: { userId: soon.user.id, type: "welcome", data: { plan: "growth" }, dedupeKey: `${soon.user.id}:welcome`, readAt: new Date() } });
      await make("fresh", 0.5);
      await make("gone", 9);
      box.mail = [];
      expect((await sendExpiryReminders()).sent).toBe(1);
      expect(box.mail).toHaveLength(1);
      const [what, , plan, link] = box.mail[0].args.slice(1) as string[];
      expect([box.mail[0].to, what, plan, link]).toEqual(["sam@example.com", "free trial", "Growth", "https://rzp.io/l/socialgem-growth"]);
      expect((await sendExpiryReminders()).sent).toBe(0);
    });
    it("reminds paid plans 5 days before they end, and nobody while billing is off", async () => {
      const paid = await make("pat", 40);
      await db.subscription.create({ data: { billingAccountId: paid.billing, provider: "RAZORPAY", providerRef: "sub_p", planKey: "pro", planSnapshot: {}, status: "ACTIVE", periodStart: new Date(Date.now() - 27 * DAY), periodEnd: new Date(Date.now() + 3 * DAY) } });
      delete process.env.BILLING_ENFORCED;
      expect((await sendExpiryReminders()).sent).toBe(0);
      process.env.BILLING_ENFORCED = "true";
      expect((await sendExpiryReminders()).sent).toBe(1);
      expect(box.mail[0].args.slice(1, 3)).toEqual(["Pro plan", expect.any(Date)]);
    });
  });

  it("sends people to a Razorpay page when one is set, and to contact otherwise", () => {
    expect(paymentLink("team")).toBe("https://app.example.com/contact?plan=team");
    process.env.PAYMENT_LINK_URL = "https://rzp.io/l/socialgem";
    expect(paymentLink("team")).toBe("https://rzp.io/l/socialgem");
    process.env.PAYMENT_LINK_URL = "javascript:alert(1)";
    expect(paymentLink("team")).toBe("https://app.example.com/contact?plan=team");
  });
});
