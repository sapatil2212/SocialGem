import { PrismaClient } from "@prisma/client";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// The in-app Plans & billing page: plan, usage, payments and invoice PDFs, per owner.
const url = process.env.TEST_DATABASE_URL ?? "";
const local = /^mysql:\/\/[^@]+@(127\.0\.0\.1|localhost):\d+\/\w+_test/.test(url);
const box = vi.hoisted(() => ({ user: null as null | { id: string; email: string } }));
vi.mock("next-auth/next", () => ({ getServerSession: async () => (box.user ? { user: box.user } : null) }));

describe.skipIf(!local)("billing (local MySQL)", async () => {
  if (!local) return;
  process.env.DATABASE_URL = url;
  const db = new PrismaClient({ datasourceUrl: url });
  const overviewRoute = await import("../src/app/api/billing/route");
  const invoiceRoute = await import("../src/app/api/billing/invoices/[id]/route");

  type Who = { user: { id: string; email: string }; billing: string; ws: string };
  const make = async (name: string, created = new Date()): Promise<Who> => {
    const user = await db.user.create({ data: { name, email: `${name}@example.com`, emailVerified: new Date() } });
    const billing = await db.billingAccount.create({ data: { ownerUserId: user.id, createdAt: created, businessName: `${name} Bakery`, gstin: "27ABCDE1234F1Z5" } });
    const ws = await db.workspace.create({ data: { name, billingAccountId: billing.id, members: { create: { userId: user.id, role: "OWNER" } } } });
    return { user: { id: user.id, email: user.email! }, billing: billing.id, ws: ws.id };
  };
  const pay = async (w: Who, n: number, status: "PAID" | "FAILED" = "PAID") => {
    const payment = await db.payment.create({ data: { billingAccountId: w.billing, provider: "RAZORPAY", providerRef: `pay_${w.ws}_${n}`, amountMinor: 59000, taxMinor: 9000, currency: "INR", status, planKey: "growth", paidAt: new Date(Date.now() - n * 864e5) } });
    const invoice = status === "PAID" ? await db.invoice.create({ data: { paymentId: payment.id, number: `SG/26-27/${String(n).padStart(4, "0")}${w.ws.slice(-2)}`.slice(0, 16), details: { seller: { name: "SocialGem", lines: ["Pune, Maharashtra"], gstin: "27AAAAA0000A1Z5" } } } }) : null;
    return { payment, invoice };
  };
  const get = async (handler: typeof overviewRoute.GET, params: Record<string, string> = {}, query = "") => {
    const response = await handler(new Request(`http://app.test/api${query}`, { headers: { host: "app.test" } }), { params: Promise.resolve(params) });
    return response;
  };

  // Every table, children first, so rows left by other test files never block this one.
  const clear = async () => {
    for (const t of ["AiUsage", "AiJob", "ContentIdea", "ContentPlan", "ContentResearch", "BrandProfile", "PublishAttempt", "PostTarget", "Post", "PostTag", "MediaFolder", "MediaAsset", "SocialAccount", "ConnectAttempt", "LedgerEntry", "Invoice", "Payment", "Subscription", "Notification", "WorkspaceMember", "Workspace", "BillingAccount", "Account", "VerificationToken", "RateLimit", "AuditLog", "User"]) await db.$executeRawUnsafe("DELETE FROM " + t);
  };
  let a: Who;
  let b: Who;
  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await clear();
    a = await make("alice", new Date(Date.now() - 3 * 864e5));
    b = await make("bob");
    box.user = a.user;
  });
  // Other test files do not know about payments and invoices, so leave none behind.
  afterAll(async () => {
    await clear();
    await db.$disconnect();
  });

  it("shows a free trial with days left and this month's use", async () => {
    const account = await db.socialAccount.create({ data: { workspaceId: a.ws, platform: "FACEBOOK", name: "Page", claimKey: "fb:a" } });
    const post = await db.post.create({ data: { workspaceId: a.ws, createdById: a.user.id, requestKey: "k1", caption: "hi" } });
    await db.postTarget.create({ data: { workspaceId: a.ws, postId: post.id, platform: "FACEBOOK", socialAccountId: account.id, options: {}, status: "PUBLISHED", scheduledAt: new Date(), publishedAt: new Date() } });
    const body = await (await get(overviewRoute.GET)).json();
    expect(body).toMatchObject({ owner: true, checkout: false, plan: { key: "trial", state: "trial", status: "TRIALING", limits: { channels: 3, aiPosts: 3, ownPosts: 30 } }, usage: { posts: 1, channels: 1, workspaces: 1, aiPostsAllowed: 3 }, payments: [] });
    expect(new Date(body.plan.periodEnd).getTime() - new Date(body.plan.periodStart).getTime()).toBe(7 * 864e5);
    expect(body.plans.map((p: { key: string }) => p.key)).toEqual(["starter", "growth", "pro"]);
  });

  it("shows the paid plan and every payment, newest first, with its invoice", async () => {
    await db.subscription.create({ data: { billingAccountId: a.billing, provider: "RAZORPAY", providerRef: "sub_a", planKey: "growth", planSnapshot: {}, status: "ACTIVE", periodStart: new Date(), periodEnd: new Date(Date.now() + 30 * 864e5) } });
    const older = await pay(a, 30);
    const newer = await pay(a, 1);
    await pay(a, 2, "FAILED");
    await pay(b, 1);
    const body = await (await get(overviewRoute.GET)).json();
    expect(body.plan).toMatchObject({ key: "growth", name: "Growth", state: "active", status: "ACTIVE" });
    expect(body.payments.map((p: { id: string }) => p.id)).toHaveLength(3);
    expect(body.payments[0]).toMatchObject({ id: newer.payment.id, plan: "Growth", amountMinor: 59000, status: "PAID", invoice: { id: newer.invoice!.id } });
    expect(body.payments.at(-1).id).toBe(older.payment.id);
    expect(body.payments.find((p: { status: string }) => p.status === "FAILED").invoice).toBeNull();
  });

  it("tells members of someone else's workspace that the owner handles billing", async () => {
    const vera = await db.user.create({ data: { email: "vera@example.com", emailVerified: new Date() } });
    await db.workspaceMember.create({ data: { workspaceId: a.ws, userId: vera.id, role: "EDITOR" } });
    box.user = { id: vera.id, email: vera.email! };
    expect(await (await get(overviewRoute.GET)).json()).toMatchObject({ owner: false });
  });

  it("makes a real PDF invoice, only for the account that paid", async () => {
    const { invoice } = await pay(a, 1);
    const res = await get(invoiceRoute.GET, { id: invoice!.id }, "?download=1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="socialgem-invoice-/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe(`Invoice ${invoice!.number}`);

    box.user = b.user;
    expect((await get(invoiceRoute.GET, { id: invoice!.id })).status).toBe(404);
    box.user = null;
    expect((await get(invoiceRoute.GET, { id: invoice!.id })).status).toBe(401);
  });
});
