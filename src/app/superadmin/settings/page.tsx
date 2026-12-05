import { z } from "zod";
import { FocusMessage } from "@/components/back-office/focus-message";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createSupabaseServerClient, requireSuperadmin } from "@/lib/auth";
import { t, type MessageKey } from "@/lib/i18n";
import { centsToInput, formatCents } from "@/lib/money";
import { saveBillingSettingsAction } from "@/lib/superadmin/actions";
import { irishDay } from "@/lib/superadmin/format";

export const dynamic = "force-dynamic";

const settings = z.object({
  price_cents: z.number().int().nullable(),
  trial_days: z.number().int(),
  history: z.array(
    z.object({
      changed_at: z.string(),
      old_price_cents: z.number().int().nullable(),
      new_price_cents: z.number().int(),
      old_trial_days: z.number().int(),
      new_trial_days: z.number().int(),
      note: z.string(),
    }),
  ),
});

const RESULTS: Record<string, { key: MessageKey; ok: boolean }> = {
  saved: { key: "superadmin.settings.saved", ok: true },
  error: { key: "superadmin.settings.error", ok: false },
};

/** Platform admin only: the monthly price and the trial length. */
export default async function BillingSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  await requireSuperadmin("/superadmin/settings");
  const sp = await searchParams;
  const result = sp.result ? RESULTS[sp.result] : undefined;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_billing_settings");
  if (error) throw new Error("Could not load billing settings");
  const s = settings.parse(data);
  const unset = t("superadmin.settings.unset");
  const price = (c: number | null) => (c === null ? unset : formatCents(c));

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold tracking-tight">
          {t("superadmin.settings.title")}
        </h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          {t("superadmin.settings.intro")}
        </p>
        <p className="text-sm font-medium">
          {s.price_cents === null
            ? t("superadmin.settings.priceNotSet")
            : t("superadmin.settings.current", {
                price: formatCents(s.price_cents),
                days: String(s.trial_days),
              })}
        </p>
      </div>

      <FocusMessage message={result ? t(result.key) : ""} urgent={!!result && !result.ok} />

      <form action={saveBillingSettingsAction} className="flex max-w-sm flex-col gap-2">
        <Label htmlFor="price">{t("superadmin.settings.price")}</Label>
        <Input
          id="price"
          name="price"
          inputMode="decimal"
          required
          defaultValue={s.price_cents === null ? "" : centsToInput(s.price_cents)}
          aria-describedby="price-hint"
          className="h-12"
        />
        <p id="price-hint" className="text-muted-foreground text-xs">
          {t("superadmin.settings.priceHint")}
        </p>
        <Label htmlFor="trialDays">{t("superadmin.settings.trial")}</Label>
        <Input
          id="trialDays"
          name="trialDays"
          type="number"
          min={0}
          max={365}
          required
          defaultValue={s.trial_days}
          aria-describedby="trial-hint"
          className="h-12"
        />
        <p id="trial-hint" className="text-muted-foreground text-xs">
          {t("superadmin.settings.trialHint")}
        </p>
        <Label htmlFor="note">{t("superadmin.settings.note")}</Label>
        <Input
          id="note"
          name="note"
          required
          minLength={5}
          maxLength={300}
          aria-describedby="note-hint"
          className="h-12"
        />
        <p id="note-hint" className="text-muted-foreground text-xs">
          {t("superadmin.settings.noteHint")}
        </p>
        <Button type="submit" className="h-12 px-5">
          {t("superadmin.settings.save")}
        </Button>
      </form>

      <section aria-labelledby="history" className="flex flex-col gap-2">
        <h2 id="history" className="text-heading font-semibold">
          {t("superadmin.settings.history")}
        </h2>
        {s.history.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("superadmin.settings.historyEmpty")}</p>
        ) : (
          <div
            className="surface-panel overflow-x-auto"
            role="region"
            tabIndex={0}
            aria-label={t("superadmin.settings.history")}
          >
            <Table>
              <caption className="sr-only">{t("superadmin.settings.history")}</caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{t("superadmin.settings.col.when")}</TableHead>
                  <TableHead scope="col">{t("superadmin.settings.col.price")}</TableHead>
                  <TableHead scope="col">{t("superadmin.settings.col.trial")}</TableHead>
                  <TableHead scope="col">{t("superadmin.settings.col.note")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.history.map((h) => (
                  <TableRow key={h.changed_at}>
                    <TableCell>{irishDay(h.changed_at, unset)}</TableCell>
                    <TableCell className="font-mono tabular-nums">
                      {price(h.old_price_cents)} → {formatCents(h.new_price_cents)}
                    </TableCell>
                    <TableCell className="font-mono tabular-nums">
                      {h.old_trial_days} → {h.new_trial_days}
                    </TableCell>
                    <TableCell>{h.note}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
