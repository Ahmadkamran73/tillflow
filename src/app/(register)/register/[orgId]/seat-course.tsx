import { CheckIcon, MinusIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

const COURSES = [1, 2, 3, 4];

/**
 * Who the next item is for and when it is served. It sits with the products, because it changes what
 * tapping a product does, and stays in view while a long menu scrolls.
 */
export function SeatCourse({
  seat,
  covers,
  course,
  onSeat,
  onCourse,
}: {
  seat: number;
  covers: number;
  course: number;
  onSeat: (seat: number) => void;
  onCourse: (course: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label={t("tab.nextItem")}
      className="bg-background z-10 -mx-4 -my-2 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 lg:sticky lg:-top-4"
    >
      <div role="group" aria-label={t("tab.seat")} className="flex items-center gap-2">
        <span aria-hidden className="text-sm font-medium">
          {t("tab.seat")}
        </span>
        <Button
          size="icon-touch"
          variant="outline"
          aria-label={t("tab.seatPrev")}
          onClick={() => onSeat(Math.max(1, seat - 1))}
        >
          <MinusIcon aria-hidden />
        </Button>
        <span className="min-w-6 text-center text-lg font-semibold tabular-nums">{seat}</span>
        <Button
          size="icon-touch"
          variant="outline"
          aria-label={t("tab.seatNext")}
          onClick={() => onSeat(Math.min(covers, seat + 1))}
        >
          <PlusIcon aria-hidden />
        </Button>
      </div>
      <div
        role="group"
        aria-label={t("tab.course")}
        className="grid min-w-72 flex-1 grid-cols-4 gap-2"
      >
        {COURSES.map((n) => (
          <Button
            key={n}
            size="tool"
            className="min-h-12 flex-row px-1"
            variant={course === n ? "default" : "outline"}
            aria-pressed={course === n}
            onClick={() => onCourse(n)}
          >
            {course === n && <CheckIcon aria-hidden className="size-4" />}
            {t("tab.courseValue", { n })}
          </Button>
        ))}
      </div>
    </div>
  );
}
