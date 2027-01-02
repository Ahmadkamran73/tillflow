import { customerFields, type CustomerFields } from "@/lib/customer-schema";
import { t } from "@/lib/i18n";

/** Reads and checks the fields of ContactForm (customers and suppliers share the same rules). */
export function readContactForm(
  formData: FormData,
): { ok: true; data: CustomerFields } | { ok: false; fieldErrors: Record<string, string[]> } {
  const str = (k: string) => {
    const v = formData.get(k);
    // Browsers send a line break as two characters but count it as one against maxLength.
    return typeof v === "string" ? v.replace(/\r\n/g, "\n") : "";
  };
  const parsed = customerFields.safeParse({
    name: str("name"),
    email: str("email"),
    phone: str("phone"),
    vatNumber: str("vatNumber"),
    address: str("address"),
    notes: str("notes"),
  });
  if (parsed.success) return { ok: true, data: parsed.data };
  const bad = (k: string) => parsed.error.issues.some((i) => i.path[0] === k);
  const fieldErrors: Record<string, string[]> = {};
  if (bad("name")) fieldErrors.name = [t("customers.err.name")];
  if (bad("email")) fieldErrors.email = [t("customers.err.email")];
  if (bad("vatNumber")) fieldErrors.vatNumber = [t("customers.err.vat")];
  for (const k of ["phone", "address", "notes"])
    if (bad(k)) fieldErrors[k] = [t("customers.err.long")];
  return { ok: false, fieldErrors };
}
