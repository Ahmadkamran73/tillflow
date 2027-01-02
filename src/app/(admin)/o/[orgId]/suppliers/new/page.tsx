import type { Metadata } from "next";
import { ContactForm } from "@/components/back-office/contact-form";
import { requireRole } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { saveSupplierAction } from "@/lib/supplier-actions";

export const metadata: Metadata = { title: `${t("suppliers.add")} · ${t("app.name")}` };

export default async function NewSupplierPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  await requireRole(["owner", "manager"], orgId);
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-title font-semibold tracking-tight">{t("suppliers.add")}</h1>
      <ContactForm kind="supplier" action={saveSupplierAction} ids={{ orgId }} />
    </section>
  );
}
