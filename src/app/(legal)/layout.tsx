import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_LAST_UPDATED, LEGAL_PUBLISHED } from "@/lib/legal/config";
import { t } from "@/lib/i18n";
import { LegalLinks } from "@/lib/legal/footer";
import { legalPages } from "@/lib/legal/pages";

export const metadata: Metadata = {
  robots: LEGAL_PUBLISHED ? undefined : { index: false, follow: false },
};

export default function LegalLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="bg-background text-foreground min-h-screen">
      <a
        href="#legal-main"
        className="bg-background sr-only rounded px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus-visible:ring-2"
      >
        {t("legal.skip")}
      </a>
      {LEGAL_PUBLISHED ? null : (
        <div
          role="note"
          className="border-b-2 border-current bg-amber-100 px-4 py-3 text-center text-sm font-semibold text-amber-950"
        >
          {t("legal.draft")}
        </div>
      )}
      <header className="border-b px-4 py-4">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
          <Link href="/" className="text-lg font-semibold">
            {t("legal.brand")}
          </Link>
          <nav aria-label={t("legal.nav")} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {legalPages.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                className="inline-flex min-h-12 items-center underline underline-offset-4"
              >
                {p.title}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main id="legal-main" className="mx-auto max-w-3xl px-4 py-8">
        {children}
        <p className="text-muted-foreground mt-10 text-sm">
          {t("legal.lastUpdated", { date: LEGAL_LAST_UPDATED })}
        </p>
      </main>
      <footer className="border-t px-4 py-4">
        <div className="mx-auto max-w-3xl">
          <p className="text-muted-foreground text-sm">{t("legal.footer.note")}</p>
          <LegalLinks
            label={t("legal.navFooter")}
            className="flex flex-wrap gap-x-4 gap-y-1 text-sm"
          />
        </div>
      </footer>
    </div>
  );
}
