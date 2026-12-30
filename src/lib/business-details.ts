import { z } from "zod";
import { businessName } from "@/lib/auth/schemas";
import { optionalVat } from "@/lib/onboarding";

/** Printed text: control characters would reach the receipt printer as commands. */
const printed = (max: number) =>
  z
    .string()
    .transform((s) =>
      s
        .replace(/\r\n?/g, "\n")
        .replace(/[^\P{Cc}\n]/gu, "")
        .trim(),
    )
    .pipe(z.string().max(max));
const orNull = (s: string) => s || null;

/** What Settings > Business details sends; the database checks the lengths and the owner again. */
export const businessDetailsInput = z.object({
  name: printed(120).pipe(businessName),
  legalName: printed(120).transform(orNull),
  vat: z.enum(["yes", "no"]),
  vatNumber: optionalVat,
  address: printed(300).transform(orNull),
  eircode: z
    .string()
    .transform((s) => s.replace(/\s/g, "").toUpperCase())
    .refine((s) => s === "" || /^(?:[A-Z]\d{2}|D6W)[A-Z0-9]{4}$/.test(s))
    .transform((s) => (s ? `${s.slice(0, 3)} ${s.slice(3)}` : null)),
  receiptFooter: printed(300).transform(orNull),
});
