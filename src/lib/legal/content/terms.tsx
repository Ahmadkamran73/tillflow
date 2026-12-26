import Link from "next/link";
import { company } from "../config";
import { Val } from "../placeholder";

export function Terms() {
  return (
    <article className="space-y-4 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6">
      <h1 className="text-3xl font-semibold tracking-tight">Terms of Service</h1>
      <p>
        These terms are between <Val>{company.legalName}</Val> (CRO <Val>{company.croNumber}</Val>,{" "}
        <Val>{company.address}</Val>), called &ldquo;Tillflow&rdquo;, and the business that signs up
        for Tillflow POS, called &ldquo;you&rdquo;.
      </p>

      <h2>1. The service</h2>
      <p>
        Tillflow POS is a cloud point of sale for shops, cafés and restaurants in Ireland: register,
        products, stock, customers, reports and back office. The register keeps working without an
        internet connection and sends its sales when the connection returns.
      </p>
      <p>
        Tillflow POS is for businesses, not consumers. We provide it as a hosted service; you do not
        receive a copy of the software.
      </p>
      <p>
        Tillflow does not process card payments. Where a shop takes a card, it uses its own card
        terminal and records the tender in Tillflow. We never see or store card numbers.
      </p>

      <h2>2. Your account</h2>
      <ul>
        <li>The person who signs up becomes the owner and confirms they may bind the business.</li>
        <li>
          You keep your sign-in details and till PINs secret and are responsible for what staff do
          with them.
        </li>
        <li>Information you give us (name, VAT number, address) must be correct.</li>
      </ul>

      <h2>3. Trial, price and payment</h2>
      <ul>
        <li>A free trial applies before the first invoice. Its length is shown at sign-up.</li>
        <li>
          After the trial the service costs one fixed monthly price, shown at sign-up and on each
          invoice, plus VAT.
        </li>
        <li>
          We email a VAT invoice with our bank details and a payment reference. You pay by bank
          transfer quoting that reference. We match payments by hand.
        </li>
        <li>
          If an invoice is unpaid after its due date we send reminders. After the grace period the
          account becomes read-only: you can still sign in, view and export your data, but you
          cannot record new sales until the invoice is paid. We do not delete data for non-payment.
        </li>
        <li>Months in which the account was paused are not billed.</li>
        <li>We will give you at least 30 days&apos; notice by email of a change to the price.</li>
      </ul>

      <h2>4. Your data</h2>
      <p>
        You own the data you enter. For personal data about your customers and staff we act as your
        processor under the{" "}
        <Link href="/dpa" className="underline underline-offset-4">
          Data Processing Agreement
        </Link>
        , which forms part of these terms. Our own use of personal data is explained in the{" "}
        <Link href="/privacy" className="underline underline-offset-4">
          Privacy Policy
        </Link>
        .
      </p>
      <p>
        You can download your data at any time (Settings &gt; Privacy and data) and close your
        account there. Closing is explained in section 9.
      </p>

      <h2>5. Acceptable use</h2>
      <ul>
        <li>
          No unlawful use, no attempts to reach another business&apos;s data, no overloading or
          probing of the service.
        </li>
        <li>No uploading of malicious files. Imports are read as data only and never run.</li>
        <li>
          You are responsible for the VAT treatment of what you sell. Tillflow provides default
          Irish rates; you must check they suit your products.
        </li>
      </ul>

      <h2>6. Availability and offline use</h2>
      <p>
        We aim for the back office to be available 99.9% of the time but do not guarantee it.
        Planned maintenance is announced where we can. The register is designed to keep trading
        offline; sales made offline are sent when the connection returns, and anything we cannot
        accept is shown to a manager rather than dropped.
      </p>

      <h2>7. Records and retention</h2>
      <p>
        Irish law requires business records, including sales and VAT records, to be kept for six
        years. Completed sales are never edited; corrections are new refund or void records.
      </p>

      <h2>8. Liability</h2>
      <p>
        Nothing in these terms limits liability for death or personal injury caused by negligence,
        for fraud, or for anything else that cannot be limited by law. Otherwise, neither of us is
        liable for indirect or consequential loss, or for loss of profit, revenue, data that you
        could have exported, or goodwill, and our total liability arising from Tillflow POS in any
        12 months is limited to the fees you paid us in those 12 months.
      </p>

      <h2>9. Ending the agreement</h2>
      <ul>
        <li>
          You may close your account at any time. It becomes read-only for 30 days, during which you
          can cancel the closure or download your data. After that we erase personal data and keep
          the sales, VAT and billing records Irish law requires us to keep, for six years, then
          delete them.
        </li>
        <li>
          Under the EU Data Act you may instead ask us by email to switch to another provider or to
          your own systems. The notice period is at most two months. The service then stays
          available for a 30-day transition period while you move, with our reasonable help,
          followed by at least 30 days to retrieve your data. We do not charge for exporting data or
          switching.
        </li>
        <li>
          We may end the service on 30 days&apos; notice, or straight away for serious or repeated
          breach of these terms, or for non-payment after the account has been made read-only.
        </li>
      </ul>

      <h2>10. Changes</h2>
      <p>
        We will tell account owners by email at least 30 days before a material change to these
        terms takes effect. If you do not agree, you can close your account before the change takes
        effect.
      </p>

      <h2>11. Law and contact</h2>
      <p>
        These terms are governed by the laws of Ireland and the Irish courts have jurisdiction.
        Contact: <Val>{company.supportEmail}</Val>.
      </p>
    </article>
  );
}
