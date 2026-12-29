import { describe, expect, it } from "vitest";
import { localDayBounds, startOfLocalDay } from "@/lib/local-day";

describe("startOfLocalDay", () => {
  it("is midnight in Dublin: UTC in winter, an hour earlier in summer (IST)", () => {
    expect(startOfLocalDay(new Date("2026-01-15T13:00:00Z"), "Europe/Dublin").toISOString()).toBe(
      "2026-01-15T00:00:00.000Z",
    );
    expect(startOfLocalDay(new Date("2026-10-05T13:32:00Z"), "Europe/Dublin").toISOString()).toBe(
      "2026-10-04T23:00:00.000Z",
    );
  });
  it("belongs to the shop-local day, not the UTC day", () => {
    // 23:30 UTC on 4 Oct is already 5 Oct (00:30) in Dublin.
    expect(startOfLocalDay(new Date("2026-10-04T23:30:00Z"), "Europe/Dublin").toISOString()).toBe(
      "2026-10-04T23:00:00.000Z",
    );
  });
});

describe("localDayBounds", () => {
  const hours = (day: string) => {
    const { from, to } = localDayBounds(day, "Europe/Dublin");
    return [from.toISOString(), (to.getTime() - from.getTime()) / 3_600_000];
  };
  it("covers the whole local day, clock changes included", () => {
    expect(hours("2026-07-01")).toEqual(["2026-06-30T23:00:00.000Z", 24]);
    expect(hours("2026-03-29")).toEqual(["2026-03-29T00:00:00.000Z", 23]);
    expect(hours("2026-10-25")).toEqual(["2026-10-24T23:00:00.000Z", 25]);
  });
});
