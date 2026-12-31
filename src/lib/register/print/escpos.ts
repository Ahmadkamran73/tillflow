import { code128 } from "./code128";

// ESC/POS bytes for a thermal receipt printer. Text goes out in code page 858 (has the euro sign).
const CP858: Record<string, number> = {
  "€": 0xd5,
  "─": 0xc4,
  á: 0xa0,
  é: 0x82,
  í: 0xa1,
  ó: 0xa2,
  ú: 0xa3,
  Á: 0xb5,
  É: 0x90,
  Í: 0xd6,
  Ó: 0xe0,
  Ú: 0xe9,
};

const byteOf = (ch: string) => {
  const code = ch.charCodeAt(0);
  if (code >= 0x20 && code < 0x7f) return code;
  if (CP858[ch] !== undefined) return CP858[ch];
  return ch === "·" ? 0x2e : 0x3f; // middle dot → ".", anything else → "?"
};

/**
 * A receipt line that starts with this is not text but a barcode of the rest of the line (Code 128),
 * so a later scan can find the sale again. Printers without ESC/POS (browser printing) draw the
 * bars themselves (`code128`).
 */
export const BARCODE_MARK = "";

/**
 * A line that starts with this has a style: the next character says which. Written by `rollWriter`
 * (`layout.ts`), read here and by the browser's print window.
 * B bold · W double width and height · H double height · I white on black (its padding stays white)
 * · T white on black, double width and height · L white on black, double height · G no text, a small gap.
 */
export const STYLE_MARK = "\u0002";
export type LineStyle = "B" | "W" | "H" | "I" | "T" | "L" | "G";

/** Drawer-kick pulse on pin 2 (the usual RJ11 wiring). */
export const DRAWER_KICK = [0x1b, 0x70, 0x00, 0x19, 0xfa];

/**
 * An opaque RGBA picture as a centred ESC/POS raster image (GS v 0). A thermal printer only knows
 * black and white, so greys and colours become dots (Floyd-Steinberg); pure black stays solid.
 */
export function rasterImage(rgba: ArrayLike<number>, width: number, height: number): number[] {
  const grey = new Float32Array(width * height);
  for (let i = 0; i < grey.length; i++) {
    grey[i] = 0.299 * rgba[i * 4]! + 0.587 * rgba[i * 4 + 1]! + 0.114 * rgba[i * 4 + 2]!;
  }
  const rowBytes = Math.ceil(width / 8);
  const bits = new Array<number>(rowBytes * height).fill(0);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const black = grey[i]! < 128;
      if (black) bits[y * rowBytes + (x >> 3)]! |= 0x80 >> (x & 7);
      const error = (grey[i]! - (black ? 0 : 255)) / 16;
      if (x + 1 < width) grey[i + 1]! += error * 7;
      if (y + 1 < height) {
        if (x > 0) grey[i + width - 1]! += error * 3;
        grey[i + width]! += error * 5;
        if (x + 1 < width) grey[i + width + 1]! += error;
      }
    }
  }
  const size = [rowBytes & 0xff, rowBytes >> 8, height & 0xff, height >> 8];
  return [0x1b, 0x61, 0x01, 0x1d, 0x76, 0x30, 0x00, ...size, ...bits, 0x0a, 0x1b, 0x61, 0x00];
}

const STYLES: Record<Exclude<LineStyle, "G">, { size: number; black?: boolean }> = {
  B: { size: 0x00 },
  W: { size: 0x11 },
  H: { size: 0x01 },
  I: { size: 0x00, black: true },
  T: { size: 0x11, black: true },
  L: { size: 0x01, black: true },
};

/**
 * Centred Code 128 of a code made of digits. On 80 mm paper the printer draws it (set C, 2 dots per
 * module, 510 of 576 dots) with the digits under it. A 58 mm roll has 384 dots and printers refuse
 * thinner bars, so there it goes as a picture with 1 dot per module.
 */
function barcode(code: string, cols: number): number[] {
  const bars = code128(code);
  if (!bars) return [];
  if (cols <= 32) {
    const [width, height] = [bars.length, 72];
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) rgba.fill(bars[i % width] ? 0 : 255, i * 4, i * 4 + 4);
    return rasterImage(rgba, width, height);
  }
  const pairs = code.match(/\d\d/g)!.map(Number);
  return [
    ...[0x1b, 0x61, 0x01, 0x1d, 0x68, 64, 0x1d, 0x77, 2, 0x1d, 0x48, 2],
    ...[0x1d, 0x6b, 0x49, pairs.length + 2, 0x7b, 0x43, ...pairs],
    ...[0x0a, 0x1b, 0x61, 0x00],
  ];
}

export function encodeEscpos(
  lines: readonly string[],
  /** `logo`: ready bytes from rasterImage, printed above the text. */
  opts: { cut?: boolean; kick?: boolean; logo?: readonly number[] | null; cols?: number } = {},
): Uint8Array {
  const out: number[] = [0x1b, 0x40, 0x1b, 0x74, 19]; // init, select code page 858
  if (opts.logo) for (const b of opts.logo) out.push(b);
  for (const line of lines) {
    if (line.startsWith(BARCODE_MARK)) {
      out.push(...barcode(line.slice(BARCODE_MARK.length), opts.cols ?? 42));
      continue;
    }
    if (line.startsWith(STYLE_MARK)) {
      const style = line[1] as LineStyle;
      if (style === "G") {
        out.push(0x1b, 0x4a, 10); // feed 10 dots
        continue;
      }
      const text = line.slice(2);
      // The space that centres a black label stays white; the rest of the line is black.
      const white = style === "I" ? text.length - text.trimStart().length - 2 : 0;
      for (let i = 0; i < white; i++) out.push(0x20);
      const { size, black } = STYLES[style];
      out.push(0x1b, 0x45, 1, 0x1d, 0x21, size); // bold, character size
      if (black) out.push(0x1d, 0x42, 1); // white on black
      for (const ch of text.slice(white)) out.push(byteOf(ch));
      if (black) out.push(0x1d, 0x42, 0);
      out.push(0x1d, 0x21, 0, 0x1b, 0x45, 0, 0x0a);
      continue;
    }
    for (const ch of line) out.push(byteOf(ch));
    out.push(0x0a);
  }
  out.push(0x0a, 0x0a, 0x0a);
  if (opts.cut !== false) out.push(0x1d, 0x56, 0x42, 0x00); // feed and partial cut
  if (opts.kick) out.push(...DRAWER_KICK);
  return Uint8Array.from(out);
}
