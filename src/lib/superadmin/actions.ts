"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient, requireSuperadmin } from "@/lib/auth";
import { loadBillingConfig, resolveBillingSettings } from "@/lib/billing/config";
import { reportError } from "@/lib/errors";
import { enqueue } from "@/lib/jobs";
import { parseCents } from "@/lib/money";
import { businessTypeInput } from "@/lib/onboarding";
import { rateLimit } from "@/lib/rate-limit";
import { starterCategories } from "@/lib/starter-categories";

/**
 * Superadmin actions on one business. Each one proves the caller is the superadmin (email allowlist,
 * platform_admins row, two-step session), is rate limited, validates with Zod, then calls a database
 * function that checks the same things again and writes the audit row. The reason note is required.
 */
const orgId = z.uuid();
const note = z.string().trim().min(5).max(300);

const page = (id: string) => `/superadmin/orgs/${id}`;
const back = (id: string, result: string): never => redirect(`${page(id)}?result=${result}`);

async function guard(id: unknown): Promise<string> {
  const parsed = orgId.safeParse(id);
  // A malformed id is a 404-style dead end, not an error page that confirms anything.
  if (!parsed.success) redirect("/superadmin/orgs");
  const { user } = await requireSuperadmin(page(parsed.data));
  const limit = await rateLimit("superadmin", user.id);
  if (!limit.allowed) return back(parsed.data, "error");
  return parsed.data;
}

/** Only the SQLSTATE is reported: a database message can echo the note. */
async function fail(
  id: string,
  fn: string,
  code: string | undefined,
  result = "error",
): Promise<never> {
  if (code !== "22023" && code !== "42501") {
    await reportError(new Error(`${fn} failed: ${code}`), {
      source: "server",
      route: "superadmin",
    });
  }
  return back(id, result);
}

export async function extendTrialAction(formData: FormData): Promise<void> {
  const id = await guard(formData.get("orgId"));
  const parsed = z
    .object({ days: z.coerce.number().int().min(1).max(90), note })
    .safeParse({ days: formData.get("days"), note: formData.get("note") });
  if (!parsed.success) return back(id, "error");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_extend_trial", {
    p_org: id,
    p_days: parsed.data.days,
    p_note: parsed.data.note,
  });
  if (error) return fail(id, "admin_extend_trial", error.code);
  return back(id, "extended");
}

/**
 * Ends a trial now so the first invoice is issued today (migration 0065). Refused up front when
 * billing cannot invoice yet (no price saved, or the BILLING_* settings are incomplete): ending the
 * trial would then do nothing visible. The invoice run is queued straight away; if queueing fails
 * the hourly run issues it instead, so that is reported but not shown as a failure.
 */
export async function endTrialAction(formData: FormData): Promise<void> {
  const id = await guard(formData.get("orgId"));
  const parsed = z.object({ note }).safeParse({ note: formData.get("note") });
  if (!parsed.success || formData.get("confirm") !== "on") return back(id, "error");
  const supabase = await createSupabaseServerClient();
  const config = loadBillingConfig();
  if (!config.ok) return back(id, "notReady");
  const saved = await supabase.rpc("admin_billing_settings");
  if (saved.error) return fail(id, "admin_billing_settings", saved.error.code);
  const row = z
    .object({ price_cents: z.number().int().nullable(), trial_days: z.number().int() })
    .safeParse(saved.data);
  if (!row.success) return back(id, "error");
  if (!resolveBillingSettings(config.config, row.data).ok) return back(id, "notReady");
  const { error } = await supabase.rpc("admin_end_trial", { p_org: id, p_note: parsed.data.note });
  if (error) return fail(id, "admin_end_trial", error.code);
  await enqueue("billing-invoices", {}).catch(() =>
    reportError(new Error("invoice run not queued after ending a trial"), {
      source: "server",
      route: "superadmin",
    }),
  );
  return back(id, "trialEnded");
}

