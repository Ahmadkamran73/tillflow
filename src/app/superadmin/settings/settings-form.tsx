"use client";

import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t, type MessageKey } from "@/lib/i18n";
import {
  saveBillingSettingsAction,
  type SettingsField,
  type SettingsState,
} from "@/lib/superadmin/actions";

const FIELD_ID: Partial<Record<SettingsField, string>> = {
  price: "price",
  trialDays: "trialDays",
  note: "note",
  confirm: "confirm",
};

/**
 * The billing settings form. The result comes back as state (not a redirect), so typed values stay,
 * the field at fault is marked and focused, and a repeated result is announced again (the counter
 * `n` changes on every submit).
 */
export function SettingsForm({ price, trialDays }: { price: string; trialDays: string }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(
    saveBillingSettingsAction,
    { n: 0, status: "idle", values: { price, trialDays, note: "" } },
  );
  const status = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (state.n === 0) return;
    const id = state.status === "error" && state.field ? FIELD_ID[state.field] : undefined;
    (id ? document.getElementById(id) : status.current)?.focus();
  }, [state.n, state.status, state.field]);

  const err = (f: SettingsField) => state.status === "error" && state.field === f;
  const msg = (f: SettingsField) => t(`superadmin.settings.error.${f}` as MessageKey);
  const described = (f: SettingsField, hint: string) => (err(f) ? `${hint} ${f}-error` : hint);

  return (
    <form action={action} className="flex max-w-sm flex-col gap-5" noValidate>
      <p
        ref={status}
        tabIndex={-1}
        role={state.status === "error" ? "alert" : "status"}
        className="text-sm font-medium outline-none empty:hidden"
      >
        {state.status === "saved"
          ? t("superadmin.settings.saved")
          : state.status === "error"
            ? t("superadmin.settings.error.summary")
            : ""}
      </p>

      <div className="flex flex-col gap-2">
        <Label htmlFor="price">{t("superadmin.settings.price")}</Label>
        <Input
          id="price"
          name="price"
          inputMode="decimal"
          required
          defaultValue={state.values.price}
          key={`p${state.n}`}
          aria-invalid={err("price") || undefined}
          aria-describedby={described("price", "price-hint")}
          className="h-12"
        />
        <p id="price-hint" className="text-muted-foreground text-sm">
          {t("superadmin.settings.priceHint")}
        </p>
        {err("price") ? (
          <p id="price-error" className="text-destructive text-sm">
            {msg("price")}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="trialDays">{t("superadmin.settings.trial")}</Label>
        <Input
          id="trialDays"
          name="trialDays"
          inputMode="numeric"
          required
          defaultValue={state.values.trialDays}
          key={`t${state.n}`}
          aria-invalid={err("trialDays") || undefined}
          aria-describedby={described("trialDays", "trial-hint")}
          className="h-12"
        />
        <p id="trial-hint" className="text-muted-foreground text-sm">
          {t("superadmin.settings.trialHint")}
        </p>
        {err("trialDays") ? (
          <p id="trialDays-error" className="text-destructive text-sm">
            {msg("trialDays")}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="note">{t("superadmin.settings.note")}</Label>
        <Input
          id="note"
          name="note"
          required
          maxLength={300}
          defaultValue={state.values.note}
          key={`n${state.n}`}
          aria-invalid={err("note") || undefined}
          aria-describedby={described("note", "note-hint")}
          className="h-12"
        />
        <p id="note-hint" className="text-muted-foreground text-sm">
          {t("superadmin.settings.noteHint")}
        </p>
        {err("note") ? (
          <p id="note-error" className="text-destructive text-sm">
            {msg("note")}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-3">
          <input
            id="confirm"
            name="confirm"
            type="checkbox"
            key={`c${state.n}`}
            defaultChecked={state.status === "error" && state.field !== "confirm"}
            aria-invalid={err("confirm") || undefined}
            aria-describedby={err("confirm") ? "confirm-error" : undefined}
            className="mt-1 size-6"
          />
          <Label htmlFor="confirm" className="font-normal">
            {t("superadmin.settings.confirm")}
          </Label>
        </div>
        {err("confirm") ? (
          <p id="confirm-error" className="text-destructive text-sm">
            {msg("confirm")}
          </p>
        ) : null}
        {err("nochange") ? <p className="text-destructive text-sm">{msg("nochange")}</p> : null}
      </div>

      <Button
        type="submit"
        className="h-12 px-5"
        aria-disabled={pending || undefined}
        onClick={(e) => {
          if (pending) e.preventDefault();
        }}
      >
        {pending ? t("superadmin.settings.saving") : t("superadmin.settings.save")}
      </Button>
    </form>
  );
}
