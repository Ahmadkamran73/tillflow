import { beforeEach, describe, expect, it, vi } from "vitest";

const { sendMail, ops } = vi.hoisted(() => ({
  sendMail: vi.fn(),
  ops: {
    closureDue: vi.fn(),
    closureEmailData: vi.fn(),
    closureErase: vi.fn(),
    closurePurge: vi.fn(),
    closurePurgeDue: vi.fn(),
    closureReminderClaim: vi.fn(),
    closureReminderDue: vi.fn(),
  },
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/email", () => ({ sendMail: (m: unknown) => sendMail(m) }));
vi.mock("@/lib/ops/db", () => ops);

import { closureJob, closurePurgeJob, closureRequestedJob } from "@/lib/jobs/handlers/closure";

const ID = "0198a000-0000-7000-8000-0000000000c1";
const ORG = "0198a000-0000-7000-8000-000000000001";
const data = {
  org_id: ORG,
  org_name: "Zebra Café",
  effective_at: "2027-01-02T10:00:00Z",
  emails: ["a@example.com"],
};

beforeEach(() => {
  vi.stubEnv("ALERT_FROM", "mail@example.com");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://pos.tillflow.ie");
  sendMail.mockReset().mockResolvedValue("sent");
  for (const f of Object.values(ops)) f.mockReset();
  ops.closureDue.mockResolvedValue([]);
  ops.closureReminderDue.mockResolvedValue([]);
  ops.closurePurgeDue.mockResolvedValue([]);
});

describe("account closure jobs", () => {
  it("emails the owners when a closure is requested, with the privacy page link", async () => {
    ops.closureEmailData.mockResolvedValue(data);
    await closureRequestedJob(ID);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const m = sendMail.mock.calls[0]![0];
    expect(m.subject).toBe("Closing your Tillflow account");
    expect(String(m.text)).toContain(`https://pos.tillflow.ie/o/${ORG}/settings/privacy`);
    expect(String(m.text)).toContain("2 January 2027");
  });

  it("throws when nobody could be emailed, so the request job is retried", async () => {
    ops.closureEmailData.mockResolvedValue(data);
    sendMail.mockResolvedValue("failed");
    await expect(closureRequestedJob(ID)).rejects.toThrow();
  });

  it("sends the reminder only to the worker that claimed it", async () => {
    ops.closureReminderDue.mockResolvedValue([{ id: ID, org_id: ORG }]);
    ops.closureEmailData.mockResolvedValue(data);
    ops.closureReminderClaim.mockResolvedValue(false);
    await closureJob();
    expect(sendMail).not.toHaveBeenCalled();
    ops.closureReminderClaim.mockResolvedValue(true);
    await closureJob();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]![0].subject).toBe("Your Tillflow account closes soon");
  });

  it("erases due closures, sends the last email, and skips one another worker did", async () => {
    ops.closureDue.mockResolvedValue([
      { id: ID, org_id: ORG },
      { id: "0198a000-0000-7000-8000-0000000000c2", org_id: ORG },
    ]);
    ops.closureErase
      .mockResolvedValueOnce({ org_id: ORG, org_name: "Zebra Café", emails: ["a@example.com"] })
      .mockResolvedValueOnce(null);
    await closureJob();
    expect(ops.closureErase).toHaveBeenCalledTimes(2);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]![0].subject).toBe("Your Tillflow account is closed");
  });

  it("does not undo an erase when the last email fails", async () => {
    ops.closureDue.mockResolvedValue([{ id: ID, org_id: ORG }]);
    ops.closureErase.mockResolvedValue({ org_id: ORG, org_name: "Z", emails: ["a@example.com"] });
    sendMail.mockRejectedValue(new Error("smtp down"));
    await expect(closureJob()).resolves.toBeUndefined();
  });

  it("purges every business that is due", async () => {
    ops.closurePurgeDue.mockResolvedValue([{ id: ID, org_id: ORG }]);
    ops.closurePurge.mockResolvedValue(true);
    await closurePurgeJob();
    expect(ops.closurePurge).toHaveBeenCalledWith(ID);
  });
});
