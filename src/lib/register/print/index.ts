import type { RegisterDb } from "../db";
import type { Station } from "../ticket";
import { bridgePrint } from "./bridge";
import { encodeEscpos } from "./escpos";
import { logoBytes } from "./logo";
import { usbPrint } from "./usb";

export type PrinterSettings = {
  type: "browser" | "usb" | "network";
  cols: 32 | 42 | 48;
  usb?: { vendorId: number; productId: number };
  bridgeUrl?: string;
  /** host:port of the printer, as the bridge should reach it. */
  host?: string;
};

export const defaultPrinter: PrinterSettings = { type: "browser", cols: 42 };

export async function loadPrinter(db: RegisterDb): Promise<PrinterSettings> {
  return ((await db.meta.get("printer"))?.value as PrinterSettings | undefined) ?? defaultPrinter;
}
export const savePrinter = (db: RegisterDb, value: PrinterSettings) =>
  db.meta.put({ key: "printer", value });

/**
 * Kitchen and bar tickets: which station makes each category (default kitchen) and the printer
 * of each station. A station with no printer prints no ticket. Per device, like the receipt printer.
 */
export type StationSetup = {
  printers: Partial<Record<Station, PrinterSettings>>;
  categories: Record<string, Station>;
};
export const noStations: StationSetup = { printers: {}, categories: {} };

export async function loadStations(db: RegisterDb): Promise<StationSetup> {
  return ((await db.meta.get("stations"))?.value as StationSetup | undefined) ?? noStations;
}
export const saveStations = (db: RegisterDb, value: StationSetup) =>
  db.meta.put({ key: "stations", value });

/**
 * Sends the receipt to the configured printer. "browser" (and any failure, reported by the
 * caller via the returned value) means the caller should open the browser print window.
 * `kick` opens the cash drawer (cash sales only); the browser cannot do that.
 * `logo` (a data URL) prints above the text: for receipts, not for tickets or reports.
 */
export async function printLines(
  p: PrinterSettings,
  lines: readonly string[],
  kick: boolean,
  logo?: string,
): Promise<"printed" | "browser" | "failed"> {
  try {
    const bytes = async () =>
      encodeEscpos(lines, {
        kick,
        cols: p.cols,
        logo: logo ? await logoBytes(logo, p.cols) : null,
      });
    if (p.type === "usb" && p.usb) {
      await usbPrint(p.usb, await bytes());
      return "printed";
    }
    if (p.type === "network" && p.bridgeUrl && p.host) {
      await bridgePrint(p.bridgeUrl, p.host, await bytes());
      return "printed";
    }
    return p.type === "browser" ? "browser" : "failed";
  } catch {
    return "failed";
  }
}
