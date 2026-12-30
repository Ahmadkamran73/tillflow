"use client";

import { useEffect, useRef } from "react";
import { ReceiptDocument } from "@/components/receipt/receipt-document";
import { RefundDocument } from "@/components/receipt/refund-document";
import { BARCODE_MARK } from "@/lib/register/print/escpos";
import type { Receipt } from "@/lib/register/receipt";
import type { RefundReceipt } from "@/lib/register/refund-receipt";

/**
 * `receipt` or `refund` prints as a formatted document; without one (tickets, reports) the text
 * lines do.
 */
export type PrintJob = { n: number; lines: string[]; receipt?: Receipt; refund?: RefundReceipt };

/** What the browser prints, visible only when printing; opens the print window once per `job`. */
export function PrintArea({
  job,
  cols,
  logo,
}: {
  job: PrintJob | null;
  cols: number;
  logo?: string;
}) {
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
      {job?.receipt ? (
        <ReceiptDocument receipt={job.receipt} logo={logo} />
      ) : job?.refund ? (
        <RefundDocument refund={job.refund} logo={logo} />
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
