import Link from "next/link";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandMark } from "@/components/brand/brand-mark";
import { Showcase } from "./_components/showcase";

/**
 * Every sign-in screen: a dark showcase on large screens (decorative) and the form in a card.
 * The card follows the light or dark theme, so contrast is the design system's own.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]">
      <Showcase />
      <main
        className="bg-background relative flex items-center justify-center px-4 py-20 sm:px-8"
        style={{
          backgroundImage: "radial-gradient(var(--border) 1.2px, transparent 1.2px)",
          backgroundSize: "22px 22px",
        }}
      >
        <ThemeToggle className="absolute top-4 right-4 sm:right-6" />
        <div className="bg-card flex w-full max-w-md flex-col gap-6 rounded-2xl border p-6 shadow-sm sm:p-8">
          <Link href="/" className="inline-flex min-h-12 w-fit items-center gap-2.5">
            <BrandMark />
            <span className="font-heading text-lg font-semibold tracking-tight">Tillflow POS</span>
          </Link>
          {children}
          <nav
            aria-label="Legal"
            className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-sm"
          >
            <Link href="/terms" className="inline-flex min-h-12 items-center underline">
              Terms
            </Link>
            <Link href="/privacy" className="inline-flex min-h-12 items-center underline">
              Privacy
            </Link>
            <Link href="/dpa" className="inline-flex min-h-12 items-center underline">
              Data processing
            </Link>
          </nav>
        </div>
      </main>
    </div>
  );
}
