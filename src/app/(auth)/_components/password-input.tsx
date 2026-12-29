"use client";

import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";

/** A password box with a Show/Hide button. Always starts hidden. */
export function PasswordInput({
  label,
  ...props
}: Omit<ComponentProps<typeof Input>, "type"> & { label: string }) {
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOffIcon : EyeIcon;
  return (
    <div className="relative">
      <Input
        {...props}
        type={shown ? "text" : "password"}
        // A shown password must not be sent to a spell checker or changed by the keyboard.
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        // Edge draws its own reveal button; one is enough.
        className="h-12 pr-24 [&::-ms-reveal]:hidden"
      />
      <button
        type="button"
        onClick={() => setShown((s) => !s)}
        className="focus-visible:ring-ring absolute inset-y-0 right-0 flex min-w-20 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium outline-none focus-visible:ring-3"
      >
        <Icon aria-hidden className="size-4" />
        {t(shown ? "auth.hidePassword" : "auth.showPassword")}
        <span className="sr-only"> {label.toLowerCase()}</span>
      </button>
    </div>
  );
}
