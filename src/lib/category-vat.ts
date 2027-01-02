import {
  presets,
  type BusinessType,
  type RecommendedVat,
  type VatHint,
} from "@/config/business-type-presets";
import type { TaxCategory } from "@/lib/money";

// Names shops commonly add themselves, where nearly everything inside is at one rate.
const COMMON: Record<string, TaxCategory> = {
  alcohol: "STANDARD",
  beer: "STANDARD",
  wine: "STANDARD",
  spirits: "STANDARD",
  "soft drinks": "STANDARD",
  tobacco: "STANDARD",
  electronics: "STANDARD",
  cosmetics: "STANDARD",
  toys: "STANDARD",
  books: "ZERO",
};

/** The VAT we recommend for a category by its name, and what to watch out for. Null when unknown. */
export function recommendedVat(
  type: BusinessType,
  name: string,
): { vat: RecommendedVat | null; hint: VatHint | null } {
  const n = name.trim().toLowerCase();
  const starter = presets[type].starterCategories.find((c) => c.name.toLowerCase() === n);
  if (starter) return { vat: starter.vat ?? null, hint: starter.hint ?? null };
  const tax = Object.hasOwn(COMMON, n) ? COMMON[n] : undefined;
  return { vat: tax ? { tax } : null, hint: null };
}
