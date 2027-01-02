"use server";

import { redirect } from "next/navigation";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { createSupabaseServerClient, requireRole } from "@/lib/auth";
import type { FormState } from "@/lib/auth/schemas";
import { categoryOverview } from "@/lib/categories";
import { recommendedVat } from "@/lib/category-vat";
import { t } from "@/lib/i18n";
import { logger } from "@/lib/logger";
import { TAX_CATEGORIES } from "@/lib/money";
import { getOrganisation } from "@/lib/org";

const ids = z.object({ orgId: z.uuid(), categoryId: z.uuid() });
const vat = z.union([z.literal(""), z.enum(TAX_CATEGORIES)]).transform((v) => v || null);
const fields = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[^\p{Cc}]*$/u),
  colour: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
  taxCategory: vat,
  takeawayTaxCategory: vat,
  allProducts: z.boolean(),
});

/** Create (no categoryId) or edit a category, and take its products along (public.save_category). */
export async function saveCategoryAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const key = ids.partial({ categoryId: true }).safeParse({
    orgId: formData.get("orgId"),
    categoryId: formData.get("categoryId") || undefined,
  });
  if (!key.success) return { error: t("categories.err.generic") };
  const { orgId, categoryId } = key.data;
  await requireRole(["owner", "manager"], orgId);

  const parsed = fields.safeParse({
    name: formData.get("name"),
    colour: formData.get("colour"),
    taxCategory: formData.get("taxCategory"),
    takeawayTaxCategory: formData.get("takeawayTaxCategory") ?? "",
    allProducts: formData.get("allProducts") === "on",
  });
  if (!parsed.success) {
    const bad = new Set(parsed.error.issues.map((i) => i.path[0]));
    return {
      fieldErrors: {
        ...(bad.has("name") ? { name: [t("categories.err.name")] } : {}),
        ...(bad.has("colour") ? { colour: [t("categories.err.colour")] } : {}),
        ...(bad.has("taxCategory") ? { taxCategory: [t("catalog.err.tax")] } : {}),
        ...(bad.has("takeawayTaxCategory")
          ? { takeawayTaxCategory: [t("catalog.err.takeaway")] }
          : {}),
      },
    };
  }
  const d = parsed.data;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("save_category", {
    p_org: orgId,
    p_id: categoryId ?? uuidv7(),
    p: {
      name: d.name,
      colour: d.colour,
      tax_category: d.taxCategory,
      takeaway_tax_category: d.taxCategory ? d.takeawayTaxCategory : null,
    },
    p_all_products: d.allProducts,
  });
  if (error) {
    logger.error({ code: error.code }, "save_category failed");
    if (error.code === "23505") return { fieldErrors: { name: [t("categories.err.nameTaken")] } };
    return {
      error: t(error.code === "TF004" ? "categories.err.paused" : "categories.err.generic"),
    };
  }
  redirect(`/o/${orgId}/products/categories?saved=${z.int().catch(0).parse(data)}`);
}

/** Gives every category that has no rate the recommended one, where there is one. */
export async function applyRecommendedVatAction(formData: FormData): Promise<void> {
  const orgId = z.uuid().safeParse(formData.get("orgId"));
  if (!orgId.success) redirect("/o");
  await requireRole(["owner", "manager"], orgId.data);
  const [org, rows] = await Promise.all([
    getOrganisation(orgId.data),
    categoryOverview(orgId.data),
  ]);
  let failed = !org || !rows;
  const supabase = await createSupabaseServerClient();
  for (const c of org && rows ? rows : []) {
    const rec = c.taxCategory ? null : recommendedVat(org!.businessType, c.name).vat;
    if (!rec) continue;
    const { error } = await supabase.rpc("save_category", {
      p_org: orgId.data,
      p_id: c.id,
      p: {
        name: c.name,
        colour: c.colour,
        tax_category: rec.tax,
        takeaway_tax_category: rec.takeaway ?? null,
      },
      p_all_products: false,
    });
    if (error) {
      logger.error({ code: error.code }, "save_category failed");
      failed = true;
    }
  }
  redirect(`/o/${orgId.data}/products/categories?recommended=${failed ? "failed" : "1"}`);
}

export async function removeCategoryAction(formData: FormData): Promise<void> {
  const key = ids.safeParse({
    orgId: formData.get("orgId"),
    categoryId: formData.get("categoryId"),
  });
  if (!key.success) redirect("/o");
  const { orgId, categoryId } = key.data;
  await requireRole(["owner", "manager"], orgId);
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("remove_category", { p_org: orgId, p_id: categoryId });
  if (error) {
    logger.error({ code: error.code }, "remove_category failed");
    redirect(
      `/o/${orgId}/products/categories/${categoryId}?error=${error.code === "23503" ? "used" : error.code === "TF004" ? "paused" : "1"}`,
    );
  }
  redirect(`/o/${orgId}/products/categories?removed=1`);
}
