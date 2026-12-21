import type { Metadata } from "next";
import Link from "next/link";
import { FocusMessage } from "@/components/back-office/focus-message";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PendingSubmit } from "./submit-button";
import {
  cancelAccountClosureAction,
  requestAccountClosureAction,
} from "@/lib/account-closure/actions";
import { getPendingClosure } from "@/lib/account-closure/queries";
import { requireRole } from "@/lib/auth";
import { getOrganisation } from "@/lib/org";
import { t, type MessageKey } from "@/lib/i18n";
import { LegalLinks } from "@/lib/legal/footer";

export const metadata: Metadata = { title: `${t("privacy.title")} · ${t("app.name")}` };

const RESULTS: Record<string, { key: MessageKey; ok: boolean }> = {
  requested: { key: "privacy.result.requested", ok: true },
  cancelled: { key: "privacy.result.cancelled", ok: true },
  nameMismatch: { key: "privacy.result.nameMismatch", ok: false },
  pending: { key: "privacy.result.pending", ok: false },
  nothingPending: { key: "privacy.result.nothingPending", ok: false },
  error: { key: "privacy.result.error", ok: false },
};

export default async function PrivacyPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { orgId } = await params;
  const { role } = await requireRole(["owner", "manager"], orgId);
  const message = RESULTS[(await searchParams).result ?? ""];
  const org = await getOrganisation(orgId);
  const nameWrong = (await searchParams).result === "nameMismatch";
  const closure = role === "owner" ? await getPendingClosure(orgId) : null;
  const date = closure
    ? new Intl.DateTimeFormat("en-IE", { dateStyle: "long", timeZone: "Europe/Dublin" }).format(
        closure.effectiveAt,
      )
    : "";

  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-title font-semibold tracking-tight">{t("privacy.title")}</h1>
      <p className="text-muted-foreground max-w-prose text-sm">{t("privacy.intro")}</p>
      <FocusMessage
        id="privacy-message"
        message={message ? t(message.key) : ""}
        urgent={!!message && !message.ok}
        focusId={nameWrong ? "confirmName" : undefined}
      />

      {role === "owner" ? (
        <div className="flex flex-col gap-2">
          <h2 className="text-heading font-semibold">{t("privacy.download.title")}</h2>
          <p className="max-w-prose text-sm">{t("privacy.download.body")}</p>
          <Link
            href={`/o/${orgId}/settings/export`}
            className={`${buttonVariants({ variant: "outline" })} h-12 w-fit px-5`}
          >
            {t("privacy.download.link")}
          </Link>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <h2 className="text-heading font-semibold">{t("privacy.mine.title")}</h2>
        <p className="max-w-prose text-sm">{t("privacy.mine.body")}</p>
        <a
          href="/api/v1/account/my-data"
          download
          className={`${buttonVariants({ variant: "outline" })} h-12 w-fit px-5`}
        >
          {t("privacy.mine.link")}
        </a>
      </div>

      {role === "owner" ? (
        <section
          aria-labelledby="close-title"
          className="border-destructive flex flex-col gap-3 rounded-lg border-2 p-4"
        >
          <h2 id="close-title" className="text-heading font-semibold">
            {t("privacy.close.title")}
          </h2>
          <p id="close-what" className="max-w-prose text-sm">
            {t("privacy.close.what")}
          </p>
          <p id="close-after" className="max-w-prose text-sm">
            {t("privacy.close.after")}
          </p>
          <p id="close-kept" className="max-w-prose text-sm">
            {t("privacy.close.kept")}
          </p>
          {closure ? (
            <>
              <p className="text-sm font-medium">{t("privacy.close.pending", { date })}</p>
              <form action={cancelAccountClosureAction}>
                <input type="hidden" name="orgId" value={orgId} />
                <PendingSubmit className="h-12 px-5" pendingLabel="Please wait…">
                  {t("privacy.close.cancel")}
                </PendingSubmit>
              </form>
            </>
          ) : (
            <form action={requestAccountClosureAction} className="flex flex-col gap-3">
              <input type="hidden" name="orgId" value={orgId} />
              <label htmlFor="confirmName" className="text-sm font-medium">
                {t("privacy.close.confirmLabel", { name: org?.name ?? "" })}
              </label>
              <Input
                id="confirmName"
                name="confirmName"
                autoComplete="off"
                required
                aria-invalid={nameWrong || undefined}
                aria-describedby={`${nameWrong ? "privacy-message " : ""}close-what close-after close-kept`}
                className="h-12 max-w-sm"
              />
              <PendingSubmit
                variant="destructive"
                className="h-12 w-fit px-5"
                pendingLabel="Please wait…"
              >
                {t("privacy.close.button")}
              </PendingSubmit>
            </form>
          )}
        </section>
      ) : null}

      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">{t("privacy.legalLinks")}</p>
        <LegalLinks className="flex flex-wrap gap-x-4 gap-y-1 text-sm" />
      </div>
    </section>
  );
}
