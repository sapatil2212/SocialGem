import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import { PLANS, TRIAL, planNamed } from "@/lib/plans";
import { HttpError } from "./errors";
import { aiPostUsage } from "./credits";
import { billingEnforced, entitlementOf, planUsage, tokensOf } from "./plan";

// The signed-in person's own billing: plan, what they use, payments and invoices.
// Only the owner of a billing account sees it. Checkout is not switched on yet.


export async function billingOverview(userId: string) {
  const billing = await prisma.billingAccount.findUnique({ where: { ownerUserId: userId }, select: { id: true, businessName: true, gstin: true } });
  if (!billing) return { owner: false as const, plans: PLANS, trial: TRIAL };

  const ent = await entitlementOf(billing.id);
  const [used, aiPosts, payments] = await Promise.all([
    planUsage(billing.id),
    aiPostUsage(billing.id, ent.plan),
    prisma.payment.findMany({ where: { billingAccountId: billing.id }, orderBy: { createdAt: "desc" }, take: 100, include: { invoice: { select: { id: true, number: true, issuedAt: true } } } }),
  ]);

  const usage = { ...used, aiTokens: tokensOf(ent.plan, used.aiUsd) };
  return {
    owner: true as const,
    checkout: false,
    enforced: billingEnforced(),
    plan: {
      key: ent.plan.key,
      name: ent.plan.name,
      state: ent.state,
      status: ent.state === "trial" ? "TRIALING" : ent.state === "expired" ? "EXPIRED" : ent.subscriptionStatus ?? "ACTIVE",
      periodStart: ent.startsAt.toISOString(),
      periodEnd: ent.endsAt.toISOString(),
      cancelAtPeriodEnd: ent.cancelAtPeriodEnd,
      limits: ent.plan.limits,
    },
    usage: { channels: usage.channels, posts: usage.posts, workspaces: usage.workspaces, aiTokens: usage.aiTokens, ...aiPosts },
    business: { name: billing.businessName, gstin: billing.gstin },
    // Newest first by the date people see: when it was paid, or when it was tried.
    payments: [...payments].sort((x, y) => (y.paidAt ?? y.createdAt).getTime() - (x.paidAt ?? x.createdAt).getTime()).map((p) => ({
      id: p.id,
      createdAt: (p.paidAt ?? p.createdAt).toISOString(),
      plan: planNamed(p.planKey)?.name ?? p.planKey,
      amountMinor: p.amountMinor,
      taxMinor: p.taxMinor,
      currency: p.currency,
      status: p.status,
      provider: p.provider,
      invoice: p.invoice ? { id: p.invoice.id, number: p.invoice.number } : null,
    })),
    plans: PLANS,
    trial: TRIAL,
  };
}

// ---- Invoice PDF ----

type Party = { name?: string; lines?: string[]; gstin?: string; email?: string };
const text = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
const party = (v: unknown): Party => {
  if (!v || typeof v !== "object") return {};
  const o = v as Record<string, unknown>;
  const address = o.address && typeof o.address === "object" ? ordered(o.address as Record<string, unknown>) : text(o.address) ? [text(o.address)] : [];
  return { name: text(o.name) || undefined, lines: Array.isArray(o.lines) ? o.lines.map(text).filter(Boolean) : address, gstin: text(o.gstin) || undefined, email: text(o.email) || undefined };
};
// The database does not keep JSON keys in order, so address lines are put back in reading order.
const ADDRESS = ["line1", "line2", "street", "area", "city", "district", "state", "postalCode", "pincode", "zip", "country"];
const ordered = (o: Record<string, unknown>) =>
  Object.keys(o)
    .sort((a, b) => (ADDRESS.indexOf(a) + 1 || 99) - (ADDRESS.indexOf(b) + 1 || 99))
    .map((k) => text(o[k]))
    .filter(Boolean);
