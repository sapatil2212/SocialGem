"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Popover } from "radix-ui";
import { ArrowRight, Sparkles } from "lucide-react";
import { aiMeter } from "@/lib/ai-usage";
import { inWorkspace } from "@/lib/workspace-client";
import { cn } from "@/lib/utils";

const TASKS = { strategy: "Strategy", research: "Research", extract: "Reading sources", write: "Writing posts", image: "Images", images: "Images" };
const usd = (n) => `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}`;
const tone = (pct) => (pct >= 90 ? "bg-destructive" : pct >= 70 ? "bg-amber-500" : "bg-brand");

/** This workspace's AI budget for the month, at the bottom of the sidebar. Click for details. */
export default function AiUsageMeter({ compact = false }) {
  const [usage, setUsage] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(inWorkspace("/ai/usage"));
      if (res.ok) setUsage(await res.json());
    } catch {}
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(() => document.visibilityState === "visible" && load(), 120_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  const meter = aiMeter(usage);
  const pct = meter.pct;
  const resets = usage ? new Date(usage.resetsAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "";

  const trigger = compact ? (
    <Popover.Trigger aria-label={`AI usage: ${Math.round(pct)}% of this month's budget`} className="relative grid size-9 cursor-pointer place-items-center rounded-lg border border-hairline bg-card text-muted-ink transition-colors hover:border-brand/40 hover:text-brand-ink focus-visible:!outline-none">
      <svg viewBox="0 0 36 36" className="size-9 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="3.5" className="stroke-tint-strong" />
        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="3.5" strokeLinecap="round" pathLength="100" strokeDasharray={`${pct} 100`} className={cn("transition-[stroke-dasharray] duration-700", pct >= 90 ? "stroke-destructive" : pct >= 70 ? "stroke-amber-500" : "stroke-brand")} />
      </svg>
      <Sparkles aria-hidden className="absolute size-3.5 text-brand-ink" />
    </Popover.Trigger>
  ) : (
    <Popover.Trigger className="group grid w-full cursor-pointer gap-2 rounded-2xl border border-hairline bg-background p-3 text-left transition-colors hover:border-brand/40 data-[state=open]:border-brand focus-visible:!outline-none">
      <span className="flex items-center gap-2 text-xs">
        <span aria-hidden className="grid size-6 place-items-center rounded-lg bg-tint-strong text-brand-ink"><Sparkles className="size-3.5" /></span>
        <span className="font-semibold">AI usage</span>
        <span className="ml-auto text-muted-ink tabular-nums">{usage ? `${Math.round(pct)}%` : "…"}</span>
      </span>
      <span aria-hidden className="block h-2 overflow-hidden rounded-full bg-tint-strong">
        <span className={cn("block h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none", tone(pct))} style={{ width: `${usage ? Math.max(pct, 2) : 0}%` }} />
      </span>
      <span className="flex justify-between text-[11px] text-muted-ink tabular-nums">
        <span>{usage ? `${meter.used} of ${meter.limit}${meter.unit && ` ${meter.unit}`}` : "Loading"}</span>
        <span className="group-hover:text-brand-ink">Details</span>
      </span>
    </Popover.Trigger>
  );

  return (
    <Popover.Root onOpenChange={(open) => open && load()}>
      {trigger}
      <Popover.Portal>
        <Popover.Content side={compact ? "right" : "top"} align={compact ? "end" : "start"} sideOffset={10} className="brand brand-themed z-[60] w-72 rounded-2xl border border-hairline !bg-card p-4 shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none">
          <p className="text-sm font-semibold">AI usage this month</p>
          <p className="mt-0.5 text-xs text-muted-ink">{usage?.shared ? "Shared by all your workspaces." : "For this workspace."} Resets on {resets}.</p>
          <div className="mt-3 flex items-end justify-between">
            <span className="text-2xl font-semibold tabular-nums">{meter.used}</span>
            <span className="text-xs text-muted-ink tabular-nums">of {meter.limit} {meter.unit} · {meter.left} left</span>
          </div>
          <div aria-hidden className="mt-2 h-2.5 overflow-hidden rounded-full bg-tint-strong">
            <div className={cn("h-full rounded-full transition-[width] duration-700", tone(pct))} style={{ width: `${Math.max(pct, 2)}%` }} />
          </div>
          <dl className={cn("mt-4 grid gap-2 text-center", usage?.shared ? "grid-cols-2" : "grid-cols-3")}>
            {[!usage?.shared && ["Tokens", usage ? Intl.NumberFormat(undefined, { notation: "compact" }).format(usage.tokens) : "—"], ["Images", usage?.images ?? "—"], ["AI calls", usage?.calls ?? "—"]].filter(Boolean).map(([k, v]) => (
              <div key={k} className="rounded-xl bg-tint/60 px-2 py-2">
                <dd className="text-sm font-semibold tabular-nums">{v}</dd>
                <dt className="text-[11px] text-muted-ink">{k}</dt>
              </div>
            ))}
          </dl>
          {usage?.tasks?.length > 0 && (
            <ul className="mt-4 grid gap-2">
              {usage.tasks.slice(0, 4).map((t) => (
                <li key={t.task} className="grid gap-1 text-xs">
                  <span className="flex justify-between"><span>{TASKS[t.task] ?? t.task}</span><span className="text-muted-ink tabular-nums">{usage.shared ? `${t.calls} ${t.calls === 1 ? "use" : "uses"}` : usd(t.spent)}</span></span>
                  <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-tint"><span className="block h-full rounded-full bg-brand/70" style={{ width: `${usage.spent ? (t.spent / usage.spent) * 100 : 0}%` }} /></span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/studio" className="mt-4 flex items-center justify-center gap-1.5 rounded-lg bg-tint px-3 py-2 text-xs font-semibold text-brand-ink hover:bg-tint-strong">
            Open AI studio <ArrowRight aria-hidden className="size-3.5" />
          </Link>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
