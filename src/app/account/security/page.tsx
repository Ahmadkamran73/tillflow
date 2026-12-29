import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/app/(auth)/_components/auth-form";
import { FocusMessage } from "@/components/back-office/focus-message";
import { buttonVariants } from "@/components/ui/button";
import { listAuthenticators, requireUser } from "@/lib/auth";
import { removeAuthenticatorAction } from "@/lib/auth/actions";
import { MAX_AUTHENTICATORS, TOTP_INPUT_LENGTH } from "@/lib/auth/schemas";
import { t } from "@/lib/i18n";
import { AddAuthenticator } from "./add-authenticator";

export const metadata: Metadata = { title: `${t("security.title")} · ${t("app.name")}` };

const SELF = "/account/security";

const results = {
  added: "security.result.added",
  removed: "security.result.removed",
} as const;

const dateFormat = new Intl.DateTimeFormat("en-IE", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Dublin",
});

/** Any signed-in person manages their own authenticator apps: list, add a backup, remove. */
export default async function SecurityPage({
  searchParams,
}: {
  searchParams: Promise<{ result?: string }>;
}) {
  const user = await requireUser();
  // Someone with an authenticator must pass it in this sign-in before seeing or changing them.
  if (user.hasVerifiedFactor && user.aal !== "aal2") {
    redirect(`/mfa?next=${encodeURIComponent(SELF)}`);
  }
  const authenticators = await listAuthenticators();
  const { result } = await searchParams;
  const message = result && result in results ? t(results[result as keyof typeof results]) : "";

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 px-4 py-10">
      <h1 className="text-title font-semibold tracking-tight">{t("security.title")}</h1>
      <p className="text-muted-foreground max-w-prose text-sm">{t("security.intro")}</p>
      {message ? (
        <FocusMessage message={message} urgent={false} className="rounded-lg border p-3" />
      ) : null}

      {authenticators.length === 0 ? (
        <section className="flex flex-col gap-3">
          <p>{t("security.off")}</p>
          <Link
            href={`/mfa?next=${encodeURIComponent(SELF)}`}
            className={`${buttonVariants()} h-12 w-fit px-5`}
          >
            {t("security.setUp")}
          </Link>
        </section>
      ) : (
        <>
          <section aria-labelledby="authenticators-heading" className="flex flex-col gap-3">
            <h2 id="authenticators-heading" className="text-lg font-medium">
              {t("security.listHeading")}
            </h2>
            <ul className="surface-panel divide-border divide-y">
              {authenticators.map((a, i) => (
                <li key={a.id} className="flex flex-col gap-2 px-5 py-4">
                  <div>
                    <p className="font-medium">{a.name}</p>
                    <p className="text-muted-foreground text-sm">
                      {t("security.added", { date: dateFormat.format(new Date(a.addedAt)) })}
                    </p>
                  </div>
                  <details className="group">
                    <summary className="inline-flex min-h-12 cursor-pointer items-center underline underline-offset-4">
                      {t("security.removeOpen", { name: a.name })}
                    </summary>
                    <div className="flex flex-col gap-3 pt-2">
                      <p className="text-sm">
                        {authenticators.length === 1
                          ? t("security.removeLast")
                          : t("security.removeHint")}
                      </p>
                      <AuthForm
                        action={removeAuthenticatorAction}
                        submitLabel={t("security.removeOpen", { name: a.name })}
                        hidden={{ factorId: a.id }}
                        idPrefix={`remove-${i}-`}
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
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="add-heading" className="flex flex-col gap-3">
            <h2 id="add-heading" className="text-lg font-medium">
              {t("security.addHeading")}
            </h2>
            {authenticators.length >= MAX_AUTHENTICATORS ? (
              <p className="text-sm">{t("security.addLimit", { max: MAX_AUTHENTICATORS })}</p>
            ) : (
              <>
                <p className="text-muted-foreground text-sm">{t("security.addIntro")}</p>
                <AddAuthenticator />
              </>
            )}
          </section>
        </>
      )}

      <Link href="/o" className="inline-flex min-h-12 items-center underline underline-offset-4">
        {t("security.back")}
      </Link>
    </main>
  );
}
