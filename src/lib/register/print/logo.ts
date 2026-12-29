import { rasterImage } from "./escpos";

const MAX_HEIGHT = 160; // 20 mm at the usual 203 dpi

/**
 * The shop's logo as ESC/POS bytes, drawn for the paper (58 mm = 32 columns, else 80 mm).
 * Null when it cannot be drawn: the receipt then prints without it.
 */
export async function logoBytes(url: string, cols: number): Promise<number[] | null> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(
      1,
      (cols <= 32 ? 256 : 384) / img.naturalWidth,
      MAX_HEIGHT / img.naturalHeight,
    );
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d");
    if (!pen) return null;
    pen.fillStyle = "#fff"; // see-through parts are paper
    pen.fillRect(0, 0, width, height);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(img, 0, 0, width, height);
    return rasterImage(pen.getImageData(0, 0, width, height).data, width, height);
  } catch {
    return null;
  }
}
