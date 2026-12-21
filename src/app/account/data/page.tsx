import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { requireUser } from "@/lib/auth";
import { t } from "@/lib/i18n";

export const metadata: Metadata = { title: `${t("myData.title")} · ${t("app.name")}` };

/** Any signed-in person can download what we hold about them personally. */
export default async function MyDataPage() {
  await requireUser();
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-4 py-10">
      <h1 className="text-title font-semibold tracking-tight">{t("myData.title")}</h1>
      <p className="text-muted-foreground max-w-prose text-sm">{t("myData.body")}</p>
      <a href="/api/v1/account/my-data" download className={`${buttonVariants()} h-12 w-fit px-5`}>
        {t("myData.button")}
      </a>
      <Link href="/o" className="inline-flex min-h-12 items-center underline underline-offset-4">
        {t("myData.back")}
      </Link>
    </main>
  );
}
