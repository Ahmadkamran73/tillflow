/** The small Tillflow mark: a rounded square with a T and an ember dot. Decorative; the name sits beside it. */
export function BrandMark({ onDark = false }: { onDark?: boolean }) {
  return (
    <span
      aria-hidden
      className={`font-heading relative inline-flex size-8 items-center justify-center rounded-lg text-base font-bold ${
        onDark ? "bg-[#eceae4] text-[#121211]" : "bg-foreground text-background"
      }`}
    >
      T
      <span className="bg-ember absolute right-1 bottom-1 size-1.5 rounded-full" />
    </span>
  );
}
