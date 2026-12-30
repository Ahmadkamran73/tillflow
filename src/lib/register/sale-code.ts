/** The receipt barcode text that finds a sale again: "TF" + the sale id without dashes. */
export const saleCode = (saleId: string) => `TF${saleId.replaceAll("-", "")}`;

/** The barcode text on a refund, void or exchange slip: "TR" + the refund id without dashes. */
export const refundCode = (refundId: string) => `TR${refundId.replaceAll("-", "")}`;

/** The sale id behind a scanned receipt code, or null when the text is not one. */
export const saleIdOfCode = (code: string) => idOf("TF", code);

/** The refund id behind a scanned refund slip, or null when the text is not one. */
export const refundIdOfCode = (code: string) => idOf("TR", code);

function idOf(prefix: "TF" | "TR", code: string): string | null {
  const m = /^(TF|TR)([0-9a-fA-F]{32})$/.exec(code.trim());
  if (m?.[1] !== prefix) return null;
  const h = m[2]!.toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
