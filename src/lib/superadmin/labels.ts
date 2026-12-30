import { t, type MessageKey } from "@/lib/i18n";
import { enIE } from "@/lib/i18n/en-IE";

/** The text for a code such as an account status; an unknown code is shown as it is. */
export function codeLabel(prefix: string, value: string | null, none: MessageKey): string {
  if (!value) return t(none);
  const key = `${prefix}.${value}`;
  return key in enIE ? t(key as MessageKey) : value;
}
