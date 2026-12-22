import Link from "next/link";
import { BrandMark } from "@/app/(auth)/_components/brand-mark";
import { LiveTill } from "@/components/brand/live-till";
import { ThemeToggle } from "@/components/theme-toggle";
import { LegalLinks } from "@/lib/legal/footer";

const RATES = [
  { rate: "23%", what: "Alcohol, soft drinks, most goods" },
  { rate: "13.5%", what: "Where it still applies" },
  { rate: "9%", what: "Food served, tea and coffee, hot take-away" },
  { rate: "0%", what: "Cold take-away food" },
] as const;

const FEATURES = [
  {
    title: "Keeps selling with no signal",
    body: "Every sale is saved on the till first and sent when the connection is back. Nothing is lost and nothing is counted twice.",
  },
  {
    title: "Cash, card and split bills",
    body: "Record cash and card from your own terminal, split a payment, add tips and round cash to 5c. No card reader to buy.",
  },
  {
    title: "Tables, tabs and kitchen tickets",
    body: "Open tabs on a table plan, send courses to the kitchen or bar, and split the bill by item or seat.",
  },
  {
    title: "Shifts and Z-reports",
    body: "Count the drawer at close and see over and short straight away. Every owner gets the Z-report by email.",
  },
  {
    title: "Reports your accountant will like",
    body: "Sales by day, product and staff, VAT by rate, payments and tips. Export to Excel, CSV or PDF exactly as filtered.",
  },
] as const;

const TYPES = [
  "Convenience and general shops",
  "Electronics and phones",
  "Clothing and footwear",
  "Cafés",
  "Restaurants",
] as const;

export default function Home() {
  return (
    <div className="bg-background text-foreground min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link href="/" className="flex items-center gap-2.5">
          <BrandMark />
          <span className="font-heading text-lg font-semibold tracking-tight">Tillflow POS</span>
        </Link>
        <nav aria-label="Account" className="flex items-center gap-2 text-sm font-medium">
          <ThemeToggle />
          <Link
            href="/login"
            className="inline-flex min-h-12 items-center rounded-full px-4 hover:underline"
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className="bg-ember text-ember-foreground inline-flex min-h-12 items-center rounded-full px-5"
          >
            Start free trial
          </Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-14 px-6 pt-8 pb-24 lg:grid-cols-[1fr_1.05fr] lg:pt-16">
          <div>
            <h1 className="text-[clamp(2.5rem,5.4vw,4.25rem)] leading-[1.02]">
              A till that keeps selling when the wifi doesn&apos;t.
            </h1>
            <p className="text-muted-foreground mt-6 max-w-md text-lg leading-relaxed">
              Point of sale for Irish shops, cafés and restaurants. Irish VAT is built in, your data
              stays in the EU, and you pay one fixed price by bank transfer.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/signup"
                className="bg-ember text-ember-foreground inline-flex min-h-12 items-center rounded-full px-6 font-medium"
              >
                Start your 14-day free trial
              </Link>
              <Link
                href="/login"
                className="border-foreground/25 inline-flex min-h-12 items-center rounded-full border px-6 font-medium"
              >
                Log in
              </Link>
            </div>
            <p className="text-muted-foreground mt-4 text-sm">
              No card needed. Runs on a tablet, phone or computer and installs from the browser.
            </p>
          </div>

          <LiveTill className="mx-auto w-full max-w-lg" />
        </section>

        <section aria-labelledby="vat" className="border-border border-y">
          <div className="mx-auto max-w-6xl px-6 py-14">
            <h2 id="vat" className="max-w-lg text-2xl sm:text-3xl">
              The right VAT rate on every line.
            </h2>
            <ul className="mt-8 grid gap-px sm:grid-cols-2 lg:grid-cols-4">
              {RATES.map((r) => (
                <li key={r.rate} className="border-border border-l pr-4 pl-5">
                  <p className="font-heading text-4xl font-semibold tabular-nums">{r.rate}</p>
                  <p className="text-muted-foreground mt-1 text-sm leading-snug">{r.what}</p>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground mt-6 max-w-xl text-sm">
              Rates are stored with the date they apply from, so a rate change never rewrites an old
              receipt.
            </p>
          </div>
        </section>

        <section aria-labelledby="features" className="mx-auto max-w-6xl px-6 py-20">
          <h2 id="features" className="max-w-xl text-3xl sm:text-4xl">
            What a busy counter needs.
          </h2>
          <ul className="border-border mt-10 divide-y border-y">
            {FEATURES.map((f) => (
              <li key={f.title} className="grid gap-2 py-6 md:grid-cols-[1fr_1.4fr] md:gap-12">
                <h3 className="text-xl">{f.title}</h3>
                <p className="text-muted-foreground leading-relaxed">{f.body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="types" className="mx-auto max-w-6xl px-6 pb-20">
          <h2 id="types" className="max-w-xl text-3xl sm:text-4xl">
            Set up for the way you trade.
          </h2>
          <ul className="mt-8 flex flex-wrap gap-3">
            {TYPES.map((t) => (
              <li
                key={t}
                className="border-foreground/25 rounded-full border px-5 py-2.5 font-medium"
              >
                {t}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground mt-5 max-w-xl leading-relaxed">
            Pick your business type at sign-up and Tillflow switches on the fields, categories and
            till screens that go with it. You can change any of it later.
          </p>
        </section>

        <section aria-labelledby="pricing" className="mx-auto max-w-6xl px-6 pb-24">
          <div className="bg-foreground text-background rounded-3xl p-8 sm:p-12">
            <h2 id="pricing" className="text-3xl sm:text-4xl">
              One price for your business.
            </h2>
            <p className="mt-4 max-w-xl text-lg leading-relaxed opacity-80">
              Everything is included: every business type, tills, staff, reports, and import and
              export. Try it free for 14 days, then pay monthly by bank transfer.
            </p>
            <Link
              href="/signup"
              className="bg-ember text-ember-foreground mt-8 inline-flex min-h-12 items-center rounded-full px-6 font-medium"
            >
              Start your 14-day free trial
            </Link>
          </div>
        </section>
      </main>

      <footer className="border-border mx-auto max-w-6xl border-t px-6 py-8">
        <LegalLinks className="flex flex-wrap gap-x-5 gap-y-1 text-sm" />
        <p className="text-muted-foreground mt-3 text-sm">
          Tillflow records sales and VAT for your own books. It does not file returns with Revenue.
        </p>
      </footer>
    </div>
  );
}
