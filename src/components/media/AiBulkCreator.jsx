"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import toast from "react-hot-toast";
import { ArrowLeft, Check, CircleAlert, Clock, FileText, ImagePlus, Images, LoaderCircle, Minus, PenSquare, Plus, RefreshCw, Sparkles, Wand2, X } from "lucide-react";
import { FaFacebook, FaInstagram, FaLinkedin, FaPinterest } from "react-icons/fa";
import { FaThreads, FaXTwitter } from "react-icons/fa6";
import { inWorkspace } from "@/lib/workspace-client";
import { cn } from "@/lib/utils";

// Bulk AI creation from the Media page: one brief, as many different pictures as the person
// asks for, each saved into the library as it arrives. With "Images + posts", every picture
// also gets a caption per channel, and the batch can be saved as drafts or scheduled a day apart.

// Pictures only, so the video-only channels (YouTube, TikTok) are left out.
const PLATFORMS = {
  instagram: { name: "Instagram", Icon: FaInstagram, color: "text-[#e1306c]", limit: 2200 },
  facebook: { name: "Facebook", Icon: FaFacebook, color: "text-[#1877f2]", limit: 2000 },
  linkedin: { name: "LinkedIn", Icon: FaLinkedin, color: "text-[#0a66c2]", limit: 3000 },
  x_twitter: { name: "X", Icon: FaXTwitter, color: "text-foreground", limit: 280 },
  threads: { name: "Threads", Icon: FaThreads, color: "text-foreground", limit: 500 },
  pinterest: { name: "Pinterest", Icon: FaPinterest, color: "text-[#e60023]", limit: 500 },
};
const NEEDS_TITLE = ["pinterest"];
const COUNTS = [1, 2, 3, 4, 6, 8, 10, 12];
const MAX = 12;
const AT_ONCE = 3;
const TONES = ["Friendly", "Professional", "Playful", "Bold", "Informative"];
const STARTERS = ["A week of posts for our new collection", "Festive offers for Diwali", "Tips our customers will find useful", "Behind the scenes at our shop"];

