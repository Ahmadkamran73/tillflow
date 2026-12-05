import type { ReactNode } from "react";
import { placeholderPattern } from "./config";

/** Prints a company value; a placeholder is highlighted so it cannot go unnoticed. */
export function Val({ children }: { children: string }): ReactNode {
  return placeholderPattern.test(children) ? (
    <mark className="bg-amber-200 px-1 text-amber-950">
      {children}
      <span className="sr-only"> (placeholder, to be completed)</span>
    </mark>
  ) : (
    <>{children}</>
  );
}
