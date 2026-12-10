"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { Bell, BellOff, CheckCheck, CircleAlert, CircleCheck, RefreshCw, SearchCheck } from "lucide-react";
import { inWorkspace } from "@/lib/workspace-client";
import { cn } from "@/lib/utils";

const KINDS = {
  published: { Icon: CircleCheck, tone: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300" },
  failed: { Icon: CircleAlert, tone: "bg-destructive/10 text-destructive" },
  check: { Icon: SearchCheck, tone: "bg-amber-500/15 text-amber-600 dark:text-amber-300" },
  reconnect: { Icon: RefreshCw, tone: "bg-amber-500/15 text-amber-600 dark:text-amber-300" },
};
const POLL = 60_000;

function ago(iso) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 7 ? `${d} d ago` : new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** The bell in the top bar: unread count, a list, and mark as read. Checks again every minute. */
export default function NotificationBell({ className }) {
  const router = useRouter();
  const [data, setData] = useState({ items: [], unread: 0 });
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("all");

  const load = useCallback(async () => {
    try {
      const res = await fetch(inWorkspace("/notifications"));
      if (res.ok) setData(await res.json());
    } catch {}
    setLoaded(true);
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const timer = setInterval(() => document.visibilityState === "visible" && load(), POLL);
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const markRead = async (ids) => {
    setData((d) => ({
      items: d.items.map((n) => (!ids || ids.includes(n.id) ? { ...n, readAt: n.readAt ?? new Date().toISOString() } : n)),
      unread: ids ? Math.max(0, d.unread - d.items.filter((n) => ids.includes(n.id) && !n.readAt).length) : 0,
    }));
    await fetch(inWorkspace("/notifications"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ids ? { ids } : {}) }).catch(() => {});
  };

  const openItem = (n) => {
    if (!n.readAt) markRead([n.id]);
    setOpen(false);
    if (n.data?.href) router.push(n.data.href);
  };

  const shown = tab === "unread" ? data.items.filter((n) => !n.readAt) : data.items;

  return (
    <Popover.Root open={open} onOpenChange={(next) => { setOpen(next); if (next) load(); }}>
      <Popover.Trigger
        aria-label={data.unread ? `Notifications, ${data.unread} unread` : "Notifications"}
        className={cn("relative grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-hairline bg-card text-muted-ink transition-colors hover:border-brand/40 hover:text-foreground data-[state=open]:border-brand data-[state=open]:text-brand-ink focus-visible:!outline-none", className)}
      >
        <Bell aria-hidden className="size-[1.1rem]" />
        {data.unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full border-2 border-card bg-[#e5484d] px-1 text-[10px] leading-none font-bold text-white tabular-nums">{data.unread > 99 ? "99+" : data.unread}</span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="brand brand-themed z-[60] w-[min(380px,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-hairline !bg-card shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none">
          <div className="flex items-center gap-2 border-b border-hairline px-4 py-3">
            <h2 className="!text-sm !font-semibold">Notifications</h2>
            {data.unread > 0 && <span className="rounded-full bg-tint-strong px-2 py-0.5 text-xs font-semibold text-brand-ink">{data.unread} new</span>}
            <button type="button" disabled={!data.unread} onClick={() => markRead()} className="ml-auto flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-ink hover:bg-tint disabled:cursor-default disabled:text-muted-ink disabled:hover:bg-transparent">
              <CheckCheck aria-hidden className="size-3.5" /> Mark all read
            </button>
          </div>
          <div role="tablist" aria-label="Show" className="flex gap-1 px-3 pt-2">
            {[["all", "All"], ["unread", "Unread"]].map(([v, label]) => (
              <button key={v} role="tab" aria-selected={tab === v} type="button" onClick={() => setTab(v)} className={cn("cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium", tab === v ? "bg-brand text-white" : "text-muted-ink hover:bg-tint")}>{label}</button>
            ))}
          </div>
          <ul className="max-h-[min(420px,60vh)] overflow-y-auto p-2">
            {!loaded && Array.from({ length: 3 }).map((_, i) => <li key={i} className="m-1 h-14 animate-pulse rounded-xl bg-tint" />)}
            {loaded && shown.length === 0 && (
              <li className="grid justify-items-center gap-2 px-6 py-10 text-center">
                <span className="grid size-12 place-items-center rounded-2xl bg-tint-strong text-brand-ink"><BellOff aria-hidden className="size-5" /></span>
                <p className="text-sm font-medium">{tab === "unread" ? "You're all caught up" : "No notifications yet"}</p>
                <p className="text-xs text-muted-ink">Published and failed posts, and channels that need you, show up here.</p>
              </li>
            )}
            {shown.map((n) => {
              const kind = KINDS[n.data?.kind] ?? KINDS.check;
              return (
                <li key={n.id}>
                  <button type="button" onClick={() => openItem(n)} className={cn("flex w-full cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-tint", !n.readAt && "bg-tint/50")}>
                    <span aria-hidden className={cn("mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg", kind.tone)}><kind.Icon className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-sm", !n.readAt && "font-semibold")}>{n.data?.title}</span>
                      {n.data?.body && <span className="line-clamp-2 text-xs text-muted-ink">{n.data.body}</span>}
                      <span className="mt-0.5 block text-[11px] text-muted-ink">{ago(n.createdAt)}</span>
                    </span>
                    {!n.readAt && <span aria-label="Unread" className="mt-2 size-2 shrink-0 rounded-full bg-brand" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
