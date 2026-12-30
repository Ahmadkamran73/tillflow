import { describe, expect, it } from "vitest";
import { axisTicks, shortDay, shortMonth } from "@/lib/superadmin/chart";

describe("axisTicks", () => {
  it.each([
    [0, 1, [0, 1]],
    [1, 1, [0, 1]],
    [3, 1, [0, 1, 2, 3]],
    [5, 1, [0, 2, 4, 6]],
    [40, 1, [0, 10, 20, 30, 40]],
    [41, 1, [0, 20, 40, 60]],
    [6027, 100, [0, 2000, 4000, 6000, 8000]],
  ])("max %i, unit %i", (max, unit, ticks) => expect(axisTicks(max, unit)).toEqual(ticks));

  it("always covers the highest value with two to five whole ticks", () => {
    for (let max = 0; max < 30_000; max += 37) {
      const ticks = axisTicks(max);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks.length).toBeLessThanOrEqual(5);
      expect(ticks.at(-1)!).toBeGreaterThanOrEqual(max);
      expect(ticks.every(Number.isInteger)).toBe(true);
    }
  });
});

it("formats plain dates without moving them to another day", () => {
  expect(shortDay("2026-12-01")).toBe("1 Dec");
  expect(shortMonth("2026-12-01")).toContain("26");
});
