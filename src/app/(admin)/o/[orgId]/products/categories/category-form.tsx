"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { CheckField, SelectField, TextField } from "@/components/back-office/form-bits";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import type { BusinessType } from "@/config/business-type-presets";
import type { FormState } from "@/lib/auth/schemas";
import { showsTakeaway } from "@/lib/catalog-schema";
import { saveCategoryAction } from "@/lib/category-actions";
import { recommendedVat } from "@/lib/category-vat";
import { t } from "@/lib/i18n";
import { TAX_CATEGORIES, type RateRow } from "@/lib/money";
import { chargesVat, rateToday, taxLabel, vatText } from "@/lib/rate-text";

/** Add or edit one category: name, colour, and the VAT its products follow. */
export function CategoryForm({
  orgId,
  categoryId,
  businessType,
  rates,
  timeZone,
  initial,
  ownRate = 0,
  following = 0,
}: {
  orgId: string;
  categoryId?: string;
  businessType: BusinessType;
  rates: RateRow[];
  timeZone: string;
  initial: { name: string; colour: string; taxCategory: string; takeawayTaxCategory: string };
  ownRate?: number;
  following?: number;
}) {
  const [state, action, pending] = useActionState(saveCategoryAction, {} as FormState);
  // Controlled, so a refused save keeps what was typed (React resets uncontrolled fields).
  const [v, setV] = useState({ ...initial, allProducts: false });
  const errorRef = useRef<HTMLParagraphElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errors = state.fieldErrors ?? {};

  useEffect(() => {
    if (state.error) errorRef.current?.focus();
    else if (state.fieldErrors)
      formRef.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [state]);

  const registered = chargesVat(rates, timeZone);
  const label = (code: string) =>
    taxLabel(code, registered ? rateToday(rates, code, timeZone) : null);
  const takeawayShown = v.taxCategory !== "" && showsTakeaway(businessType, v.taxCategory);
  const { vat, hint } = recommendedVat(businessType, v.name);
  const recommended = vat ? vatText(rates, vat.tax, vat.takeaway, timeZone) : "";
  const differs =
    vat !== null &&
    (v.taxCategory !== vat.tax ||
      (takeawayShown && v.takeawayTaxCategory !== (vat.takeaway ?? "")));
  const applyShown = ownRate > 0 && v.taxCategory !== "";

  return (
    <form
      ref={formRef}
      // Not `<form action>`: React resets such a form after a refused save, and the lists would go
      // back to their first choice while the state still holds the one made.
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      noValidate
      className="surface-panel flex max-w-xl flex-col gap-4 p-5"
    >
      <input type="hidden" name="orgId" value={orgId} />
      {categoryId ? <input type="hidden" name="categoryId" value={categoryId} /> : null}
      {state.error ? (
        <p ref={errorRef} tabIndex={-1} role="alert" className="text-destructive text-sm">
          {state.error}
        </p>
      ) : null}

      <TextField
        id="name"
        name="name"
        label={t("categories.field.name")}
        value={v.name}
        onChange={(name) => setV((x) => ({ ...x, name }))}
        errors={errors.name}
        maxLength={60}
        required
        autoComplete="off"
      />

      <Field>
        <FieldLabel htmlFor="colour">{t("categories.field.colour")}</FieldLabel>
        <input
          id="colour"
          name="colour"
          type="color"
          value={v.colour}
          onChange={(e) => setV((x) => ({ ...x, colour: e.target.value }))}
          aria-invalid={errors.colour ? true : undefined}
          aria-describedby={errors.colour ? "colour-error" : undefined}
          className="border-input bg-background focus-visible:ring-ring/50 h-12 w-24 cursor-pointer rounded-lg border p-1 outline-none focus-visible:ring-3"
        />
        {errors.colour ? (
          <FieldError id="colour-error" errors={errors.colour.map((message) => ({ message }))} />
        ) : null}
      </Field>

      <SelectField
        id="taxCategory"
        name="taxCategory"
        label={t("categories.field.vat")}
        value={v.taxCategory}
        onChange={(taxCategory) => setV((x) => ({ ...x, taxCategory }))}
        errors={errors.taxCategory}
        noteId="vat-advice"
      >
        <option value="">{t("categories.notSet")}</option>
        {TAX_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {label(c)}
          </option>
        ))}
      </SelectField>

      {takeawayShown ? (
        <SelectField
          id="takeawayTaxCategory"
          name="takeawayTaxCategory"
          label={t("categories.field.takeaway")}
          value={v.takeawayTaxCategory}
          onChange={(takeawayTaxCategory) => setV((x) => ({ ...x, takeawayTaxCategory }))}
          errors={errors.takeawayTaxCategory}
        >
          <option value="">{t("catalog.field.sameAsEatIn")}</option>
          {TAX_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {label(c)}
            </option>
          ))}
        </SelectField>
      ) : null}

      <div id="vat-advice" aria-live="polite" className="flex flex-col gap-2 text-sm empty:sr-only">
        {vat ? <p>{t("categories.recommend", { rate: recommended })}</p> : null}
        {hint ? <p className="text-muted-foreground">{t(`categories.hint.${hint}`)}</p> : null}
      </div>
      {vat && differs ? (
        <Button
          type="button"
          variant="outline"
          className="h-12 self-start px-5"
          onClick={() => {
            setV((x) => ({
              ...x,
              taxCategory: vat.tax,
              takeawayTaxCategory: vat.takeaway ?? "",
            }));
            document.getElementById("taxCategory")?.focus(); // the button goes away
          }}
        >
          {t("categories.recommendUse", { rate: recommended })}
        </Button>
      ) : null}

      {following > 0 ? (
        <p className="text-muted-foreground text-sm">
          {t("categories.followNote", { n: following })}
        </p>
      ) : null}
      {applyShown ? (
        <>
          <CheckField
            id="allProducts"
            label={t("categories.applyAll", { n: ownRate })}
            checked={v.allProducts}
            onChange={(allProducts) => setV((x) => ({ ...x, allProducts }))}
          />
          {v.allProducts ? <input type="hidden" name="allProducts" value="on" /> : null}
        </>
      ) : null}

      {registered ? null : <p className="text-sm">{t("categories.vatOff")}</p>}
      <p className="text-muted-foreground text-sm">{t("categories.advice")}</p>
      <Button type="submit" className="h-12 self-start px-6" aria-disabled={pending || undefined}>
        {pending ? t("categories.saving") : t("categories.save")}
      </Button>
    </form>
  );
}
