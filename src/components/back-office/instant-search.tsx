"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

const DELAY_MS = 300;

/**
 * A search form whose results follow the typing: a short pause after the last key, or a changed
 * filter, loads the page for what is in the form. It stays an ordinary GET form, so it also works
 * with its button (or Enter) and before the script has loaded. `summary` is announced politely.
 */
export function InstantSearch({
  path,
  summary,
  className,
  children,
}: {
  path: string;
  summary: string;
  className?: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function go() {
    clearTimeout(timer.current);
    if (!form.current) return;
    const qs = new URLSearchParams();
    for (const [key, value] of new FormData(form.current)) {
      if (typeof value === "string" && value.trim()) qs.set(key, value.trim());
    }
    const query = qs.toString();
    // Replace, so Back leaves the list instead of stepping through every search.
    startTransition(() => router.replace(query ? `${path}?${query}` : path, { scroll: false }));
  }

  return (
    <form
      ref={form}
      method="get"
      role="search"
      className={className}
      aria-busy={pending}
      onChange={() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(go, DELAY_MS);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      {children}
      <p aria-live="polite" className="text-muted-foreground w-full text-sm">
        {summary}
      </p>
    </form>
  );
}
