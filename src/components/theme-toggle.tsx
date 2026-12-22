"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * One button that flips between light and dark, for pages outside the back office (home and
 * sign-in). It names the theme it will switch TO, and renders nothing until the browser knows the
 * saved theme, so there is no flash of the wrong icon.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme();
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

  if (!ready) return <span className="inline-block size-12" aria-hidden />;

  const dark = resolvedTheme === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
      className={`hover:bg-foreground/10 inline-flex size-12 items-center justify-center rounded-full transition-colors ${className ?? ""}`}
    >
      {dark ? (
        <SunIcon aria-hidden className="size-5" />
      ) : (
        <MoonIcon aria-hidden className="size-5" />
      )}
    </button>
  );
}
