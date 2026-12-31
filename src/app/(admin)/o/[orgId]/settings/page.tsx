import type { Metadata } from "next";
import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { presets } from "@/config/business-type-presets";
import { requireRole } from "@/lib/auth";
import { t, type MessageKey } from "@/lib/i18n";
import { getOrganisation } from "@/lib/org";

export const metadata: Metadata = { title: `${t("settings.title")} · ${t("app.name")}` };

type Item = { href: string; label: MessageKey; note: MessageKey; ownerOnly?: boolean };

/** Grouped by what an owner comes here to do. The page hides what the business type or role does not have. */
const groups: { id: string; title: MessageKey; items: Item[] }[] = [
  {
    id: "business",
    title: "settings.group.business",
    items: [
      { href: "details", label: "details.title", note: "settings.note.details", ownerOnly: true },
      { href: "logo", label: "logo.title", note: "settings.note.logo" },
      { href: "vat", label: "settings.vat", note: "settings.note.vat", ownerOnly: true },
      {
        href: "business-type",
        label: "settings.businessType",
        note: "settings.note.businessType",
        ownerOnly: true,
      },
    ],
  },
  {
    id: "till",
    title: "settings.group.till",
    items: [
      { href: "tills", label: "tills.title", note: "settings.note.tills" },
      { href: "tenders", label: "tenders.title", note: "settings.note.tenders" },
      { href: "pin", label: "pin.title", note: "settings.note.pin" },
      {
        href: "discount-limit",
        label: "discountLimit.title",
        note: "settings.note.discountLimit",
        ownerOnly: true,
      },
      {
        href: "refund-limit",
        label: "refunds.limitTitle",
        note: "settings.note.refundLimit",
        ownerOnly: true,
      },
    ],
  },
  {
    id: "restaurant",
    title: "settings.group.restaurant",
    items: [
      { href: "floor-plan", label: "floorplan.title", note: "settings.note.floorPlan" },
      {
        href: "service-charge",
        label: "service.title",
        note: "settings.note.serviceCharge",
        ownerOnly: true,
      },
    ],
  },
  {
    id: "data",
    title: "settings.group.data",
    items: [
      { href: "privacy", label: "privacy.link", note: "settings.note.privacy" },
      {
        href: "export",
        label: "accountExport.link",
        note: "settings.note.export",
        ownerOnly: true,
      },
    ],
  },
];

export default async function SettingsPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const { role, user } = await requireRole(["owner", "manager"], orgId);
  const org = await getOrganisation(orgId);
  const register = org ? presets[org.businessType].register : null;
  const shown = (item: Item) =>
    (!item.ownerOnly || role === "owner") &&
    (item.href !== "floor-plan" || !!register?.tablePlan) &&
    (item.href !== "service-charge" || !!register?.serviceCharge);

  return (
    <section className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-title font-semibold tracking-tight">{t("settings.title")}</h1>
      {groups.map((g) => {
        const items = g.items.filter(shown);
        if (items.length === 0) return null;
        return (
          <section key={g.id} aria-labelledby={`settings-${g.id}`} className="flex flex-col gap-2">
            <h2 id={`settings-${g.id}`} className="font-display text-heading font-semibold">
              {t(g.title)}
            </h2>
            <ul className="surface-panel divide-border divide-y">
              {items.map((l) => (
                // The whole row is the link's target; the note stays out of the link's name.
                <li
                  key={l.href}
                  className="hover:bg-muted/50 relative flex min-h-16 items-center gap-3 px-5 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/o/${orgId}/settings/${l.href}`}
                      aria-describedby={`note-${l.href}`}
                      className="focus-visible:after:ring-ring font-medium underline-offset-4 outline-none after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:after:ring-3"
                    >
                      {t(l.label)}
                    </Link>
                    <p id={`note-${l.href}`} className="text-muted-foreground text-sm">
                      {t(l.note)}
                    </p>
                  </div>
                  <ChevronRightIcon aria-hidden className="text-muted-foreground size-5 shrink-0" />
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <p className="surface-panel flex flex-wrap items-center justify-between gap-3 px-5 py-3">
        <span>
          {t("mfa.status")} <strong>{user.hasVerifiedFactor ? t("mfa.on") : t("mfa.off")}</strong>
        </span>
        {user.hasVerifiedFactor ? (
          <Link
            href="/account/security"
            className="inline-flex min-h-12 items-center font-medium underline underline-offset-4"
          >
            {t("mfa.manage")}
          </Link>
        ) : (
          <Link
            href={`/mfa?next=${encodeURIComponent(`/o/${orgId}/settings`)}`}
            className="inline-flex min-h-12 items-center font-medium underline underline-offset-4"
          >
            {t("mfa.setUp")}
          </Link>
        )}
      </p>
    </section>
  );
}