/** Corrects a type the owner can no longer change (migration 0074; the owner's rule is 0073). */
export async function changeBusinessTypeAction(formData: FormData): Promise<void> {
  const id = await guard(formData.get("orgId"));
  const parsed = businessTypeInput
    .extend({ note })
    .safeParse({ businessType: formData.get("businessType"), note: formData.get("note") });
  if (!parsed.success || formData.get("confirm") !== "on") return back(id, "typeError");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_business_type", {
    p_org: id,
    p_business_type: parsed.data.businessType,
    p_categories: starterCategories(parsed.data.businessType),
    p_note: parsed.data.note,
  });
  if (error) return fail(id, "admin_set_business_type", error.code, "typeError");
  return back(id, "typeChanged");
}

export async function pauseOrganisationAction(formData: FormData): Promise<void> {
  const id = await guard(formData.get("orgId"));
  const parsed = z.object({ note }).safeParse({ note: formData.get("note") });
  if (!parsed.success) return back(id, "error");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_pause", { p_org: id, p_note: parsed.data.note });
  if (error) return fail(id, "admin_pause", error.code);
  return back(id, "paused");
}

export async function unpauseFromOrgAction(formData: FormData): Promise<void> {
  const id = await guard(formData.get("orgId"));
  const parsed = z
    .object({ note, holdDays: z.coerce.number().int().min(0).max(365) })
    .safeParse({ note: formData.get("note"), holdDays: formData.get("holdDays") });
  if (!parsed.success) return back(id, "error");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_unpause", {
    p_org: id,
    p_note: parsed.data.note,
    p_hold_days: parsed.data.holdDays,
  });
  if (error) return fail(id, "admin_unpause", error.code);
  return back(id, "unpaused");
}

export type SettingsField = "price" | "trialDays" | "note" | "confirm" | "nochange" | "other";
export type SettingsState = {
  /** Counts submissions, so a repeated result is announced again. */
  n: number;
  status: "idle" | "saved" | "error";
  field?: SettingsField;
  values: { price: string; trialDays: string; note: string };
};

/**
 * The monthly price and trial length (migration 0064). Same checks as the actions above; the
 * price is typed in euro, parsed to integer cents by the money library, never by float maths.
 * Returns a state (not a redirect) so the form keeps what was typed and names the field at fault.
 */
export async function saveBillingSettingsAction(
  prev: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const { user } = await requireSuperadmin("/superadmin/settings");
  const text = (k: string) => (typeof formData.get(k) === "string" ? String(formData.get(k)) : "");
  const values = { price: text("price"), trialDays: text("trialDays"), note: text("note") };
  const fail = (field: SettingsField): SettingsState => ({
    n: prev.n + 1,
    status: "error",
    field,
    values,
  });
  if (!(await rateLimit("superadmin", user.id)).allowed) return fail("other");

  const priceCents = parseCents(values.price);
  if (priceCents === null || priceCents < 100 || priceCents > 100_000) return fail("price");
  // Whole days only; an empty or missing field is an error, never 0.
  if (!/^\d{1,3}$/.test(values.trialDays.trim()) || Number(values.trialDays) > 365) {
    return fail("trialDays");
  }
  const noteOk = note.safeParse(values.note);
  if (!noteOk.success) return fail("note");
  if (formData.get("confirm") !== "on") return fail("confirm");

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_billing_settings", {
    p_price_cents: priceCents,
    p_trial_days: Number(values.trialDays),
    p_note: noteOk.data,
  });
  if (error) {
    // The function's messages are fixed text (they never echo the note).
    if (error.code === "22023" && error.message === "nothing changed") return fail("nochange");
    if (error.code !== "22023" && error.code !== "42501") {
      await reportError(new Error(`admin_set_billing_settings failed: ${error.code}`), {
        source: "server",
        route: "superadmin",
      });
    }
    return fail("other");
  }
  revalidatePath("/superadmin/settings");
  return {
    n: prev.n + 1,
    status: "saved",
    values: { price: values.price, trialDays: values.trialDays, note: "" },
  };
}
