"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * Scales its child to fill the space it is given, never beyond `max` and never past the box in
 * either direction. A CSS transform does not take up layout space, so a fixed scale overflowed
 * short laptop screens; this measures the free box and the child's natural size instead.
 * Before the script runs the child sits at its natural size and the box clips it, so nothing can
 * overlap the content around it.
 */
export function FitScale({
  children,
  max = 1.5,
  className = "",
}: {
  children: ReactNode;
  max?: number;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const outer = box.current;
    const child = inner.current;
    if (!outer || !child || typeof ResizeObserver === "undefined") return;

    const fit = () => {
      // offsetWidth/offsetHeight ignore transforms, so this is the child's natural size.
      const w = child.offsetWidth;
      const h = child.offsetHeight;
      if (!w || !h) return;
      const scale = Math.min(max, outer.clientWidth / w, outer.clientHeight / h);
      child.style.transform = `scale(${Math.max(0.5, scale)})`;
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    observer.observe(child);
    return () => observer.disconnect();
  }, [max]);

  return (
    <div
      ref={box}
      className={`flex min-h-0 items-center justify-center overflow-hidden ${className}`}
    >
      <div ref={inner} className="w-[28rem] max-w-full shrink-0 origin-center">
        {children}
      </div>
    </div>
  );
}
