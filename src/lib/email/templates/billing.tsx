import { Button, Facts, Layout, P, Small } from "../layout";
import type { Template } from "../template";

/** Every value is formatted by the caller (amounts with formatCents, dates with irishDate). */
export type PayDetails = {
  businessName: string;
  invoiceNo: string;
  amount: string;
  dueOn: string;
  accountName: string;
  iban: string;
  bic: string;
  paymentReference: string;
  billingUrl: string;
};

const bank = (p: PayDetails): [string, string][] => [
  ["Amount", `${p.amount} (includes VAT)`],
  ["Pay to", p.accountName],
  ["IBAN", p.iban],
  ["BIC", p.bic],
  ["Payment reference", p.paymentReference],
];

export const trialEnding: Template<{
  businessName: string;
  trialEndsOn: string;
  billingUrl: string;
}> = {
  subject: () => "Your Tillflow trial ends in 3 days",
  render: (p) => (
    <Layout preview="Your free trial ends soon." title="Your trial ends in 3 days">
      <P>Hello,</P>
      <P>
        The free trial for {p.businessName} ends on {p.trialEndsOn}. We will email your first
        invoice then, with our bank details and a payment reference. Nothing to do until it arrives.
      </P>
      <Button href={p.billingUrl}>See your plan</Button>
    </Layout>
  ),
};

export const invoiceIssued: Template<PayDetails> = {
  subject: () => "Your Tillflow invoice is ready",
  render: (p) => (
    <Layout preview="Your invoice is attached." title="Your invoice is ready">
      <P>Hello,</P>
      <P>
        The Tillflow POS invoice {p.invoiceNo} for {p.businessName} is attached. Please pay by bank
        transfer and quote the payment reference exactly.
      </P>
      <Facts rows={[...bank(p), ["Due", p.dueOn]]} />
      <Button href={p.billingUrl}>View invoices and bank details</Button>
      <Small>
        If you have already paid, thank you: we match payments by hand and your account will update
        soon.
      </Small>
    </Layout>
  ),
};

export const paymentReminder: Template<PayDetails & { n: 1 | 2; pauseOn: string }> = {
  subject: (p) =>
    p.n === 1 ? "Reminder: your Tillflow invoice is due" : "Second reminder: invoice overdue",
  render: (p) => (
    <Layout
      preview="An invoice needs your attention."
      title={p.n === 1 ? "Your invoice is due" : "Your invoice is overdue"}
    >
      <P>Hello,</P>
      <P>
        {p.n === 1
          ? `Invoice ${p.invoiceNo} for ${p.businessName} was due on ${p.dueOn} and we have not yet seen the payment.`
          : `Invoice ${p.invoiceNo} for ${p.businessName} is now 7 days overdue.`}
      </P>
      <Facts rows={bank(p)} />
      <P>
        {p.n === 2
          ? `If it is not paid by the end of ${p.pauseOn}, your account switches to read-only: you can still look at your data and download it, but you cannot make sales until the invoice is paid. Nothing is deleted.`
          : "Your account keeps working. Please pay within the next few days to avoid it being switched to read-only."}
      </P>
      <Button href={p.billingUrl}>Invoices and bank details</Button>
      <Small>If you have already paid, thank you: we match payments by hand.</Small>
    </Layout>
  ),
};

export const paymentReceived: Template<{
  businessName: string;
  invoiceNo: string;
  amount: string;
  billingUrl: string;
}> = {
  subject: () => "Payment received: thank you",
  render: (p) => (
    <Layout preview="We have received your payment." title="Payment received">
      <P>Hello,</P>
      <P>
        We have received {p.amount} for invoice {p.invoiceNo} ({p.businessName}). Thank you.
      </P>
      <Button href={p.billingUrl}>View invoices</Button>
    </Layout>
  ),
};

export const accountPaused: Template<{
  businessName: string;
  invoiceNo: string;
  amount: string;
  paymentReference: string;
  billingUrl: string;
}> = {
  subject: () => "Your Tillflow account is now read-only",
  render: (p) => (
    <Layout preview="An unpaid invoice has paused your account." title="Your account is read-only">
      <P>Hello,</P>
      <P>
        Invoice {p.invoiceNo} ({p.amount}) is still unpaid, so {p.businessName} has been switched to
        read-only.
      </P>
      <P>
        You can still view your data and download reports and your full export. You cannot make
        sales, refunds or changes until it is paid. Nothing has been deleted.
      </P>
      <Facts rows={[["Payment reference", p.paymentReference]]} />
      <Button href={p.billingUrl}>Pay this invoice</Button>
      <Small>Once we see the payment your account is reopened.</Small>
    </Layout>
  ),
};

export const accountUnpaused: Template<{ businessName: string; dashboardUrl: string }> = {
  subject: () => "Your Tillflow account is open again",
  render: (p) => (
    <Layout preview="You can make sales again." title="Your account is open again">
      <P>Hello,</P>
      <P>{p.businessName} is no longer read-only. You can make sales, refunds and changes again.</P>
      <Button href={p.dashboardUrl}>Open the back office</Button>
    </Layout>
  ),
};
