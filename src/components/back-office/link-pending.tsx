"use client";

import { LoaderCircleIcon } from "lucide-react";
import { useLinkStatus } from "next/link";

/**
 * Put inside a <Link>: shows a spinner in place of its icon from the click until the next page is
 * there, so a slow connection never looks like a click that did nothing.
 */
export function LinkPending({ children }: { children?: React.ReactNode }) {
  const { pending } = useLinkStatus();
  return pending ? (
    <LoaderCircleIcon aria-hidden className="size-5 shrink-0 motion-safe:animate-spin" />
  ) : (
    children
  );
}
