import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ContactForm } from "@/components/back-office/contact-form";
import { FocusMessage } from "@/components/back-office/focus-message";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { removeSupplierAction, saveSupplierAction } from "@/lib/supplier-actions";
import { getSupplier } from "@/lib/suppliers";

export const metadata: Metadata = { title: `${t("suppliers.edit")} · ${t("app.name")}` };

export default async function SupplierPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string; supplierId: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  const { orgId, supplierId } = await params;
  await requireRole(["owner", "manager"], orgId);
  const supplier = await getSupplier(orgId, supplierId);
  if (!supplier) notFound();
  const sp = await searchParams;

  return (
    <section className="flex flex-col gap-4">
      <Link
        href={`/o/${orgId}/suppliers`}
        className="inline-flex min-h-12 items-center self-start text-sm underline-offset-4 hover:underline"
      >
        {t("suppliers.back")}
      </Link>
      <h1 className="text-title font-semibold tracking-tight">{supplier.name}</h1>
      {sp.error ? (
        <FocusMessage
          message={t("suppliers.err.remove")}
          urgent
          className="border-destructive rounded-lg border p-3"
        />
      ) : null}

      <ContactForm
        kind="supplier"
        action={saveSupplierAction}
        ids={{ orgId, supplierId }}
        saved={sp.saved ? t("suppliers.saved") : ""}
        initial={{
          name: supplier.name,
          email: supplier.email ?? "",
          phone: supplier.phone ?? "",
          vatNumber: supplier.vat_number ?? "",
          address: supplier.address ?? "",
          notes: supplier.notes ?? "",
        }}
      />

      <details className="max-w-xl">
        <summary className="flex min-h-12 cursor-pointer items-center text-sm font-medium underline-offset-4 hover:underline">
          {t("suppliers.remove")}
        </summary>
        <form action={removeSupplierAction} className="mt-2 flex flex-col gap-3">
          <input type="hidden" name="orgId" value={orgId} />
          <input type="hidden" name="supplierId" value={supplierId} />
          <p className="text-sm">{t("suppliers.removeBody")}</p>
          <Button type="submit" variant="destructive" className="h-12 self-start px-5">
            {t("suppliers.removeConfirm")}
          </Button>
        </form>
      </details>
    </section>
  );
}
