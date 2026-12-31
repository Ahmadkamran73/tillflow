import { code128 } from "@/lib/register/print/code128";

const QUIET = 10; // blank modules a scanner needs on each side

/** The receipt's code as bars with its digits under it, for the browser's print window. */
export function Barcode({ code }: { code: string }) {
  const bars = code128(code);
  return (
    <div className="break-inside-avoid pt-2">
      {bars && (
        <svg
          viewBox={`0 0 ${bars.length + 2 * QUIET} 60`}
          preserveAspectRatio="none"
          shapeRendering="crispEdges"
          aria-hidden
          className="mx-auto block h-12 w-full max-w-[75mm]"
        >
          <path
            d={bars.map((black, i) => (black ? `M${i + QUIET} 0h1v60h-1z` : "")).join("")}
            fill="#000"
          />
        </svg>
      )}
      <p className="font-mono text-[0.75em] break-all">{code}</p>
    </div>
  );
}
