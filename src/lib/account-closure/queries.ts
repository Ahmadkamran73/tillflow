import "server-only";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/auth";

const row = z.object({ id: z.uuid(), effective_at: z.string() });

/**
 * The closure waiting for its day, if there is one. Only owners can read the table (RLS), so a
 * manager always gets null; they see the generic read-only notice instead.
 */
export async function getPendingClosure(orgId: string) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("account_closures")
    .select("id, effective_at")
    .eq("org_id", orgId)
    .is("cancelled_at", null)
    .is("erased_at", null)
    .maybeSingle();
  if (!data) return null;
  const r = row.parse(data);
  return { id: r.id, effectiveAt: new Date(r.effective_at) };
}
