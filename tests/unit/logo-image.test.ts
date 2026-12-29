import { describe, expect, it } from "vitest";
import { fitLogo, isLogoPng, LOGO_MAX_BYTES } from "@/lib/logo-image";

const png = (width: number, height: number, padding = 0) => {
  const b = Buffer.alloc(57 + padding);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(b);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b.write("IEND", b.length - 8, "latin1");
  return b;
};

describe("isLogoPng", () => {
  it("accepts a PNG within the limits", () => {
    expect(isLogoPng(png(600, 300))).toBe(true);
    expect(isLogoPng(png(1, 1, 1000))).toBe(true);
  });
  it.each([
    ["too wide", png(601, 10)],
    ["too tall", png(10, 301)],
    ["no width", png(0, 10)],
    ["huge claimed size", png(0xffffffff, 0xffffffff)],
    ["too many bytes", png(10, 10, LOGO_MAX_BYTES)],
    ["cut short", png(10, 10, 100).subarray(0, 120)],
    ["not a PNG", Buffer.from("<svg onload='alert(1)'>".padEnd(100))],
    ["empty", Buffer.alloc(0)],
  ])("refuses: %s", (_name, bytes) => expect(isLogoPng(bytes)).toBe(false));
});

describe("fitLogo", () => {
  it.each([
    [6000, 1000, 600, 100],
    [1000, 1000, 300, 300],
    [120, 40, 120, 40],
    [90000, 10, 600, 1],
  ])("%i x %i is drawn at %i x %i", (w, h, width, height) =>
    expect(fitLogo(w, h)).toEqual({ width, height }),
  );
});
