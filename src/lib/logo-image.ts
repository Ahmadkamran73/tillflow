// Shared by the logo form (browser) and the server action. The browser redraws the chosen picture
// as a small PNG; the server accepts nothing but such a PNG.

export const LOGO_MAX_BYTES = 300 * 1024;
export const LOGO_MAX_WIDTH = 600;
export const LOGO_MAX_HEIGHT = 300;
/** The largest file the form will try to open. */
export const LOGO_SOURCE_MAX_BYTES = 10 * 1024 * 1024;

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const text = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** True for a complete PNG within the size limits, judged by its bytes (never by name or type). */
export function isLogoPng(b: Uint8Array): boolean {
  if (b.length < 57 || b.length > LOGO_MAX_BYTES) return false;
  if (SIGNATURE.some((v, i) => b[i] !== v)) return false;
  // The first chunk is always IHDR (width, height) and the last always IEND.
  if (text(b, 12) !== "IHDR" || text(b, b.length - 8) !== "IEND") return false;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  return width >= 1 && width <= LOGO_MAX_WIDTH && height >= 1 && height <= LOGO_MAX_HEIGHT;
}

/** The size a picture is drawn at: inside the limits, same shape, never enlarged. */
export function fitLogo(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, LOGO_MAX_WIDTH / width, LOGO_MAX_HEIGHT / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
