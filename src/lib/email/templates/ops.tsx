import { Button, Layout, Mono, P, Small } from "../layout";
import type { Template } from "../template";

/** Receipt or VAT invoice. The shop name is the From display name, never in the subject. */
export const receipt: Template<{ text: string; subject: string; vatInvoice?: boolean }> = {
  subject: (p) => p.subject,
  render: (p) => (
    <Layout
      preview={p.vatInvoice ? "Your VAT invoice." : "Your receipt."}
      title={p.vatInvoice ? "Your VAT invoice" : "Your receipt"}
    >
      <Mono text={p.text} />
      <Small>Please keep this for your records.</Small>
    </Layout>
  ),
};

export const zReport: Template<{ text: string }> = {
  subject: () => "Tillflow Z-report",
  render: (p) => (
    <Layout preview="A shift has been closed." title="Z-report">
      <Mono text={p.text} />
    </Layout>
  ),
};

export const exportRequested: Template<{
  businessName: string;
  requestedAt: string;
  settingsUrl: string;
}> = {
  subject: () => "A full data export was requested",
  render: (p) => (
    <Layout preview="Someone asked for a full export." title="A full data export was requested">
      <P>Hello,</P>
      <P>
        An owner asked to download all the data held for {p.businessName} (requested {p.requestedAt}
        ). The person who asked gets an email when it is ready. The file is never sent by email. If
        this was not you or another owner, change your password now and contact support.
      </P>
      <Button href={p.settingsUrl}>Open settings</Button>
    </Layout>
  ),
};

export const exportReady: Template<{
  businessName: string;
  downloadUrl: string;
  days: number;
  sizeMb: string;
}> = {
  subject: () => "Your Tillflow data export is ready",
  render: (p) => (
    <Layout preview="Your export can be downloaded." title="Your data export is ready">
      <P>Hello,</P>
      <P>
        The full data export for {p.businessName} is ready ({p.sizeMb} MB). Sign in as an owner to
        download it. The file is kept for {p.days} days and holds your customers&apos; details: keep
        it safe.
      </P>
      <Button href={p.downloadUrl}>Download the export</Button>
      <Small>Nothing is attached to this email.</Small>
    </Layout>
  ),
};

export const importFinished: Template<{
  businessName: string;
  kind: string;
  ok: boolean;
  created: number;
  updated: number;
  skipped: number;
  importUrl: string;
}> = {
  subject: (p) => (p.ok ? "Your Tillflow import has finished" : "Your Tillflow import failed"),
  render: (p) => (
    <Layout
      preview={p.ok ? "Your import is done." : "Your import did not finish."}
      title={p.ok ? "Your import has finished" : "Your import failed"}
    >
      <P>Hello,</P>
      {p.ok ? (
        <P>
          The {p.kind} import for {p.businessName} finished: {p.created} created, {p.updated}{" "}
          updated, {p.skipped} skipped. You can undo it for 24 hours.
        </P>
      ) : (
        <P>
          The {p.kind} import for {p.businessName} did not finish. Open the import to see why.
        </P>
      )}
      <Button href={p.importUrl}>Open the import</Button>
    </Layout>
  ),
};
