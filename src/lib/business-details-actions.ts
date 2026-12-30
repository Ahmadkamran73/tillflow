"use server";

import { revalidatePath } from "next/cache";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { createSupabaseServerClient, requireRole } from "@/lib/auth";
import type { FormState } from "@/lib/auth/schemas";
import { businessDetailsInput } from "@/lib/business-details";
import { t, type MessageKey } from "@/lib/i18n";
import { logger } from "@/lib/logger";

const str = (f: FormData, k: string) => {
  const v = f.get(k);
  return typeof v === "string" ? v : "";
};

const errorOf: Record<string, MessageKey> = {
  name: "details.err.name",
  vatNumber: "details.err.vat",
  eircode: "details.err.eircode",
};

/** Saves the shop's printed details and its VAT status through public.set_business_details. */
export async function saveBusinessDetailsAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const orgId = z.uuid().safeParse(str(formData, "orgId"));
  if (!orgId.success) return { error: t("details.err.generic") };
  await requireRole("owner", orgId.data);

  const vat = str(formData, "vat");
  const parsed = businessDetailsInput.safeParse({
    name: str(formData, "name"),
    legalName: str(formData, "legalName"),
    vat,
    // Not registered: the box is hidden, and the database keeps the number it has.
    vatNumber: vat === "no" ? "" : str(formData, "vatNumber"),
    address: str(formData, "address"),
    eircode: str(formData, "eircode"),
    receiptFooter: str(formData, "receiptFooter"),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const k = String(issue.path[0]);
      fieldErrors[k] = [t(errorOf[k] ?? "details.err.long")];
    }
    return { fieldErrors };
  }

  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("set_business_details", {
    p_org: orgId.data,
    p: {
      name: d.name,
      legal_name: d.legalName,
      vat_registered: d.vat === "yes",
      vat_number: d.vatNumber,
      address: d.address,
      eircode: d.eircode,
      receipt_footer: d.receiptFooter,
    },
    p_audit_id: uuidv7(),
  });
  if (error) {
    logger.error({ code: error.code }, "set_business_details failed");
    return {
      error: t(error.code === "TF004" ? "details.err.paused" : "details.err.generic"),
    };
  }
  revalidatePath(`/o/${orgId.data}`, "layout");
  return { message: t("details.saved") };
}
