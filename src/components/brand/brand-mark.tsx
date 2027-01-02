import { useId } from "react";
import { cn } from "@/lib/utils";
import { MARK } from "./mark-paths";

/** The Tillflow logo. Decorative: the name always sits beside it. */
export function BrandMark({
  onDark = false,
  className,
}: {
  /** On a surface that is dark in both themes. */
  onDark?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <svg
      aria-hidden
      viewBox={MARK.viewBox}
      className={cn(
        "h-8 w-auto shrink-0",
        onDark ? "text-[#eceae4]" : "text-[#232c35] dark:text-[#eceae4]",
        className,
      )}
    >
      <defs>
        <linearGradient id={`${id}leaf`} gradientUnits="userSpaceOnUse" {...MARK.leafLine}>
          {MARK.leafStops.map(([offset, colour]) => (
            <stop key={offset} offset={offset} stopColor={colour} />
          ))}
        </linearGradient>
        <linearGradient id={`${id}fold`} gradientUnits="userSpaceOnUse" {...MARK.foldLine}>
          {MARK.foldStops.map(([offset, colour]) => (
            <stop key={offset} offset={offset} stopColor={colour} />
          ))}
        </linearGradient>
      </defs>
      <path fill="currentColor" d={MARK.bar} />
      <path fill={`url(#${id}fold)`} d={MARK.fold} />
      <path fill={`url(#${id}leaf)`} d={MARK.leaf} />
    </svg>
  );
}
