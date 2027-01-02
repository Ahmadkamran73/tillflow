import "server-only";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/auth";
import { PAGE_SIZE } from "@/lib/catalog";
import { cleanCustomerSearch } from "@/lib/customers";

/** Same character filter as the customer search. */
export const cleanSupplierSearch = cleanCustomerSearch;

const row = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  vat_number: z.string().nullable(),
  created_at: z.string(),
});

const full = row.extend({ address: z.string().nullable(), notes: z.string().nullable() });

/** One supplier, or null when it is unknown, removed or not this shop's. */
export async function getSupplier(orgId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("suppliers")
    .select("id, name, email, phone, vat_number, created_at, address, notes")
    .eq("org_id", orgId)
    .eq("id", id)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new Error("Could not load the supplier");
  return data ? full.parse(data) : null;
}

/** One page of suppliers A-Z (archived ones are left out). Managers and owners only (RLS). */
export async function listSuppliers(orgId: string, q: string, page: number) {
  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("suppliers")
    .select("id, name, email, phone, vat_number, created_at", { count: "exact" })
    .eq("org_id", orgId)
    .is("archived_at", null)
    .order("name")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.or(`name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`);
  const { data, error, count } = await query;
  if (error) throw new Error("Could not load suppliers");
  return { rows: z.array(row).parse(data ?? []), total: count ?? 0 };
}
