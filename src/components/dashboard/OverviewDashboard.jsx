"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowRight, CalendarClock, CircleAlert, CircleCheck, Plus, RefreshCw, Share2 } from "lucide-react";
import { FaFacebook, FaInstagram, FaLinkedin, FaPinterest, FaYoutube } from "react-icons/fa";
import { FaThreads, FaXTwitter } from "react-icons/fa6";
import { SiTiktok } from "react-icons/si";
import { inWorkspace } from "@/lib/workspace-client";
import { aiMeter } from "@/lib/ai-usage";
import { cn } from "@/lib/utils";
import { Page, Segmented, StatCard, StatGrid, btn } from "@/components/layout/PageKit";
import { Donut, Spark, StackedBars } from "@/components/dashboard/charts";

const PLATFORMS = {
  facebook: { name: "Facebook", Icon: FaFacebook, color: "#1877f2" },
  instagram: { name: "Instagram", Icon: FaInstagram, color: "#e1306c" },
  youtube: { name: "YouTube", Icon: FaYoutube, color: "#ff0000" },
  tiktok: { name: "TikTok", Icon: SiTiktok, color: "#14b8a6" },
  x_twitter: { name: "X", Icon: FaXTwitter, color: "#52525b" },
  linkedin: { name: "LinkedIn", Icon: FaLinkedin, color: "#0a66c2" },
  threads: { name: "Threads", Icon: FaThreads, color: "#8b5cf6" },
  pinterest: { name: "Pinterest", Icon: FaPinterest, color: "#e60023" },
};
const SERIES = [
  { key: "published", label: "Published", color: "#10b981" },
  { key: "scheduled", label: "Scheduled", color: "#6d28d9" },
  { key: "failed", label: "Failed", color: "#e5484d" },
];
const STATUS_GROUP = { completed: "published", scheduled: "scheduled", processing: "scheduled", failed: "failed", needs_check: "failed" };
const STATUS_LABEL = { draft: "Drafts", scheduled: "Scheduled", processing: "Publishing", completed: "Published", failed: "Failed", needs_check: "Needs check", cancelled: "Cancelled" };
const STATUS_COLOR = { draft: "#a1a1aa", scheduled: "#6d28d9", processing: "#0ea5e9", completed: "#10b981", failed: "#e5484d", needs_check: "#f59e0b", cancelled: "#71717a" };
const RANGES = [{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }];
const DAY = 86_400_000;

const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
};
const when = (iso) => new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

function Card({ title, action, children, className }) {
  return (
    <section className={cn("rounded-2xl border border-hairline bg-card p-4 shadow-sm sm:p-5", className)}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="!text-base !font-semibold">{title}</h2>
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {children}
    </section>
  );
}

const BADGE = {
  scheduled: ["Scheduled", "bg-tint-strong text-brand-ink"],
  processing: ["Publishing", "bg-sky-500/15 text-sky-700 dark:text-sky-300"],
  completed: ["Published", "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"],
  failed: ["Failed", "bg-destructive/10 text-destructive"],
  needs_check: ["Needs check", "bg-amber-500/15 text-amber-700 dark:text-amber-300"],
  draft: ["Draft", "bg-tint text-muted-ink"],
};

/** The first sentence of a post, short enough for one line. */
function headline(post) {
  const text = (post.title || post.description || "").replace(/\s+/g, " ").trim();
  if (!text) return "Untitled post";
  const first = text.split(/(?<=[.!?])\s/)[0];
  return first.length > 110 ? `${first.slice(0, 107)}…` : first;
}

