"use client";

import { useId } from "react";
import { CircleAlert } from "lucide-react";
import { AI_NOTE, YT_CATEGORIES, YT_PRIVACY } from "@/lib/youtube";
import { cn } from "@/lib/utils";

const field = "w-full rounded-lg border border-hairline bg-background px-3 py-2 text-sm text-foreground outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/15";

/** Before any question is answered: neither may be guessed for the person. */
export const NEW_YOUTUBE = { madeForKids: null, aiContent: null, privacy: "public", categoryId: "22" };

function Choice({ name, checked, onChange, label, hint }) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/40", checked ? "border-brand bg-tint" : "border-hairline bg-background hover:border-brand/40")}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="mt-0.5 size-4 shrink-0 accent-[var(--brand,#6d28d9)] !outline-none" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-ink">{hint}</span>}
      </span>
    </label>
  );
}

function Question({ title, text, help, missing, columns = "sm:grid-cols-2", children }) {
  return (
    <fieldset className="min-w-0">
      <legend className="flex w-full flex-wrap items-center gap-2 text-sm font-medium">
        {title}
        {missing && <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-medium text-warning">Needs an answer</span>}
      </legend>
      {text && <div className="mt-1 text-xs leading-relaxed text-muted-ink">{text}{help && <> <a href={help} target="_blank" rel="noreferrer" className="font-medium text-brand-ink underline-offset-2 hover:underline">Learn more</a></>}</div>}
      <div className={cn("mt-2.5 grid gap-2", columns)}>{children}</div>
    </fieldset>
  );
}

/** The questions YouTube asks about a video: audience, altered content, visibility and category. */
export default function YouTubeQuestions({ value, onChange }) {
  const id = useId();
  const { madeForKids, aiContent, privacy, categoryId } = value;
  return (
    <div className="grid gap-5">
      <Question
        title="Is this video made for kids?"
        text="YouTube asks this for every video, by law. Comments, notifications and personalised ads are off on videos made for kids."
        help="https://support.google.com/youtube/answer/9528076"
        missing={madeForKids === null}
      >
        <Choice name={`${id}-kids`} checked={madeForKids === true} onChange={() => onChange({ madeForKids: true })} label="Yes, it's made for kids" />
        <Choice name={`${id}-kids`} checked={madeForKids === false} onChange={() => onChange({ madeForKids: false })} label="No, it's not made for kids" />
      </Question>

      <Question
        title="Does it have altered or AI-generated content?"
        text={
          <>
            Answer yes if any part looks real but is not:
            <ul className="mt-1 ml-4 list-disc">
              <li>A real person appears to say or do something they did not</li>
              <li>Footage of a real event or place has been changed</li>
              <li>A realistic scene shows something that did not happen</li>
            </ul>
          </>
        }
        help="https://support.google.com/youtube/answer/14328491"
        missing={aiContent === null}
      >
        <Choice name={`${id}-ai`} checked={aiContent === true} onChange={() => onChange({ aiContent: true })} label="Yes, it does" />
        <Choice name={`${id}-ai`} checked={aiContent === false} onChange={() => onChange({ aiContent: false })} label="No, it doesn't" />
      </Question>
      {aiContent && (
        <p role="status" className="-mt-2 flex gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-xs leading-relaxed">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0 text-warning" />
          <span>We add &ldquo;{AI_NOTE}&rdquo; to your description. YouTube&apos;s own altered content label can only be switched on in YouTube Studio, so we remind you once the video is up. Choose Private to label it before anyone sees it.</span>
        </p>
      )}

      <Question title="Who can watch it?" columns="sm:grid-cols-3">
        {YT_PRIVACY.map((p) => <Choice key={p.value} name={`${id}-privacy`} checked={privacy === p.value} onChange={() => onChange({ privacy: p.value })} label={p.label} hint={p.hint} />)}
      </Question>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Category</span>
        <select value={categoryId} onChange={(e) => onChange({ categoryId: e.target.value })} className={cn(field, "sm:max-w-72")}>
          {YT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
    </div>
  );
}
