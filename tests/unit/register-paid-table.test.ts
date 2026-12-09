import "fake-indexeddb/auto";
import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegisterDb } from "@/lib/register/db";
import { usbPrint } from "@/lib/register/print/usb";
import { completeSale } from "@/lib/register/sale";
import { openTab, openTabs } from "@/lib/register/tabs";

const ORG = "00000000-0000-4000-8000-0000000000f3";
const REG = "00000000-0000-4000-8000-0000000000e3";
const CASHIER = "00000000-0000-4000-8000-0000000000d3";

describe("a paid table that could not be closed", () => {
  let db: RegisterDb;
  beforeEach(async () => {
    await Dexie.delete(`tillflow-${ORG}`);
    db = new RegisterDb(ORG);
  });

  it("is not offered for billing again, and is closed on a later read", async () => {
    const table = { id: "00000000-0000-4000-8000-0000000000a3", name: "T1" };
    const tab = await openTab(db, {
      registerId: REG,
      table,
      covers: 2,
      serviceBp: 0,
      cashierUserId: CASHIER,
    });
    await completeSale(db, {
      registerId: REG,
      cashierUserId: CASHIER,
      tabId: tab.rootId,
      paidTabId: tab.id,
      cart: tab.cart,
      tenders: [],
      expectedDueCents: 0,
    });
    // The till stopped (or the write failed) before the table was closed.
    expect((await db.tabs.get(tab.id))?.state).toBe("open");

    expect(await openTabs(db)).toEqual([]);
    expect((await db.tabs.get(tab.id))?.state).toBe("closed");
  });
});

describe("a USB printer that never answers", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("is given up on, so the sale can finish", async () => {
    vi.useFakeTimers();
    const never = () => new Promise<never>(() => {});
    vi.stubGlobal("navigator", {
      usb: { getDevices: async () => [{ vendorId: 1, productId: 2, opened: false, open: never }] },
    });
    const result = usbPrint({ vendorId: 1, productId: 2 }, new Uint8Array(1)).then(
      () => "printed",
      () => "failed",
    );
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await Promise.race([result, Promise.resolve("still waiting")])).toBe("failed");
  });
});
