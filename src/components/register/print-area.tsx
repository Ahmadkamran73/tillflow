"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { BARCODE_MARK } from "@/lib/register/print/escpos";

/**
 * `document` prints as a formatted document (see `DocumentFrame`); without one (kitchen and bar
 * tickets, the printer test) the text lines do.
 */
export type PrintJob = { n: number; lines: string[]; document?: ReactNode };

/** What the browser prints, visible only when printing; opens the print window once per `job`. */
export function PrintArea({ job, cols }: { job: PrintJob | null; cols: number }) {
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!job) return;
    const picture = area.current?.querySelector("img");
    if (!picture) return window.print();
    // The logo must be ready to draw, or the first receipt prints a gap; a bad one never stops it.
    const print = () => window.print();
    picture.decode().then(print, print);
  }, [job]);
  return (
    <div ref={area} id="print-receipt" className="print-only" aria-hidden>
      {job?.document ?? (
        <pre className="print-text" style={{ width: `${cols}ch` }}>
          {job?.lines
            .map((l) => (l.startsWith(BARCODE_MARK) ? l.slice(BARCODE_MARK.length) : l))
            .join("\n")}
        </pre>
      )}
    </div>
  );
}
