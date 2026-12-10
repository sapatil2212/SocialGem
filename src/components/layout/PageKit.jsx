"use client";

import React from "react";
import { DropdownMenu } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

// The shared layout for dashboard pages, so every page looks and behaves the same:
// - pages use the full width of the main area (no centred max width);
// - no title block: the top bar already shows the page name and hint;
// - stat cards are identical and not clickable;
// - search, filters and the page's main action sit in one toolbar, main action on the right;
// - brand colours only (bg-card, border-hairline, text-muted-ink, bg-brand, bg-tint).

export function Page({ className = "", children }) {
  return <div className={cn("w-full space-y-5 p-4 sm:p-6 lg:p-8", className)}>{children}</div>;
}

/** Brand tones for the icon square of a stat card. */
export const TONES = {
  brand: "bg-tint-strong text-brand-ink",
  sky: "bg-sky-500/15 text-sky-600 dark:text-sky-300",
  pink: "bg-pink-500/15 text-pink-600 dark:text-pink-300",
  amber: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
  emerald: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
};

export function StatGrid({ children, className = "" }) {
  return <div className={cn("grid grid-cols-2 gap-3 xl:grid-cols-4", className)}>{children}</div>;
}

/** One number. `note` is a small line under the label (a trend, a hint). */
export function StatCard({ icon: Icon, label, value, tone = "brand", note = null, loading = false, aside = null }) {
  return (
    <div className="flex min-w-0 items-center gap-3.5 rounded-2xl border border-hairline bg-card p-4">
      <span aria-hidden className={cn("grid size-11 shrink-0 place-items-center rounded-xl", TONES[tone] ?? tone)}><Icon className="size-5" /></span>
      <span className="min-w-0 flex-1">
        {loading ? <span className="block h-7 w-20 animate-pulse rounded-lg bg-tint-strong" /> : <span className="block truncate text-2xl leading-none font-semibold tabular-nums">{value}</span>}
        <span className="mt-1 block truncate text-xs text-muted-ink">{label}</span>
        {note && <span className="mt-1 block truncate text-xs">{note}</span>}
      </span>
      {aside}
    </div>
  );
}

/** The bar under the stats: search and filters on the left, the main action pushed right with `ml-auto`. */
export function Toolbar({ children, className = "" }) {
  return <div className={cn("flex flex-col gap-2.5 rounded-2xl border border-hairline bg-card p-2 shadow-sm md:flex-row md:flex-wrap md:items-center", className)}>{children}</div>;
}

/** A plain card section, used for panels, tables and charts. */
export function Panel({ children, className = "", title = null, actions = null }) {
  return (
    <section className={cn("rounded-2xl border border-hairline bg-card shadow-sm", className)}>
      {(title || actions) && (
        <div className="flex min-h-14 flex-wrap items-center gap-2 border-b border-hairline px-4 py-2">
          {title && <h2 className="!text-sm !font-semibold">{title}</h2>}
          {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export const btn = {
  // Identical spec to Button variant="default" in button.tsx
  primary: "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand px-4 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50",
  // Identical spec to Button variant="outline" in button.tsx
  secondary: "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-hairline bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-foreground/40 hover:bg-tint disabled:cursor-not-allowed disabled:opacity-50",
  // Compact version for tight toolbars
  sm: "inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-hairline bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-foreground/40 hover:bg-tint disabled:cursor-not-allowed disabled:opacity-50",
  // Identical size-9 to every other icon button in the app (AppShell header, ThemeToggle, NotificationBell)
  icon: "grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-hairline bg-card text-muted-ink transition-colors hover:border-brand/40 hover:text-foreground disabled:opacity-60",
  danger: "inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-destructive/40 bg-card px-4 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-50",
};

const menu = "brand brand-themed z-[60] min-w-44 rounded-xl border border-hairline !bg-card p-1 shadow-xl";
const menuItem = "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none select-none data-[highlighted]:bg-tint";

/** A toolbar dropdown with one choice, same height as the other controls. */
export function ChoiceMenu({ icon: Icon = null, value, options, onChange, label = "" }) {
  const current = options.find((o) => o.value === value);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger aria-label={label} className={cn(btn.secondary, "data-[state=open]:border-brand data-[state=open]:ring-2 data-[state=open]:ring-brand/20")}>
        {Icon && <Icon aria-hidden className="size-4 text-muted-ink" />}
        <span className="whitespace-nowrap">{current?.label}</span>
        <ChevronDown aria-hidden className="size-4 text-muted-ink" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className={menu}>
          {label && <DropdownMenu.Label className="px-2.5 py-1.5 text-xs font-medium text-muted-ink">{label}</DropdownMenu.Label>}
          <DropdownMenu.RadioGroup value={value} onValueChange={onChange}>
            {options.map((o) => (
              <DropdownMenu.RadioItem key={o.value} value={o.value} className={menuItem}>
                <span className="grid size-4 place-items-center"><DropdownMenu.ItemIndicator><Check aria-hidden className="size-4 text-brand-ink" /></DropdownMenu.ItemIndicator></span>
                {o.label}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** A row of mutually exclusive buttons (All / Images / Videos). */
export function Segmented({ value, options, onChange, label = "" }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex min-h-10 items-center gap-0.5 rounded-lg border border-hairline bg-card p-1">
      {options.map(({ value: v, label: text, icon: Icon }) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={cn("flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm transition-colors", value === v ? "bg-brand font-medium text-white shadow-sm" : "text-muted-ink hover:bg-tint hover:text-foreground")}>
          {Icon && <Icon aria-hidden className="size-3.5" />} {text}
        </button>
      ))}
    </div>
  );
}
