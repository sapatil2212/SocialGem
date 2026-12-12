"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Dialog } from "radix-ui";
import { CalendarDays, Check, PenLine, Rocket, Share2, Sparkles, X } from "lucide-react";
import { TRIAL_DAYS, priceParts } from "@/lib/plans";

const STEPS = [
  { Icon: Share2, title: "Connect a channel", text: "Facebook, Instagram, LinkedIn and more.", href: "/integrations" },
  { Icon: PenLine, title: "Create your first post", text: "Write it once, or let AI draft it.", href: "/compose" },
  { Icon: CalendarDays, title: "Plan your week", text: "Drag posts around the calendar.", href: "/calendar" },
];

/** Shown once, after the first sign-in: the trial has started, the plan they picked, and an upgrade. */
export default function WelcomeModal() {
  const { data: session } = useSession();
  const [state, setState] = useState(null);

  useEffect(() => {
    let live = true;
    fetch("/api/me/welcome")
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => live && s?.show && setState(s))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const close = () => {
    setState(null);
    fetch("/api/me/welcome", { method: "POST" }).catch(() => {});
  };

  const plan = state?.plan;
  const first = session?.user?.name?.trim().split(/\s+/)[0];
  const ends = state?.trialEndsAt ? new Date(state.trialEndsAt).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) : null;

  return (
    <Dialog.Root open={Boolean(state)} onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[#080718]/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in motion-reduce:animate-none" />
        {plan && (
          <Dialog.Content className="brand brand-themed fixed top-1/2 left-1/2 z-[91] max-h-[92vh] w-[min(520px,calc(100vw-2rem))] -translate-1/2 overflow-y-auto rounded-2xl border border-hairline !bg-card shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none">
            <div className="gradient-brand relative overflow-hidden px-6 pt-7 pb-6">
              <Dialog.Close aria-label="Close" className="absolute top-3 right-3 grid size-8 cursor-pointer place-items-center rounded-lg text-white/80 hover:bg-white/15"><X aria-hidden className="size-4" /></Dialog.Close>
              <span className="grid size-12 place-items-center rounded-2xl bg-white/15"><Sparkles aria-hidden className="size-6" /></span>
              <Dialog.Title className="mt-4 !text-2xl !font-semibold !text-white">Welcome{first ? `, ${first}` : ""}!</Dialog.Title>
              <Dialog.Description className="mt-1.5 text-sm text-white/85">
                Your {TRIAL_DAYS}-day free trial has started{ends ? ` and runs until ${ends}` : ""}. Everything is unlocked, no card needed.
              </Dialog.Description>
            </div>
            <div className="grid gap-5 p-6">
              <div className="flex items-center gap-3 rounded-xl border border-brand/30 bg-tint p-3.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand text-white"><Rocket aria-hidden className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">You picked {plan.name}</p>
                  <p className="text-xs text-muted-ink">{priceParts(plan).price}/month with GST after the trial · {plan.limits.aiPosts} AI posts · {plan.limits.channels} social profiles</p>
                </div>
              </div>
              <div>
                <p className="mb-2 text-sm font-semibold">Get going in three steps</p>
                <ol className="grid gap-1.5">
                  {STEPS.map(({ Icon, title, text, href }, i) => (
                    <li key={title}>
                      <Link href={href} onClick={close} className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-tint">
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-tint-strong text-xs font-bold text-brand-ink">{i + 1}</span>
                        <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{title}</span><span className="block text-xs text-muted-ink">{text}</span></span>
                        <Icon aria-hidden className="size-4 text-muted-ink" />
                      </Link>
                    </li>
                  ))}
                </ol>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-4">
                <p className="flex items-center gap-1.5 text-xs text-muted-ink"><Check aria-hidden className="size-3.5 text-brand-ink" /> Upgrade any time from Plans &amp; billing</p>
                <div className="flex gap-2">
                  <button type="button" onClick={close} className="inline-flex min-h-10 cursor-pointer items-center rounded-lg border border-hairline bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-foreground/40 hover:bg-tint">Start exploring</button>
                  <Link href="/billing#plans" onClick={close} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover"><Rocket aria-hidden className="size-4" /> Upgrade now</Link>
                </div>
              </div>
            </div>
          </Dialog.Content>
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}
