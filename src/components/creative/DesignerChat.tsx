"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { ArrowLeft, CircleAlert, CircleCheck, Download, ImagePlus, Layers, LoaderCircle, Paperclip, PenSquare, Plus, Redo2, Send, Undo2, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { inWorkspace } from "@/lib/workspace-client";
import { FORMATS, type FormatKey } from "@/server/creative/formats";
import { api, newKey, uploadPicture, type BrandKit, type ProjectDetail } from "./api";

// The designer chat: say it like you would to a designer, and ask for changes until it looks right.
// The AI paints the whole design; your real logo (and product photo) are pasted on exactly.

const STARTERS = ["A festive offer for this weekend", "Introduce our team", "Show our best-selling product", "Thank our customers"];
const ROLES = [
  ["product", "My product"],
  ["subject", "Person or subject to keep"],
  ["reference_style", "Style inspiration"],
  ["reference_layout", "Layout inspiration"],
] as const;
type Attachment = { mediaId: string; role: (typeof ROLES)[number][0]; name: string; url?: string };
// The same saved logo as the Create post page, kept in this browser per workspace.
const logoKey = () => `sg-logo:${inWorkspace("")}`;
const Spinner = ({ className }: { className?: string }) => <LoaderCircle aria-hidden className={cn("animate-spin motion-reduce:animate-none", className)} />;
const chip = "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs";
// How many different posts to make from one request.
const COUNTS = [1, 2, 3, 4, 6, 8, 10];

type Props = {
  projectId: string | null;
  onProject: (id: string | null) => void;
  /** Several designs were started together. */
  onBatch: (batchKey: string) => void;
  /** Set when this design is one of several, to go back to them. */
  onBackToSet?: () => void;
  onEditLayers: (id: string) => void;
  onUseInPost: (post: { mediaUrl: string; description: string; title: string }) => void;
};

