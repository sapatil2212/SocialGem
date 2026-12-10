"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

// Small SVG charts for the Overview page. No chart library: each one is a few shapes,
// with a tooltip on hover or keyboard focus.

/**
 * Stacked bars, one per bucket. `series` is [{ key, label, color }], each bucket
 * is { label, [key]: number }.
 */
export function StackedBars({ buckets, series, height = 220, empty = "Nothing here yet." }) {
  const [hover, setHover] = useState(null);
  const totals = buckets.map((b) => series.reduce((n, s) => n + (b[s.key] || 0), 0));
  const max = Math.max(1, ...totals);
  const ticks = [0, Math.ceil(max / 2), max];
  const hasData = totals.some(Boolean);

  return (
    <div className="relative">
      <div className="flex gap-3" style={{ height }}>
        <div className="flex flex-col justify-between pb-6 text-right text-[11px] text-muted-ink tabular-nums">
          {[...ticks].reverse().map((t) => <span key={t}>{t}</span>)}
        </div>
        <div className="relative min-w-0 flex-1">
          <div aria-hidden className="absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between">
            {ticks.map((t) => <span key={t} className="border-t border-dashed border-hairline" />)}
          </div>
          <div className="absolute inset-x-0 top-0 bottom-6 flex items-end gap-[3px]">
            {buckets.map((b, i) => (
              <button
                key={i}
                type="button"
                aria-label={`${b.label}: ${series.map((s) => `${b[s.key] || 0} ${s.label.toLowerCase()}`).join(", ")}`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="group relative flex h-full min-w-0 flex-1 cursor-default flex-col justify-end focus-visible:!outline-none"
              >
                <span className={cn("absolute inset-x-[-1px] inset-y-0 rounded-md transition-colors", hover === i && "bg-tint")} />
                <span className="relative flex flex-col-reverse overflow-hidden rounded-t-[4px]" style={{ height: `${(totals[i] / max) * 100}%` }}>
                  {series.map((s) => (b[s.key] ? <span key={s.key} className="block w-full transition-opacity" style={{ height: `${(b[s.key] / totals[i]) * 100}%`, background: s.color, opacity: hover === null || hover === i ? 1 : 0.45 }} /> : null))}
                </span>
              </button>
            ))}
          </div>
          <div className="absolute inset-x-0 bottom-0 flex h-5 justify-between text-[11px] text-muted-ink">
            <span>{buckets[0]?.label}</span>
            {buckets.length > 2 && <span>{buckets[Math.floor(buckets.length / 2)]?.label}</span>}
            <span>{buckets.at(-1)?.label}</span>
          </div>
          {!hasData && <p className="absolute inset-0 bottom-6 grid place-items-center text-sm text-muted-ink">{empty}</p>}
          {hover !== null && (
            <div className="pointer-events-none absolute -top-2 z-10 min-w-36 -translate-x-1/2 -translate-y-full rounded-xl border border-hairline bg-card px-3 py-2 text-xs shadow-xl" style={{ left: `${((hover + 0.5) / buckets.length) * 100}%` }}>
              <p className="mb-1 font-semibold">{buckets[hover].label}</p>
              {series.map((s) => (
                <p key={s.key} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: s.color }} /><span className="text-muted-ink">{s.label}</span><b className="ml-auto pl-3 tabular-nums">{buckets[hover][s.key] || 0}</b></p>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** A donut with a legend. `slices` is [{ key, label, value, color }]. */
export function Donut({ slices, center, label = "total" }) {
  const [hover, setHover] = useState(null);
  const total = slices.reduce((n, s) => n + s.value, 0);
  const R = 42;
  const C = 2 * Math.PI * R;
  let offset = 0;
  const active = hover !== null ? slices[hover] : null;

  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative size-40 shrink-0">
        <svg viewBox="0 0 100 100" className="size-40 -rotate-90" role="img" aria-label={slices.map((s) => `${s.label} ${s.value}`).join(", ")}>
          <circle cx="50" cy="50" r={R} fill="none" strokeWidth="12" className="stroke-tint" />
          {total > 0 &&
            slices.map((s, i) => {
              const len = (s.value / total) * C;
              const el = (
                <circle
                  key={s.key}
                  cx="50"
                  cy="50"
                  r={R}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={hover === i ? 15 : 12}
                  strokeDasharray={`${Math.max(len - 1.2, 0)} ${C}`}
                  strokeDashoffset={-offset}
                  className="cursor-pointer transition-[stroke-width,opacity] duration-200"
                  style={{ opacity: hover === null || hover === i ? 1 : 0.35 }}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                />
              );
              offset += len;
              return el;
            })}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <span className="text-2xl font-semibold tabular-nums">{active ? active.value : center ?? total}</span>
          <span className="text-[11px] text-muted-ink">{active ? active.label : label}</span>
        </div>
      </div>
      <ul className="grid min-w-36 flex-1 gap-1">
        {slices.map((s, i) => (
          <li key={s.key}>
            <button type="button" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} className={cn("flex w-full cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors focus-visible:!outline-none", hover === i && "bg-tint")}>
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="truncate">{s.label}</span>
              <span className="ml-auto pl-2 text-xs text-muted-ink tabular-nums">{s.value}{total ? ` · ${Math.round((s.value / total) * 100)}%` : ""}</span>
            </button>
          </li>
        ))}
        {!slices.length && <li className="text-sm text-muted-ink">Nothing yet.</li>}
      </ul>
    </div>
  );
}

/** A tiny trend line for a stat card. */
export function Spark({ points, color = "var(--brand)" }) {
  if (!points?.length || points.every((p) => p === 0)) return <span aria-hidden className="hidden h-8 w-20 shrink-0 border-b border-dashed border-hairline sm:block xl:hidden 2xl:block" />;
  const max = Math.max(...points, 1);
  const w = 80;
  const h = 32;
  const xy = points.map((v, i) => [(i / Math.max(points.length - 1, 1)) * w, h - 3 - (v / max) * (h - 8)]);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  return (
    <svg aria-hidden viewBox={`0 0 ${w} ${h}`} className="hidden h-8 w-20 shrink-0 overflow-visible sm:block xl:hidden 2xl:block">
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={color} opacity="0.12" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
