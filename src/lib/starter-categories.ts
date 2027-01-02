import { v7 as uuidv7 } from "uuid";
import { presets, type BusinessType } from "@/config/business-type-presets";

/**
 * The starter categories of a type with their recommended VAT, always from the server-side preset,
 * never from a form. (An owner calling the RPC directly could pass others, but only into their own
 * org.)
 */
export const starterCategories = (type: BusinessType) =>
  presets[type].starterCategories.map((c) => ({
    id: uuidv7(),
    name: c.name,
    colour: c.colour,
    tax_category: c.vat?.tax ?? null,
    takeaway_tax_category: c.vat?.takeaway ?? null,
  }));