function PostRow({ post, onOpen }) {
  const p = PLATFORMS[post.platform] ?? { name: post.platform, Icon: Share2, color: "#6d28d9" };
  const [label, tone] = BADGE[post.status] ?? [post.status, "bg-tint text-muted-ink"];
  const problem = post.status === "failed" || post.status === "needs_check" ? post.error : "";
  return (
    <li className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 border-b border-hairline px-1 py-3 last:border-0">
      <span className="row-span-2 grid size-10 shrink-0 place-items-center rounded-xl bg-tint text-lg" style={{ color: p.color }}><p.Icon aria-hidden /></span>
      <button type="button" onClick={onOpen} title={post.description || post.title} className="min-w-0 cursor-pointer truncate text-left text-sm font-medium hover:text-brand-ink">
        {headline(post)}
      </button>
      <span className="row-span-2 flex flex-col items-end gap-1 text-right">
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", tone)}>{label}</span>
        {post.publishedUrl ? (
          <a href={post.publishedUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-brand-ink hover:underline">View post</a>
        ) : (
          <span className="text-xs whitespace-nowrap text-muted-ink">{when(post.scheduledAt)}</span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-ink">
        <span className="shrink-0">{p.name}</span>
        {post.accountName && <><span aria-hidden>·</span><span className={cn("truncate", problem && "max-w-40 shrink-0")}>{post.accountName}</span></>}
        {problem && <><span aria-hidden>·</span><span title={problem} className="truncate text-destructive">{problem}</span></>}
      </span>
    </li>
  );
}

function Empty({ icon: Icon, title, text, children }) {
  return (
    <div className="grid justify-items-center gap-3 rounded-xl border-2 border-dashed border-hairline px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-tint-strong text-brand-ink"><Icon aria-hidden className="size-5" /></span>
      <div>
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 max-w-sm text-xs text-muted-ink">{text}</p>
      </div>
      {children}
    </div>
  );
}

export default function OverviewDashboard() {
  const router = useRouter();
  const { data: session } = useSession();
  const [posts, setPosts] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [usage, setUsage] = useState(null);
  const [range, setRange] = useState("30");
  const [refreshing, setRefreshing] = useState(false);
  const [feed, setFeed] = useState(null); // "next" | "results"; null picks whichever has posts
  // When the numbers were fetched; "today" and "upcoming" are worked out from it.
  const [now, setNow] = useState(null);

  const load = useCallback(async () => {
    const get = (path) => fetch(inWorkspace(path)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [p, a, u] = await Promise.all([get("/posts"), get("/accounts"), get("/ai/usage")]);
    setPosts(Array.isArray(p) ? p : []);
    setAccounts(Array.isArray(a) ? a : []);
    setUsage(u);
    setNow(Date.now());
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const loading = posts === null || now === null;
  const list = posts ?? [];
  const days = Number(range);

  const { buckets, upcoming, recent, byPlatform, byStatus, totals } = useMemo(() => {
    const today = new Date(now ?? 0);
    today.setHours(0, 0, 0, 0);
    const start = today.getTime() - (days - 1) * DAY;
    const end = today.getTime() + 8 * DAY;
    const fmt = { day: "numeric", month: "short" };
    const rows = [];
    const index = new Map();
    for (let t = start; t < end; t += DAY) {
      index.set(dayKey(t), rows.length);
      rows.push({ label: new Date(t).toLocaleDateString(undefined, fmt), published: 0, scheduled: 0, failed: 0 });
    }
    const inRange = list.filter((p) => {
      const t = new Date(p.scheduledAt).getTime();
      return t >= start && t < end;
    });
    for (const p of inRange) {
      const group = STATUS_GROUP[p.status];
      const at = index.get(dayKey(p.scheduledAt));
      if (group && at !== undefined) rows[at][group] += 1;
    }
    const platformCounts = {};
    for (const p of inRange) platformCounts[p.platform] = (platformCounts[p.platform] || 0) + 1;
    const statusCounts = {};
    for (const p of list) statusCounts[p.status] = (statusCounts[p.status] || 0) + 1;
    const past = inRange.filter((p) => new Date(p.scheduledAt).getTime() <= now);
    return {
      buckets: rows,
      upcoming: list.filter((p) => p.status === "scheduled" && new Date(p.scheduledAt).getTime() > now).sort((a, b) => new Date(a.scheduledAt) - new Date(b.scheduledAt)),
      recent: list.filter((p) => ["completed", "failed", "needs_check"].includes(p.status)).sort((a, b) => new Date(b.updatedAt || b.scheduledAt) - new Date(a.updatedAt || a.scheduledAt)),
      byPlatform: Object.entries(platformCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k, label: PLATFORMS[k]?.name ?? k, value: v, color: PLATFORMS[k]?.color ?? "#6d28d9" })),
      byStatus: Object.entries(statusCounts).sort((a, b) => b[1] - a[1]),
      totals: {
        published: past.filter((p) => p.status === "completed").length,
        failed: past.filter((p) => STATUS_GROUP[p.status] === "failed").length,
        rate: past.length ? Math.round((past.filter((p) => p.status === "completed").length / Math.max(1, past.filter((p) => STATUS_GROUP[p.status]).length)) * 100) : null,
      },
    };
  }, [list, days, now]);

  const scheduledCount = upcoming.length;
  const spark = (key) => buckets.slice(0, days).map((b) => b[key]);
  const first = session?.user?.name?.trim().split(/\s+/)[0];
  const ai = aiMeter(usage);
  const aiPct = ai.pct;
  const statusMax = Math.max(1, ...byStatus.map(([, n]) => n));
  const openCalendar = () => router.push("/calendar");
  const shownFeed = feed ?? (upcoming.length || !recent.length ? "next" : "results");
  const feedPosts = shownFeed === "next" ? upcoming : recent;

  return (
    <Page>
      <section className="sg-welcome">
        <div className="relative flex flex-wrap items-end gap-4 md:pr-40">
          <div className="max-w-xl">
            <h2 className="!text-[clamp(1.35rem,2.2vw,1.7rem)]">{first ? `Hello, ${first}` : "Hello"}</h2>
            <p className="mt-1.5 text-sm text-white/80">
              {loading ? "Getting your numbers ready." : scheduledCount ? `${scheduledCount} ${scheduledCount === 1 ? "post is" : "posts are"} lined up. ${totals.published} published in the last ${days} days.` : "Nothing is lined up yet. Start with one post."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/compose" className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-[#1b1440] transition-colors hover:bg-[#ece6ff]"><Plus aria-hidden className="size-4" /> Create post</Link>
            <Link href="/calendar" className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-white/30 bg-white/10 px-4 text-sm font-medium text-white transition-colors hover:border-white/60 hover:bg-white/15"><CalendarClock aria-hidden className="size-4" /> Open calendar</Link>
          </div>
        </div>
      </section>

      <StatGrid>
        <StatCard icon={CalendarClock} tone="brand" label="Scheduled to go out" value={scheduledCount} loading={loading} aside={<Spark points={buckets.slice(days - 1).map((b) => b.scheduled)} />} />
        <StatCard icon={CircleCheck} tone="emerald" label={`Published · ${days} days`} value={totals.published} loading={loading} aside={<Spark points={spark("published")} color="#10b981" />} />
        <StatCard icon={CircleAlert} tone="pink" label={`Failed · ${days} days`} value={totals.failed} loading={loading} note={totals.rate !== null ? <span className="text-muted-ink">{totals.rate}% success rate</span> : null} aside={<Spark points={spark("failed")} color="#e5484d" />} />
        <StatCard icon={Share2} tone="sky" label="Connected channels" value={accounts?.length ?? 0} loading={accounts === null} />
      </StatGrid>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-hairline bg-card p-2 shadow-sm">
        <Segmented label="Time range" value={range} onChange={setRange} options={RANGES} />
        <span className="px-2 text-xs text-muted-ink">Charts show the last {days} days and the next 7.</span>
        <button type="button" disabled={refreshing} onClick={async () => { setRefreshing(true); await load(); setRefreshing(false); }} aria-label="Refresh" title="Refresh" className={cn(btn.icon, "ml-auto")}>
          <RefreshCw aria-hidden className={cn("size-4", refreshing && "animate-spin")} />
        </button>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card
          title="Posting activity"
          action={<span className="flex flex-wrap gap-3 text-xs text-muted-ink">{SERIES.map((s) => <span key={s.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: s.color }} />{s.label}</span>)}</span>}
        >
          {loading ? <div className="h-[220px] animate-pulse rounded-xl bg-tint" /> : <StackedBars buckets={buckets} series={SERIES} empty="No posts in this period yet." />}
        </Card>
        <Card title="Posts by channel">
          {loading ? <div className="h-40 animate-pulse rounded-xl bg-tint" /> : <Donut slices={byPlatform} label="posts" />}
        </Card>
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <Card
          title="Posts"
          action={
            <Segmented
              label="Show"
              value={shownFeed}
              onChange={setFeed}
              options={[
                { value: "next", label: `Up next${upcoming.length ? ` · ${upcoming.length}` : ""}` },
                { value: "results", label: `Latest results${recent.length ? ` · ${recent.length}` : ""}` },
              ]}
            />
          }
        >
          {loading ? (
            <div className="grid gap-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-tint" />)}</div>
          ) : feedPosts.length ? (
            <>
              <ul>{feedPosts.slice(0, 6).map((p) => <PostRow key={p.id} post={p} onOpen={openCalendar} />)}</ul>
              <div className="mt-3 flex justify-end">
                <button type="button" onClick={openCalendar} className="flex cursor-pointer items-center gap-1 text-sm font-semibold text-brand-ink hover:underline">Open calendar <ArrowRight aria-hidden className="size-4" /></button>
              </div>
            </>
          ) : shownFeed === "next" ? (
            <Empty icon={CalendarClock} title="Nothing scheduled yet" text="Posts you schedule show up here in time order.">
              <Link href="/compose" className={cn(btn.primary, "mt-2")}><Plus aria-hidden className="size-4" /> Create post</Link>
            </Empty>
          ) : (
            <Empty icon={CircleCheck} title="No results yet" text="Published and failed posts show up here, with a link to each live post." />
          )}
        </Card>

        <div className="grid gap-5">
          <Card title="Posts by status" action={<span className="text-xs text-muted-ink tabular-nums">{list.length} total</span>}>
            {byStatus.length ? (
              <>
                <div aria-hidden className="flex h-3 overflow-hidden rounded-full bg-tint">
                  {byStatus.map(([status, n]) => <span key={status} title={`${STATUS_LABEL[status] ?? status}: ${n}`} style={{ width: `${(n / list.length) * 100}%`, background: STATUS_COLOR[status] ?? "#6d28d9" }} />)}
                </div>
                <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
                  {byStatus.map(([status, n]) => (
                    <li key={status} className="flex items-center gap-2 text-sm">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ background: STATUS_COLOR[status] ?? "#6d28d9" }} />
                      <span className="truncate">{STATUS_LABEL[status] ?? status}</span>
                      <span className="ml-auto text-muted-ink tabular-nums">{n}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-muted-ink">{loading ? "Loading…" : "No posts yet."}</p>
            )}
          </Card>

          <Card title="AI this month" action={<Link href="/studio" className="flex items-center gap-1 text-sm font-semibold text-brand-ink hover:underline">AI studio <ArrowRight aria-hidden className="size-4" /></Link>}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-2xl font-semibold tabular-nums">{ai.used}</span>
              <span className="text-xs text-muted-ink tabular-nums">of {ai.limit} {ai.unit} · {Math.round(aiPct)}% used</span>
            </div>
            <div aria-hidden className="mt-2 h-2.5 overflow-hidden rounded-full bg-tint-strong">
              <div className={cn("h-full rounded-full transition-[width] duration-700", aiPct >= 90 ? "bg-destructive" : aiPct >= 70 ? "bg-amber-500" : "bg-brand")} style={{ width: `${Math.max(aiPct, 2)}%` }} />
            </div>
            <dl className={cn("mt-4 grid gap-2 text-center", usage?.shared ? "grid-cols-2" : "grid-cols-3")}>
              {[
                !usage?.shared && ["Tokens", usage ? Intl.NumberFormat(undefined, { notation: "compact" }).format(usage.tokens) : "—"],
                ["Images", usage?.images ?? "—"],
                ["Resets", usage ? new Date(usage.resetsAt).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "—"],
              ].filter(Boolean).map(([k, v]) => (
                <div key={k} className="rounded-xl bg-tint/60 px-2 py-2.5">
                  <dd className="text-sm font-semibold tabular-nums">{v}</dd>
                  <dt className="text-[11px] text-muted-ink">{k}</dt>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </Page>
  );
}
