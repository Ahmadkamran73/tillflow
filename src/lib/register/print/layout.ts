import { BARCODE_MARK, STYLE_MARK, type LineStyle } from "./escpos";

/** A printed line in a style (see `LineStyle`); plain text without one. */
const styled = (style: LineStyle, text: string) => STYLE_MARK + style + text;

const RULE = "\u2500"; // a line drawing character: they join up to a solid line

/** What a line says without its style: for email, and to measure it. */
export const plainLine = (line: string) =>
  line.startsWith(BARCODE_MARK)
    ? line.slice(1)
    : line.startsWith(STYLE_MARK)
      ? line.slice(2)
      : line.replaceAll(RULE, "-");

/** The paper columns a line takes: letters of double width take two. */
export const lineWidth = (line: string) =>
  plainLine(line).length * (line.startsWith(STYLE_MARK) && "WT".includes(line[1]!) ? 2 : 1);

/** Breaks `s` into lines of at most `cols` characters; every line starts with `indent`. */
export function wrapText(s: string, cols: number, indent = ""): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${w}` : indent + w;
    if (next.length > cols && cur) {
      out.push(cur);
      cur = indent + w;
    } else cur = next;
    while (cur.length > cols) {
      out.push(cur.slice(0, cols));
      cur = indent + cur.slice(cols);
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Centred text, wrapped at spaces so a long address is never cut off. */
export const centred = (text: string, cols: number): string[] =>
  wrapText(text, cols).map((r) => r.padStart((cols + r.length) >> 1));

/**
 * Writes a document for a till roll of `cols` columns: the one look of everything a receipt printer
 * prints (receipt, VAT invoice, gift receipt, refund slip, X- and Z-report, allergen list). Only text
 * sizes, bold and white-on-black, which every ESC/POS printer has.
 */
export function rollWriter(cols: number) {
  const out: string[] = [];
  const text = (s: string, indent = "") => void out.push(...wrapText(s, cols, indent));
  const bold = (s: string) => void out.push(...wrapText(s, cols).map((l) => styled("B", l)));
  /** The figure stays whole at the right edge; a long label wraps in front of it. */
  const row = (label: string, value: string, o: { bold?: boolean; indent?: string } = {}) => {
    const lines = wrapText(label, cols - value.length - 1, o.indent);
    const last = lines.pop() ?? "";
    lines.push(last + value.padStart(cols - last.length));
    out.push(...(o.bold ? lines.map((l) => styled("B", l)) : lines));
  };
  const cells = ([label = "", ...figures]: string[]) => {
    const right = figures.map((f) => f.padStart(11)).join("");
    const lines = wrapText(label, cols - right.length);
    const last = lines.pop() ?? "";
    return [...lines, last.padEnd(cols - right.length) + right];
  };
  return {
    lines: out,
    text,
    bold,
    row,
    /** Two facts side by side, or under each other when the paper is too narrow. */
    pair(left: string, right: string) {
      if (left.length + right.length < cols) row(left, right);
      else [left, right].forEach((s) => text(s));
    },
    /** A label and figures of 11 characters each (at most three on 42 columns), under a bold head. */
    table(head: string[], rows: string[][]) {
      out.push(...cells(head).map((l) => styled("B", l)), ...rows.flatMap(cells));
    },
    rule: () => void out.push(RULE.repeat(cols)),
    space: () => void out.push(""),
    /** A third of a line, between items. */
    gap: () => void out.push(styled("G", "")),
    /** Large when it fits on one line, else tall letters of normal width. */
    shop(name: string) {
      const half = cols >> 1;
      if (name.length <= half) out.push(...centred(name, half).map((l) => styled("W", l)));
      else out.push(...centred(name, cols).map((l) => styled("H", l)));
    },
    centre: (s: string, o: { bold?: boolean } = {}) =>
      void out.push(...centred(s, cols).map((l) => (o.bold ? styled("B", l) : l))),
    /** White on black, centred: the name of the document. */
    title(s: string) {
      out.push("");
      for (const l of wrapText(s.toUpperCase(), cols - 4))
        out.push(styled("I", `  ${l}  `.padStart((cols + l.length + 4) >> 1)));
      out.push("");
    },
    /** White on black across the paper: the amount that matters. */
    total(label: string, value: string) {
      const half = cols >> 1;
      const line = (width: number) =>
        ` ${label.toUpperCase().padEnd(width - value.length - 2)}${value} `;
      if (label.length + value.length + 3 <= half) out.push(styled("T", line(half)));
      else {
        const lines = wrapText(label.toUpperCase(), cols - value.length - 3, " ");
        const last = lines.pop() ?? "";
        for (const l of lines) out.push(styled("L", l.padEnd(cols)));
        out.push(styled("L", `${last.padEnd(cols - value.length - 1)}${value} `));
      }
    },
    barcode: (code: string) => void out.push(BARCODE_MARK + code),
  };
}
export type RollWriter = ReturnType<typeof rollWriter>;

/** The Test print of the Printer window: every style a receipt uses, so a printer that lacks one shows. */
export function testPrintLines(cols: number): string[] {
  const w = rollWriter(cols);
  w.shop("Tillflow");
  w.title("Test print");
  w.rule();
  w.row("Bold text", "EUR \u20ac", { bold: true });
  w.text("The two black bars must be solid.");
  w.space();
  w.total("Total", "\u20ac0.00");
  w.space();
  w.barcode("1".padEnd(40, "0"));
  return w.lines;
}
