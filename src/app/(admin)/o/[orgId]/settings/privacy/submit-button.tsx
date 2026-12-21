"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

/** Submit button that ignores a second tap while the form is being processed. */
export function PendingSubmit({
  pendingLabel,
  children,
  ...props
}: ComponentProps<typeof Button> & { pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      {...props}
      aria-disabled={pending || undefined}
      onClick={(e) => pending && e.preventDefault()}
    >
      {pending ? pendingLabel : children}
    </Button>
  );
}
