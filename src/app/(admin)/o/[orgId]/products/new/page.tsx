import type { Metadata } from "next";
import { v7 as uuidv7 } from "uuid";
import { emptyProduct } from "@/lib/catalog-schema";
import { t } from "@/lib/i18n";
import { ProductForm } from "../product-form";
import { loadProductFormContext } from "../product-page";

export const metadata: Metadata = { title: `${t("catalog.new")} · ${t("app.name")}` };

export default async function NewProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { orgId } = await params;
  const ctx = await loadProductFormContext(orgId);
  // Opened from Inventory: go back there, and track stock (off by default in cafes and restaurants).
  const fromInventory = (await searchParams).from === "inventory";
  const initial = emptyProduct(ctx.businessType, uuidv7(), uuidv7());
  if (fromInventory) initial.trackStock = true;
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-title font-semibold tracking-tight">{t("catalog.new")}</h1>
      <ProductForm
        orgId={orgId}
        isNew
        initial={initial}
        returnTo={fromInventory ? "inventory" : undefined}
        {...ctx}
      />
    </section>
  );
}
