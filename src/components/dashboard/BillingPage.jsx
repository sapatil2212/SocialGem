"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { ArrowUpRight, BadgeCheck, CalendarClock, Check, CircleAlert, CreditCard, Crown, Download, Eye, FileText, Receipt, Rocket, Send, Share2, Sparkles, Users, X } from "lucide-react";
import { priceParts } from "@/lib/plans";
import { Page, Segmented, StatCard, StatGrid, Toolbar, btn } from "@/components/layout/PageKit";
import { cn } from "@/lib/utils";

const STATUS = {
  TRIALING: ["Trial", "bg-sky-500/15 text-sky-700 dark:text-sky-300"],
  ACTIVE: ["Active", "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"],
  PAST_DUE: ["Payment due", "bg-amber-500/15 text-amber-700 dark:text-amber-300"],
  EXPIRED: ["Trial ended", "bg-destructive/10 text-destructive"],
  CANCELLED: ["Cancelled", "bg-tint text-muted-ink"],
};
const PAY = {
  PAID: ["Paid", "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"],
  CREATED: ["Pending", "bg-amber-500/15 text-amber-700 dark:text-amber-300"],
  FAILED: ["Failed", "bg-destructive/10 text-destructive"],
  REFUNDED: ["Refunded", "bg-tint text-muted-ink"],
};
const ICONS = { trial: Sparkles, starter: Rocket, growth: Crown, pro: Users };
const DAY = 86_400_000;

const date = (iso) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const money = (minor, currency) => new Intl.NumberFormat("en-IN", { style: "currency", currency: currency || "INR" }).format(minor / 100);
const Badge = ({ map, value }) => {
  const [label, tone] = map[value] ?? [value, "bg-tint text-muted-ink"];
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", tone)}>{label}</span>;
};

function Meter({ label, used, limit, hint }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="text-muted-ink tabular-nums">{limit ? `${used} of ${limit}` : used}</span>
      </div>
      <div aria-hidden className="h-2 overflow-hidden rounded-full bg-tint-strong">
        <div className={cn("h-full rounded-full transition-[width] duration-700", pct >= 90 ? "bg-destructive" : pct >= 70 ? "bg-amber-500" : "bg-brand")} style={{ width: limit ? `${Math.max(pct, 2)}%` : "0%" }} />
      </div>
      {hint && <p className="text-xs text-muted-ink">{hint}</p>}
    </div>
  );
}

