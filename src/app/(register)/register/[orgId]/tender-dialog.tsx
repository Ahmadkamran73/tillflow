"use client";

import { CheckIcon, SplitIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { v7 as uuidv7 } from "uuid";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";
import {
  cashDueOf,
  centsToInput,
  formatCents,
  halfOf,
  isCashPart,
  leftToPay,
  parseCents,
  quickCash,
  settleTenders,
  type TenderMethod,
} from "@/lib/money";
import type { LocalTender } from "@/lib/register/db";
import { tenderReference } from "@/lib/register/tender-input";
import { Cancel, Modal } from "./dialogs";

/** A way of taking payment offered on this till (`id` is null only for the built-in fallback). */
export type TenderOption = { id: string | null; method: TenderMethod; label: string };

/** The server takes at most this many payments on one sale. */
const MAX_TENDERS = 10;

const toLine = (x: LocalTender) => ({ method: x.method, amount: x.amountCents, tip: x.tipCents });

/**
 * Split tender. Card and cheque amounts are added as they are taken (the shop's own terminal takes
 * the card; Tillflow only records it). Cash that covers what is left completes the sale, with
 * change. After "Split payment", cash may also pay a part first and the rest follows. Everything
 * shown comes from the money library (`settleTenders`); the server re-checks the same sums.
 */
export function TenderDialog({
  total,
  options,
  tipsAllowed,
  roundCash,
  initial,
  hint,
  onChange,
  onComplete,
  onClose,
  isSaving,
}: {
  /** The sale total, VAT-inclusive, before any cash rounding. */
  total: number;
  options: TenderOption[];
  tipsAllowed: boolean;
  /** Cash is rounded to 5c (the shop's preset). */
  roundCash: boolean;
  /** Payments already taken for this same cart (restored after a reload). */
  initial: LocalTender[];
  /** Said with the title, e.g. each person's share of an evenly split bill. */
  hint?: string;
  /** Called whenever the list changes, so it can be kept across a reload. */
  onChange: (tenders: LocalTender[]) => void;
  /** Resolves to false when the sale could not be saved on this device. */
  onComplete: (tenders: LocalTender[]) => Promise<boolean | void>;
  onClose: () => void;
  /** True while the register is saving a sale, even one started before this window was rebuilt. */
  isSaving: () => boolean;
}) {
  const [tenders, setTenders] = useState<LocalTender[]>(initial);
  const [panel, setPanel] = useState<TenderOption | null>(null);
  // The cashier said the bill is paid in more than one way: a cash amount below the total is a part.
  const [split, setSplit] = useState(false);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [tip, setTip] = useState("");
  const [error, setError] = useState("");
  // Which field the error belongs to, so only that field is marked invalid and gets focus.
  const [errorField, setErrorField] = useState<"amount" | "reference" | "tip">("amount");
  const [note, setNote] = useState("");
  const [saveFailed, setSaveFailed] = useState(false);
  // A second tap while the sale is being saved and printed must not record it twice.
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  // Leaving the window mid-save would let the same cart be paid for a second time.
  // While a sale is being saved nothing in this window may change.
  const locked = () => saving.current || isSaving();
  const close = () => {
    if (!locked()) onClose();
  };
  const panelRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDListElement>(null);
  const seen = useRef(initial.length);
  const fail = (message: string, field: "amount" | "reference" | "tip" = "amount") => {
    setErrorField(field);
    setError(message);
  };
  const invalid = (field: "amount" | "reference" | "tip") => error !== "" && errorField === field;

  const settlement = settleTenders(total, tenders.map(toLine), { roundCash });
  const left = leftToPay(total, tenders.map(toLine)); // what card/cheque/cash still have to settle
  const hasCash = tenders.some((x) => x.method === "cash");
  // Once cash paid a part, what is left goes on a card or cheque, so it is not rounded to 5c.
  const toPay = hasCash && !settlement.ok && left > 0 ? left : settlement.balance;
  // The cash taken no longer covers its share (another payment was taken off or changed).
  const cashAgain = hasCash && left === 0 && !settlement.ok;
  const firstPart = split && tenders.every((x) => x.method === "exchange");

  useEffect(() => {
    onChange(tenders);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- report changes only, not a new callback
  }, [tenders]);

  function choose(o: TenderOption) {
    if (locked()) return;
    setPanel(o);
    setError("");
    setSaveFailed(false);
    setReference("");
    setTip("");
    // The first part of a split is for the cashier to say; after that, all of what is left.
    setAmount(o.method === "cash" || firstPart ? "" : centsToInput(left));
  }

  // Focus follows what the cashier just did: into the fields of the chosen type, back to the
  // totals after a payment is added or removed (its button is gone), onto a field that is wrong.
  useEffect(() => {
    if (panel) panelRef.current?.querySelector<HTMLElement>("input")?.focus();
  }, [panel]);
  useEffect(() => {
    if (tenders.length !== seen.current) summaryRef.current?.focus();
    seen.current = tenders.length;
  }, [tenders.length]);
  useEffect(() => {
    if (error) document.getElementById(`tender-${errorField}`)?.focus();
  }, [error, errorField]);

  async function complete(list: LocalTender[], { cashLast = false } = {}) {
    if (locked()) return;
    saving.current = true;
    setBusy(true);
    setSaveFailed(false);
    try {
      if ((await onComplete(list)) === false) {
        // Nothing was recorded. Cash that completed the sale comes off again so that it can be taken
        // a second time; a cash part taken earlier stays, and "Complete sale" tries again.
        if (cashLast) setTenders((ts) => ts.filter((x) => x.method !== "cash"));
        setPanel(null);
        setSaveFailed(true);
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const add = (line: Omit<LocalTender, "id">) => {
    if (locked()) return;
    setTenders((ts) => [...ts, { id: uuidv7(), ...line }]);
    setPanel(null);
    setError("");
    setNote(t("tender.added", { label: line.label, amount: formatCents(line.amountCents) }));
  };

  function addNonCash(o: TenderOption) {
    const cents = parseCents(amount);
    if (cents === null || cents <= 0) return fail(t("tender.badAmount"));
    if (cents > left) return fail(t("tender.tooMuch", { amount: formatCents(left) }));
    const ref = tenderReference.safeParse(reference);
    if (!ref.success) {
      const cardLike = ref.error.issues.some((i) => i.message === "that looks like a card number");
      return fail(cardLike ? t("tender.cardNumber") : t("tender.badReference"), "reference");
    }
    let tipCents = 0;
    if (o.method === "card" && tipsAllowed && tip.trim() !== "") {
      const parsed = parseCents(tip);
      if (parsed === null || parsed < 0 || parsed > cents) return fail(t("tender.badTip"), "tip");
      tipCents = parsed;
    }
    add({
      typeId: o.id,
      method: o.method,
      amountCents: cents,
      tipCents,
      reference: ref.data || undefined,
      label: o.label,
    });
  }

  function takeCash(o: TenderOption, cents: number | null) {
    if (locked()) return;
    const cashDue = cashDueOf(left, roundCash);
    if (split && (cents === null || cents < cashDue)) {
      if (cents === null || cents <= 0) return fail(t("tender.badAmount"));
      if (!isCashPart(cents, left, roundCash)) return fail(t("tender.cashPartCoins"));
      return add({
        typeId: o.id,
        method: "cash",
        amountCents: cents,
        tipCents: 0,
        label: o.label,
      });
    }
    if (cents === null || cents <= 0 || cents < cashDue)
      return fail(t("tender.cashShort", { amount: formatCents(cashDue) }));
    const next = [
      ...tenders,
      {
        id: uuidv7(),
        typeId: o.id,
        method: "cash" as const,
        amountCents: cents,
        tipCents: 0,
        label: o.label,
      },
    ];
    if (!settleTenders(total, next.map(toLine), { roundCash }).ok)
      return fail(t("tender.cashShort", { amount: formatCents(cashDue) }));
    setTenders(next);
    void complete(next, { cashLast: true });
  }

  function remove(x: LocalTender) {
    if (locked()) return;
    setTenders((ts) => ts.filter((y) => y.id !== x.id));
    setError("");
    setSaveFailed(false);
    setNote(
      x.method === "card"
        ? t("tender.removedCard", { label: x.label })
        : t("tender.removed", { label: x.label }),
    );
  }

  const cashDue = cashDueOf(left, roundCash);
  const cheque = panel?.method === "cheque";
  // Cash is offered only while something is left to pay and there is no cash tender yet.
  const offered =
    left > 0 && tenders.length < MAX_TENDERS && !(hasCash && settlement.ok)
      ? options.filter((o) => o.method !== "cash" || !hasCash)
      : [];
  const halfButton = (inCash: boolean) => {
    const half = halfOf(left, inCash, roundCash);
    return firstPart && half > 0 ? (
      <Button
        type="button"
        size="touch"
        variant="outline"
        onClick={() => {
          setAmount(centsToInput(half));
          setError("");
          document.getElementById("tender-amount")?.focus();
        }}
      >
        {t("tender.half", { amount: formatCents(half) })}
      </Button>
    ) : null;
  };

  return (
    <Modal
      title={t("register.tenderTitle")}
      description={hint}
      className="sm:max-w-xl"
      onClose={close}
    >
      <dl
        ref={summaryRef}
        tabIndex={-1}
        className="flex flex-col gap-1 tabular-nums outline-offset-4"
      >
        <div className="flex items-baseline justify-between">
          <dt className="text-heading font-semibold">{t("tender.total")}</dt>
          <dd className="font-display text-amount font-semibold">{formatCents(total)}</dd>
        </div>
        {tenders.length > 0 && !settlement.ok && (
          <div className="text-muted-foreground flex justify-between text-sm">
            <dt>{t("tender.paid")}</dt>
            <dd>{formatCents(total - left)}</dd>
          </div>
        )}
        <div className="flex justify-between font-semibold">
          <dt>{t("tender.left")}</dt>
          <dd>{formatCents(toPay)}</dd>
        </div>
      </dl>

      {tenders.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t("tender.taken")}>
          {tenders.map((x) => (
            <li
              key={x.id}
              className="border-solid-border flex items-center justify-between gap-2 rounded-md border-2 p-2"
            >
              <span className="flex flex-col text-sm">
                <span className="font-semibold">
                  {x.label} {formatCents(x.amountCents)}
                </span>
                {x.tipCents > 0 && (
                  <span className="text-muted-foreground">
                    {t("tender.tipLine", { amount: formatCents(x.tipCents) })}
                  </span>
                )}
                {x.reference && (
                  <span className="text-muted-foreground">
                    {t("tender.refLine", { ref: x.reference })}
                  </span>
                )}
              </span>
              {/* Exchange credit belongs to a refund already saved: it cannot be taken off here. */}
              {x.method !== "exchange" && (
                <Button
                  type="button"
                  size="touch"
                  variant="outline"
                  onClick={() => remove(x)}
                  aria-disabled={busy}
                  aria-label={t("tender.remove", {
                    label: x.label,
                    amount: formatCents(x.amountCents),
                  })}
                >
                  <Trash2Icon aria-hidden /> {t("tender.removeShort")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="text-muted-foreground text-sm empty:sr-only">
        {note}
      </p>

      {offered.length > 0 && (
        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-3"
          role="group"
          aria-label={t("tender.choose")}
        >
          {offered.map((o) => (
            <Button
              key={`${o.id}-${o.label}`}
              type="button"
              size="touch"
              variant={panel?.id === o.id && panel.label === o.label ? "default" : "outline"}
              aria-pressed={panel?.id === o.id && panel.label === o.label}
              onClick={() => choose(o)}
            >
              {panel?.id === o.id && panel.label === o.label && <CheckIcon aria-hidden />}
              {o.label}
            </Button>
          ))}
          {(!split || firstPart) && (
            <Button
              type="button"
              size="touch"
              variant={split ? "default" : "outline"}
              aria-pressed={split}
              onClick={() => {
                if (locked()) return;
                setSplit(!split);
                setPanel(null);
                setError("");
                setNote(split ? "" : t("tender.splitHint"));
              }}
            >
              {split ? <CheckIcon aria-hidden /> : <SplitIcon aria-hidden />} {t("tender.split")}
            </Button>
          )}
        </div>
      )}

      {panel && panel.method === "cash" && (
        <div ref={panelRef} className="flex flex-col gap-2">
          {settlement.rounding !== 0 || cashDue !== left ? (
            <p className="text-muted-foreground text-sm tabular-nums">
              {t("tender.cashDue", { amount: formatCents(cashDue) })}
              {cashDue !== left && ` (${t("register.rounding")} ${formatCents(cashDue - left)})`}
            </p>
          ) : null}
          {firstPart ? null : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {quickCash(cashDue).map((c, i) => (
                <Button
                  key={c}
                  type="button"
                  size="touch"
                  variant={i === 0 ? "default" : "outline"}
                  onClick={() => takeCash(panel, c)}
                >
                  {i === 0 ? `${t("register.exactCash")} ${formatCents(c)}` : formatCents(c)}
                </Button>
              ))}
            </div>
          )}
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              takeCash(panel, parseCents(amount));
            }}
          >
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t(firstPart ? "tender.cashPart" : "register.otherAmount")}
              <span className="text-muted-foreground text-xs font-normal">
                {t(firstPart ? "tender.cashPartHint" : "register.otherAmountHint")}
              </span>
              <Input
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                id="tender-amount"
                aria-invalid={invalid("amount")}
                aria-describedby={invalid("amount") ? "tender-error" : undefined}
                className="h-12 text-base md:text-base"
                onChange={(e) => {
                  setAmount(e.target.value);
                  setError("");
                }}
              />
            </label>
            {halfButton(true)}
            <Button type="submit" size="touch">
              {t("tender.takeCash")}
            </Button>
          </form>
        </div>
      )}

      {panel && panel.method !== "cash" && (
        <div ref={panelRef}>
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              addNonCash(panel);
            }}
          >
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t(cheque ? "tender.chequeAmount" : "tender.cardAmount")}
              <span className="text-muted-foreground text-xs font-normal">
                {firstPart
                  ? t(cheque ? "tender.chequePartHint" : "tender.cardPartHint")
                  : t(cheque ? "tender.chequeHint" : "tender.cardHint")}
              </span>
              <Input
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                id="tender-amount"
                aria-invalid={invalid("amount")}
                aria-describedby={invalid("amount") ? "tender-error" : undefined}
                className="h-12 text-base md:text-base"
                onChange={(e) => {
                  setAmount(e.target.value);
                  setError("");
                }}
              />
            </label>
            {halfButton(false)}
            {/* Side by side where they fit, so the button below stays on a 768 px high screen. */}
            <div className="flex flex-wrap gap-3">
              <label className="flex flex-1 basis-52 flex-col justify-end gap-1 text-sm font-medium">
                {t(cheque ? "tender.chequeNumber" : "tender.reference")}
                <span className="text-muted-foreground text-xs font-normal">
                  {t(cheque ? "tender.chequeNumberHint" : "tender.referenceHint")}
                </span>
                <Input
                  autoComplete="off"
                  maxLength={40}
                  value={reference}
                  id="tender-reference"
                  aria-invalid={invalid("reference")}
                  aria-describedby={invalid("reference") ? "tender-error" : undefined}
                  className="h-12 text-base md:text-base"
                  onChange={(e) => {
                    setReference(e.target.value);
                    setError("");
                  }}
                />
              </label>
              {panel.method === "card" && tipsAllowed && (
                <label className="flex flex-1 basis-52 flex-col justify-end gap-1 text-sm font-medium">
                  {t("tender.tip")}
                  <span className="text-muted-foreground text-xs font-normal">
                    {t("tender.tipHint")}
                  </span>
                  <Input
                    inputMode="decimal"
                    autoComplete="off"
                    id="tender-tip"
                    aria-invalid={invalid("tip")}
                    aria-describedby={invalid("tip") ? "tender-error" : undefined}
                    value={tip}
                    className="h-12 text-base md:text-base"
                    onChange={(e) => {
                      setTip(e.target.value);
                      setError("");
                    }}
                  />
                </label>
              )}
            </div>
            <Button type="submit" size="touch">
              {t(cheque ? "tender.chequeTaken" : "tender.approved")}
            </Button>
          </form>
        </div>
      )}

      {error && (
        <p id="tender-error" role="alert" className="text-destructive text-sm">
          {error}
        </p>
      )}

      {saveFailed && (
        <p role="alert" className="text-destructive text-sm font-semibold">
          {t("register.saveFailed")}
        </p>
      )}
      <p role="status" className="sr-only">
        {busy ? t("tender.saving") : ""}
      </p>

      {!settlement.ok && (
        <p id="tender-finish-hint" className="text-muted-foreground text-sm">
          {t(
            cashAgain
              ? "tender.cashAgain"
              : tenders.length >= MAX_TENDERS
                ? "tender.tooMany"
                : "tender.finishHint",
            { amount: formatCents(toPay) },
          )}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Cancel onClick={close} />
        <Button
          type="button"
          size="touch"
          aria-disabled={!settlement.ok || busy}
          aria-describedby={settlement.ok ? undefined : "tender-finish-hint"}
          className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
          onClick={() => settlement.ok && void complete(tenders)}
        >
          {t("register.completeSale")}
        </Button>
      </div>
    </Modal>
  );
}
