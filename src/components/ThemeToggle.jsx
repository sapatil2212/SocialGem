"use client";

import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export default function ThemeToggle({ className = "" }) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Render an identical-sized skeleton so layout doesn't shift on mount.
  if (!mounted) {
    return (
      <div
        aria-hidden
        className={cn(
          "size-9 rounded-lg border border-hairline bg-card animate-pulse",
          className
        )}
      />
    );
  }

  const isDark = resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={cn(
        // Identical size and shape to every other icon button in the header.
        "grid size-9 shrink-0 cursor-pointer place-items-center rounded-lg border border-hairline bg-card text-muted-ink transition-colors hover:border-brand/40 hover:text-foreground focus-visible:!outline-none",
        className
      )}
    >
      {isDark ? (
        <Sun aria-hidden className="size-[1.1rem] transition-transform hover:rotate-45 motion-reduce:transition-none" />
      ) : (
        <Moon aria-hidden className="size-[1.1rem] transition-transform hover:-rotate-12 motion-reduce:transition-none" />
      )}
    </button>
  );
}