const keyOf = (a) => {
  const p = (a.platform_name || "").toLowerCase();
  return p === "x" || p === "twitter" ? "x_twitter" : p;
};
const fullText = (post) => [post.caption.trim(), post.hashtags.join(" ")].filter(Boolean).join("\n\n");
const newKey = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2, 10)}`);
// The same saved logo as the Create post page (CreateFlow), kept in this browser per workspace.
const logoKey = () => `sg-logo:${inWorkspace("")}`;
const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

async function call(path, body) {
  const res = await fetch(inWorkspace(path), body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

const field = "w-full rounded-lg border border-hairline bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-ink/70 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/15";
const primary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-hover cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-hairline bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-brand/40 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50";
const label = "mb-2 block text-sm font-medium";
const Spinner = ({ className }) => <LoaderCircle aria-hidden className={cn("animate-spin motion-reduce:animate-none", className)} />;

/**
 * Stays mounted while `open` toggles, so a batch keeps running (and keeps its results)
 * while the person edits one of its posts in the composer.
 */
export default function AiBulkCreator({ open, onOpenChange, onProgress, folders = [], currentFolder = "", onChanged, onUseInPost }) {
  const [phase, setPhase] = useState("setup"); // "setup" | "results"
  const [ready, setReady] = useState(null);
  const [accounts, setAccounts] = useState(null);

  const [brief, setBrief] = useState("");
  const [count, setCount] = useState(4);
  const [withPosts, setWithPosts] = useState(false);
  const [chosen, setChosen] = useState([]);
  const [tone, setTone] = useState(TONES[0]);
  const [engine, setEngine] = useState("auto");
  const [sharp, setSharp] = useState(false);
  const [folder, setFolder] = useState(currentFolder || "AI images");
  const [logo, setLogo] = useState(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const logoInput = useRef(null);

  const [planning, setPlanning] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState([]);
  const [batch, setBatch] = useState(null); // the settings this batch was made with
  const [when, setWhen] = useState(() => ({ later: true, day: localDay(new Date(Date.now() + 86_400_000)), time: "10:00" }));
  const [saving, setSaving] = useState(false);
  const run = useRef(0);

  useEffect(() => {
    // Read after the first paint so the server and browser render the same thing.
    Promise.resolve().then(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(logoKey()) || "null");
        if (saved?.url) setLogo(saved);
      } catch {}
    });
  }, []);

  const uploadLogo = async (file) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast.error("Use a PNG, JPG or WebP logo. PNG with a clear background works best.");
    setLogoBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(inWorkspace("/upload"), { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) throw new Error(data.error || "The upload failed.");
      const next = { url: data.url, name: file.name.slice(0, 60) };
      setLogo(next);
      try {
        localStorage.setItem(logoKey(), JSON.stringify(next));
      } catch {}
      if (ready?.engines?.gemini) setEngine("gemini");
      toast.success("Logo added. Every picture will include it.");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLogoBusy(false);
    }
  };
  const removeLogo = () => {
    setLogo(null);
    try {
      localStorage.removeItem(logoKey());
    } catch {}
  };

  useEffect(() => {
    call("/media/ai")
      .then((r) => {
        setReady(r);
        setEngine(r.default || "auto");
      })
      .catch(() => setReady({ writer: false, images: false, engines: {} }));
    fetch(inWorkspace("/accounts"))
      .then((res) => (res.ok ? res.json() : []))
      .then((rows) => setAccounts(Array.isArray(rows) ? rows : []))
      .catch(() => setAccounts([]));
  }, []);

  // One channel per platform: the first connected account. With nothing connected, captions
  // can still be written for every picture channel and saved as drafts.
  const channels = useMemo(() => {
    const byKey = new Map();
    for (const a of accounts || []) {
      const key = keyOf(a);
      if (PLATFORMS[key] && a.connected !== false && !byKey.has(key)) byKey.set(key, a);
    }
    const connected = [...byKey.entries()].map(([key, account]) => ({ key, account, ...PLATFORMS[key] }));
    return connected.length ? connected : Object.keys(PLATFORMS).map((key) => ({ key, account: null, ...PLATFORMS[key] }));
  }, [accounts]);
  const anyConnected = channels.some((c) => c.account);

  // Ticks the connected channels the first time posts are asked for.
  const pickWithPosts = (value) => {
    setWithPosts(value);
    if (value && !chosen.length && anyConnected) setChosen(channels.filter((c) => c.account).map((c) => c.key));
  };

  const folderOptions = useMemo(() => {
    const names = new Map([["ai images", "AI images"]]);
    for (const f of folders) names.set(f.name.toLowerCase(), f.name);
    if (currentFolder) names.set(currentFolder.toLowerCase(), currentFolder);
    return [...names.values()];
  }, [folders, currentFolder]);

  const patch = (id, change) => setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...(typeof change === "function" ? change(it) : change) } : it)));

  // ---- Pictures ----
  const makeOne = async (item, settings, myRun) => {
    patch(item.id, { status: "making", error: "" });
    try {
      const data = await call("/media/ai/image", { prompt: item.imagePrompt, name: item.title, folder: settings.folder, engine: settings.engine, quality: settings.sharp ? "sharp" : "standard", logoUrl: settings.logoUrl, logoPlace: item.logoPlace || "" });
      if (myRun !== run.current) return;
      patch(item.id, { status: "done", asset: data.asset });
      onChanged?.();
    } catch (e) {
      if (myRun !== run.current) return;
      patch(item.id, { status: "failed", error: e.message });
    }
  };

  // A few at a time, so the first pictures arrive quickly without flooding the provider.
  const makeAll = async (list, settings, myRun) => {
    const queue = [...list];
    const worker = async () => {
      while (queue.length && myRun === run.current) await makeOne(queue.shift(), settings, myRun);
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
    if (myRun === run.current) toast.success("Your AI batch is ready. The pictures are in your library.");
  };

  const start = async () => {
    if (brief.trim().length < 3) return setError("Say what the pictures are about.");
    if (withPosts && !chosen.length) return setError("Choose at least one channel for the captions.");
    setError("");
    setPlanning(true);
    const myRun = ++run.current;
    // A logo needs Gemini (the only engine that takes the real logo picture), as on Create post.
    const useEngine = logo && ready?.engines?.gemini ? "gemini" : engine;
    const settings = { folder, engine: useEngine, sharp: sharp && useEngine === "gemini", withPosts, platforms: withPosts ? chosen : [], logoUrl: logo?.url || "" };
    try {
      const data = await call("/media/ai/plan", { brief: brief.trim(), count, platforms: settings.platforms, tone, logo: Boolean(settings.logoUrl) });
      if (myRun !== run.current) return;
      const list = data.items.map((it, n) => ({
        id: `${myRun}-${n}`,
        title: it.title,
        imagePrompt: it.imagePrompt,
        logoPlace: it.logoPlace || "",
        posts: Object.fromEntries(it.posts.map((p) => [p.platform, { title: p.title, caption: p.caption, hashtags: p.hashtags }])),
        tab: settings.platforms.find((p) => it.posts.some((x) => x.platform === p)) || "",
        status: "queued",
        asset: null,
        error: "",
        picked: true,
        saved: "",
        saveError: "",
        requestKey: newKey(),
      }));
      setItems(list);
      setBatch(settings);
      setPhase("results");
      if (list.length < count) toast(`The AI planned ${list.length} of ${count}.`, { icon: "ℹ️" });
      makeAll(list, settings, myRun);
    } catch (e) {
      if (myRun === run.current) setError(e.message);
    } finally {
      if (myRun === run.current) setPlanning(false);
    }
  };

  const remake = (item) => {
    makeOne(item, batch, run.current);
  };

  const backToSetup = () => {
    run.current++; // pictures already asked for still finish and land in the library
    setItems([]);
    setPhase("setup");
  };

  // ---- Posts ----
  const setPost = (id, platform, change) => patch(id, (it) => ({ posts: { ...it.posts, [platform]: { ...it.posts[platform], ...change } } }));

  const savePosts = async () => {
    const picked = items.filter((it) => it.picked && it.status === "done" && it.saved !== "saved");
    if (!picked.length) return;
    const later = when.later;
    const first = later ? new Date(`${when.day}T${when.time}:00`) : null;
    if (first && first.getTime() < Date.now()) return toast.error("That start time has already passed. Choose a later one.");
    setSaving(true);
    let ok = 0;
    for (const [n, it] of picked.entries()) {
      const platforms = batch.platforms.filter((p) => it.posts[p]?.caption?.trim());
      if (!platforms.length) {
        patch(it.id, { saved: "failed", saveError: "This picture has no captions." });
        continue;
      }
      patch(it.id, { saved: "saving", saveError: "" });
      const main = it.posts[platforms[0]];
      const at = first ? new Date(first.getTime() + n * 86_400_000) : null;
      try {
        await call("/posts", {
          mode: later ? "schedule" : "draft",
          requestKey: it.requestKey,
          platforms,
          platformAccountMap: Object.fromEntries(platforms.map((p) => [p, String(channels.find((c) => c.key === p)?.account?.id ?? "")])),
          platformOverrides: Object.fromEntries(platforms.map((p) => [p, { title: it.posts[p].title || "", description: fullText(it.posts[p]) }])),
          title: main.title || it.title,
          description: fullText(main),
          tags: "",
          mediaUrl: it.asset.url,
          scheduledAt: at ? at.toISOString() : null,
          privacy: "public",
        });
        patch(it.id, { saved: "saved" });
        ok++;
      } catch (e) {
        patch(it.id, { saved: "failed", saveError: e.message });
      }
    }
    setSaving(false);
    if (ok) toast.success(later ? `${ok} ${ok === 1 ? "post" : "posts"} scheduled, one a day` : `${ok} ${ok === 1 ? "draft" : "drafts"} saved`);
  };

  // Closing only hides the dialog: a batch keeps going and its pictures land in the library.
  const close = () => onOpenChange(false);

  const done = items.filter((it) => it.status === "done").length;
  const failed = items.filter((it) => it.status === "failed").length;
  const busy = items.some((it) => it.status === "queued" || it.status === "making");
  useEffect(() => {
    onProgress?.(busy ? { done, total: items.length } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, done, items.length]);
  const pickedReady = items.filter((it) => it.picked && it.status === "done" && it.saved !== "saved");
  const canSchedule = batch?.platforms.every((p) => channels.find((c) => c.key === p)?.account);
  const engines = ready?.engines || {};
  const notReady = ready && (!ready.images || !ready.writer);

  return (
    <Dialog.Root open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[#080718]/55 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in motion-reduce:animate-none" />
        <Dialog.Content
          onInteractOutside={(e) => e.preventDefault()}
          className="brand brand-themed fixed top-1/2 left-1/2 z-[91] flex max-h-[calc(100dvh-2rem)] w-[min(1100px,calc(100vw-2rem))] -translate-1/2 flex-col overflow-hidden rounded-2xl border border-hairline !bg-card text-foreground shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in data-[state=open]:zoom-in-95 motion-reduce:animate-none"
        >
          {/* Header */}
          <div className="flex items-start gap-3 border-b border-hairline px-5 py-4">
            <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-tint-strong text-brand-ink"><Sparkles className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="!text-[1.05rem] !leading-snug !tracking-tight">Create with AI</Dialog.Title>
              <Dialog.Description className="mt-0.5 text-sm text-muted-ink">
                {phase === "setup" ? "Describe it once and get as many different pictures as you need, with captions if you like." : busy ? `Making your pictures · ${done} of ${items.length} ready` : `${done} of ${items.length} pictures ready${failed ? ` · ${failed} failed` : ""}. They are saved in “${batch?.folder}”.`}
              </Dialog.Description>
            </div>
            <button type="button" onClick={close} aria-label="Close" className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-ink hover:bg-tint hover:text-foreground"><X aria-hidden className="size-4" /></button>
          </div>
          {phase === "results" && (
            <div className="h-1 bg-tint" aria-hidden>
              <div className="h-full bg-brand transition-[width] duration-500" style={{ width: `${items.length ? ((done + failed) / items.length) * 100 : 0}%` }} />
            </div>
          )}

          {/* Body */}
          <div className="min-h-0 flex-1 overflow-y-auto bg-background/60">
            {phase === "setup" ? (
              <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                <div className="min-w-0 space-y-6">
                  {notReady && (
                    <p className="flex gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm"><CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" /> AI is not fully set up on this server yet. Add MUAPI_API_KEY (or ANTHROPIC_API_KEY and GEMINI_API_KEY).</p>
                  )}
                  <div>
                    <label htmlFor="ai-brief" className={label}>What should the pictures be about?</label>
                    <textarea id="ai-brief" value={brief} onChange={(e) => setBrief(e.target.value)} rows={4} maxLength={3000} autoFocus placeholder="e.g. Our new summer cold coffee range, bright and fresh, young people in a sunny cafe. Add the headline “Beat the heat”." className={cn(field, "resize-y leading-relaxed")} />
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {STARTERS.map((s) => (
                        <button key={s} type="button" onClick={() => setBrief(s)} className="cursor-pointer rounded-full border border-hairline px-3 py-1.5 text-xs text-muted-ink hover:border-brand/40 hover:text-foreground">{s}</button>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-muted-ink">Ask for a headline or tagline and it is written into the picture, exactly as you put it in quotes.</p>
                  </div>

                  <div>
                    <span id="ai-count" className={label}>How many pictures?</span>
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="flex items-center rounded-lg border border-hairline bg-card" role="group" aria-labelledby="ai-count">
                        <button type="button" onClick={() => setCount((c) => Math.max(1, c - 1))} disabled={count <= 1} aria-label="Fewer" className="grid size-10 cursor-pointer place-items-center text-muted-ink hover:text-foreground disabled:opacity-40"><Minus aria-hidden className="size-4" /></button>
                        <input type="number" min={1} max={MAX} value={count} onChange={(e) => setCount(Math.min(MAX, Math.max(1, Number(e.target.value) || 1)))} aria-label="Number of pictures" className="h-10 w-12 border-x border-hairline bg-transparent text-center text-sm font-semibold tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
                        <button type="button" onClick={() => setCount((c) => Math.min(MAX, c + 1))} disabled={count >= MAX} aria-label="More" className="grid size-10 cursor-pointer place-items-center text-muted-ink hover:text-foreground disabled:opacity-40"><Plus aria-hidden className="size-4" /></button>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {COUNTS.map((n) => (
                          <button key={n} type="button" aria-pressed={count === n} onClick={() => setCount(n)} className={cn("min-h-8 min-w-9 cursor-pointer rounded-full border px-2.5 text-sm tabular-nums", count === n ? "border-brand bg-brand font-semibold text-white" : "border-hairline bg-card text-muted-ink hover:border-brand/40 hover:text-foreground")}>{n}</button>
                        ))}
                      </div>
                    </div>
                    <p className="mt-2 text-xs text-muted-ink">Each one is a different idea. Up to {MAX} at a time.</p>
                  </div>

                  <div>
                    <span className={label}>What do you need?</span>
                    <div role="radiogroup" aria-label="What to make" className="grid gap-2.5 sm:grid-cols-2">
                      {[
                        [false, Images, "Pictures only", "Saved to your media library, ready for any post."],
                        [true, FileText, "Pictures + posts", "A caption for each channel. Save them as drafts or schedule them."],
                      ].map(([value, Icon, title, text]) => (
                        <button key={title} type="button" role="radio" aria-checked={withPosts === value} onClick={() => pickWithPosts(value)} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-3.5 text-left transition-colors", withPosts === value ? "border-brand ring-1 ring-brand/30" : "border-hairline hover:border-brand/40")}>
                          <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", withPosts === value ? "bg-brand text-white" : "bg-tint text-brand-ink")}><Icon aria-hidden className="size-4" /></span>
                          <span className="min-w-0">
                            <span className="block text-sm font-medium">{title}</span>
                            <span className="block text-xs text-muted-ink">{text}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {withPosts && (
                    <div className="space-y-4 rounded-xl border border-hairline bg-card p-4">
                      <div>
                        <span className={label}>Write captions for</span>
                        {accounts === null ? (
                          <p className="flex items-center gap-2 text-sm text-muted-ink"><Spinner className="size-4" /> Loading your channels…</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {channels.map(({ key, name, Icon, color, account }) => {
                              const on = chosen.includes(key);
                              return (
                                <button key={key} type="button" role="checkbox" aria-checked={on} onClick={() => setChosen((prev) => (on ? prev.filter((p) => p !== key) : [...prev, key]))} className={cn("inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm", on ? "border-brand bg-tint font-medium" : "border-hairline hover:border-brand/40")}>
                                  <Icon aria-hidden className={cn("text-base", color)} /> {name}
                                  {account && <span className="max-w-28 truncate text-xs text-muted-ink">{account.account_name}</span>}
                                  {on && <Check aria-hidden className="size-3.5 text-brand-ink" />}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        {accounts !== null && !anyConnected && <p className="mt-2 text-xs text-muted-ink">No channels are connected yet, so these will be saved as drafts. Connect channels to schedule them.</p>}
                      </div>
                      <label className="block sm:w-60">
                        <span className={label}>Tone</span>
                        <select value={tone} onChange={(e) => setTone(e.target.value)} className={field}>
                          {TONES.map((t) => <option key={t}>{t}</option>)}
                        </select>
                      </label>
                    </div>
                  )}
                </div>

                {/* Settings */}
                <aside className="space-y-4 rounded-xl border border-hairline bg-card p-4 lg:self-start">
                  <p className="text-sm font-semibold">Settings</p>
                  <div>
                    <span className={label}>Your logo</span>
                    <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { uploadLogo(e.target.files?.[0]); e.target.value = ""; }} />
                    {logo ? (
                      <span className="flex items-center gap-2 rounded-lg border border-hairline bg-background py-1.5 pr-1.5 pl-2 text-sm">
                        <img src={logo.url} alt="" className="size-8 rounded border border-hairline bg-white object-contain" />
                        <span className="min-w-0 flex-1 truncate">{logo.name || "Logo"}</span>
                        <button type="button" onClick={removeLogo} aria-label="Remove logo" className="grid size-7 cursor-pointer place-items-center rounded text-muted-ink hover:bg-tint hover:text-foreground"><X aria-hidden className="size-4" /></button>
                      </span>
                    ) : (
                      <button type="button" disabled={logoBusy} onClick={() => logoInput.current?.click()} className="inline-flex min-h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-hairline text-sm text-muted-ink hover:border-brand/40 hover:text-foreground disabled:opacity-50">
                        {logoBusy ? <Spinner className="size-4" /> : <ImagePlus aria-hidden className="size-4" />} Add your logo
                      </button>
                    )}
                    <p className="mt-1.5 text-xs text-muted-ink">Placed in every picture exactly as uploaded. The same logo as on Create post.</p>
                  </div>
                  {engines.muapi && engines.gemini ? (
                    <div>
                      <span className={label}>Picture engine</span>
                      <div role="radiogroup" aria-label="Picture engine" className="grid gap-1.5">
                        {[
                          ["gemini", "Gemini (recommended)", "Same as Create post: words written into the picture and your real logo"],
                          ["muapi", "MuAPI · Flux", "Fast photos and scenes. No logo, weak at words"],
                        ].map(([value, name, text]) => (
                          <button key={value} type="button" role="radio" aria-checked={engine === value} disabled={value === "muapi" && Boolean(logo)} onClick={() => setEngine(value)} className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50", engine === value ? "border-brand bg-tint" : "border-hairline hover:border-brand/40")}>
                            <span aria-hidden className={cn("grid size-4 shrink-0 place-items-center rounded-full border", engine === value ? "border-brand" : "border-hairline")}>{engine === value && <span className="size-2 rounded-full bg-brand" />}</span>
                            <span className="min-w-0"><span className="block text-sm font-medium">{name}</span><span className="block text-xs text-muted-ink">{text}</span></span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-ink">Pictures are made with {engines.muapi ? "MuAPI · Flux" : engines.gemini ? "Gemini" : "the AI image engine"}.</p>
                  )}
                  {logo && engines.muapi && engines.gemini && <p className="text-xs text-muted-ink">With a logo, pictures are made with Gemini.</p>}
                  {(engine === "gemini" || (logo && engines.gemini)) && (
                    <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                      <input type="checkbox" checked={sharp} onChange={(e) => setSharp(e.target.checked)} className="accent-[var(--brand,#6d28d9)]" /> Sharper (2K)
                    </label>
                  )}
                  <label className="block">
                    <span className={label}>Save into folder</span>
                    <select value={folder} onChange={(e) => setFolder(e.target.value)} className={field}>
                      {folderOptions.map((f) => <option key={f} value={f}>{f}</option>)}
                      <option value="All Media">Unfiled</option>
                    </select>
                  </label>
                  <p className="rounded-lg bg-tint px-3 py-2 text-xs text-muted-ink">Pictures are portrait 4:5, sized for feeds. Your brand style and colours are used when you have set them in the AI studio.</p>
                </aside>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
                {items.map((it) => (
                  <ResultCard
                    key={it.id}
                    item={it}
                    batch={batch}
                    onRemake={() => remake(it)}
                    onToggle={() => patch(it.id, { picked: !it.picked })}
                    onTab={(tab) => patch(it.id, { tab })}
                    onEdit={(platform, change) => setPost(it.id, platform, change)}
                    onUseInPost={() => {
                      const p = it.posts[it.tab];
                      onUseInPost?.({ title: p?.title || it.title, description: p ? fullText(p) : "", mediaUrl: it.asset.url, platform: it.tab || undefined });
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-hairline bg-card px-5 py-3">
            {error && (
              <p role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"><CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {error}</p>
            )}
            {phase === "setup" ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="button" onClick={close} className={secondary}>Cancel</button>
                <button type="button" onClick={start} disabled={planning || brief.trim().length < 3 || (ready && !ready.images)} className={primary}>
                  {planning ? <><Spinner className="size-4" /> Planning {count} ideas…</> : <><Wand2 aria-hidden className="size-4" /> Create {count} {count === 1 ? "picture" : "pictures"}{withPosts ? " + posts" : ""}</>}
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="button" onClick={backToSetup} disabled={saving} className={secondary}><ArrowLeft aria-hidden className="size-4" /> New batch</button>
                {batch?.withPosts ? (
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <div role="radiogroup" aria-label="Save as" className="flex min-h-10 items-center gap-0.5 rounded-lg border border-hairline bg-background p-1">
                      {[[false, "Drafts"], [true, "Schedule daily"]].map(([later, text]) => (
                        <button key={text} type="button" role="radio" aria-checked={when.later === later} disabled={later && !canSchedule} title={later && !canSchedule ? "Connect every chosen channel to schedule" : undefined} onClick={() => setWhen((w) => ({ ...w, later }))} className={cn("min-h-8 cursor-pointer rounded-md px-3 text-sm disabled:cursor-not-allowed disabled:opacity-50", when.later === later && (!later || canSchedule) ? "bg-brand font-medium text-white" : "text-muted-ink hover:text-foreground")}>{text}</button>
                      ))}
                    </div>
                    {when.later && canSchedule && (
                      <>
                        <input type="date" aria-label="First post date" value={when.day} onChange={(e) => setWhen((w) => ({ ...w, day: e.target.value }))} className={cn(field, "min-h-10 w-auto")} />
                        <input type="time" aria-label="Time each day" value={when.time} onChange={(e) => setWhen((w) => ({ ...w, time: e.target.value }))} className={cn(field, "min-h-10 w-auto")} />
                      </>
                    )}
                    <button type="button" onClick={savePosts} disabled={saving || !pickedReady.length} className={primary}>
                      {saving ? <Spinner className="size-4" /> : when.later && canSchedule ? <Clock aria-hidden className="size-4" /> : <Check aria-hidden className="size-4" />}
                      {when.later && canSchedule ? `Schedule ${pickedReady.length}` : `Save ${pickedReady.length} as ${pickedReady.length === 1 ? "draft" : "drafts"}`}
                    </button>
                  </div>
                ) : (
                  <button type="button" onClick={close} className={primary}>{busy ? "Hide, keep making" : "Done"}</button>
                )}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ResultCard({ item, batch, onRemake, onToggle, onTab, onEdit, onUseInPost }) {
  const post = item.posts[item.tab];
  const withPosts = batch?.withPosts;
  const length = post ? fullText(post).length : 0;
  const limit = PLATFORMS[item.tab]?.limit ?? 0;
  return (
    <article className={cn("flex flex-col overflow-hidden rounded-xl border bg-card", withPosts && item.picked && item.status === "done" ? "border-brand/50" : "border-hairline")}>
      <div className="relative aspect-[4/5] bg-tint">
        {item.status === "done" ? (
          <img src={item.asset.url} alt={item.title} className="size-full object-cover" />
        ) : item.status === "failed" ? (
          <div className="grid size-full place-content-center justify-items-center gap-2 p-4 text-center">
            <CircleAlert aria-hidden className="size-6 text-destructive" />
            <p className="text-sm text-destructive">{item.error}</p>
            <button type="button" onClick={onRemake} className={cn(secondary, "min-h-8 px-3 text-xs")}><RefreshCw aria-hidden className="size-3.5" /> Try again</button>
          </div>
        ) : (
          <div className="grid size-full animate-pulse place-content-center justify-items-center gap-2 text-sm text-muted-ink motion-reduce:animate-none">
            {item.status === "making" ? <><Spinner className="size-6 text-brand" /> Making…</> : <><Clock aria-hidden className="size-5" /> Waiting…</>}
          </div>
        )}
        {withPosts && item.status === "done" && item.saved !== "saved" && (
          <button type="button" role="checkbox" aria-checked={item.picked} aria-label={`Include ${item.title}`} onClick={onToggle} className={cn("absolute top-2.5 left-2.5 grid size-7 cursor-pointer place-items-center rounded-md border-2 shadow", item.picked ? "border-brand bg-brand text-white" : "border-white bg-black/30")}>
            {item.picked && <Check aria-hidden className="size-4" />}
          </button>
        )}
        {item.saved === "saved" && <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-success px-2.5 py-1 text-xs font-medium text-white shadow"><Check aria-hidden className="size-3.5" /> Saved</span>}
        {item.status === "done" && (
          <button type="button" onClick={onRemake} title="Make this picture again" aria-label={`Remake ${item.title}`} className="absolute top-2.5 right-2.5 grid size-8 cursor-pointer place-items-center rounded-lg bg-black/45 text-white backdrop-blur hover:bg-black/65"><RefreshCw aria-hidden className="size-4" /></button>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{item.title}</p>
          {item.status === "done" && (
            <button type="button" onClick={onUseInPost} className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-medium text-brand-ink hover:underline"><PenSquare aria-hidden className="size-3.5" /> Use in post</button>
          )}
        </div>

        {withPosts && (
          Object.keys(item.posts).length === 0 ? (
            <p className="text-xs text-muted-ink">No captions were written for this one.</p>
          ) : (
            <>
              <div role="tablist" aria-label="Channel" className="flex flex-wrap gap-1">
                {batch.platforms.filter((p) => item.posts[p]).map((p) => {
                  const { Icon, color, name } = PLATFORMS[p];
                  return (
                    <button key={p} type="button" role="tab" aria-selected={item.tab === p} aria-label={name} title={name} onClick={() => onTab(p)} className={cn("grid size-8 cursor-pointer place-items-center rounded-md border", item.tab === p ? "border-brand bg-tint" : "border-transparent hover:bg-tint")}>
                      <Icon aria-hidden className={cn("text-sm", color)} />
                    </button>
                  );
                })}
              </div>
              {post && (
                <div className="space-y-2">
                  {NEEDS_TITLE.includes(item.tab) && <input value={post.title} maxLength={100} onChange={(e) => onEdit(item.tab, { title: e.target.value })} aria-label="Title" placeholder="Title" className={cn(field, "py-1.5")} />}
                  <textarea value={post.caption} onChange={(e) => onEdit(item.tab, { caption: e.target.value })} rows={4} aria-label={`${PLATFORMS[item.tab].name} caption`} disabled={item.saved === "saved"} className={cn(field, "resize-y text-[13px] leading-relaxed")} />
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 text-xs text-brand-ink [overflow-wrap:anywhere]">{post.hashtags.join(" ")}</p>
                    <span className={cn("shrink-0 text-[11px] tabular-nums", length > limit ? "font-semibold text-destructive" : "text-muted-ink")}>{length}/{limit}</span>
                  </div>
                </div>
              )}
            </>
          )
        )}
        {item.saveError && <p role="alert" className="text-xs text-destructive">{item.saveError}</p>}
      </div>
    </article>
  );
}
