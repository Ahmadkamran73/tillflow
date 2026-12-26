/**
 * Single place for everything the legal pages need from the business. Every value in square
 * brackets is a placeholder the owner (or the solicitor) must replace. While LEGAL_PUBLISHED is
 * false the pages carry a DRAFT banner and are marked noindex; a unit test refuses to let it be
 * true while a placeholder is left.
 */
export const LEGAL_PUBLISHED = true;

export const LEGAL_LAST_UPDATED = "2026-12-26";

export const company = {
  legalName: "Tech Line Innovations Limited",
  croNumber: "667856",
  address: "Main Street, New Road, Ennistymon, Co. Clare, V95 TH74",
  privacyEmail: "tillflowpos@gmail.com",
  supportEmail: "support@tillflow.ie",
} as const;

export type SubProcessor = {
  name: string;
  purpose: string;
  data: string;
  location: string;
  note?: string;
};

/** Used by the sub-processor page and the DPA annex. Update here when a provider changes. */
export const subProcessors: readonly SubProcessor[] = [
  {
    name: "Supabase",
    purpose: "Database, sign-in (authentication) and file storage for the service",
    data: "All business data a shop enters (sales, products, customers, staff) and account login details",
    location: "Ireland (AWS eu-west-1)",
  },
  {
    name: "Hostinger",
    purpose: "Hosting of the web application and background worker",
    data: "Data in transit while a page or request is being served; application logs without personal data",
    location: "European Union (data centre chosen at set-up)",
  },
  {
    name: "UptimeRobot",
    purpose: "Checks every few minutes that the service is up",
    data: "None. It requests a public health address that returns no personal data",
    location: "Not applicable: no personal data is sent to it",
  },
  {
    name: "Gmail SMTP (Google)",
    purpose: "Sending service emails (sign-in, invoices, receipts, reports)",
    data: "Recipient email address, email content (for example a receipt a shop sends to its customer)",
    location: "United States and other Google locations (EU–US Data Privacy Framework)",
    note: "Temporary. To be replaced by a tillflow.ie mailbox before the pilot; this list will then be updated.",
  },
];

export const placeholderPattern = /\[\[[^\]]+\]\]/;

/** Every string the pages print, for the placeholder guard test. */
export function configStrings(): string[] {
  return [
    ...Object.values(company),
    ...subProcessors.flatMap((s) => [s.name, s.purpose, s.data, s.location, s.note ?? ""]),
  ];
}
