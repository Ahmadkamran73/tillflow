import "server-only";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/auth";

const row = z.object({
  id: z.string(),
  name: z.string(),
  colour: z.string().nullable(),
  tax_category: z.string().nullable(),
  takeaway_tax_category: z.string().nullable(),
  products: z.coerce.number().int(),
  own_rate: z.coerce.number().int(),
});

export type CategoryOverview = {
  id: string;
  name: string;
  colour: string | null;
  taxCategory: string | null;
  takeawayTaxCategory: string | null;
  /** Products on sale in it, and how many of those have their own VAT rate. */
  products: number;
  ownRate: number;
};

/** The shop's categories for managers. Null while migration 0078 has not been applied yet. */
export async function categoryOverview(orgId: string): Promise<CategoryOverview[] | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("category_overview", { p_org: orgId });
  if (error?.code === "PGRST202") return null;
  if (error) throw new Error("Could not load categories");
  return z
    .array(row)
    .parse(data)
    .map((c) => ({
      id: c.id,
      name: c.name,
      colour: c.colour,
      taxCategory: c.tax_category,
      takeawayTaxCategory: c.takeaway_tax_category,
      products: c.products,
      ownRate: c.own_rate,
    }));
}
