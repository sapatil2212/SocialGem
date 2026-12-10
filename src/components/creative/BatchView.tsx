"use client";

import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { CircleAlert, Clock, Download, FolderDown, LoaderCircle, MessageCircle, PenSquare, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { api, newKey } from "./api";

// Several designs made from one request: each appears as it is ready, and can be opened in the
// chat to change it, downloaded, or used in a post.

type Design = { id: string; title: string; status: string; coverUrl: string | null; error: string | null; revisionId: string | null; width: number; height: number; step: string; note: string };
type Batch = { batchKey: string; request: string; designs: Design[] };
type Exported = { url: string; caption: string; width: number; height: number };

const Spinner = ({ className }: { className?: string }) => <LoaderCircle aria-hidden className={cn("animate-spin motion-reduce:animate-none", className)} />;

type Props = {
  batchKey: string;
  onOpen: (id: string) => void;
  onNew: () => void;
  onUseInPost: (post: { mediaUrl: string; description: string; title: string }) => void;
};

export default function BatchView({ batchKey, onOpen, onNew, onUseInPost }: Props) {
  const [batch, setBatch] = useState<Batch | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      setBatch(await api<Batch>("GET", `/batch/${batchKey}`));
      setProblem("");
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, [batchKey]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const working = batch?.designs.some((d) => d.status === "designing") ?? false;
  useEffect(() => {
    if (!working) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [working, load]);

  const exportOne = (d: Design) => api<Exported>("POST", `/${d.id}/export`, { revisionId: d.revisionId, scale: 1, format: "jpeg" });

  const use = async (d: Design, then: "download" | "post") => {
    setBusy(`${then}:${d.id}`);
    try {
      const out = await exportOne(d);
      if (then === "post") onUseInPost({ mediaUrl: out.url, description: out.caption, title: d.title });
      else {
        const a = document.createElement("a");
        a.href = out.url;
        a.download = `${d.title.replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").slice(0, 60) || "design"}.jpg`;
        document.body.append(a);
        a.click();
        a.remove();
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const saveAll = async (ready: Design[]) => {
    setBusy("all");
    let saved = 0;
    for (const d of ready) {
      try {
        await exportOne(d);
        saved++;
      } catch (e) {
        toast.error(`${d.title}: ${(e as Error).message}`);
      }
    }
    setBusy("");
    if (saved) toast.success(`${saved} saved to the “AI designs” folder in Media`);
  };

  const retry = async (d: Design) => {
    setBusy(`retry:${d.id}`);
    try {
      const detail = await api<{ project: { inputs: Record<string, unknown> } }>("GET", `/${d.id}`);
      const i = detail.project.inputs;
      await api("POST", "/chat", { projectId: d.id, message: "Please try again.", format: i.format, quality: i.quality, logoUrl: i.logoUrl, attachments: i.attachments, keepProduct: i.keepProduct, requestKey: newKey() });
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  if (!batch) return problem ? <FormAlert>{problem}</FormAlert> : <p role="status" className="flex items-center gap-2 text-sm text-muted-ink"><Spinner className="size-4" /> Opening your designs…</p>;
  const ready = batch.designs.filter((d) => d.revisionId && d.status === "ready");
  const finished = batch.designs.filter((d) => d.status !== "designing").length;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-hairline bg-card p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p role="status" className="font-medium">{working ? `Making your designs · ${ready.length} of ${batch.designs.length} ready` : `${ready.length} of ${batch.designs.length} designs ready`}</p>
            <p className="mt-0.5 truncate text-sm text-muted-ink">{batch.request}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => saveAll(ready)} disabled={!ready.length || Boolean(busy)}>{busy === "all" ? <Spinner /> : <FolderDown aria-hidden />} Save all to Media</Button>
            <Button onClick={onNew}><Plus aria-hidden /> New</Button>
          </div>
        </div>
        <div className="mt-3 h-1 overflow-hidden rounded bg-tint" aria-hidden><div className="h-full bg-brand transition-[width] duration-500" style={{ width: `${(finished / batch.designs.length) * 100}%` }} /></div>
        {working && <p className="mt-2 text-xs text-muted-ink">Three are made at a time, about a minute or two each. You can leave this page; they keep going and are listed in My designs.</p>}
      </div>

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {batch.designs.map((d) => (
          <li key={d.id} className="flex flex-col overflow-hidden rounded-xl border border-hairline bg-card">
            <div className="relative bg-tint" style={{ aspectRatio: `${d.width} / ${d.height}` }}>
              {d.coverUrl ? (
                <button type="button" onClick={() => onOpen(d.id)} className="block size-full cursor-pointer" aria-label={`Open ${d.title}`}>
                  <img src={d.coverUrl} alt={d.title} className="size-full object-cover" />
                </button>
              ) : d.status === "designing" ? (
                <div className="grid size-full place-content-center justify-items-center gap-2 p-3 text-center text-sm text-muted-ink">
                  {d.step === "Waiting its turn" ? <Clock aria-hidden className="size-5" /> : <Spinner className="size-6 text-brand" />}
                  {d.step || "Starting"}…
                </div>
              ) : (
                <div className="grid size-full place-content-center justify-items-center gap-2 p-4 text-center text-sm">
                  <CircleAlert aria-hidden className={cn("size-6", d.error ? "text-destructive" : "text-warning")} />
                  <p className={d.error ? "text-destructive" : "text-muted-ink"}>{d.error || d.note || "Not made."}</p>
                  {d.error && <Button variant="outline" onClick={() => retry(d)} disabled={Boolean(busy)}>{busy === `retry:${d.id}` ? <Spinner /> : <RefreshCw aria-hidden />} Try again</Button>}
                </div>
              )}
              {d.coverUrl && d.status === "designing" && <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/35"><Spinner className="size-7 text-white" /></div>}
            </div>
            <div className="flex flex-1 flex-col gap-2 p-3">
              <p className="text-sm font-medium [overflow-wrap:anywhere]">{d.title}</p>
              <div className="mt-auto flex flex-wrap gap-1.5">
                <Button variant="outline" className="min-h-8 px-2.5 text-xs" onClick={() => onOpen(d.id)}><MessageCircle aria-hidden /> {d.coverUrl ? "Change" : "Open"}</Button>
                {d.revisionId && d.status === "ready" && (
                  <>
                    <Button variant="outline" className="min-h-8 px-2.5 text-xs" onClick={() => use(d, "download")} disabled={Boolean(busy)} aria-label={`Download ${d.title}`}>{busy === `download:${d.id}` ? <Spinner /> : <Download aria-hidden />}</Button>
                    <Button className="min-h-8 px-2.5 text-xs" onClick={() => use(d, "post")} disabled={Boolean(busy)}>{busy === `post:${d.id}` ? <Spinner /> : <PenSquare aria-hidden />} Post</Button>
                  </>
                )}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
