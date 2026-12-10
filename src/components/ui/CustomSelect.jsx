"use client";

/**
 * CustomSelect — a design-system–aligned dropdown.
 * Matches the height, border, radius and colour tokens used by every other
 * form control (Input, NativeSelect, Button) so mixed layouts stay identical.
 */

import { useState, useRef, useEffect } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export default function CustomSelect({
  value,
  onChange,
  options = [],
  placeholder = "Select an option",
  className = "",
  size = "md",          // "md" (default) | "sm"
  disabled = false,
  icon: Icon = null,
  label = "",           // accessible label when there is no visible <label>
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const containerRef = useRef(null);
  const listRef = useRef(null);

  // ---- Flip up when near the bottom of the viewport ----
  useEffect(() => {
    if (!isOpen || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    setOpenUpward(spaceBelow < 220 && rect.top > 220);
  }, [isOpen]);

  // ---- Close on outside click / touch ----
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("touchstart", handler);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("touchstart", handler);
    };
  }, [isOpen]);

  // ---- Close on Escape, navigate with arrow keys ----
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e) => {
      if (e.key === "Escape") { setIsOpen(false); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = listRef.current?.querySelectorAll("[role='option']");
        if (!items?.length) return;
        const arr = Array.from(items);
        const current = document.activeElement;
        const idx = arr.indexOf(current);
        const next = e.key === "ArrowDown"
          ? (idx === -1 ? 0 : Math.min(idx + 1, arr.length - 1))
          : Math.max(0, idx === -1 ? arr.length - 1 : idx - 1);
        arr[next]?.focus();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [isOpen]);

  // Normalise options: strings, numbers or { value, label, color, icon, badge }
  const normalizedOptions = options.map((opt) => {
    if (typeof opt === "string" || typeof opt === "number") {
      return { value: String(opt), label: String(opt) };
    }
    return {
      value: String(opt.value),
      label: opt.label ?? String(opt.value),
      color: opt.color,
      icon: opt.icon,
      badge: opt.badge,
    };
  });

  const selectedOption = normalizedOptions.find(
    (opt) => String(opt.value).toLowerCase() === String(value ?? "").toLowerCase()
  );

  const isSmall = size === "sm";

  return (
    <div
      ref={containerRef}
      className={cn("relative w-full", isOpen ? "z-50" : "z-10", className)}
    >
      {/* ---- Trigger ---- */}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={label || undefined}
        onClick={() => setIsOpen((prev) => !prev)}
        className={cn(
          // Same base as Input / NativeSelect in field.tsx
          "w-full flex items-center justify-between gap-2 rounded-lg border bg-card text-foreground transition-colors cursor-pointer text-left select-none",
          isSmall ? "min-h-8 px-2.5 text-xs" : "min-h-10 px-3 text-sm",
          disabled
            ? "opacity-50 cursor-not-allowed border-hairline"
            : isOpen
            ? "border-brand ring-2 ring-brand/20"
            : "border-foreground/20 hover:border-foreground/40"
        )}
      >
        <span className="flex items-center gap-2 truncate min-w-0">
          {Icon && <Icon aria-hidden className="size-4 shrink-0 text-muted-ink" />}
          {selectedOption?.color && (
            <span
              aria-hidden
              className="size-2 rounded-full shrink-0"
              style={{ backgroundColor: selectedOption.color }}
            />
          )}
          {selectedOption?.icon && (
            <span className="shrink-0">{selectedOption.icon}</span>
          )}
          <span className={cn("truncate", !selectedOption && "text-muted-ink")}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="ml-1 rounded bg-tint px-1.5 py-0.5 text-[11px] text-muted-ink font-mono">
              {selectedOption.badge}
            </span>
          )}
        </span>

        <ChevronDown
          aria-hidden
          className={cn(
            "size-4 shrink-0 text-muted-ink transition-transform duration-200 motion-reduce:transition-none",
            isOpen && "rotate-180 text-brand-ink"
          )}
        />
      </button>

      {/* ---- Popover list ---- */}
      {isOpen && (
        <div
          role="listbox"
          ref={listRef}
          aria-label={label || placeholder}
          className={cn(
            "absolute left-0 right-0 z-50",
            openUpward ? "bottom-full mb-1" : "top-full mt-1",
            "max-h-60 overflow-y-auto rounded-xl border border-hairline bg-card p-1 shadow-2xl",
            "animate-in fade-in zoom-in-95 duration-100"
          )}
        >
          {normalizedOptions.length === 0 ? (
            <div className="px-3 py-2 text-sm text-muted-ink text-center">
              No options available
            </div>
          ) : (
            normalizedOptions.map((opt) => {
              const isSelected =
                String(opt.value).toLowerCase() === String(value ?? "").toLowerCase();
              return (
                <div
                  key={opt.value}
                  role="option"
                  aria-selected={isSelected}
                  tabIndex={0}
                  onClick={() => { onChange(opt.value); setIsOpen(false); }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onChange(opt.value);
                      setIsOpen(false);
                    }
                  }}
                  className={cn(
                    "flex items-center justify-between gap-2 px-2.5 rounded-lg text-sm transition-colors cursor-pointer select-none outline-none",
                    isSmall ? "min-h-8" : "min-h-9",
                    isSelected
                      ? "bg-tint text-brand-ink font-semibold"
                      : "text-foreground hover:bg-tint focus-visible:bg-tint"
                  )}
                >
                  <span className="flex items-center gap-2 truncate min-w-0">
                    {opt.color && (
                      <span
                        aria-hidden
                        className="size-2 rounded-full shrink-0"
                        style={{ backgroundColor: opt.color }}
                      />
                    )}
                    {opt.icon && <span className="shrink-0">{opt.icon}</span>}
                    <span className="truncate">{opt.label}</span>
                  </span>

                  {isSelected && (
                    <Check aria-hidden className="size-4 shrink-0 text-brand-ink" />
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
