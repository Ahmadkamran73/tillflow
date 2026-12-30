/**
 * Axis ticks for a column chart: whole steps of 1, 2 or 5 times a power of ten, at most five ticks
 * from 0, the last one at or above `max`. `unit` is the smallest step allowed (100 for cents, so a
 * money axis is in whole euro). Geometry only, never used to work out an amount.
 */
export function axisTicks(max: number, unit = 1): number[] {
  const target = Math.max(max, unit) / unit;
  let step = 1;
  for (let power = 1; ; power *= 10) {
    const found = [1, 2, 5].map((m) => m * power).find((s) => target / s <= 4);
    if (found) {
      step = found;
      break;
    }
  }
  return Array.from({ length: Math.ceil(target / step) + 1 }, (_, i) => i * step * unit);
}

const day = new Intl.DateTimeFormat("en-IE", { timeZone: "UTC", day: "numeric", month: "short" });
const month = new Intl.DateTimeFormat("en-IE", {
  timeZone: "UTC",
  month: "short",
  year: "2-digit",
});

/** A plain date (`2026-12-28`) as `28 Dec`, without shifting it into another time zone. */
export const shortDay = (date: string) => day.format(new Date(`${date}T00:00:00Z`));
export const shortMonth = (date: string) => month.format(new Date(`${date}T00:00:00Z`));
