"use client";

import { LoaderCircle, Sparkles, X } from "lucide-react";
import YouTubeQuestions from "@/components/composer/YouTubeQuestions";
import { YT_DESCRIPTION_BYTES, YT_TITLE_MAX, bytesOf } from "@/lib/youtube";
import { cn } from "@/lib/utils";

const field = "w-full rounded-lg border border-hairline bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-ink/70 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/15";

function Count({ used, max, unit = "" }) {
  return <span className={cn("text-xs tabular-nums", used > max ? "font-semibold text-destructive" : "text-muted-ink")}>{used.toLocaleString()} / {max.toLocaleString()}{unit}</span>;
}

function Card({ n, title, action, children }) {
  return (
    <section className="rounded-xl border border-hairline bg-card p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2.5 !text-sm !tracking-normal font-semibold"><span aria-hidden className="grid size-5 place-items-center rounded-full bg-tint-strong text-[11px] font-semibold text-brand-ink">{n}</span>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The YouTube step of Create post: what YouTube Studio asks, in the same order. */
export default function YouTubeStep({ post, onPost, description, answers, onAnswers, busy, locked, onRewrite }) {
  return (
    <>
      <Card
        n={1}
        title="Details"
        action={
          <button type="button" onClick={onRewrite} disabled={locked} className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-ink hover:underline cursor-pointer disabled:opacity-50">
            {busy ? <LoaderCircle aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" /> : <Sparkles aria-hidden className="size-3.5" />} Rewrite with AI
          </button>
        }
      >
        {/* Off while the AI writes, so nothing typed is replaced when it answers. */}
        <fieldset disabled={busy} className={cn("grid min-w-0 gap-4", busy && "opacity-60")} aria-busy={busy}>
          <label className="block">
            <span className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-muted-ink">Title (required) <Count used={[...post.title].length} max={YT_TITLE_MAX} /></span>
            <input value={post.title} onChange={(e) => onPost({ title: e.target.value })} placeholder={busy ? "Writing…" : "What people see in search and on their home page"} className={field} />
          </label>
          <label className="block">
            <span className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-muted-ink">Description <Count used={bytesOf(description)} max={YT_DESCRIPTION_BYTES} /></span>
            <textarea value={post.caption} onChange={(e) => onPost({ caption: e.target.value })} rows={6} placeholder={busy ? "Writing…" : "Tell viewers about your video"} className={cn(field, "resize-y leading-relaxed")} />
          </label>
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-ink">Tags, also shown as hashtags</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {post.hashtags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full bg-tint px-2.5 py-1 text-xs text-brand-ink">
                  {t}
                  <button type="button" aria-label={`Remove ${t}`} onClick={() => onPost({ hashtags: post.hashtags.filter((x) => x !== t) })} className="opacity-60 hover:opacity-100 cursor-pointer"><X className="size-3" /></button>
                </span>
              ))}
              <input
                aria-label="Add a tag"
                placeholder="+ tag"
                className="min-h-7 w-28 rounded-full border border-dashed border-hairline bg-transparent px-2.5 text-xs outline-none focus:border-brand"
                onKeyDown={(e) => {
                  if (e.key !== "Enter" && e.key !== ",") return;
                  e.preventDefault();
                  const t = `#${e.currentTarget.value.replace(/[^\p{L}\p{M}\p{N}_]/gu, "")}`;
                  if (t.length > 1 && !post.hashtags.includes(t)) onPost({ hashtags: [...post.hashtags, t] });
                  e.currentTarget.value = "";
                }}
              />
            </div>
          </div>
        </fieldset>
      </Card>
      <Card n={2} title="Audience and settings">
        <YouTubeQuestions value={answers} onChange={onAnswers} />
      </Card>
    </>
  );
}
