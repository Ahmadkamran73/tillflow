"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { FocusMessage } from "@/components/back-office/focus-message";
import { Button } from "@/components/ui/button";
import { saveBusinessDetailsAction } from "@/lib/business-details-actions";
import { t } from "@/lib/i18n";

const box =
  "border-input bg-background rounded-lg border px-3 text-base outline-none focus-visible:ring-3 md:text-sm";

type Values = {
  name: string;
  legalName: string;
  vat: "yes" | "no";
  vatNumber: string;
  address: string;
  eircode: string;
  receiptFooter: string;
};
type TextKey = Exclude<keyof Values, "vat">;
const KEYS: TextKey[] = ["name", "legalName", "vatNumber", "address", "eircode", "receiptFooter"];

export function DetailsForm({ orgId, initial }: { orgId: string; initial: Values }) {
  // What was typed since the last answer: its messages are then out of date.
  const [edited, setEdited] = useState(false);
  const [state, action, pending] = useActionState(saveBusinessDetailsAction, {});
  // Controlled, so a refused save keeps what was typed (React resets uncontrolled fields).
  const [values, setValues] = useState<Values>(initial);
  const form = useRef<HTMLFormElement>(null);
  const errors: Record<string, string[] | undefined> = state.fieldErrors ?? {};

  const change = (part: Partial<Values>) => {
    setValues((v) => ({ ...v, ...part }));
    setEdited(true);
  };

  // Not `<form action>`: React resets such a form after each save, and the radios would fall back to
  // their first value while the state still holds the choice.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending) return;
    const data = new FormData(e.currentTarget);
    setEdited(false);
    startTransition(() => action(data));
  };

  // Focus the first field with an error.
  useEffect(() => {
    const first = KEYS.find((k) => (state.fieldErrors as Record<string, unknown>)?.[k]);
    if (first) form.current?.querySelector<HTMLElement>(`#${first}`)?.focus();
  }, [state]);

  const text = (
    k: TextKey,
    label: string,
    opts: { max: number; hint?: string; rows?: number; required?: boolean; fill?: string },
  ) => {
    const err = errors[k]?.[0];
    const props = {
      id: k,
      name: k,
      value: values[k],
      onChange: (e: { target: { value: string } }) => change({ [k]: e.target.value }),
      maxLength: opts.max,
      required: opts.required,
      autoComplete: opts.fill ?? "off",
      "aria-invalid": err ? true : undefined,
      "aria-describedby":
        [opts.hint && `${k}-hint`, err && `${k}-err`].filter(Boolean).join(" ") || undefined,
    };
    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor={k} className="text-sm font-medium">
          {label}
        </label>
        {opts.rows ? (
          <textarea {...props} rows={opts.rows} className={`${box} py-2`} />
        ) : (
          <input {...props} type="text" className={`${box} h-12`} />
        )}
        {opts.hint && (
          <p id={`${k}-hint`} className="text-muted-foreground text-sm">
            {opts.hint}
          </p>
        )}
        {err && (
          <p id={`${k}-err`} className="text-destructive text-sm">
            {err}
          </p>
        )}
      </div>
    );
  };

  const choice = (value: Values["vat"], label: string, hint: string) => (
    <label className="flex min-h-12 items-start gap-3 rounded-lg border p-3">
      <input
        type="radio"
        name="vat"
        value={value}
        checked={values.vat === value}
        onChange={() => change({ vat: value })}
        aria-label={label}
        aria-describedby={`vat-${value}-hint`}
        className="mt-0.5 size-5"
      />
      <span className="flex flex-col">
        <span className="text-sm font-medium">{label}</span>
        <span id={`vat-${value}-hint`} className="text-muted-foreground text-sm">
          {hint}
        </span>
      </span>
    </label>
  );

  return (
    <form ref={form} onSubmit={submit} className="surface-panel flex max-w-xl flex-col gap-4 p-5">
      <input type="hidden" name="orgId" value={orgId} />
      {text("name", t("details.name"), { max: 120, required: true, fill: "organization" })}
      {text("legalName", t("details.legalName"), {
        max: 120,
        hint: t("details.legalNameHint"),
        fill: "organization",
      })}
      <fieldset aria-describedby="vat-note" className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">{t("details.vat")}</legend>
        {choice("yes", t("details.vatYes"), t("details.vatYesHint"))}
        {choice("no", t("details.vatNo"), t("details.vatNoHint"))}
        <p id="vat-note" className="text-muted-foreground text-sm">
          {t("details.vatNote")}
        </p>
      </fieldset>
      {values.vat === "yes" &&
        text("vatNumber", t("details.vatNumber"), { max: 30, hint: t("details.vatNumberHint") })}
      {text("address", t("details.address"), { max: 300, rows: 3, fill: "street-address" })}
      {text("eircode", t("details.eircode"), {
        max: 8,
        hint: t("details.eircodeHint"),
        fill: "postal-code",
      })}
      {text("receiptFooter", t("details.footer"), {
        max: 300,
        rows: 3,
        hint: t("details.footerHint"),
      })}
      {!edited && !pending && (state.error || state.message) && (
        <FocusMessage
          message={state.error ?? state.message!}
          urgent={!!state.error}
          className={state.error ? "text-sm" : "rounded-lg border p-3"}
        />
      )}
      <p role="status" className="sr-only">
        {pending ? t("details.saving") : ""}
      </p>
      <Button type="submit" className="h-12 self-start px-6" aria-disabled={pending || undefined}>
        {pending ? t("details.saving") : t("details.save")}
      </Button>
    </form>
  );
}
