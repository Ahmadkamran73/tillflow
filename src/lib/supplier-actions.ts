"use server";

import { redirect } from "next/navigation";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { createSupabaseServerClient, requireRole } from "@/lib/auth";
import type { FormState } from "@/lib/auth/schemas";
import { readContactForm } from "@/lib/contact-form";
import { toDbCustomer } from "@/lib/customer-schema";
import { t } from "@/lib/i18n";
import { logger } from "@/lib/logger";

const ids = z.object({ orgId: z.uuid(), supplierId: z.uuid() });

/** Create (no supplierId) or edit a supplier through public.save_supplier. */
export async function saveSupplierAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const key = ids.partial({ supplierId: true }).safeParse({
    orgId: formData.get("orgId"),
    supplierId: formData.get("supplierId") || undefined,
  });
  if (!key.success) return { error: t("customers.err.generic") };
  const { orgId, supplierId } = key.data;
  await requireRole(["owner", "manager"], orgId);
  const parsed = readContactForm(formData);
  if (!parsed.ok) return { fieldErrors: parsed.fieldErrors };

  const id = supplierId ?? uuidv7();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_supplier", {
    p_org: orgId,
    p_id: id,
    p: toDbCustomer(parsed.data),
  });
  if (error) {
    logger.error({ code: error.code }, "save_supplier failed");
    return error.code === "23505"
      ? { fieldErrors: { name: [t("suppliers.err.nameTaken")] } }
      : {
          error: t(error.code === "TF004" ? "suppliers.err.paused" : "customers.err.generic"),
        };
  }
  redirect(`/o/${orgId}/suppliers/${id}?saved=1`);
}

/** Takes a supplier off the list and erases its details. */
export async function removeSupplierAction(formData: FormData): Promise<void> {
  const key = ids.safeParse({
    orgId: formData.get("orgId"),
    supplierId: formData.get("supplierId"),
  });
  if (!key.success) redirect("/o");
  const { orgId, supplierId } = key.data;
  await requireRole(["owner", "manager"], orgId);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("remove_supplier", { p_org: orgId, p_id: supplierId });
  if (error) {
    logger.error({ code: error.code }, "remove_supplier failed");
    redirect(`/o/${orgId}/suppliers/${supplierId}?error=1`);
  }
  redirect(`/o/${orgId}/suppliers?removed=1`);
}
