"use server";

import { redirect } from "next/navigation";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import { createSupabaseServerClient, requireRole } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { isLogoPng, LOGO_MAX_BYTES } from "@/lib/logo-image";
import { putLogo } from "@/lib/storage";

const input = z.object({
  orgId: z.uuid(),
  logo: z.instanceof(File).refine((f) => f.size > 0 && f.size <= LOGO_MAX_BYTES),
});

async function save(orgId: string, bytes: Buffer | null) {
  const { error } = await putLogo(await createSupabaseServerClient(), {
    orgId,
    auditId: uuidv7(),
    bytes,
  });
  if (error) logger.error({ code: error.code }, "set_organisation_logo failed");
  const result = !error
    ? bytes
      ? "saved"
      : "removed"
    : error.code === "TF004"
      ? "paused"
      : "error";
  redirect(`/o/${orgId}/settings/logo?result=${result}`);
}

/** Saves the logo sent by the form. The picture is judged by its bytes, never by its name or type. */
export async function saveLogoAction(formData: FormData): Promise<void> {
  const orgId = z.uuid().safeParse(formData.get("orgId"));
  if (!orgId.success) redirect("/o");
  await requireRole(["owner", "manager"], orgId.data);
  const parsed = input.safeParse({ orgId: orgId.data, logo: formData.get("logo") });
  const bytes = parsed.success ? Buffer.from(await parsed.data.logo.arrayBuffer()) : null;
  if (!bytes || !isLogoPng(bytes)) redirect(`/o/${orgId.data}/settings/logo?result=invalid`);
  await save(orgId.data, bytes);
}

export async function removeLogoAction(formData: FormData): Promise<void> {
  const orgId = z.uuid().safeParse(formData.get("orgId"));
  if (!orgId.success) redirect("/o");
  await requireRole(["owner", "manager"], orgId.data);
  await save(orgId.data, null);
}