const money = (minor: number, currency: string) => `${currency} ${(minor / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// The standard PDF fonts only know Latin-1, so anything else is replaced rather than breaking the file.
const safe = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

let logo: Buffer | undefined;
async function logoPng() {
  // Small enough to keep the file light, sharp enough for print at the size it is drawn.
  if (!logo) logo = await sharp(await readFile(/* turbopackIgnore: true */ join(process.cwd(), "public", "brand", "logo-light.webp"))).resize({ height: 140 }).png({ compressionLevel: 9, palette: true }).toBuffer();
  return logo;
}

/** A PDF of one invoice, only for the billing account that paid it. */
export async function invoicePdf(userId: string, invoiceId: string) {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, payment: { billingAccount: { ownerUserId: userId } } },
    include: { payment: { include: { billingAccount: { select: { businessName: true, billingAddress: true, gstin: true, owner: { select: { email: true, name: true } } } } } } },
  });
  if (!invoice) throw new HttpError(404, "NOT_FOUND", "Not found.");
  const { payment } = invoice;
  const details = (invoice.details ?? {}) as Record<string, unknown>;
  const account = payment.billingAccount;
  // Our own details: from the invoice when it recorded them, otherwise from the server settings.
  const seller: Party = {
    name: process.env.INVOICE_SELLER_NAME || "SocialGem",
    lines: (process.env.INVOICE_SELLER_ADDRESS || "").split("|").map((l) => l.trim()).filter(Boolean),
    gstin: process.env.INVOICE_SELLER_GSTIN || undefined,
    ...Object.fromEntries(Object.entries(party(details.seller)).filter(([, v]) => (Array.isArray(v) ? v.length : v))),
  };
  const buyer: Party = {
    name: account.businessName || account.owner.name || account.owner.email || "Customer",
    lines: party({ address: account.billingAddress }).lines,
    gstin: account.gstin || undefined,
    email: account.owner.email || undefined,
    ...party(details.buyer),
  };

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${invoice.number}`);
  pdf.setAuthor("SocialGem");
  const page = pdf.addPage([595.28, 841.89]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const brand = rgb(0.427, 0.157, 0.851);
  const ink = rgb(0.1, 0.1, 0.16);
  const muted = rgb(0.42, 0.42, 0.5);
  const line = rgb(0.9, 0.89, 0.95);
  const W = page.getWidth();
  const M = 48;
  const put = (p: PDFPage, s: string, x: number, y: number, size = 10, f: PDFFont = font, color = ink) => p.drawText(safe(s), { x, y, size, font: f, color });
  const right = (s: string, x: number, y: number, size = 10, f: PDFFont = font, color = ink) => put(page, s, x - f.widthOfTextAtSize(safe(s), size), y, size, f, color);

  page.drawRectangle({ x: 0, y: 841.89 - 8, width: W, height: 8, color: brand });
  const image = await pdf.embedPng(await logoPng());
  const h = 34;
  page.drawImage(image, { x: M, y: 770, width: (image.width / image.height) * h, height: h });
  right("TAX INVOICE", W - M, 790, 18, bold, brand);
  right(`Invoice ${invoice.number}`, W - M, 772, 10, bold);
  right(`Issued ${invoice.issuedAt.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}`, W - M, 758, 10, font, muted);

  let y = 715;
  const block = (title: string, who: Party, x: number) => {
    let yy = y;
    put(page, title, x, yy, 8, bold, muted);
    yy -= 15;
    put(page, who.name ?? "", x, yy, 11, bold);
    for (const l of [...(who.lines ?? []), who.email ?? "", who.gstin ? `GSTIN ${who.gstin}` : ""].filter(Boolean)) {
      yy -= 13;
      put(page, l, x, yy, 9.5, font, muted);
    }
    return yy;
  };
  y = Math.min(block("FROM", seller, M), block("BILLED TO", buyer, W / 2 + 10)) - 34;

  // Items
  page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 24, color: rgb(0.96, 0.945, 1) });
  put(page, "DESCRIPTION", M + 10, y + 2, 8, bold, muted);
  right("AMOUNT", W - M - 10, y + 2, 8, bold, muted);
  y -= 30;
  const tax = payment.taxMinor;
  const subtotal = payment.amountMinor - tax;
  const item = `${planNamed(payment.planKey)?.name ?? payment.planKey} plan`;
  put(page, item, M + 10, y, 11, bold);
  right(money(subtotal, payment.currency), W - M - 10, y, 11);
  y -= 14;
  put(page, `Paid via ${payment.provider.charAt(0) + payment.provider.slice(1).toLowerCase()} · ref ${payment.providerRef}`, M + 10, y, 9, font, muted);
  y -= 18;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: line });

  y -= 22;
  const total = (label: string, value: string, strong = false) => {
    put(page, label, W / 2 + 40, y, strong ? 11 : 10, strong ? bold : font, strong ? ink : muted);
    right(value, W - M - 10, y, strong ? 12 : 10, strong ? bold : font);
    y -= 18;
  };
  total("Subtotal", money(subtotal, payment.currency));
  total("Tax (GST)", money(tax, payment.currency));
  page.drawLine({ start: { x: W / 2 + 40, y: y + 8 }, end: { x: W - M, y: y + 8 }, thickness: 1, color: line });
  y -= 4;
  total(payment.status === "PAID" ? "Total paid" : "Total", money(payment.amountMinor, payment.currency), true);

  const status = payment.status === "PAID" ? "PAID" : payment.status;
  page.drawRectangle({ x: M, y: y + 6, width: bold.widthOfTextAtSize(status, 10) + 20, height: 20, color: payment.status === "PAID" ? rgb(0.86, 0.97, 0.91) : rgb(1, 0.93, 0.93) });
  put(page, status, M + 10, y + 12, 10, bold, payment.status === "PAID" ? rgb(0.02, 0.5, 0.3) : rgb(0.75, 0.15, 0.18));

  put(page, "Thank you for using SocialGem.", M, 70, 10, bold, brand);
  put(page, "This invoice was generated electronically and does not need a signature.", M, 55, 8.5, font, muted);

  return Buffer.from(await pdf.save());
}
