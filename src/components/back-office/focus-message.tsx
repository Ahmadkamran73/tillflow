"use client";

import { useEffect, useRef } from "react";

/**
 * A result that arrives with the page (saved, limit reached, bad dates): a live region that is
 * already filled when the page loads is not announced, so focus moves to it when it shows.
 * Pages that use this are server rendered, so a new render means a new response: the same result
 * twice in a row takes focus both times. A page that refreshes itself from client code (a window
 * is open, say) passes `once`, or an old message would pull focus out from under it.
 */
export function FocusMessage({
  message,
  urgent,
  id,
  className = "",
  once = false,
  focusId,
}: {
  message: string;
  urgent: boolean;
  id?: string;
  className?: string;
  once?: boolean;
  /** Focus this field instead: the one to correct, which must be described by the message. */
  focusId?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const focused = useRef("");
  useEffect(() => {
    if (!message || (once && focused.current === message)) return;
    focused.current = message;
    (focusId ? document.getElementById(focusId) : ref.current)?.focus();
  });
  return (
    <p
      ref={ref}
      id={id}
      role={urgent ? "alert" : "status"}
      tabIndex={-1}
      className={`text-sm font-medium outline-none empty:hidden ${urgent ? "text-destructive" : ""} ${className}`}
    >
      {message}
    </p>
  );
}

/** A heading that takes focus when `focus` is set, e.g. on arriving at a "confirm" step. */
export function FocusHeading({ focus, ...props }: React.ComponentProps<"h2"> & { focus: boolean }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  return <h2 ref={ref} tabIndex={-1} {...props} />;
}
