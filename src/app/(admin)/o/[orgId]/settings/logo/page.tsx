import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FocusMessage } from "@/components/back-office/focus-message";
import { createSupabaseServerClient, requireRole } from "@/lib/auth";
import { t, type MessageKey } from "@/lib/i18n";
import { getOrganisation } from "@/lib/org";
import { getLogo } from "@/lib/storage";
import { LogoForm, RemoveLogoForm } from "./logo-form";

export const metadata: Metadata = { title: `${t("logo.title")} · ${t("app.name")}` };

const messages: Record<string, { key: MessageKey; ok: boolean }> = {
  saved: { key: "logo.saved", ok: true },
  removed: { key: "logo.removed", ok: true },
  invalid: { key: "logo.invalid", ok: false },
  paused: { key: "logo.paused", ok: false },
  error: { key: "logo.error", ok: false },
};

export default async function LogoPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { orgId } = await params;
  await requireRole(["owner", "manager"], orgId);
  const [org, logo] = await Promise.all([
    getOrganisation(orgId),
    createSupabaseServerClient().then((supabase) => getLogo(supabase, orgId)),
  ]);
  if (!org) notFound();
  const { result } = await searchParams;
  const message = result ? messages[result] : undefined;

  return (
    <section className="flex max-w-xl flex-col gap-4">
      <h1 className="text-title font-semibold tracking-tight">{t("logo.title")}</h1>
      <p className="text-muted-foreground max-w-prose text-sm">{t("logo.body")}</p>
      <p className="text-muted-foreground max-w-prose text-sm">{t("logo.thermal")}</p>

      {message && (
        <FocusMessage
          message={t(message.key)}
          urgent={!message.ok}
          className={message.ok ? "rounded-lg border p-3" : ""}
        />
      )}

      <h2 className="text-heading font-semibold">{t("logo.current")}</h2>
      {logo ? (
        <div className="flex flex-wrap items-center gap-4">
          <span className="rounded-lg border bg-white p-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- a small data URL, nothing to optimise */}
            <img
              src={logo}
              alt={t("logo.alt", { name: org.name })}
              className="max-h-24 max-w-56 object-contain"
            />
          </span>
          <RemoveLogoForm orgId={orgId} />
        </div>
      ) : (
        <p className="text-sm">{t("logo.none")}</p>
      )}
      {/* A saved logo clears the chosen file and its preview. */}
      <LogoForm key={logo} orgId={orgId} />
    </section>
  );
}
