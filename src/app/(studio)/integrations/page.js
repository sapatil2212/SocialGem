"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { FaFacebook, FaInstagram, FaLinkedin, FaPinterest, FaYoutube } from "react-icons/fa";
import { FaThreads, FaXTwitter } from "react-icons/fa6";
import { SiTiktok } from "react-icons/si";
import { Check, CircleAlert, ExternalLink, Info, Layers, LoaderCircle, Lock, Pencil, PlugZap, Plus, Power, RefreshCw, Share2, TriangleAlert, X } from "lucide-react";
import { announceAccounts, CONNECT_MESSAGES, onAccountsChanged, openConnect } from "@/lib/connect-client";
import { inWorkspace } from "@/lib/workspace-client";
import { usePlan } from "@/components/layout/PlanProvider";
import { askConfirm } from "@/components/ui/confirm";
import { Page, StatCard, StatGrid, btn } from "@/components/layout/PageKit";
import { cn } from "@/lib/utils";

const PLATFORMS = [
  { key: "facebook", name: "Facebook", Icon: FaFacebook, color: "#1877f2", text: "Pages you manage. Personal profiles and Groups are not possible on any tool." },
  { key: "instagram", name: "Instagram", Icon: FaInstagram, color: "#e1306c", text: "Business or Creator accounts." },
  { key: "youtube", name: "YouTube", Icon: FaYoutube, color: "#ff0000", text: "Videos on your channel. Each post needs a video and a title." },
  { key: "tiktok", name: "TikTok", Icon: SiTiktok, color: "currentColor", text: "Short videos. Each post needs a video." },
  { key: "x_twitter", name: "X", Icon: FaXTwitter, color: "currentColor", text: "Text posts for now. Pictures come later." },
  { key: "linkedin", name: "LinkedIn", Icon: FaLinkedin, color: "#0a66c2", text: "Your personal profile, with a picture or video. Company Pages come later." },
  { key: "threads", name: "Threads", Icon: FaThreads, color: "currentColor", text: "Text and media." },
  { key: "pinterest", name: "Pinterest", Icon: FaPinterest, color: "#e60023", text: "Pins on your boards. Each Pin needs a photo." },
];
const UNAVAILABLE = { setup: "Not set up yet", off: "Not available yet", testing: "Not available yet" };
const REFRESH = 20_000;
const SHARED_LOGIN = ["facebook", "instagram"];
const OFFLINE = "We could not reach SocialGem. Check your internet connection.";

const small = cn(btn.sm, "min-h-9");
const primary = cn(btn.primary, "min-h-9 px-3 text-xs shadow-none");
const card = "rounded-2xl border border-hairline bg-card";
const day = (value) => new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

