import Link from "next/link";
import { company, subProcessors } from "../config";
import { Val } from "../placeholder";

export function Dpa() {
  return (
    <article className="space-y-4 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_ol]:list-decimal [&_ol]:space-y-1 [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6">
      <h1 className="text-3xl font-semibold tracking-tight">Data Processing Agreement</h1>
      <p>
        This agreement is part of the{" "}
        <Link href="/terms" className="underline underline-offset-4">
          Terms of Service
        </Link>{" "}
        between the business (the &ldquo;Controller&rdquo;) and <Val>{company.legalName}</Val> (the
        &ldquo;Processor&rdquo;). It meets Article 28 of the GDPR.
      </p>

      <h2>1. Subject, duration, nature</h2>
      <p>
        The Processor hosts and processes personal data the Controller enters into Tillflow POS (its
        customers, staff and sales) in order to provide the service, for as long as the account is
        open and during the closure periods in section 9.
      </p>

      <h2>2. Instructions</h2>
      <p>
        The Processor processes personal data only on the Controller&apos;s documented instructions,
        which are these terms and the Controller&apos;s use of the service, unless the law requires
        otherwise, and will say so if an instruction appears to breach data protection law.
      </p>

      <h2>3. Confidentiality</h2>
      <p>
        People who may access personal data are bound by confidentiality. Staff access to a
        business&apos;s data is limited, logged and only for support or security.
      </p>

      <h2>4. Security (Article 32)</h2>
      <ul>
        <li>
          Each business&apos;s data is separated by row-level security in the database; this is
          tested automatically.
        </li>
        <li>Encryption in transit (TLS) and at rest; point-in-time database backups.</li>
        <li>
          Hashed passwords and PINs; two-step verification; lockout after repeated wrong PINs.
        </li>
        <li>Audit log of sensitive actions; personal data removed from error logs.</li>
        <li>Regular dependency updates and independent penetration testing before launch.</li>
      </ul>

      <h2>5. Sub-processors</h2>
      <p>
        The Controller authorises the sub-processors on the{" "}
        <Link href="/sub-processors" className="underline underline-offset-4">
          sub-processor list
        </Link>
        . The Processor will give account owners at least 30 days&apos; notice by email before
        adding or replacing one; the Controller may object in that time and, if the objection cannot
        be resolved, close the account. The Processor stays responsible for its sub-processors.
      </p>

      <h2>6. Helping with data subject rights</h2>
      <p>
        The Controller can find, export and anonymise a customer&apos;s record in the back office.
        The Processor will help with requests it cannot complete that way.
      </p>

      <h2>7. Breaches</h2>
      <p>
        The Processor will tell the Controller without undue delay, and in any case within 48 hours,
        after becoming aware of a personal data breach, with the information it has.
      </p>

      <h2>8. Assistance</h2>
      <p>
        The Processor will give reasonable help with data protection impact assessments and
        consultations with the Data Protection Commission.
      </p>

      <h2>9. Return and deletion</h2>
      <ul>
        <li>The Controller can download all its data at any time.</li>
        <li>
          On account closure there is a 30-day grace period, then personal data is erased. Sales,
          VAT and billing records that Irish law requires to be kept are kept for six years from the
          record date, with no personal data of customers, and then deleted.
        </li>
      </ul>

      <h2>10. Audits</h2>
      <p>
        The Processor will provide information needed to show compliance and allow reasonable audits
        on notice, no more than once a year unless a breach requires it.
      </p>

      <h2>Annex: details of processing</h2>
      <ul>
        <li>Data subjects: the Controller&apos;s customers, staff and suppliers&apos; contacts.</li>
        <li>
          Data types: names, email, phone, address, VAT number, purchase history, marketing consent
          time, staff name and role. No card numbers.
        </li>
        <li>Location: Ireland (EU).</li>
        <li>Sub-processors: {subProcessors.map((s) => s.name).join(", ")}.</li>
      </ul>
    </article>
  );
}
