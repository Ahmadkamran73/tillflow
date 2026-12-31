/**
 * The code printed as a barcode on a receipt (first digit 1) or refund slip (2): that digit, then the
 * id as 39 decimal digits. Digits only, because Code 128 packs two of them in the space of one letter:
 * the id written in letters and figures came out wider than an 80 mm roll, and a printer leaves out a
 * barcode that does not fit.
 */
const codeOf = (kind: 1 | 2, id: string) =>
  `${kind}${BigInt(`0x${id.replaceAll("-", "")}`)
    .toString()
    .padStart(39, "0")}`;

export const saleCode = (saleId: string) => codeOf(1, saleId);

export const refundCode = (refundId: string) => codeOf(2, refundId);

/** The sale id behind a scanned receipt code, or null when the text is not one. */
export const saleIdOfCode = (code: string) => idOf(1, code);

/** The refund id behind a scanned refund slip, or null when the text is not one. */
export const refundIdOfCode = (code: string) => idOf(2, code);

function idOf(kind: 1 | 2, code: string): string | null {
  const text = code.trim();
  // Older receipts carry "TF" (sale) or "TR" (refund) and the id as it is.
  const old = /^(TF|TR)([0-9a-fA-F]{32})$/.exec(text);
  let h: string;
  if (old) {
    if (old[1] !== (kind === 1 ? "TF" : "TR")) return null;
    h = old[2]!.toLowerCase();
  } else {
    if (!/^[12]\d{39}$/.test(text) || text[0] !== String(kind)) return null;
    h = BigInt(text.slice(1)).toString(16).padStart(32, "0");
    if (h.length !== 32) return null;
  }
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
