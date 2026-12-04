import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const sendMail = vi.fn<(m: unknown) => Promise<"sent">>().mockResolvedValue("sent");
vi.mock("@/lib/email", () => ({ sendMail: (m: unknown) => sendMail(m) }));

import { renderEmail, sendTemplate } from "@/lib/email/send";
import { templates, type PropsOf, type TemplateName } from "@/lib/email/templates";

const pay = {
  businessName: "Zebra Café Ltd",
  invoiceNo: "INV-000042",
  amount: "€61.50",
  dueOn: "3 November 2026",
  accountName: "Tillflow Ltd",
  iban: "IE29AIBK93115212345678",
  bic: "AIBKIE2D",
  paymentReference: "TF-ABCD-1234",
  billingUrl: "https://pos.tillflow.ie/o/x/billing",
};

const samples: { [N in TemplateName]: PropsOf<N> } = {
  welcome: {
    businessName: "Zebra Café Ltd",
    dashboardUrl: "https://pos.tillflow.ie/o/x/dashboard",
  },
  verifyEmail: { confirmUrl: "https://pos.tillflow.ie/auth/confirm?token=abc" },
  staffInvite: {
    businessName: "Zebra Café Ltd",
    inviterName: "Niamh Byrne",
    role: "manager",
    acceptUrl: "https://pos.tillflow.ie/invite/abc",
  },
  trialEnding: {
    businessName: "Zebra Café Ltd",
    trialEndsOn: "23 October 2026",
    billingUrl: pay.billingUrl,
  },
  invoiceIssued: pay,
  paymentReminder: { ...pay, n: 2, pauseOn: "17 November 2026" },
  paymentReceived: {
    businessName: "Zebra Café Ltd",
    invoiceNo: "INV-000042",
    amount: "€61.50",
    billingUrl: pay.billingUrl,
  },
  accountPaused: {
    businessName: "Zebra Café Ltd",
    invoiceNo: "INV-000042",
    amount: "€61.50",
    paymentReference: "TF-ABCD-1234",
    billingUrl: pay.billingUrl,
  },
  accountUnpaused: { businessName: "Zebra Café Ltd", dashboardUrl: "https://pos.tillflow.ie/o/x" },
  accountClosureRequested: {
    businessName: "Zebra Café Ltd",
    eraseOn: "2 January 2027",
    privacyUrl: "https://pos.tillflow.ie/o/x/settings/privacy",
  },
  accountClosureReminder: {
    businessName: "Zebra Café Ltd",
    eraseOn: "2 January 2027",
    privacyUrl: "https://pos.tillflow.ie/o/x/settings/privacy",
  },
  accountClosed: { businessName: "Zebra Café Ltd" },
  receipt: { text: "Zebra Café\nTotal  €4.50", subject: "Your receipt", vatInvoice: false },
  zReport: { text: "Z 000012\nOver/short -0.05" },
  exportRequested: {
    businessName: "Zebra Café Ltd",
    requestedAt: "2026-10-20 09:30 UTC",
    settingsUrl: "https://pos.tillflow.ie/s",
  },
  exportReady: {
    businessName: "Zebra Café Ltd",
    downloadUrl: "https://pos.tillflow.ie/d",
    days: 7,
    sizeMb: "2.0",
  },
  importFinished: {
    businessName: "Zebra Café Ltd",
    kind: "product",
    ok: true,
    created: 10,
    updated: 2,
    skipped: 1,
    importUrl: "https://pos.tillflow.ie/i",
  },
};

describe("email templates", () => {
  it("has a sample for every template", () => {
    expect(Object.keys(samples).sort()).toEqual(Object.keys(templates).sort());
  });

  for (const name of Object.keys(samples) as TemplateName[]) {
    it(`${name}: renders HTML and plain text, subject has no personal data`, async () => {
      const props = samples[name];
      const { subject, html, text } = await renderEmail(name, props as never);
      expect(html).toContain("<html");
      expect(text.trim().length).toBeGreaterThan(20);
      expect(text).not.toContain("<");
      expect(subject.length).toBeGreaterThan(5);
      // No prop value (business, person, number, amount, IBAN, reference) in the subject.
      for (const v of Object.values(props as Record<string, unknown>)) {
        if (typeof v === "string" && v.length > 2 && v !== "Your receipt") {
          expect(subject).not.toContain(v);
        }
      }
      expect(subject).not.toMatch(/€|\d{4,}|@/);
    });
  }

  it("shows bank details and the payment reference in the invoice text", async () => {
    const { text } = await renderEmail("invoiceIssued", pay);
    for (const v of [pay.iban, pay.bic, pay.paymentReference, pay.amount]) {
      expect(text).toContain(v);
    }
  });

  it("escapes HTML in user-controlled values", async () => {
    const { html } = await renderEmail("welcome", {
      businessName: "<script>alert(1)</script>",
      dashboardUrl: "https://pos.tillflow.ie/",
    });
    expect(html).not.toContain("<script>alert");
  });

  it("sends from no-reply with a reply-to and both parts", async () => {
    process.env.EMAIL_FROM = "Tillflow <no-reply@tillflow.ie>";
    delete process.env.EMAIL_REPLY_TO;
    await sendTemplate({ to: "a@example.com", template: "zReport", props: samples.zReport });
    const m = sendMail.mock.calls.at(-1)![0] as Record<string, unknown>;
    expect(m.from).toEqual({ name: "Tillflow", address: "no-reply@tillflow.ie" });
    expect(m.replyTo).toBe("support@tillflow.ie");
    expect(m.html).toBeTruthy();
    expect(m.text).toBeTruthy();
  });

  it("falls back to ALERT_FROM and uses the shop as display name", async () => {
    delete process.env.EMAIL_FROM;
    process.env.ALERT_FROM = "alerts@example.com";
    await sendTemplate({
      to: "a@example.com",
      template: "receipt",
      props: samples.receipt,
      fromName: 'Zebra "Café"\n',
    });
    const m = sendMail.mock.calls.at(-1)![0] as { from: { name: string; address: string } };
    expect(m.from.address).toBe("alerts@example.com");
    expect(m.from.name).not.toMatch(/["\n]/);
  });
});