async function json(path, options) {
  const response = await fetch(inWorkspace(path), options).catch(() => {
    throw new Error(OFFLINE);
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) throw new Error(data?.error || "Something went wrong. Please try again.");
  return data;
}

// What each saved state means to the person.
const STATUS = {
  ACTIVE: { label: "Active", dot: "bg-emerald-500", pill: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  NEEDS_RECONNECT: { label: "Needs reconnecting", dot: "bg-amber-500", pill: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  DISCONNECTED: { label: "Switched off", dot: "bg-zinc-400", pill: "bg-zinc-500/10 text-muted-ink" },
};

function PlatformIcon({ platform, muted = false }) {
  const { Icon, color } = platform;
  return (
    <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-xl border border-hairline bg-tint text-lg", muted && "opacity-50 grayscale")} style={{ color }}>
      <Icon />
    </span>
  );
}

const TONES = {
  warn: { box: "border-amber-500/40 bg-amber-500/10", icon: TriangleAlert, ink: "text-amber-600 dark:text-amber-400" },
  info: { box: "border-hairline bg-tint", icon: Info, ink: "text-brand-ink" },
  busy: { box: "border-brand/40 bg-tint", icon: LoaderCircle, ink: "animate-spin text-brand-ink motion-reduce:animate-none" },
};

function Notice({ tone = "warn", title, children, actions, role = "status" }) {
  const { box, icon: Icon, ink } = TONES[tone];
  return (
    <div role={role} className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border p-4", box)}>
      <Icon aria-hidden className={cn("size-5 shrink-0", ink)} />
      <div className="min-w-52 flex-1 text-sm">
        {title && <p className="font-semibold">{title}</p>}
        <p className={title ? "text-muted-ink" : ""}>{children}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

function AccountRow({ account, platform, canManage, canConnect, busy, onReconnect, onChanged }) {
  const status = STATUS[account.status] ?? STATUS.NEEDS_RECONNECT;
  const off = account.status === "DISCONNECTED";
  const shared = SHARED_LOGIN.includes(platform.key);
  const reconnect = account.status === "NEEDS_RECONNECT" || Boolean(account.expires_at);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(account.account_name);
  const [working, setWorking] = useState(false);
  const initial = [...account.account_name.replace(/^@/, "")][0]?.toUpperCase() ?? "?";

  const detail = off
    ? "Nothing is posted to it until you turn it back on."
    : account.status === "NEEDS_RECONNECT"
      ? "The sign-in has ended. Reconnect it, or scheduled posts will not go out."
      : account.expires_at
        ? `The sign-in ends on ${day(account.expires_at)}. Reconnect before then to keep posting.`
        : account.connected_at
          ? `Connected on ${day(account.connected_at)}`
          : "Ready to post";

  const run = async (work) => {
    setWorking(true);
    try {
      await work();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setWorking(false);
    }
  };
  const save = (event) => {
    event.preventDefault();
    const next = name.trim();
    if (working || !next) return;
    if (next === account.account_name) return setEditing(false);
    run(async () => {
      const body = JSON.stringify({ accountName: next });
      const saved = await json(`/accounts/${account.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body });
      onChanged({ ...account, account_name: saved.account_name });
      announceAccounts();
      setEditing(false);
    });
  };
  const disconnect = async () => {
    const ok = await askConfirm({
      title: `Disconnect ${account.account_name}?`,
      body: "SocialGem stops posting to it, and scheduled posts for it will not go out. It stays in this list, and you can turn it back on at any time.",
      confirmLabel: "Disconnect",
      tone: "danger",
    });
    if (!ok) return;
    run(async () => {
      await json(`/accounts/${account.id}`, { method: "DELETE" });
      onChanged({ ...account, status: "DISCONNECTED", connected: false, expires_at: null });
      announceAccounts();
      toast.success(`${account.account_name} is disconnected.`);
    });
  };
  const turnOn = () =>
    run(async () => {
      const next = await json(`/accounts/${account.id}/enable`, { method: "POST" });
      onChanged(next);
      announceAccounts();
      if (next.connected) toast.success(`${account.account_name} is back on.`);
      else toast(`${account.account_name} is back on, but needs reconnecting first.`, { duration: 6000 });
    });

  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
      <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-full bg-tint-strong text-sm font-semibold text-brand-ink", off && "opacity-50")}>{initial}</span>
      {editing ? (
        <form onSubmit={save} className="flex min-w-52 flex-1 flex-wrap items-center gap-2">
          <input
            autoFocus
            aria-label="Account name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
            className="min-h-9 min-w-40 flex-1 rounded-lg border border-brand bg-background px-3 text-sm"
          />
          <button type="submit" className={small} disabled={working || !name.trim()}><Check aria-hidden className="size-3.5" /> Save</button>
          <button type="button" className={small} disabled={working} onClick={() => setEditing(false)}><X aria-hidden className="size-3.5" /> Cancel</button>
        </form>
      ) : (
        <>
          <div className="min-w-52 flex-1">
            <p className="flex flex-wrap items-center gap-2">
              <span className={cn("max-w-full truncate text-sm font-semibold", off && "text-muted-ink")} title={account.account_name}>{account.account_name}</span>
              <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", status.pill)}>
                <span aria-hidden className={cn("size-1.5 rounded-full", status.dot)} /> {status.label}
              </span>
            </p>
            <p className="mt-0.5 text-xs text-muted-ink">{detail}</p>
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              {off ? (
                <button type="button" className={small} disabled={working} onClick={turnOn}><Power aria-hidden className="size-3.5" /> Turn back on</button>
              ) : (
                <>
                  {reconnect && (
                    <button type="button" className={primary} disabled={busy || !canConnect} title={canConnect ? undefined : "Reconnecting is not available right now"} onClick={onReconnect}>
                      <RefreshCw aria-hidden className="size-3.5" /> Reconnect
                    </button>
                  )}
                  <button type="button" className={small} disabled={working} aria-label={`Rename ${account.account_name}`} title="Rename" onClick={() => { setName(account.account_name); setEditing(true); }}>
                    <Pencil aria-hidden className="size-3.5" />
                  </button>
                  {!shared && <button type="button" className={small} disabled={working} onClick={disconnect}>Disconnect</button>}
                </>
              )}
            </div>
          )}
        </>
      )}
    </li>
  );
}

/** Switches every Page of a shared Meta login off or on together. */
function PlatformSwitch({ platform, accounts, onDone }) {
  const [working, setWorking] = useState(false);
  const allOff = accounts.every((a) => a.status === "DISCONNECTED");
  const count = `${accounts.length} ${accounts.length === 1 ? "account" : "accounts"}`;
  const { key, name } = platform;
  const flip = async () => {
    if (!allOff) {
      const ok = await askConfirm({
        title: `Disconnect ${name}?`,
        body: `All ${count} on ${name} are switched off in SocialGem, and scheduled posts for them will not go out. They stay listed, and you can turn ${name} back on at any time.`,
        confirmLabel: `Disconnect ${name}`,
        tone: "danger",
      });
      if (!ok) return;
    }
    setWorking(true);
    try {
      await json(`/accounts/by-platform/${key}`, { method: allOff ? "POST" : "DELETE" });
      await onDone(allOff);
      announceAccounts();
      toast.success(allOff ? `${name} is back on.` : `${name} is disconnected.`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setWorking(false);
    }
  };
  return (
    <button type="button" className={small} disabled={working} onClick={flip}>
      <Power aria-hidden className="size-3.5" /> {allOff ? "Turn all back on" : "Disconnect all"}
    </button>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-label="Loading channels" className="space-y-3">
      {[0, 1].map((i) => (
        <div key={i} className={cn(card, "flex items-center gap-3 p-4 sm:px-5")}>
          <span className="size-10 animate-pulse rounded-xl bg-tint-strong motion-reduce:animate-none" />
          <span className="flex-1 space-y-2">
            <span className="block h-3 w-40 animate-pulse rounded bg-tint-strong motion-reduce:animate-none" />
            <span className="block h-3 w-64 max-w-full animate-pulse rounded bg-tint motion-reduce:animate-none" />
          </span>
        </div>
      ))}
    </div>
  );
}

export default function ChannelsPage() {
  const [accounts, setAccounts] = useState(null);
  const [states, setStates] = useState(null);
  const [problem, setProblem] = useState("");
  const [statesProblem, setStatesProblem] = useState("");
  const [unchecked, setUnchecked] = useState(false);
  const [canManage, setCanManage] = useState(true);
  const [checkedAt, setCheckedAt] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pending, setPending] = useState(null); // { key, url, blocked } while signing in
  const [notice, setNotice] = useState(null); // { key, result, text } when it did not work out
  const running = useRef(null);
  // Numbers the reads, so a slow, older one never overwrites a newer one or a change just made here.
  const order = useRef({ asked: 0, applied: 0 });

  const load = useCallback(async (fresh = false) => {
    const turn = ++order.current.asked;
    const response = await fetch(inWorkspace(`/accounts?all=1${fresh ? "&fresh=1" : ""}`)).catch(() => null);
    const data = response ? await response.json().catch(() => null) : null;
    if (turn < order.current.applied) return;
    order.current.applied = turn;
    if (!response?.ok || !Array.isArray(data)) return setProblem(response ? data?.error || "We could not load your channels." : OFFLINE);
    setAccounts(data);
    setUnchecked(response.headers.get("x-accounts-unchecked") === "1");
    setCanManage(response.headers.get("x-accounts-manage") !== "0");
    setCheckedAt(new Date());
    setProblem("");
  }, []);

  const loadStates = useCallback(async () => {
    try {
      setStates(await json("/accounts/platforms"));
      setStatesProblem("");
    } catch (error) {
      setStatesProblem(error.message);
    }
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(true), loadStates()]);
    setRefreshing(false);
  };

  useEffect(() => {
    const first = setTimeout(() => {
      load(true);
      loadStates();
      const result = new URLSearchParams(window.location.search).get("connect");
      if (result) {
        if (result === "connected") toast.success(CONNECT_MESSAGES.connected);
        else setNotice({ result, text: CONNECT_MESSAGES[result] || CONNECT_MESSAGES.failed });
        window.history.replaceState(null, "", "/integrations");
      }
    });
    // Live: every 20 seconds while visible, when the tab is opened again, and when another tab changes something.
    const visible = () => document.visibilityState === "visible" && load(true);
    const timer = setInterval(visible, REFRESH);
    document.addEventListener("visibilitychange", visible);
    const stop = onAccountsChanged(() => load());
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      stop();
      running.current?.abort();
    };
  }, [load, loadStates]);

  const connect = async (key) => {
    if (running.current) return; // One sign-in at a time; a double click opens one window.
    const controller = new AbortController();
    running.current = controller;
    const current = () => running.current === controller;
    setNotice(null);
    setPending({ key, url: "", blocked: false });
    try {
      const result = await openConnect(key, controller.signal, (url, blocked) => current() && setPending({ key, url, blocked }));
      if (!current() || !result) return;
      if (result === "connected") toast.success(CONNECT_MESSAGES.connected);
      else setNotice({ key, result, text: CONNECT_MESSAGES[result] || CONNECT_MESSAGES.failed });
      await load();
    } catch (error) {
      if (current()) setNotice({ key, result: "start", text: error.message });
    } finally {
      // A cancelled attempt ends late: it must not clear the one started after it.
      if (current()) {
        running.current = null;
        setPending(null);
      }
    }
  };

  const cancel = () => {
    running.current?.abort();
    running.current = null;
    setPending(null);
    load(true); // They may have finished signing in just before cancelling.
  };

  const changed = (next) => {
    order.current.applied = ++order.current.asked;
    setAccounts((list) => list?.map((a) => (a.id === next.id ? next : a)) ?? list);
  };
  const platformDone = (key) => async (turnedOn) => {
    if (!turnedOn) {
      order.current.applied = ++order.current.asked;
      setAccounts((list) => list?.map((a) => (a.platform_name === key ? { ...a, status: "DISCONNECTED", connected: false, expires_at: null } : a)) ?? list);
    }
    await load();
  };

  const list = accounts ?? [];
  const active = list.filter((a) => a.status === "ACTIVE").length;
  const attention = list.filter((a) => a.status === "NEEDS_RECONNECT");
  const mineOf = (key) => list.filter((a) => a.platform_name === key);
  const used = PLATFORMS.filter((p) => mineOf(p.key).length > 0);
  const unused = PLATFORMS.filter((p) => mineOf(p.key).length === 0).sort((a, b) => Number(states?.[b.key] === "ready") - Number(states?.[a.key] === "ready"));
  const nameOf = (key) => PLATFORMS.find((p) => p.key === key)?.name ?? "the platform";
  const busy = Boolean(pending);
  // Places left on the plan, which every workspace on the account shares. The server has the last word.
  const plan = usePlan();
  const limited = plan?.enforced;
  const full = Boolean(limited) && (plan.plan.state === "expired" || plan.channels.used >= plan.channels.limit);
  const loading = accounts === null && !problem;
  const value = (n) => (accounts === null ? "–" : n);

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-ink">
          Connections belong to this workspace only.
          {checkedAt && ` Last checked at ${checkedAt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.`}
        </p>
        <button type="button" className={small} disabled={refreshing} onClick={refresh}>
          <RefreshCw aria-hidden className={cn("size-3.5", refreshing && "animate-spin motion-reduce:animate-none")} /> Refresh
        </button>
      </div>

      <StatGrid>
        <StatCard icon={Share2} label={limited ? "Profiles on your plan" : "Active channels"} value={limited ? `${plan.channels.used} / ${plan.channels.limit}` : value(active)} tone="brand" loading={loading} />
        <StatCard icon={CircleAlert} label="Need reconnecting" value={value(attention.length)} tone="amber" loading={loading} />
        <StatCard icon={PlugZap} label="Platforms in use" value={value(used.length)} tone="sky" loading={loading} />
        <StatCard icon={Layers} label="Platforms you can add" value={states && accounts ? unused.filter((p) => states[p.key] === "ready").length : "–"} tone="emerald" loading={loading} />
      </StatGrid>

      {pending && (
        <Notice
          tone="busy"
          title={pending.url ? `Finish signing in on ${nameOf(pending.key)}` : `Opening ${nameOf(pending.key)}…`}
          actions={
            <>
              {pending.url && (
                <a href={pending.url} target="_blank" rel="noopener noreferrer" className={pending.blocked ? primary : small}>
                  <ExternalLink aria-hidden className="size-3.5" /> Open sign-in page
                </a>
              )}
              <button type="button" className={small} onClick={cancel}>Cancel</button>
            </>
          }
        >
          {pending.blocked ? "Your browser blocked the sign-in window. Open the page to continue." : "This page updates by itself when you are done. If no window is showing, open the sign-in page."}
        </Notice>
      )}

      {notice && (
        <Notice
          role="alert"
          title={notice.result === "partial" ? "Partly connected" : notice.key ? `${nameOf(notice.key)} was not connected` : "Not connected"}
          actions={
            <>
              {notice.result === "signedout" && <a href="/login?next=/integrations" className={primary}>Sign in</a>}
              {notice.key && !["partial", "signedout"].includes(notice.result) && (
                <button type="button" className={primary} disabled={busy} onClick={() => connect(notice.key)}>Try again</button>
              )}
              <button type="button" className={small} onClick={() => setNotice(null)}>Dismiss</button>
            </>
          }
        >
          {notice.text}
        </Notice>
      )}

      {problem && accounts !== null && (
        <Notice role="alert" title="This list may be out of date" actions={<button type="button" className={small} disabled={refreshing} onClick={refresh}>Try again</button>}>
          {problem}
        </Notice>
      )}
      {unchecked && !problem && (
        <Notice title="We could not check some channels">The social service is not responding, so their status may be out of date. We keep trying.</Notice>
      )}
      {statesProblem && !(accounts === null && problem) && (
        <Notice role="alert" title="We could not check which platforms are available" actions={<button type="button" className={small} disabled={refreshing} onClick={refresh}>Try again</button>}>
          {statesProblem}
        </Notice>
      )}
      {attention.length > 0 && (
        <Notice title={attention.length === 1 ? `${attention[0].account_name} needs reconnecting` : `${attention.length} channels need reconnecting`}>
          Scheduled posts for {attention.length === 1 ? "it" : "them"} will not go out until you sign in again.
        </Notice>
      )}
      {full && (
        <Notice
          tone="info"
          title={plan.plan.state === "expired" ? "Your plan has ended" : `All ${plan.channels.limit} social profiles on your ${plan.plan.name} plan are in use`}
          actions={plan.owner && <Link href="/billing#plans" className={primary}>See plans</Link>}
        >
          {plan.plan.state === "expired" ? "Choose a plan to connect more channels." : "Switch one off to make room, or upgrade to connect more."}
        </Notice>
      )}
      {!canManage && <Notice tone="info">Only owners and admins can add or change channels. Ask one of them if something needs reconnecting.</Notice>}

      {loading && <Skeleton />}

      {accounts === null && problem && (
        <div role="alert" className={cn(card, "flex flex-col items-center gap-3 px-6 py-12 text-center")}>
          <TriangleAlert aria-hidden className="size-8 text-amber-500" />
          <h2 className="!text-base !font-semibold">Your channels did not load</h2>
          <p className="max-w-md text-sm text-muted-ink">{problem}</p>
          <button type="button" className={btn.secondary} disabled={refreshing} onClick={refresh}>
            <RefreshCw aria-hidden className={cn("size-4", refreshing && "animate-spin motion-reduce:animate-none")} /> Try again
          </button>
        </div>
      )}

      {accounts !== null && (
        <>
          <section aria-labelledby="your-channels" className="space-y-3">
            <h2 id="your-channels" className="!text-sm !font-semibold">Your channels</h2>
            {used.length === 0 && (
              <div className="rounded-2xl border border-dashed border-hairline bg-card px-6 py-10 text-center">
                <p className="text-sm font-semibold">No channels connected yet</p>
                <p className="mt-1 text-sm text-muted-ink">{canManage ? "Pick a platform below and sign in. It takes about a minute." : "An owner or admin can connect the first one."}</p>
              </div>
            )}
            {used.map((platform) => {
              const mine = mineOf(platform.key);
              const ready = states?.[platform.key] === "ready";
              const shared = SHARED_LOGIN.includes(platform.key);
              const on = mine.filter((a) => a.status === "ACTIVE").length;
              return (
                <article key={platform.key} aria-label={platform.name} className={card}>
                  <div className="flex flex-wrap items-center gap-3 border-b border-hairline p-4 sm:px-5">
                    <PlatformIcon platform={platform} />
                    <div className="min-w-40 flex-1">
                      <h3 className="!text-sm !font-semibold">{platform.name}</h3>
                      <p className="text-xs text-muted-ink">
                        {on} of {mine.length} active
                        {states && !ready && (states[platform.key] === "upgrade" ? " · Not on your plan" : " · New connections are not available right now")}
                      </p>
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap items-center gap-2">
                        {shared && <PlatformSwitch platform={platform} accounts={mine} onDone={platformDone(platform.key)} />}
                        {ready && (
                          <button type="button" className={small} disabled={busy || full} title={full ? "No social profiles left on your plan" : undefined} onClick={() => connect(platform.key)}>
                            <Plus aria-hidden className="size-3.5" /> {shared ? "Add pages" : "Add another"}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <ul className="divide-y divide-hairline">
                    {mine.map((account) => (
                      <AccountRow
                        key={account.id}
                        account={account}
                        platform={platform}
                        canManage={canManage}
                        canConnect={ready}
                        busy={busy}
                        onReconnect={() => connect(platform.key)}
                        onChanged={changed}
                      />
                    ))}
                  </ul>
                </article>
              );
            })}
          </section>

          {unused.length > 0 && (
            <section aria-labelledby="add-channel" className="space-y-3">
              <h2 id="add-channel" className="!text-sm !font-semibold">Connect your favorite accounts</h2>
              <ul className="grid grid-cols-4 gap-3 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-8 xl:grid-cols-10">
                {unused
                  .filter((platform) => !states || ["ready", "upgrade"].includes(states[platform.key]))
                  .map((platform) => {
                    const waiting = pending?.key === platform.key;
                    if (states?.[platform.key] === "upgrade") {
                      return (
                        <li key={platform.key}>
                          <Link
                            href="/billing#plans"
                            aria-label={`${platform.name} is not on your plan. See plans`}
                            title={`${platform.name} is not on your plan`}
                            className="group relative flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-hairline bg-card p-3 transition-colors hover:border-brand/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                          >
                            <Lock aria-hidden className="absolute top-2 right-2 size-3.5 text-muted-ink" />
                            <platform.Icon aria-hidden className="size-8 opacity-35 grayscale" style={{ color: platform.color === "currentColor" ? undefined : platform.color }} />
                            <span className="w-full truncate text-center text-[11px] font-medium leading-tight text-muted-ink group-hover:text-brand-ink">Upgrade</span>
                          </Link>
                        </li>
                      );
                    }
                    return (
                      <li key={platform.key}>
                        <button
                          type="button"
                          disabled={busy || !canManage || full}
                          aria-label={`Connect ${platform.name}`}
                          title={platform.name}
                          onClick={() => connect(platform.key)}
                          className={cn(
                            "group flex w-full flex-col items-center gap-2 rounded-2xl border border-hairline bg-card p-3 transition-all",
                            "hover:border-brand/40 hover:shadow-md hover:-translate-y-0.5",
                            "disabled:pointer-events-none disabled:opacity-50",
                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40",
                            waiting && "border-brand/40 bg-tint"
                          )}
                        >
                          {waiting ? (
                            <LoaderCircle
                              aria-hidden
                              className="size-8 animate-spin text-brand-ink motion-reduce:animate-none"
                            />
                          ) : (
                            <platform.Icon
                              aria-hidden
                              className="size-8 transition-transform group-hover:scale-110 motion-reduce:transition-none"
                              style={{ color: platform.color === "currentColor" ? undefined : platform.color }}
                            />
                          )}
                          <span className="w-full truncate text-center text-[11px] font-medium leading-tight text-muted-ink group-hover:text-foreground">
                            {waiting ? "Waiting…" : platform.name}
                          </span>
                        </button>
                      </li>
                    );
                  })}
              </ul>
            </section>
          )}
        </>
      )}
    </Page>
  );
}
