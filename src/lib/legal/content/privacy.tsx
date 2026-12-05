import Link from "next/link";
import { company } from "../config";
import { Val } from "../placeholder";

export function Privacy() {
  return (
    <article className="space-y-4 [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6">
      <h1 className="text-3xl font-semibold tracking-tight">Privacy Policy</h1>
      <p>
        <Val>{company.legalName}</Val> (&ldquo;Tillflow&rdquo;, CRO <Val>{company.croNumber}</Val>,{" "}
        <Val>{company.address}</Val>) is the controller of the personal data described here. Contact
        about privacy: <Val>{company.privacyEmail}</Val>.
      </p>
      <p>
        If you are a shop&apos;s customer, the shop decides what happens to your data in Tillflow
        and Tillflow acts for the shop as its processor. Ask the shop first; the{" "}
        <Link href="/dpa" className="underline underline-offset-4">
          Data Processing Agreement
        </Link>{" "}
        covers that role.
      </p>

      <h2>What we collect and why</h2>
      <ul>
        <li>
          <strong>Account data</strong> (owner and staff name, email address, role, hashed password,
          hashed till PIN, two-step verification factor): to run your account and keep it secure.
          Lawful basis: contract.
        </li>
        <li>
          <strong>Business and billing data</strong> (business name, VAT number, address, invoices,
          payments): to bill you and meet tax law. Lawful basis: contract and legal obligation.
        </li>
        <li>
          <strong>Usage and security records</strong> (audit log of sensitive actions, error reports
          with personal data removed, rate-limit counters): to keep the service safe and working.
          Lawful basis: legitimate interest.
        </li>
        <li>
          <strong>Support emails</strong>: to answer you. Lawful basis: legitimate interest.
        </li>
      </ul>
      <p>
        We do not collect card numbers. We do not sell personal data and do not use advertising or
        analytics cookies.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>While your account is open.</li>
        <li>
          After you close the account: 30 days in read-only mode, then personal data is erased.
          Sales, refund, shift, VAT and billing records that Irish law requires are kept for six
          years from the date of the record and then deleted.
        </li>
        <li>
          Uploaded import files: deleted after use or within 24 hours to 7 days. Data exports:
          deleted after 7 days or when you delete them.
        </li>
      </ul>

      <h2>Who we share it with</h2>
      <p>
        Only the{" "}
        <Link href="/sub-processors" className="underline underline-offset-4">
          sub-processors
        </Link>{" "}
        that run the service, and authorities when the law requires it. Data is stored in Ireland
        (EU). If a provider processes data outside the EEA we rely on an adequacy decision or
        standard contractual clauses.
      </p>

      <h2>Your rights</h2>
      <p>
        You may ask for access, correction, erasure, restriction, portability and to object.
        Signed-in users can download their personal data at{" "}
        <Link href="/account/data" className="underline underline-offset-4">
          Account &gt; My data
        </Link>
        ; owners can export the whole business and close the account in Settings &gt; Privacy and
        data. Erasure does not reach records we must keep by law. To use a right by email, write to{" "}
        <Val>{company.privacyEmail}</Val>. You may complain to the Data Protection Commission
        (dataprotection.ie).
      </p>

      <h2>Cookies</h2>
      <p>
        We use only essential cookies. See the{" "}
        <Link href="/cookies" className="underline underline-offset-4">
          cookie policy
        </Link>
        .
      </p>

      <h2>Changes</h2>
      <p>We will tell account owners by email about material changes.</p>
    </article>
  );
}
