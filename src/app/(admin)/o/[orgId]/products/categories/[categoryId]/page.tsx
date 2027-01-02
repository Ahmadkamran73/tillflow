import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FocusMessage } from "@/components/back-office/focus-message";
import { Button } from "@/components/ui/button";
import { categoryOverview } from "@/lib/categories";
import { removeCategoryAction } from "@/lib/category-actions";
import { t } from "@/lib/i18n";
import { loadProductFormContext } from "../../product-page";
import { CategoryForm } from "../category-form";

export const metadata: Metadata = { title: `${t("categories.edit")} · ${t("app.name")}` };

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string; categoryId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { orgId, categoryId } = await params;
  const { businessType, rates, timeZone } = await loadProductFormContext(orgId); // checks the role
  const category = (await categoryOverview(orgId))?.find((c) => c.id === categoryId);
  if (!category) notFound();
  const { error } = await searchParams;

  return (
    <section className="flex flex-col gap-4">
      <Link
        href={`/o/${orgId}/products/categories`}
        className="inline-flex min-h-12 items-center self-start text-sm underline underline-offset-4"
      >
        {t("categories.back")}
      </Link>
      <h1 className="text-title font-semibold tracking-tight">{category.name}</h1>
      {error ? (
        <FocusMessage
          message={t(
            error === "used"
              ? "categories.removeInUse"
              : error === "paused"
                ? "categories.err.paused"
                : "categories.err.generic",
          )}
          urgent
          className="border-destructive max-w-xl rounded-lg border p-3"
        />
      ) : null}
      <CategoryForm
        orgId={orgId}
        categoryId={category.id}
        businessType={businessType}
        rates={rates}
        timeZone={timeZone}
        initial={{
          name: category.name,
          colour: category.colour ?? "#6B6B6B",
          taxCategory: category.taxCategory ?? "",
          takeawayTaxCategory: category.takeawayTaxCategory ?? "",
        }}
        ownRate={category.ownRate}
        following={category.products - category.ownRate}
      />
      <details className="max-w-xl">
        <summary className="flex min-h-12 cursor-pointer items-center text-sm font-medium underline underline-offset-4">
          {t("categories.remove")}
        </summary>
        <form action={removeCategoryAction} className="mt-2 flex flex-col gap-3">
          <input type="hidden" name="orgId" value={orgId} />
          <input type="hidden" name="categoryId" value={category.id} />
          <p className="text-sm">
            {t(category.products > 0 ? "categories.removeInUse" : "categories.removeBody")}
          </p>
          {category.products > 0 ? null : (
            <Button type="submit" variant="destructive" className="h-12 self-start px-5">
              {t("categories.removeConfirm")}
            </Button>
          )}
        </form>
      </details>
    </section>
  );
}
