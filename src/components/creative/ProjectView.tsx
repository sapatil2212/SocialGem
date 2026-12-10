"use client";

import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { ArrowLeft, Check, CircleAlert, LoaderCircle, MessageCircleQuestion, Plus, RefreshCw, Wand2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import type { Content } from "@/server/creative/schema";
import { api, type ProjectDetail } from "./api";
import Editor from "./Editor";

const field = "w-full rounded-lg border border-hairline bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/15";
const Spinner = ({ className }: { className?: string }) => <LoaderCircle aria-hidden className={cn("animate-spin motion-reduce:animate-none", className)} />;
const STEPS = ["Understanding your request", "Writing the words", "You check the words", "Designing", "Checking quality"];

type Props = { id: string; onBack: () => void; onRestart: (request: string) => void; onUseInPost: (post: { mediaUrl: string; description: string; title: string }) => void };

export default function ProjectView({ id, onBack, onRestart, onUseInPost }: Props) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [problem, setProblem] = useState("");

  const load = useCallback(async () => {
    try {
      setDetail(await api<ProjectDetail>("GET", `/${id}`));
      setProblem("");
    } catch (e) {
      setProblem((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const working = detail?.job?.status === "RUNNING" || detail?.project.status === "briefing" || detail?.project.status === "designing";
  useEffect(() => {
    if (!working) return;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [working, load]);

  if (!detail) return <div className="p-2">{problem ? <FormAlert>{problem}</FormAlert> : <p role="status" className="flex items-center gap-2 text-sm text-muted-ink"><Spinner className="size-4" /> Opening the design…</p>}</div>;
  const { project, job, revisions } = detail;
  const variations = revisions.filter((r) => r.source === "generate");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" onClick={onBack}><ArrowLeft aria-hidden /> My designs</Button>
        <h2 className="!text-lg !tracking-tight min-w-0 truncate">{project.title}</h2>
        <span className="text-xs text-muted-ink">{project.width}×{project.height}</span>
      </div>
      {problem && <FormAlert>{problem}</FormAlert>}
      {project.error && project.status !== "failed" && <p className="flex gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm"><CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" /> {project.error}</p>}

      {(project.status === "briefing" || project.status === "designing") && <Progress status={project.status} step={job?.step ?? "Starting"} variations={variations.map((v) => v.renderUrl)} total={project.inputs.variations} />}

      {project.status === "question" && <Question id={id} question={project.question ?? ""} onDone={load} />}

      {project.status === "content" && project.content && <Words id={id} content={project.content} allowed={detail.allowedContact} onDone={load} />}

      {project.status === "failed" && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-5">
          <p className="flex items-center gap-2 font-medium text-destructive"><CircleAlert aria-hidden className="size-4" /> This design could not be made</p>
          <p className="mt-1 text-sm text-muted-ink">{project.error ?? "Something went wrong."}</p>
          <Button className="mt-4" onClick={() => onRestart(project.inputs.request)}><RefreshCw aria-hidden /> Start again with the same request</Button>
        </div>
      )}

      {project.status === "ready" && detail.current && (
        <>
          {variations.length > 1 && (
            <div className="flex gap-3 overflow-x-auto pb-1" role="listbox" aria-label="Designs to choose from">
              {variations.map((v, n) => {
                const on = detail.current?.id === v.id || revisions.find((r) => r.id === detail.current?.id)?.parentId === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={async () => setDetail(await api<ProjectDetail>("POST", `/${id}/history`, { to: { revisionId: v.id } }).catch((e) => (toast.error(e.message), detail)))}
                    className={cn("relative shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 bg-card", on ? "border-brand" : "border-hairline hover:border-brand/40")}
                  >
                    {v.renderUrl && <img src={v.renderUrl} alt={`Design ${n + 1}`} className="h-28 w-auto" />}
                    <span className="absolute top-1 left-1 rounded bg-black/60 px-1.5 text-xs text-white">Design {n + 1}</span>
                    {v.qaStatus !== "passed" && <CircleAlert aria-label="Needs a look" className="absolute top-1 right-1 size-4 rounded-full bg-white text-warning" />}
                  </button>
                );
              })}
            </div>
          )}
          <Editor detail={detail} onChange={setDetail} onUseInPost={onUseInPost} />
          <details className="rounded-xl border border-hairline bg-card p-3">
            <summary className="cursor-pointer text-sm font-medium">All versions ({revisions.length})</summary>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {[...revisions].reverse().map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={async () => setDetail(await api<ProjectDetail>("POST", `/${id}/history`, { to: { revisionId: r.id } }).catch((e) => (toast.error(e.message), detail)))} className={cn("flex w-full cursor-pointer items-center gap-3 rounded-lg border p-2 text-left text-sm", detail.current?.id === r.id ? "border-brand bg-tint" : "border-hairline hover:bg-tint/60")}>
                    {r.renderUrl && <img src={r.renderUrl} alt="" className="h-12 w-auto rounded" />}
                    <span className="min-w-0"><span className="block font-medium">Version {r.number}</span><span className="block truncate text-xs text-muted-ink">{r.source === "generate" ? "Made by the AI" : r.source === "manual" ? "Your edit" : r.instruction || r.source}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

function Progress({ status, step, variations, total }: { status: string; step: string; variations: (string | null)[]; total: number }) {
  const at = status === "briefing" ? (/words/i.test(step) ? 1 : 0) : /quality/i.test(step) ? 4 : 3;
  return (
    <div className="rounded-xl border border-hairline bg-card p-5">
      <ol className="flex flex-wrap gap-2" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs", i < at ? "bg-success/15 text-success" : i === at ? "bg-tint font-medium text-brand-ink" : "text-muted-ink")}>
            {i < at ? <Check aria-hidden className="size-3.5" /> : i === at ? <Spinner className="size-3.5" /> : null} {s}
          </li>
        ))}
      </ol>
      <p role="status" className="mt-4 text-sm text-muted-ink">{step}… {status === "designing" ? "Each design takes about a minute." : ""}</p>
      {status === "designing" && (
        <div className="mt-4 flex gap-3">
          {Array.from({ length: total }, (_, i) => (
            <div key={i} className="grid h-36 w-28 place-items-center overflow-hidden rounded-lg border border-hairline bg-tint">
              {variations[i] ? <img src={variations[i]!} alt={`Design ${i + 1}`} className="size-full object-cover" /> : <Spinner className="size-5 text-brand" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Question({ id, question, onDone }: { id: string; question: string; onDone: () => void }) {
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="rounded-xl border border-hairline bg-card p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await api("POST", `/${id}/answer`, { answer });
          onDone();
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="flex items-start gap-2 font-medium"><MessageCircleQuestion aria-hidden className="mt-0.5 size-5 shrink-0 text-brand-ink" /> {question}</p>
      <textarea value={answer} onChange={(e) => setAnswer(e.target.value)} rows={2} maxLength={1000} required aria-label="Your answer" className={cn(field, "mt-3")} />
      <Button className="mt-3" disabled={busy || !answer.trim()}>{busy ? <Spinner /> : <Check aria-hidden />} Answer</Button>
    </form>
  );
}

/** The words, as written by the AI, for the person to check and change before any picture is made. */
function Words({ id, content, allowed, onDone }: { id: string; content: Content; allowed: string[]; onDone: () => void }) {
  const [c, setC] = useState(content);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<Content>) => setC((v) => ({ ...v, ...change }));
  const devanagari = content.language === "mr" || content.language === "hi";
  return (
    <form
      className="grid gap-4 rounded-xl border border-hairline bg-card p-5 lg:grid-cols-[minmax(0,1fr)_320px]"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const { language: _l, approved: _a, ...rest } = c;
          void _l;
          void _a;
          await api("PUT", `/${id}/content`, { content: { ...rest, hashtags: rest.hashtags.filter(Boolean), benefits: rest.benefits.filter((b) => b.trim()) } });
          onDone();
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="space-y-3">
        <div>
          <h3 className="!text-base">Check the words</h3>
          <p className="mt-1 text-sm text-muted-ink">These are printed on the design exactly as you leave them{devanagari ? ", in Devanagari" : ""}. Nothing is designed until you say so.</p>
        </div>
        <label className="block"><span className="mb-1 block text-sm font-medium">Headline</span><input value={c.headline} onChange={(e) => set({ headline: e.target.value })} maxLength={160} required className={cn(field, "text-base font-semibold")} /></label>
        <label className="block"><span className="mb-1 block text-sm font-medium">Subtitle</span><input value={c.subtitle} onChange={(e) => set({ subtitle: e.target.value })} maxLength={240} className={field} /></label>
        <label className="block"><span className="mb-1 block text-sm font-medium">More text <span className="font-normal text-muted-ink">(optional; less is better)</span></span><textarea value={c.body} onChange={(e) => set({ body: e.target.value })} maxLength={600} rows={2} className={field} /></label>
        <div>
          <span className="mb-1 block text-sm font-medium">Points</span>
          <div className="space-y-1.5">
            {c.benefits.map((b, i) => (
              <div key={i} className="flex gap-2">
                <input value={b} onChange={(e) => set({ benefits: c.benefits.map((x, j) => (j === i ? e.target.value : x)) })} maxLength={120} aria-label={`Point ${i + 1}`} className={field} />
                <button type="button" aria-label="Remove point" onClick={() => set({ benefits: c.benefits.filter((_, j) => j !== i) })} className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-ink hover:bg-tint"><X aria-hidden className="size-4" /></button>
              </div>
            ))}
            {c.benefits.length < 6 && <button type="button" onClick={() => set({ benefits: [...c.benefits, ""] })} className="inline-flex cursor-pointer items-center gap-1 text-sm text-brand-ink hover:underline"><Plus aria-hidden className="size-4" /> Add a point</button>}
          </div>
        </div>
        <label className="block"><span className="mb-1 block text-sm font-medium">Button</span><input value={c.cta} onChange={(e) => set({ cta: e.target.value })} maxLength={60} className={field} /></label>
        {allowed.length > 0 && (
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Contact details to show <span className="font-normal text-muted-ink">(from your brand kit)</span></legend>
            {allowed.map((line) => (
              <label key={line} className="flex min-h-8 items-center gap-2 text-sm">
                <input type="checkbox" checked={c.contact.includes(line)} onChange={(e) => set({ contact: e.target.checked ? [...c.contact, line].slice(0, 4) : c.contact.filter((x) => x !== line) })} className="accent-[var(--brand,#6d28d9)]" /> {line}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      <div className="space-y-3">
        <label className="block"><span className="mb-1 block text-sm font-medium">Post caption</span><textarea value={c.caption} onChange={(e) => set({ caption: e.target.value })} maxLength={2200} rows={6} className={field} /></label>
        <label className="block"><span className="mb-1 block text-sm font-medium">Hashtags</span><input value={c.hashtags.join(" ")} onChange={(e) => set({ hashtags: e.target.value.split(/\s+/).slice(0, 15) })} className={field} /></label>
        <Button type="submit" size="lg" className="w-full" disabled={busy || !c.headline.trim()}>{busy ? <Spinner /> : <Wand2 aria-hidden />} Design it</Button>
      </div>
    </form>
  );
}
