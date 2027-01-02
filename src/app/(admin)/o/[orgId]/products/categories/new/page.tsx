import type { Metadata } from "next";
import Link from "next/link";
import { t } from "@/lib/i18n";
import { loadProductFormContext } from "../../product-page";
import { CategoryForm } from "../category-form";

export const metadata: Metadata = { title: `${t("categories.add")} · ${t("app.name")}` };

export default async function NewCategoryPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const { businessType, rates, timeZone } = await loadProductFormContext(orgId); // checks the role
  return (
    <section className="flex flex-col gap-4">
      <Link
        href={`/o/${orgId}/products/categories`}
        className="inline-flex min-h-12 items-center self-start text-sm underline underline-offset-4"
      >
        {t("categories.back")}
      </Link>
      <h1 className="text-title font-semibold tracking-tight">{t("categories.add")}</h1>
      <CategoryForm
        orgId={orgId}
        businessType={businessType}
        rates={rates}
        timeZone={timeZone}
        initial={{ name: "", colour: "#2F6690", taxCategory: "", takeawayTaxCategory: "" }}
      />
    </section>
  );
}
