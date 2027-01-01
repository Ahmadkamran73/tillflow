import { t } from "@/lib/i18n";

const bar = "bg-muted rounded-md motion-safe:animate-pulse";

/** What a back-office page shows while its figures are fetched: the outline of a title and panels. */
export function PageLoading() {
  return (
    <div role="status" className="flex max-w-5xl flex-col gap-6">
      <p className="text-muted-foreground text-sm">{t("page.loading")}</p>
      <div aria-hidden className="flex flex-col gap-6">
        <div className={`${bar} h-8 w-48`} />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="surface-panel flex flex-col gap-3 p-5">
              <div className={`${bar} h-4 w-20`} />
              <div className={`${bar} h-7 w-28`} />
            </div>
          ))}
        </div>
        <div className="surface-panel flex flex-col gap-4 p-5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={`${bar} h-5 w-full`} />
          ))}
        </div>
      </div>
    </div>
  );
}
