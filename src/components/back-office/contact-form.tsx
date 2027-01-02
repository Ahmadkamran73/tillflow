"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { FocusMessage } from "@/components/back-office/focus-message";
import { Button } from "@/components/ui/button";
import type { FormState } from "@/lib/auth/schemas";
import { t } from "@/lib/i18n";

const field =
  "border-input bg-background h-12 rounded-lg border px-3 text-base outline-none focus-visible:ring-3 md:text-sm";

type Values = {
  name: string;
  email: string;
  phone: string;
  vatNumber: string;
  address: string;
  notes: string;
};

const emptyContact: Values = {
  name: "",
  email: "",
  phone: "",
  vatNumber: "",
  address: "",
  notes: "",
};

type Key = "name" | "email" | "phone" | "vatNumber" | "address" | "notes";
const KEYS: Key[] = ["name", "email", "phone", "vatNumber", "address", "notes"];

/** Add or edit a customer or a supplier. `ids` travel as hidden fields (orgId, customerId, …). */
export function ContactForm({
  kind,
  action: save,
  ids,
  initial = emptyContact,
  saved = "",
}: {
  kind: "customer" | "supplier";
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  ids: Record<string, string>;
  initial?: Values;
  /** The result of the last save; goes away when the next one is refused. */
  saved?: string;
}) {
  const [state, action, pending] = useActionState(save, {});
  // Controlled, so a refused save keeps what was typed (React resets uncontrolled fields).
  const [values, setValues] = useState<Values>(initial);
  const refs = useRef<Record<Key, HTMLInputElement | HTMLTextAreaElement | null>>({
    name: null,
    email: null,
    phone: null,
    vatNumber: null,
    address: null,
    notes: null,
  });
  const errs: Partial<Record<string, string[]>> = state.fieldErrors ?? {};

  // Focus the first field with an error.
  useEffect(() => {
    const fe = state.fieldErrors ?? {};
    const first = KEYS.find((k) => fe[k]);
    if (first) refs.current[first]?.focus();
  }, [state]);

  const input = (
    k: Key,
    label: string,
    opts: { type?: string; hint?: string; max: number; required?: boolean },
  ) => {
    const err = errs[k]?.[0];
    const describedBy = [opts.hint ? `${k}-hint` : "", err ? `${k}-err` : ""]
      .filter(Boolean)
      .join(" ");
    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={k} className="text-sm font-medium">
          {label}
          {opts.required ? ` ${t("customers.required")}` : ""}
        </label>
        <input
          ref={(el) => {
            refs.current[k] = el;
          }}
          id={k}
          name={k}
          type={opts.type ?? "text"}
          value={values[k]}
          onChange={(e) => setValues({ ...values, [k]: e.target.value })}
          maxLength={opts.max}
          required={opts.required}
          autoComplete="off"
          aria-invalid={err ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={field}
        />
        {opts.hint ? (
          <p id={`${k}-hint`} className="text-muted-foreground text-sm">
            {opts.hint}
          </p>
        ) : null}
        {err ? (
          <p id={`${k}-err`} className="text-destructive text-sm">
            {err}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <form action={action} className="surface-panel flex max-w-xl flex-col gap-4 p-5">
      {saved && !state.error && !state.fieldErrors ? (
        <FocusMessage message={saved} urgent={false} className="rounded-lg border p-3" />
      ) : null}
      {Object.entries(ids).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {input("name", t("customers.field.name"), { max: 120, required: true })}
      {input("email", t("customers.field.email"), { type: "email", max: 254 })}
      {input("phone", t("customers.field.phone"), { type: "tel", max: 30 })}
      {input("vatNumber", t(kind === "customer" ? "customers.field.vat" : "suppliers.field.vat"), {
        max: 24,
        hint: kind === "customer" ? t("customers.field.vatHint") : undefined,
      })}
      {input("address", t("customers.field.address"), { max: 300 })}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="notes" className="text-sm font-medium">
          {t("customers.field.notes")}
        </label>
        <textarea
          ref={(el) => {
            refs.current.notes = el;
          }}
          aria-invalid={errs.notes ? true : undefined}
          aria-describedby={errs.notes ? "notes-err" : undefined}
          id="notes"
          name="notes"
          value={values.notes}
          onChange={(e) => setValues({ ...values, notes: e.target.value })}
          maxLength={500}
          rows={3}
          className="border-input bg-background rounded-lg border px-3 py-2 text-base outline-none focus-visible:ring-3 md:text-sm"
        />
        {errs.notes ? (
          <p id="notes-err" className="text-destructive text-sm">
            {errs.notes[0]}
          </p>
        ) : null}
      </div>
      {state.error && !pending ? (
        <p role="alert" className="text-destructive text-sm">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" className="h-12 self-start px-6" aria-disabled={pending || undefined}>
        {pending
          ? t("customers.saving")
          : t(kind === "customer" ? "customers.save" : "suppliers.save")}
      </Button>
    </form>
  );
}
