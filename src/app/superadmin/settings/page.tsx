import { z } from "zod";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { createSupabaseServerClient, requireSuperadmin } from "@/lib/auth";
import type { Metadata } from "next";
import { t } from "@/lib/i18n";
import { centsToInput, formatCents } from "@/lib/money";
import { SettingsForm } from "./settings-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `${t("superadmin.settings.title")} · ${t("app.name")}` };

const when = new Intl.DateTimeFormat("en-IE", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Dublin",
});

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

/** Platform admin only: the monthly price and the trial length. */
export default async function BillingSettingsPage() {
  await requireSuperadmin("/superadmin/settings");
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

      <SettingsForm
        price={s.price_cents === null ? "" : centsToInput(s.price_cents)}
        trialDays={String(s.trial_days)}
      />

      <section aria-labelledby="history" className="flex flex-col gap-2">
        <h2 id="history" className="text-heading font-semibold">
          {t("superadmin.settings.history")}
        </h2>
        {s.history.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("superadmin.settings.historyEmpty")}</p>
        ) : (
          <div
            className="surface-panel overflow-x-auto [&>div]:overflow-visible"
            role="region"
            tabIndex={0}
            aria-label={`${t("superadmin.settings.history")}, scrollable`}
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
                  <TableRow key={`${h.changed_at}-${h.new_price_cents}-${h.new_trial_days}`}>
                    <TableHead scope="row" className="font-normal">
                      {when.format(new Date(h.changed_at))}
                    </TableHead>
                    <TableCell className="font-mono tabular-nums">
                      <span className="sr-only">{t("superadmin.settings.changedFrom")} </span>
                      {price(h.old_price_cents)}
                      <span aria-hidden> → </span>
                      <span className="sr-only"> {t("superadmin.settings.changedTo")} </span>
                      {formatCents(h.new_price_cents)}
                    </TableCell>
                    <TableCell className="font-mono tabular-nums">
                      <span className="sr-only">{t("superadmin.settings.changedFrom")} </span>
                      {h.old_trial_days}
                      <span aria-hidden> → </span>
                      <span className="sr-only"> {t("superadmin.settings.changedTo")} </span>
                      {h.new_trial_days}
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
