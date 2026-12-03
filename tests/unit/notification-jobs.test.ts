import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendMail, ops, readInvoice } = vi.hoisted(() => ({
  sendMail: vi.fn(),
  readInvoice: vi.fn(),
  ops: {
    orgOwnerEmails: vi.fn(),
    trialEndingCandidates: vi.fn(),
    trialEndingClaim: vi.fn(),
    trialEndingRelease: vi.fn(),
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/email", () => ({ sendMail: (m: unknown) => sendMail(m) }));
vi.mock("@/lib/ops/db", () => ops);
vi.mock("@/lib/jobs/handlers/billing", () => ({ read: (id: string) => readInvoice(id) }));

import {
  accountUnpausedJob,
  paymentReceivedJob,
  trialEndingJob,
  welcomeJob,
} from "@/lib/jobs/handlers/notifications";

const ORG = "0198a000-0000-7000-8000-000000000001";
const owners = { org_id: ORG, org_name: "Zebra Café", emails: ["a@example.com", "b@example.com"] };

beforeEach(() => {
  vi.stubEnv("ALERT_FROM", "mail@example.com");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://pos.tillflow.ie");
  sendMail.mockReset().mockResolvedValue("sent");
  readInvoice.mockReset();
  for (const f of Object.values(ops)) f.mockReset();
  ops.orgOwnerEmails.mockResolvedValue(owners);
});

const body = (i: number) => String(sendMail.mock.calls[i]![0].text).replace(/\s+/g, " ");

describe("welcome and reopened", () => {
  it("emails every owner with a link to the back office", async () => {
    await welcomeJob(ORG);
    expect(sendMail).toHaveBeenCalledTimes(2);
    const m = sendMail.mock.calls[0]![0];
    expect(m.subject).toBe("Welcome to Tillflow POS");
    expect(body(0)).toContain(`https://pos.tillflow.ie/o/${ORG}/dashboard`);
    expect(m.replyTo).toBe("support@tillflow.ie");
  });

  it("throws when nobody could be reached, so the job is retried", async () => {
    sendMail.mockResolvedValue("failed");
    await expect(welcomeJob(ORG)).rejects.toThrow();
    await expect(accountUnpausedJob(ORG)).rejects.toThrow();
  });

  it("does nothing for an unknown business or one without owner addresses", async () => {
    ops.orgOwnerEmails.mockResolvedValue(null);
    await welcomeJob(ORG);
    ops.orgOwnerEmails.mockResolvedValue({ ...owners, emails: [] });
    await accountUnpausedJob(ORG);
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("payment received", () => {
  const invoice = (over: object = {}) => ({
    invoice: {
      org_id: ORG,
      invoice_no: 7,
      total_cents: 6150,
      status: "paid",
    },
    org_name: "Zebra Café",
    emails: ["a@example.com"],
    resumed_on: null,
    ...over,
  });

  it("thanks the owners and keeps the amount out of the subject", async () => {
    readInvoice.mockResolvedValue(invoice());
    await paymentReceivedJob("inv");
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]![0].subject).toBe("Payment received: thank you");
    expect(body(0)).toContain("€61.50");
    expect(body(0)).toContain("INV-000007");
  });

  it("also says the account is open again when the payment reopened it today", async () => {
    readInvoice.mockResolvedValue(invoice({ resumed_on: "2026-10-20" }));
    await paymentReceivedJob("inv", new Date("2026-10-20T10:00:00Z"));
    expect(sendMail.mock.calls.map((c) => c[0].subject)).toEqual([
      "Payment received: thank you",
      "Your Tillflow account is open again",
    ]);
  });

  it("sends nothing for an invoice that is not paid", async () => {
    readInvoice.mockResolvedValue(invoice({ invoice: { ...invoice().invoice, status: "issued" } }));
    await paymentReceivedJob("inv");
    expect(sendMail).not.toHaveBeenCalled();
  });
});

describe("trial ending", () => {
  const cand = [{ org_id: ORG, org_name: "Zebra Café", trial_ends_on: "2026-10-23" }];

  it("asks for businesses within 3 Irish days and sends once after claiming", async () => {
    ops.trialEndingCandidates.mockResolvedValue(cand);
    ops.trialEndingClaim.mockResolvedValue(true);
    await trialEndingJob(new Date("2026-10-20T10:00:00Z"));
    expect(ops.trialEndingCandidates).toHaveBeenCalledWith("2026-10-20", 3);
    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(sendMail.mock.calls[0]![0].subject).toBe("Your Tillflow trial ends in 3 days");
    expect(body(0)).toContain("23/10/2026");
    expect(ops.trialEndingRelease).not.toHaveBeenCalled();
  });

  it("does not send when another worker holds the claim", async () => {
    ops.trialEndingCandidates.mockResolvedValue(cand);
    ops.trialEndingClaim.mockResolvedValue(false);
    await trialEndingJob();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("gives the claim back when no email went out, so the next run retries", async () => {
    ops.trialEndingCandidates.mockResolvedValue(cand);
    ops.trialEndingClaim.mockResolvedValue(true);
    sendMail.mockResolvedValue("failed");
    await trialEndingJob();
    expect(ops.trialEndingRelease).toHaveBeenCalledWith(ORG);
  });
});