function UpgradeDialog({ plan, onOpenChange }) {
  const Icon = (plan && ICONS[plan.key]) || Rocket;
  const parts = plan ? priceParts(plan) : null;
  return (
    <Dialog.Root open={Boolean(plan)} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[#080718]/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in motion-reduce:animate-none" />
        {plan && (
          <Dialog.Content className="brand brand-themed fixed top-1/2 left-1/2 z-[91] w-[min(480px,calc(100vw-2rem))] -translate-1/2 overflow-hidden rounded-2xl border border-hairline !bg-card shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none">
            <div className="gradient-brand relative px-6 pt-6 pb-5">
              <Dialog.Close aria-label="Close" className="absolute top-3 right-3 grid size-8 cursor-pointer place-items-center rounded-lg text-white/80 hover:bg-white/15"><X aria-hidden className="size-4" /></Dialog.Close>
              <span className="grid size-11 place-items-center rounded-xl bg-white/15"><Icon aria-hidden className="size-5" /></span>
              <Dialog.Title className="mt-3 !text-xl !font-semibold !text-white">{plan.name} plan</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-white/80">{plan.text}</Dialog.Description>
              <p className="mt-3 flex items-baseline gap-1.5 text-white"><span className="text-3xl font-semibold">{parts.price}</span><span className="text-sm text-white/80">/ month · {parts.perPost}</span></p>
            </div>
            <div className="grid gap-4 p-6">
              <ul className="grid gap-2">
                {plan.features.map((p) => <li key={p} className="flex items-center gap-2.5 text-sm"><Check aria-hidden className="size-4 shrink-0 text-brand-ink" />{p}</li>)}
              </ul>
              <dl className="grid gap-1.5 rounded-xl border border-hairline p-3.5 text-sm">
                <div className="flex justify-between"><dt className="text-muted-ink">Plan</dt><dd className="tabular-nums">{money(plan.priceMinor, "INR")}</dd></div>
                <div className="flex justify-between"><dt className="text-muted-ink">GST (18%)</dt><dd className="tabular-nums">{money(parts.gstMinor, "INR")}</dd></div>
                <div className="flex justify-between border-t border-hairline pt-1.5 font-semibold"><dt>You pay each month</dt><dd className="tabular-nums">{money(parts.totalMinor, "INR")}</dd></div>
              </dl>
              <p className="rounded-xl bg-tint/60 p-3.5 text-sm text-muted-ink">
                Online payment with UPI and cards through Razorpay is being switched on. Until then, tell us which plan you want and we will set it up for you.
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                <Link href="/pricing" target="_blank" className={btn.secondary}>Compare plans <ArrowUpRight aria-hidden className="size-4" /></Link>
                <Link href="/contact" className={btn.primary}><Send aria-hidden className="size-4" /> Get {plan.name}</Link>
              </div>
            </div>
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export default function BillingPage() {
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState("");
  const [upgrade, setUpgrade] = useState(null);
  const [filter, setFilter] = useState("all");
  const [now, setNow] = useState(null);

  useEffect(() => {
    let live = true;
    fetch("/api/billing")
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!live) return;
        if (r.ok) setData(body);
        else setProblem(body.error || "Could not load billing.");
        setNow(Date.now());
      })
      .catch(() => live && setProblem("We could not reach the server. Please try again."));
    return () => {
      live = false;
    };
  }, []);

  const payments = useMemo(() => (data?.payments ?? []).filter((p) => filter === "all" || p.status === filter), [data, filter]);
  const loading = !data && !problem;

  if (problem) return <Page><p role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{problem}</p></Page>;
  if (data && !data.owner) {
    return (
      <Page>
        <div className="grid justify-items-center gap-3 rounded-2xl border-2 border-dashed border-hairline bg-card px-6 py-16 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-tint-strong text-brand-ink"><CreditCard aria-hidden className="size-6" /></span>
          <h2 className="!text-lg !font-semibold">Billing is handled by the workspace owner</h2>
          <p className="max-w-md text-sm text-muted-ink">You are a member of someone else&apos;s workspace, so plans and invoices are on their account.</p>
        </div>
      </Page>
    );
  }

  const plan = data?.plan;
  const usage = data?.usage;
  const limits = plan?.limits;
  const daysLeft = plan && now ? Math.max(0, Math.ceil((new Date(plan.periodEnd).getTime() - now) / DAY)) : 0;
  const span = plan ? Math.max(1, Math.round((new Date(plan.periodEnd) - new Date(plan.periodStart)) / DAY)) : 1;
  const trial = plan?.key === "trial";
  const expired = plan?.state === "expired";
  const paid = (data?.payments ?? []).filter((p) => p.status === "PAID");
  const totalPaid = paid.reduce((n, p) => n + p.amountMinor, 0);

  return (
    <Page>
      <StatGrid>
        <StatCard icon={(plan && ICONS[plan.key]) || Sparkles} tone="brand" label="Current plan" value={plan?.name ?? "—"} loading={loading} note={plan ? <Badge map={STATUS} value={plan.status} /> : null} />
        <StatCard icon={CalendarClock} tone="sky" label={trial ? "Days left in trial" : plan?.cancelAtPeriodEnd ? "Days until it ends" : "Days until renewal"} value={daysLeft} loading={loading} note={plan ? <span className="text-muted-ink">{trial ? "Ends" : "On"} {date(plan.periodEnd)}</span> : null} />
        <StatCard icon={Share2} tone="emerald" label="Channels in use" value={usage && limits ? `${usage.channels} / ${limits.channels}` : 0} loading={loading} />
        <StatCard icon={Sparkles} tone="amber" label="AI posts this month" value={usage?.aiPostsAllowed != null ? `${usage.aiPosts} / ${usage.aiPostsAllowed}` : "—"} loading={loading} note={<span className="text-muted-ink">{paid.length ? `${money(totalPaid, paid[0]?.currency ?? "INR")} paid so far` : "Shared by all your workspaces"}</span>} />
      </StatGrid>

      {plan && (trial || expired) && (
        <div className={cn("flex flex-wrap items-center gap-3 rounded-2xl border p-4", expired ? "border-destructive/40 bg-destructive/5" : "border-brand/30 bg-tint")}>
          <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", expired ? "bg-destructive/10 text-destructive" : "bg-brand text-white")}>{expired ? <CircleAlert aria-hidden className="size-5" /> : <Sparkles aria-hidden className="size-5" />}</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{expired ? "Your free trial has ended" : `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left in your free trial`}</p>
            <p className="text-sm text-muted-ink">{expired ? "Choose a plan to keep scheduling posts and using AI." : `You have everything in Starter until ${date(plan.periodEnd)}. No card needed.`}</p>
          </div>
          <button type="button" onClick={() => document.getElementById("plans")?.scrollIntoView({ behavior: "smooth" })} className={btn.primary}><Rocket aria-hidden className="size-4" /> Choose a plan</button>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <section className="self-stretch overflow-hidden rounded-2xl border border-hairline bg-card shadow-sm">
          <div className="gradient-brand flex flex-wrap items-center gap-4 px-5 py-5">
            <span className="grid size-12 place-items-center rounded-2xl bg-white/15">{(() => { const I = (plan && ICONS[plan.key]) || Sparkles; return <I aria-hidden className="size-6" />; })()}</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium tracking-wide text-white/75 uppercase">Your plan</p>
              <p className="text-2xl font-semibold text-white">{plan?.name ?? "Loading…"}</p>
            </div>
            <button type="button" onClick={() => document.getElementById("plans")?.scrollIntoView({ behavior: "smooth" })} className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-[#1b1440] hover:bg-[#ece6ff]">
              <Rocket aria-hidden className="size-4" /> Upgrade plan
            </button>
          </div>
          <div className="grid gap-5 p-5">
            {plan && (
              <div className="grid gap-1.5">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="flex items-center gap-2">{trial ? "Trial period" : "Billing period"} <Badge map={STATUS} value={plan.status} /></span>
                  <span className="text-muted-ink">{date(plan.periodStart)} – {date(plan.periodEnd)}</span>
                </div>
                <div aria-hidden className="h-2.5 overflow-hidden rounded-full bg-tint-strong">
                  <div className="h-full rounded-full bg-brand transition-[width] duration-700" style={{ width: `${Math.min(100, Math.max(2, ((span - daysLeft) / span) * 100))}%` }} />
                </div>
                <p className="text-xs text-muted-ink">{plan.status === "EXPIRED" ? "Your trial has ended. Choose a plan below to keep posting." : `${daysLeft} of ${span} days left.`}</p>
              </div>
            )}
            <div className="grid gap-5 md:grid-cols-2">
              <Meter label="Social profiles" used={usage?.channels ?? 0} limit={limits?.channels} hint="Across all your workspaces." />
              <Meter label="Scheduled posts this month" used={usage?.posts ?? 0} limit={limits?.ownPosts == null ? undefined : limits.ownPosts + limits.aiPosts} hint={limits?.ownPosts == null ? "Unlimited on your plan." : `${limits.ownPosts} of your own posts plus ${limits.aiPosts} AI posts a month.`} />
              <Meter label="AI posts" used={usage?.aiPosts ?? 0} limit={usage?.aiPostsAllowed} hint={`Used when you approve or schedule one. ${usage?.imageRetriesLeft ? `${usage.imageRetriesLeft} free image ${usage.imageRetriesLeft === 1 ? "retry" : "retries"} left on posts you started. ` : ""}Resets on the 1st.`} />
              {usage?.videosAllowed ? <Meter label="Video posts" used={usage.videos} limit={usage.videosAllowed} hint={usage.premiumAllowed ? `${usage.premium} of ${usage.premiumAllowed} premium videos used.` : "Standard quality."} /> : null}
              <div className="grid content-start gap-2">
                <div className="flex items-center justify-between rounded-xl bg-tint/60 px-3.5 py-2.5 text-sm"><span className="flex items-center gap-2"><Send aria-hidden className="size-4 text-brand-ink" /> Posts this month</span><b className="tabular-nums">{usage?.posts ?? 0}</b></div>
                <div className="flex items-center justify-between rounded-xl bg-tint/60 px-3.5 py-2.5 text-sm"><span className="flex items-center gap-2"><Users aria-hidden className="size-4 text-brand-ink" /> Team members included</span><b className="tabular-nums">{limits?.members ?? 1}</b></div>
              </div>
            </div>
          </div>
        </section>

        <section className="self-stretch rounded-2xl border border-hairline bg-card p-5 shadow-sm">
          <h2 className="!text-base !font-semibold">Billing details</h2>
          <p className="mt-0.5 text-sm text-muted-ink">Shown on your invoices.</p>
          <dl className="mt-4 grid gap-3 text-sm">
            <div className="flex justify-between gap-3 border-b border-hairline pb-3"><dt className="text-muted-ink">Business name</dt><dd className="truncate font-medium">{data?.business?.name || "Not added"}</dd></div>
            <div className="flex justify-between gap-3 border-b border-hairline pb-3"><dt className="text-muted-ink">GSTIN</dt><dd className="font-medium">{data?.business?.gstin || "Not added"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted-ink">Payment method</dt><dd className="font-medium">Chosen at checkout</dd></div>
          </dl>
          <p className="mt-4 flex gap-2 rounded-xl bg-tint/60 p-3 text-xs text-muted-ink"><FileText aria-hidden className="size-4 shrink-0 text-brand-ink" /> You can add your business name and GSTIN when you buy a plan. They appear on every invoice after that.</p>
        </section>
      </div>

      <section id="plans" className="scroll-mt-6">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <h2 className="!text-lg !font-semibold">Plans</h2>
          <p className="text-sm text-muted-ink">Prices exclude 18% GST. Change or cancel any time.</p>
        </div>
        <div className="grid items-stretch gap-4 lg:grid-cols-3">
          {(data?.plans ?? []).map((p) => {
            const current = plan?.key === p.key;
            const Icon = ICONS[p.key] ?? Rocket;
            const { price, perPost } = priceParts(p);
            return (
              <article key={p.key} className={cn("group relative flex flex-col rounded-2xl border bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-lg motion-reduce:hover:translate-y-0", current ? "border-brand ring-2 ring-brand/20" : p.popular ? "border-brand/50" : "border-hairline hover:border-brand/40")}>
                {p.popular && !current && <span className="gradient-brand absolute -top-2.5 right-5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">Most popular</span>}
                <div className="flex items-center gap-3">
                  <span className={cn("grid size-10 place-items-center rounded-xl", current ? "bg-brand text-white" : "bg-tint-strong text-brand-ink")}><Icon aria-hidden className="size-5" /></span>
                  <div className="min-w-0">
                    <h3 className="!text-base !font-semibold">{p.name}</h3>
                    <p className="truncate text-xs text-muted-ink">{p.text}</p>
                  </div>
                  {current && <span className="ml-auto rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-white">Current</span>}
                </div>
                <p className="mt-4 flex items-baseline gap-1.5"><span className="text-3xl font-semibold tracking-tight">{price}</span><span className="text-sm text-muted-ink">/ month</span></p>
                <p className="text-xs text-muted-ink">{perPost} · + 18% GST</p>
                <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-tint/60 p-2.5 text-center">
                  <div><dd className="font-semibold">{p.limits.aiPosts}</dd><dt className="text-[11px] text-muted-ink">AI posts</dt></div>
                  <div><dd className="font-semibold">{p.limits.videoPosts || "—"}</dd><dt className="text-[11px] text-muted-ink">Videos</dt></div>
                  <div><dd className="font-semibold">{p.limits.channels}</dd><dt className="text-[11px] text-muted-ink">Profiles</dt></div>
                </dl>
                <ul className="mt-4 mb-5 grid gap-2">
                  {p.features.map((pt) => <li key={pt} className="flex items-center gap-2 text-sm"><Check aria-hidden className="size-4 shrink-0 text-brand-ink" />{pt}</li>)}
                </ul>
                {current ? (
                  <span className="mt-auto inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-tint text-sm font-medium text-brand-ink"><BadgeCheck aria-hidden className="size-4" /> Your plan</span>
                ) : (
                  <button type="button" onClick={() => setUpgrade(p)} className={cn(p.popular ? btn.primary : btn.secondary, "mt-auto w-full")}><Rocket aria-hidden className="size-4" /> {trial || expired ? `Choose ${p.name}` : `Switch to ${p.name}`}</button>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <h2 className="!text-lg !font-semibold">Transaction history</h2>
          <p className="text-sm text-muted-ink">Every payment, with its invoice.</p>
        </div>
        <Toolbar className="mb-3">
          <Segmented label="Show" value={filter} onChange={setFilter} options={[{ value: "all", label: "All" }, { value: "PAID", label: "Paid" }, { value: "FAILED", label: "Failed" }, { value: "REFUNDED", label: "Refunded" }]} />
          <span className="text-xs text-muted-ink md:ml-auto md:px-2">{payments.length} {payments.length === 1 ? "transaction" : "transactions"}</span>
        </Toolbar>
        {loading ? (
          <div className="grid gap-2">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-tint" />)}</div>
        ) : payments.length ? (
          <div className="overflow-hidden rounded-2xl border border-hairline bg-card shadow-sm">
            <div className="hidden gap-3 border-b border-hairline bg-tint/50 px-4 py-2.5 text-xs font-medium text-muted-ink xl:grid xl:grid-cols-[110px_minmax(0,1fr)_120px_110px_90px_130px]">
              <span>Date</span><span>Description</span><span>Invoice</span><span className="text-right">Amount</span><span>Status</span><span className="text-right">Invoice PDF</span>
            </div>
            <ul>
              {payments.map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-hairline px-4 py-3 text-sm last:border-0 hover:bg-tint/40 xl:grid-cols-[110px_minmax(0,1fr)_120px_110px_90px_130px]">
                  <span className="text-muted-ink xl:text-foreground">{date(p.createdAt)}</span>
                  <span className="truncate font-medium max-xl:order-first">{p.plan} plan</span>
                  <span className="font-mono text-xs text-muted-ink">{p.invoice?.number ?? "—"}</span>
                  <span className="font-semibold tabular-nums max-xl:order-first max-xl:text-right xl:text-right">{money(p.amountMinor, p.currency)}</span>
                  <span><Badge map={PAY} value={p.status} /></span>
                  <span className="flex justify-end gap-1.5 max-xl:col-span-2 max-xl:justify-start">
                    {p.invoice ? (
                      <>
                        <a href={`/api/billing/invoices/${p.invoice.id}`} target="_blank" rel="noreferrer" aria-label={`View invoice ${p.invoice.number}`} className={btn.icon}><Eye aria-hidden className="size-4" /></a>
                        <a href={`/api/billing/invoices/${p.invoice.id}?download=1`} className={cn(btn.secondary, "min-h-10 px-3")}><Download aria-hidden className="size-4" /> PDF</a>
                      </>
                    ) : (
                      <span className="text-xs text-muted-ink">No invoice</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="grid justify-items-center gap-2 rounded-2xl border-2 border-dashed border-hairline bg-card px-6 py-12 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-tint-strong text-brand-ink"><Receipt aria-hidden className="size-5" /></span>
            <p className="text-sm font-semibold">{filter === "all" ? "No transactions yet" : "Nothing here"}</p>
            <p className="max-w-sm text-xs text-muted-ink">{filter === "all" ? "When you buy a plan, each payment shows up here with a PDF invoice to download." : "No payments match this filter."}</p>
          </div>
        )}
      </section>

      <UpgradeDialog plan={upgrade} onOpenChange={(open) => !open && setUpgrade(null)} />
    </Page>
  );
}
