"use client";

import { useEffect } from "react";
import { ReceiptDocument } from "@/components/receipt/receipt-document";
import { BARCODE_MARK } from "@/lib/register/print/escpos";
import type { Receipt } from "@/lib/register/receipt";

/** `receipt` prints as a formatted document; without it (tickets, reports) the text lines do. */
export type PrintJob = { n: number; lines: string[]; receipt?: Receipt };

/** What the browser prints, visible only when printing; opens the print window once per `job`. */
export function PrintArea({ job, cols }: { job: PrintJob | null; cols: number }) {
  useEffect(() => {
    if (job) window.print();
  }, [job]);
  return (
    <div id="print-receipt" className="print-only" aria-hidden>
      {job?.receipt ? (
        <ReceiptDocument receipt={job.receipt} />
      ) : (
        <pre className="print-text" style={{ width: `${cols}ch` }}>
          {job?.lines
            .map((l) => (l.startsWith(BARCODE_MARK) ? l.slice(BARCODE_MARK.length) : l))
            .join("\n")}
        </pre>
      )}
    </div>
  );
}
