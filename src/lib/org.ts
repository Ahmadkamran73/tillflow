import "server-only";
import { cache } from "react";
import { z } from "zod";
import { businessTypes } from "@/config/business-type-presets";
import { createSupabaseServerClient } from "@/lib/auth";

const orgRow = z.object({
  name: z.string(),
  legal_name: z.string().nullable(),
  vat_number: z.string().nullable(),
  business_type: z.enum(businessTypes),
  onboarded_at: z.string().nullable(),
  vat_rates_confirmed_at: z.string().nullable(),
  discount_override_bp: z.number().int(),
  refund_override_cents: z.number().int(),
  service_charge_bp: z.number().int(),
});

/** An organisation the caller belongs to. RLS returns nothing for any other org. Read once per request. */
export const getOrganisation = cache(async (orgId: string) => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("organisations")
    .select(
      "name, legal_name, vat_number, business_type, onboarded_at, vat_rates_confirmed_at, discount_override_bp, refund_override_cents, service_charge_bp",
    )
    .eq("id", orgId)
    .maybeSingle();
  if (!data) return null;
  const row = orgRow.parse(data);
  return {
    name: row.name,
    legalName: row.legal_name,
    vatNumber: row.vat_number,
    businessType: row.business_type,
    onboardedAt: row.onboarded_at,
    vatRatesConfirmedAt: row.vat_rates_confirmed_at,
    discountOverrideBp: row.discount_override_bp,
    refundOverrideCents: row.refund_override_cents,
    serviceChargeBp: row.service_charge_bp,
  };
});

/** Why the business type can no longer be changed, or null while it still can. */
export async function businessTypeLock(orgId: string): Promise<"sales" | "changed" | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("business_type_lock", { p_org_id: orgId });
  // The app can go live minutes before migration 0073 does; the save checks again in any case.
  if (error?.code === "PGRST202") return null;
  if (error) throw new Error("Could not check the business type");
  return z.enum(["sales", "changed"]).nullable().parse(data);
}

/** The org's categories in register order, read through RLS. */
export async function listCategories(orgId: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("categories")
    .select("*") // the VAT columns are missing until migration 0077 has been applied
    .eq("org_id", orgId)
    .order("sort");
  if (error) throw new Error("Could not load categories");
  return z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        colour: z.string().nullable(),
        tax_category: z.string().nullable().default(null),
        takeaway_tax_category: z.string().nullable().default(null),
      }),
    )
    .parse(data)
    .map((c) => ({
      id: c.id,
      name: c.name,
      colour: c.colour,
      taxCategory: c.tax_category,
      takeawayTaxCategory: c.takeaway_tax_category,
    }));
}