export default function DesignerChat({ projectId, onProject, onBatch, onBackToSet, onEditLayers, onUseInPost }: Props) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const [format, setFormat] = useState<FormatKey>("ig_portrait");
  const [sharp, setSharp] = useState(false);
  const [logo, setLogo] = useState<{ url: string; name: string } | null>(null);
  const [attached, setAttached] = useState<Attachment[]>([]);
  const [keepProduct, setKeepProduct] = useState(true);
  const [busy, setBusy] = useState("");
  const [count, setCount] = useState(1);
  const logoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const restored = useRef<string | null>(null);

  const load = useCallback(async (id: string) => {
    try {
      const next = await api<ProjectDetail>("GET", `/${id}`);
      setDetail(next);
      // The settings this conversation was using come back once.
      if (restored.current !== id) {
        restored.current = id;
        const inputs = next.project.inputs as unknown as { format?: FormatKey; quality?: string; attachments?: Attachment[]; keepProduct?: boolean };
        if (inputs.format) setFormat(inputs.format);
        setSharp(inputs.quality === "sharp");
        setAttached(inputs.attachments ?? []);
        setKeepProduct(inputs.keepProduct ?? true);
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => (projectId ? load(projectId) : (setDetail(null), setAttached([]))), 0);
    return () => clearTimeout(t);
  }, [projectId, load]);

  const mine = detail && detail.project.id === projectId ? detail : null;
  const working = mine?.project.status === "designing" || mine?.job?.status === "RUNNING";
  useEffect(() => {
    if (!working || !projectId) return;
    const t = setInterval(() => load(projectId), 2500);
    return () => clearInterval(t);
  }, [working, projectId, load]);

  // The logo: the one saved on Create post, else the brand kit's.
  useEffect(() => {
    Promise.resolve().then(async () => {
      try {
        const saved = JSON.parse(localStorage.getItem(logoKey()) || "null");
        if (saved?.url) return setLogo(saved);
      } catch {}
      const kit = await api<BrandKit>("GET", "/brand-kit").catch(() => null);
      const found = kit?.files.find((f) => f.kind === "logo");
      if (found) setLogo({ url: found.url, name: found.name });
    });
  }, []);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [mine?.messages.length, pending, working]);

  const send = async (text?: string) => {
    const message = (text ?? draft).trim();
    if (!message || pending || working) return;
    setDraft("");
    setPending(message);
    try {
      const settings = {
        message,
        format,
        quality: sharp ? "sharp" : "standard",
        logoUrl: logo?.url ?? "",
        attachments: attached.map(({ mediaId, role, name }) => ({ mediaId, role, name: name.slice(0, 120) })),
        keepProduct,
      };
      if (!projectId && count > 1) {
        const { batchKey } = await api<{ batchKey: string }>("POST", "/batch", { ...settings, count, batchKey: newKey() });
        onBatch(batchKey);
        return;
      }
      const { project } = await api<{ project: { id: string } }>("POST", "/chat", { ...(projectId ? { projectId } : {}), ...settings, requestKey: newKey() });
      restored.current = project.id;
      if (project.id !== projectId) onProject(project.id);
      await load(project.id);
    } catch (e) {
      toast.error((e as Error).message);
      setDraft(message);
    } finally {
      setPending("");
    }
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy("files");
    try {
      for (const file of [...files].slice(0, 6 - attached.length)) {
        const m = await uploadPicture(file, "Design uploads");
        setAttached((a) => [...a, { mediaId: m.id, url: m.url, name: m.name.replace(/\.[a-z0-9]+$/i, ""), role: a.some((x) => x.role === "product") ? "reference_style" : "product" }]);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const addLogo = async (file?: File) => {
    if (!file) return;
    setBusy("logo");
    try {
      const m = await uploadPicture(file, "Brand kit");
      const next = { url: m.url, name: file.name.slice(0, 60) };
      setLogo(next);
      try {
        localStorage.setItem(logoKey(), JSON.stringify(next));
      } catch {}
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const removeLogo = () => {
    setLogo(null);
    try {
      localStorage.removeItem(logoKey());
    } catch {}
  };

  const history = async (to: "undo" | "redo" | { revisionId: string }) => {
    if (!projectId) return;
    setBusy("history");
    try {
      setDetail(await api<ProjectDetail>("POST", `/${projectId}/history`, { to }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const exportNow = async (then: "download" | "post") => {
    if (!projectId || !mine?.current) return;
    setBusy(then);
    try {
      const out = await api<{ url: string; caption: string; width: number; height: number }>("POST", `/${projectId}/export`, { revisionId: mine.current.id, scale: 1, format: "jpeg" });
      if (then === "post") onUseInPost({ mediaUrl: out.url, description: out.caption, title: mine.project.title });
      else {
        const a = document.createElement("a");
        a.href = out.url;
        a.download = `design-${out.width}x${out.height}.jpg`;
        document.body.append(a);
        a.click();
        a.remove();
        toast.success("Saved to the “AI designs” folder");
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const messages = mine?.messages ?? [];
  const current = mine?.current ?? null;
  const renders = new Map((mine?.revisions ?? []).map((r) => [r.id, r.renderUrl]));
  const openIssues = (current?.qa?.issues ?? []).filter((i) => !i.fixed);
  const hasProduct = attached.some((a) => a.role === "product");
  const size = mine ? `${mine.project.width}×${mine.project.height}` : `${FORMATS[format].width}×${FORMATS[format].height}`;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      {onBackToSet && (
        <button type="button" onClick={onBackToSet} className="inline-flex cursor-pointer items-center gap-1.5 justify-self-start text-sm font-medium text-brand-ink hover:underline lg:col-span-2">
          <ArrowLeft aria-hidden className="size-4" /> Back to all the designs
        </button>
      )}
      <div className="flex h-[min(720px,76dvh)] min-w-0 flex-col overflow-hidden rounded-2xl border border-hairline bg-card shadow-sm">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite">
          {!messages.length && !pending && (
            <div className="grid h-full place-content-center justify-items-center gap-3 text-center">
              <span className="grid size-11 place-items-center rounded-2xl bg-tint text-brand-ink"><Wand2 aria-hidden className="size-5" /></span>
              <div>
                <p className="font-medium">What is this post about?</p>
                <p className="mt-1 max-w-md text-sm text-muted-ink">Say it like you would to a designer. Ask for changes until it looks right.</p>
              </div>
              <div className="flex max-w-md flex-wrap justify-center gap-1.5">
                {STARTERS.map((s) => <button key={s} type="button" onClick={() => setDraft(s)} className="cursor-pointer rounded-full border border-hairline px-3 py-1.5 text-xs text-muted-ink hover:border-brand/40 hover:text-foreground">{s}</button>)}
              </div>
            </div>
          )}
          {messages.map((m, i) => {
            const url = m.revisionId ? renders.get(m.revisionId) : null;
            return (
              <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                <div className="max-w-[85%] space-y-2">
                  <p className={cn("inline-block whitespace-pre-line rounded-2xl px-3.5 py-2 text-sm", m.role === "user" ? "rounded-br-md bg-brand text-white" : "rounded-bl-md bg-tint text-foreground")}>{m.text}</p>
                  {url && (
                    <div className={cn("w-56 overflow-hidden rounded-xl border-2 bg-background", current?.id === m.revisionId ? "border-brand" : "border-hairline")}>
                      <img src={url} alt="Design made by the AI" className="block w-full" />
                      <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                        <span className="text-muted-ink">{current?.id === m.revisionId ? "Showing this" : "Earlier version"}</span>
                        {current?.id !== m.revisionId && <button type="button" onClick={() => history({ revisionId: m.revisionId! })} className="cursor-pointer font-medium text-brand-ink hover:underline">Use this one</button>}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {pending && <div className="flex justify-end"><p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand px-3.5 py-2 text-sm text-white">{pending}</p></div>}
          {(pending || working) && <p role="status" className="flex items-center gap-2 text-sm text-muted-ink"><Spinner className="size-4" /> {!projectId && count > 1 ? `Planning ${count} different designs…` : `${mine?.job?.status === "RUNNING" ? mine.job.step : "Starting"}… this can take a minute or two.`}</p>}
          {!working && mine?.project.error && <p role="alert" className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"><CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" /> {mine.project.error}</p>}
          <div ref={end} />
        </div>

        <div className="space-y-2 border-t border-hairline px-3 pt-3">
          {attached.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {attached.map((a, i) => (
                <li key={a.mediaId} className="flex items-center gap-1.5 rounded-lg border border-hairline bg-background py-1 pr-1 pl-1.5 text-xs">
                  {a.url ? <img src={a.url} alt="" className="size-7 rounded bg-white object-contain" /> : <Paperclip aria-hidden className="size-4 text-muted-ink" />}
                  <span className="max-w-28 truncate">{a.name}</span>
                  <select value={a.role} onChange={(e) => setAttached((l) => l.map((x, j) => (j === i ? { ...x, role: e.target.value as Attachment["role"] } : x)))} aria-label={`What ${a.name} is for`} className="rounded border border-hairline bg-card py-0.5 text-xs">
                    {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  <button type="button" onClick={() => setAttached((l) => l.filter((_, j) => j !== i))} aria-label={`Remove ${a.name}`} className="grid size-6 cursor-pointer place-items-center rounded text-muted-ink hover:bg-tint"><X aria-hidden className="size-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void addLogo(e.target.files?.[0]); e.target.value = ""; }} />
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
            {logo ? (
              <span className={cn(chip, "border-hairline bg-background py-1 pr-1 pl-1.5")}>
                <img src={logo.url} alt="" className="size-6 rounded-full border border-hairline bg-white object-contain" />
                <span className="max-w-32 truncate">Logo: {logo.name || "added"}</span>
                <button type="button" onClick={removeLogo} aria-label="Remove logo" className="grid size-6 cursor-pointer place-items-center rounded-full text-muted-ink hover:bg-tint"><X aria-hidden className="size-3.5" /></button>
              </span>
            ) : (
              <button type="button" disabled={busy === "logo"} onClick={() => logoInput.current?.click()} className={cn(chip, "cursor-pointer border-dashed border-hairline text-muted-ink hover:border-brand/40 hover:text-foreground")}>{busy === "logo" ? <Spinner className="size-3.5" /> : <ImagePlus aria-hidden className="size-3.5" />} Add your logo</button>
            )}
            <button type="button" disabled={busy === "files" || attached.length >= 6} onClick={() => fileInput.current?.click()} className={cn(chip, "cursor-pointer border-dashed border-hairline text-muted-ink hover:border-brand/40 hover:text-foreground disabled:opacity-50")}>{busy === "files" ? <Spinner className="size-3.5" /> : <Paperclip aria-hidden className="size-3.5" />} Product or reference</button>
            {hasProduct && (
              <label className={cn(chip, "cursor-pointer border-hairline has-[:checked]:border-brand/50 has-[:checked]:bg-tint")} title="Your product photo is pasted on exactly as it is. Untick to let the AI paint it into the scene, which can change small details.">
                <input type="checkbox" checked={keepProduct} onChange={(e) => setKeepProduct(e.target.checked)} className="accent-[var(--brand,#6d28d9)]" /> Keep product exactly
              </label>
            )}
            <label className={cn(chip, "cursor-pointer border-hairline has-[:checked]:border-brand/50 has-[:checked]:bg-tint")}>
              <input type="checkbox" checked={sharp} onChange={(e) => setSharp(e.target.checked)} className="accent-[var(--brand,#6d28d9)]" /> Sharper (2K)
            </label>
            {!projectId && (
              <label className={cn(chip, "cursor-pointer border-hairline pr-1.5", count > 1 && "border-brand/50 bg-tint")}>
                How many?
                <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="How many designs" className="cursor-pointer rounded border border-hairline bg-card py-0.5 text-xs">
                  {COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            )}
            {!projectId && (
              <select value={format} onChange={(e) => setFormat(e.target.value as FormatKey)} aria-label="Size" className={cn(chip, "cursor-pointer border-hairline bg-card")}>
                {(Object.keys(FORMATS) as FormatKey[]).filter((f) => f !== "custom").map((f) => <option key={f} value={f}>{FORMATS[f].label}</option>)}
              </select>
            )}
          </div>
          <p className="text-[11px] text-muted-ink">
            {!projectId && count > 1
              ? `${count} different designs from one request, about $${(count * 0.04).toFixed(2)} to $${(count * 0.08).toFixed(2)} of AI credit.`
              : "Ask for a headline or tagline and it is written into the picture."}
          </p>
        </div>
        <form className="flex items-end gap-2 p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
            rows={2}
            maxLength={3000}
            aria-label="Message to the AI designer"
            placeholder={messages.length ? "Ask for a change, e.g. warmer light, make the logo bigger" : "e.g. 20% off all haircuts this weekend, bright and cheerful"}
            className="max-h-36 min-h-10 flex-1 resize-none rounded-lg border border-hairline bg-background px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
          />
          <Button type="submit" disabled={!draft.trim() || Boolean(pending) || working} aria-label={!projectId && count > 1 ? `Create ${count} designs` : "Send"} className={cn("h-10", !projectId && count > 1 ? "px-4" : "w-10 px-0")}>
            {pending || working ? <Spinner className="size-4" /> : <Send aria-hidden />}
            {!projectId && count > 1 && <span>Create {count}</span>}
          </Button>
        </form>
      </div>

      <aside className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium">Your design <span className="font-normal text-muted-ink">{size}</span></p>
          {projectId && <button type="button" onClick={() => { restored.current = null; onProject(null); setDraft(""); }} className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-brand-ink hover:underline"><Plus aria-hidden className="size-3.5" /> New design</button>}
        </div>
        {current?.renderUrl ? (
          <>
            <div className="relative overflow-hidden rounded-xl border border-hairline bg-card">
              <img src={current.renderUrl} alt={mine?.project.title ?? "Your design"} className="block w-full" />
              {working && <div className="absolute inset-0 grid place-items-center bg-black/35"><Spinner className="size-7 text-white" /></div>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => history("undo")} disabled={Boolean(busy) || working || !current.parentId}><Undo2 aria-hidden /> Undo</Button>
              <Button variant="outline" onClick={() => history("redo")} disabled={Boolean(busy) || working}><Redo2 aria-hidden /> Redo</Button>
              <Button variant="outline" onClick={() => onEditLayers(projectId!)} disabled={working} title="Move and resize the logo and product by hand"><Layers aria-hidden /> Layers</Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => exportNow("download")} disabled={Boolean(busy) || working}>{busy === "download" ? <Spinner /> : <Download aria-hidden />} Download</Button>
              <Button onClick={() => exportNow("post")} disabled={Boolean(busy) || working}>{busy === "post" ? <Spinner /> : <PenSquare aria-hidden />} Use in a post</Button>
            </div>
            {current.qa && !working && (
              <div className={cn("rounded-xl border p-3 text-sm", openIssues.length ? "border-warning/30 bg-warning/10" : "border-hairline bg-card")}>
                <p className="flex items-center gap-2 font-medium">{openIssues.length ? <CircleAlert aria-hidden className="size-4 text-warning" /> : <CircleCheck aria-hidden className="size-4 text-success" />} {openIssues.length ? "Please check these" : "Checked: no problems found"}</p>
                {openIssues.length > 0 && <ul className="mt-1.5 list-disc space-y-1 pl-5 text-muted-ink">{openIssues.map((i, n) => <li key={n}>{i.message}</li>)}</ul>}
                <p className="mt-1.5 text-xs text-muted-ink">An AI checked the picture. Read the words yourself before posting.</p>
              </div>
            )}
          </>
        ) : (
          <div className="grid aspect-[4/5] place-items-center rounded-xl border border-dashed border-hairline bg-card p-4 text-center text-xs text-muted-ink">
            {working ? <span className="flex flex-col items-center gap-2"><Spinner className="size-6 text-brand" /> Painting…</span> : "Nothing yet. Describe your post to start."}
          </div>
        )}
      </aside>
    </div>
  );
}
