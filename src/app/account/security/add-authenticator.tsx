"use client";

import { TOTP_INPUT_LENGTH } from "@/lib/auth/schemas";
import { useEffect, useRef, useState, useTransition } from "react";
import { AuthForm } from "@/app/(auth)/_components/auth-form";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  startAddAuthenticatorAction,
  verifyAddAuthenticatorAction,
  type MfaEnrolStart,
} from "@/lib/auth/actions";
import { t } from "@/lib/i18n";

/** Name the new authenticator, scan its QR code, confirm with a code from it. */
export function AddAuthenticator() {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [start, setStart] = useState<MfaEnrolStart | null>(null);
  const [pending, startTransition] = useTransition();
  const stepsRef = useRef<HTMLHeadingElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const started = Boolean(start && "factorId" in start);
  const failure = start && "error" in start ? start : null;
  const nameError = failure && failure.field !== "code" ? failure.error : null;
  const codeError = failure?.field === "code" ? failure.error : null;

  // The name form unmounts when the QR step appears (and back on Cancel): keep focus with the step.
  useEffect(() => {
    if (started) stepsRef.current?.focus();
  }, [started]);
  useEffect(() => {
    if (!failure) return;
    (failure.field === "code" ? codeRef : nameRef).current?.focus();
  }, [failure]);

  if (start && "factorId" in start) {
    return (
      <div className="flex flex-col gap-4">
        <h3 ref={stepsRef} tabIndex={-1} className="text-lg font-medium outline-none">
          {name}
        </h3>
        <p className="text-sm">{t("security.addSteps")}</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- SVG data URI from the auth provider */}
        <img
          src={start.qrCode}
          alt={t("security.addQrAlt")}
          width={192}
          height={192}
          className="self-start rounded-lg border bg-white p-2"
        />
        <p className="text-sm">
          {t("security.addKey")}{" "}
          <code data-testid="mfa-add-secret" className="font-mono break-all">
            {start.secret.match(/.{1,4}/g)?.join(" ")}
          </code>
        </p>
        <AuthForm
          action={verifyAddAuthenticatorAction}
          submitLabel={t("security.addConfirm")}
          hidden={{ factorId: start.factorId }}
          idPrefix="add-"
          fields={[
            {
              name: "code",
              label: t("security.codeLabel"),
              autoComplete: "one-time-code",
              inputMode: "numeric",
              maxLength: TOTP_INPUT_LENGTH,
            },
          ]}
        />
        <Button
          type="button"
          variant="outline"
          className="h-12 w-fit px-5"
          onClick={() => {
            setStart(null);
            setCode("");
            requestAnimationFrame(() => nameRef.current?.focus());
          }}
        >
          {t("security.addCancel")}
        </Button>
      </div>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (pending) return;
        startTransition(async () => setStart(await startAddAuthenticatorAction(name, code)));
      }}
    >
      <Field>
        <FieldLabel htmlFor="authenticator-name">{t("security.addName")}</FieldLabel>
        <Input
          ref={nameRef}
          id="authenticator-name"
          name="name"
          required
          maxLength={40}
          autoComplete="off"
          className="h-12"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={nameError ? true : undefined}
          aria-describedby={`authenticator-name-hint${nameError ? " authenticator-name-error" : ""}`}
        />
        <p id="authenticator-name-hint" className="text-muted-foreground text-sm">
          {t("security.addNameHint")}
        </p>
        {nameError ? (
          <FieldError id="authenticator-name-error" errors={[{ message: nameError }]} />
        ) : null}
      </Field>
      <Field>
        <FieldLabel htmlFor="authenticator-current-code">{t("security.addCurrentCode")}</FieldLabel>
        <Input
          ref={codeRef}
          id="authenticator-current-code"
          name="code"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={TOTP_INPUT_LENGTH}
          className="h-12"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          aria-invalid={codeError ? true : undefined}
          aria-describedby={`authenticator-code-hint${codeError ? " authenticator-code-error" : ""}`}
        />
        <p id="authenticator-code-hint" className="text-muted-foreground text-sm">
          {t("security.addCurrentCodeHint")}
        </p>
        {codeError ? (
          <FieldError id="authenticator-code-error" errors={[{ message: codeError }]} />
        ) : null}
      </Field>
      <Button type="submit" className="h-12 w-fit px-5" aria-disabled={pending}>
        {pending ? "Please wait…" : t("security.addStart")}
      </Button>
    </form>
  );
}
