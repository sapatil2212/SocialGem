"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleAlert, Rocket, Sparkles } from "lucide-react";
import { btn } from "@/components/layout/PageKit";
import { usePlan } from "@/components/layout/PlanProvider";
import { cn } from "@/lib/utils";

const DAY = 86_400_000;
const count = (n) => n.toLocaleString("en-IN");

/** The most pressing thing to say about the plan, or null. Warns at 80% and stops at 100%, as the pricing page says. */
export function planMessage(p, now) {
  if (!p?.enforced) return null;
  const { plan, posts, tokens } = p;
  const trial = plan.key === "trial";
  if (plan.state === "expired") return { tone: "stop", title: "Your free trial or plan has ended", text: "Scheduling, connecting channels and AI are paused. Your posts and drafts are safe." };

  const full = (m) => m.limit !== null && m.used >= m.limit;
  const near = (m) => m.limit !== null && m.used >= m.limit * 0.8;
  if (full(posts)) return { tone: "stop", title: `You have used all ${count(posts.limit)} posts this month`, text: "You can still save drafts. Upgrade to schedule more now." };
  if (full(tokens)) return { tone: "stop", title: "Your AI tokens for this month are used up", text: "You can still write and schedule your own posts. Upgrade to keep using AI." };

  const days = Math.ceil((new Date(plan.endsAt).getTime() - now) / DAY);
  if (trial && days <= 3) return { tone: "warn", title: days <= 1 ? "Your free trial ends today" : `Your free trial ends in ${days} days`, text: "Choose a plan to keep scheduling posts and using AI." };
  if (near(posts)) return { tone: "warn", title: `${count(posts.used)} of ${count(posts.limit)} posts used this month`, text: "Upgrade before you run out." };
  if (near(tokens)) return { tone: "warn", title: `${Math.floor((tokens.used / tokens.limit) * 100)}% of your AI tokens used this month`, text: "Upgrade before you run out." };
  return null;
}

/** Across the top of every dashboard page when a plan limit is close, reached, or the plan is over. */
export default function PlanNotice({ now }) {
  const plan = usePlan();
  const pathname = usePathname();
  const message = now ? planMessage(plan, now) : null;
  if (!message || pathname.startsWith("/billing")) return null;
  const stop = message.tone === "stop";
  const Icon = stop ? CircleAlert : Sparkles;
  return (
    <div role="status" className={cn("flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2.5 text-sm sm:px-6", stop ? "border-destructive/30 bg-destructive/5" : "border-amber-500/30 bg-amber-500/10")}>
      <Icon aria-hidden className={cn("size-4 shrink-0", stop ? "text-destructive" : "text-amber-600 dark:text-amber-400")} />
      <p className="min-w-0 flex-1"><b className="font-semibold">{message.title}.</b> <span className="text-muted-ink">{plan.owner ? message.text : "Ask the workspace owner to upgrade."}</span></p>
      {plan.owner && <Link href="/billing#plans" className={cn(btn.primary, "min-h-8 px-3 text-xs")}><Rocket aria-hidden className="size-3.5" /> See plans</Link>}
    </div>
  );
}
