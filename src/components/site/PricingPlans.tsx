"use client";

import Link from "next/link";
import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PLANS, TRIAL_DAYS, inr, priceParts } from "@/lib/plans";

/** The plan cards with a monthly / yearly switch, the same on the landing page and on /pricing. */
export default function PricingPlans({ className = "" }: { className?: string }) {
  const [period, setPeriod] = useState<"month" | "year">("month");
  return (
    <div className={className}>
      <div role="radiogroup" aria-label="Billing period" className="mx-auto mb-10 flex w-fit items-center gap-1 rounded-full border border-hairline bg-card p-1 text-sm shadow-sm">
        {(["month", "year"] as const).map((p) => (
          <button key={p} type="button" role="radio" aria-checked={period === p} onClick={() => setPeriod(p)} className={`min-h-9 cursor-pointer rounded-full px-4 font-medium transition-colors ${period === p ? "bg-brand text-white" : "text-muted-ink hover:text-foreground"}`}>
            {p === "month" ? "Monthly" : "Yearly"}
            {p === "year" && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${period === p ? "bg-white/20" : "bg-tint text-brand-ink"}`}>2 months free</span>}
          </button>
        ))}
      </div>
      <div className="grid items-stretch gap-5 md:grid-cols-3">
        {PLANS.map((plan, i) => {
          const { price, perPost, monthlyEquivalent } = priceParts(plan, period);
          const l = plan.limits;
          return (
            <article key={plan.key} className={`reveal card-interactive relative flex flex-col p-6 ${plan.popular ? "!border-brand shadow-xl" : ""}`} style={{ "--reveal-delay": `${i * 60}ms` } as React.CSSProperties}>
              {plan.badge && <span className={`absolute -top-3 left-6 rounded-full px-3 py-1 text-xs font-semibold ${plan.popular ? "gradient-brand" : "border border-brand/40 bg-card text-brand-ink"}`}>{plan.badge}</span>}
              <h3 className="!text-[1.2rem]">{plan.name}</h3>
              <p className="mt-1 min-h-10 text-sm text-muted-ink">{plan.text}</p>
              <p className="mt-6 flex items-baseline gap-1.5"><span className="text-4xl font-semibold tracking-[-0.035em]">{price}</span><span className="text-muted-ink">/ {period}</span></p>
              <p className="mt-1 text-sm text-muted-ink">
                {period === "year" ? `${monthlyEquivalent} · save ${inr((plan.priceMinor ?? 0) * 12 - (plan.annualMinor ?? 0))}` : perPost} · + 18% GST
              </p>
              <dl className="mt-6 grid grid-cols-3 gap-2 rounded-xl bg-tint/60 p-3 text-center">
                <div><dd className="text-lg font-semibold">{l.aiPosts}</dd><dt className="text-xs text-muted-ink">AI posts</dt></div>
                <div><dd className="text-lg font-semibold">{l.videoPosts || "—"}</dd><dt className="text-xs text-muted-ink">Videos</dt></div>
                <div><dd className="text-lg font-semibold">{l.channels}</dd><dt className="text-xs text-muted-ink">Profiles</dt></div>
              </dl>
              <ul className="mt-6 mb-8 grid gap-2.5 text-left">
                {plan.features.map((f) => <li key={f} className="flex gap-2.5"><Check aria-hidden className="mt-1 size-4 shrink-0 text-brand-ink" />{f}</li>)}
              </ul>
              <Button asChild className="mt-auto" variant={plan.popular ? "default" : "outline"}><Link href={`/signup?plan=${plan.key}`}>Start {TRIAL_DAYS}-day free trial</Link></Button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
