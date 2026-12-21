"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { createSupabaseServerClient, requireRole } from "@/lib/auth";
import { reportError } from "@/lib/errors";
import { enqueue } from "@/lib/jobs";
import { getOrganisation } from "@/lib/org";

const idOf = (v: FormDataEntryValue | null) => z.uuid().safeParse(typeof v === "string" ? v : "");

/**
 * An owner closes the business. They must type its name and have signed in again in the last 10
 * minutes (the database checks that and who the caller is). The business is read-only for 30
 * days; a job then erases the personal data. Owners are emailed.
 */
export async function requestAccountClosureAction(formData: FormData): Promise<void> {
  const orgId = idOf(formData.get("orgId"));
  if (!orgId.success) redirect("/o");
  await requireRole("owner", orgId.data);
  const page = `/o/${orgId.data}/settings/privacy`;

  const org = await getOrganisation(orgId.data);
  const typed = String(formData.get("confirmName") ?? "")
    .trim()
    .toLowerCase();
  if (!org || typed !== org.name.trim().toLowerCase()) redirect(`${page}?result=nameMismatch`);

  const id = uuidv7();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("request_account_closure", { p_org: orgId.data, p_id: id });
  if (error) {
    if (error.code === "TF003") {
      redirect(`/o/${orgId.data}/settings/export/confirm?next=${encodeURIComponent(page)}`);
    }
    if (error.code === "22023") redirect(`${page}?result=pending`);
    await reportError(error, { source: "server", route: "account-closure" });
    redirect(`${page}?result=error`);
  }
  try {
    await enqueue("email-closure-requested", { closure_id: id });
  } catch (e) {
    // The closure stands; only the email failed. The 7-day reminder still goes out.
    await reportError(e, { source: "server", route: "account-closure" });
  }
  revalidatePath(`/o/${orgId.data}`, "layout"); // the banner lives in the layout
  redirect(`${page}?result=requested`);
}

/** An owner changes their mind, any time before the erase. */
export async function cancelAccountClosureAction(formData: FormData): Promise<void> {
  const orgId = idOf(formData.get("orgId"));
  if (!orgId.success) redirect("/o");
  await requireRole("owner", orgId.data);
  const page = `/o/${orgId.data}/settings/privacy`;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("cancel_account_closure", { p_org: orgId.data });
  if (error) {
    if (error.code === "22023") redirect(`${page}?result=nothingPending`);
    await reportError(error, { source: "server", route: "account-closure-cancel" });
    redirect(`${page}?result=error`);
  }
  revalidatePath(`/o/${orgId.data}`, "layout");
  redirect(`${page}?result=cancelled`);
}
