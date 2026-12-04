import Link from "next/link";
import { CookieSettingsButton } from "@/lib/consent/client";
import { t } from "@/lib/i18n";
import { legalPages } from "./pages";

export function LegalLinks({ className, label }: { className?: string; label?: string }) {
  return (
    <nav
      aria-label={label ?? t("legal.nav")}
      className={className ?? "flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm"}
    >
      {legalPages.map((p) => (
        <Link
          key={p.href}
          href={p.href}
          className="inline-flex min-h-12 items-center underline underline-offset-4"
        >
          {p.title}
        </Link>
      ))}
      <CookieSettingsButton />
    </nav>
  );
}
