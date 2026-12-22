"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * A miniature register that rings up one café sale on a loop: tap three items, VAT split by rate,
 * pay cash, the receipt prints, the till is offline and the sale waits, then it syncs. Everything is
 * display text (no maths): this is an illustration, not the real till. Decorative, so callers hide
 * it from assistive technology and say the same things in real text. With reduced motion it shows
 * the finished sale and does not move.
 */

const ITEMS = [
  { name: "Flat white", price: "3.80", vat: "9%" },
  { name: "Toastie", price: "4.50", vat: "9%" },
  { name: "Sparkling water", price: "2.10", vat: "23%" },
] as const;

// 0 idle · 1-3 items tapped · 4 paying · 5 receipt out, offline · 6 synced
const LAST = 6;
const TIMINGS = [1400, 1000, 1000, 1000, 1600, 1800, 2800];

const QUERY = "(prefers-reduced-motion: reduce)";

// Some environments (older browsers, jsdom) have no matchMedia: treat that as "animate".
function reducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia(QUERY).matches;
}

function subscribeReducedMotion(notify: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(QUERY);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

export function LiveTill({ className }: { className?: string }) {
  const [step, setStep] = useState(0);
  const still = useSyncExternalStore(subscribeReducedMotion, reducedMotion, () => false);

  useEffect(() => {
    if (still) return;
    const timer = setTimeout(() => setStep((s) => (s === LAST ? 0 : s + 1)), TIMINGS[step]);
    return () => clearTimeout(timer);
  }, [step, still]);

  const s = still ? LAST : step;
  const items = Math.min(s, 3);
  const full = s >= 3;
  const paying = s === 4;
  const printed = s >= 5;
  const synced = s === 6;

  return (
    <div aria-hidden className={`pb-24 ${className ?? ""}`}>
      <div className="relative">
        <div className="relative overflow-hidden rounded-[1.75rem] border-[6px] border-[#26251f] bg-[#f4f1ea] text-[#1a1916] shadow-2xl">
          {/* status bar */}
          <div className="flex items-center justify-between border-b border-black/10 px-4 py-2.5 text-xs font-medium">
            <span className="font-heading">Till 1</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition-[background-color] duration-500 ${
                synced
                  ? "bg-[#cfe9d8] text-[#10401f]"
                  : printed
                    ? "bg-[#e5561c] text-[#121211]"
                    : "bg-black/[0.07]"
              }`}
            >
              <span className="size-1.5 rounded-full bg-current" />
              {synced ? "Synced" : printed ? "Offline · 1 waiting" : "Online"}
            </span>
          </div>

          <div className="grid grid-cols-[1fr_1.05fr]">
            {/* tiles */}
            <div className="grid grid-cols-2 content-start gap-2 p-3">
              {ITEMS.map((item, i) => (
                <div
                  key={item.name}
                  className={`rounded-xl border-2 border-black/15 bg-white px-2.5 py-3 text-xs font-medium transition-all duration-200 ${
                    s === i + 1 ? "scale-95 border-[#e5561c] bg-[#fff1ea]" : ""
                  }`}
                >
                  {item.name}
                  <span className="mt-1 block font-mono text-[11px] font-normal text-black/55">
                    {item.price}
                  </span>
                </div>
              ))}
              <div className="rounded-xl border-2 border-dashed border-black/15 px-2.5 py-3 text-xs text-black/65">
                More
              </div>
            </div>

            {/* cart */}
            <div className="receipt-edge flex flex-col bg-white p-3 text-xs">
              <ul className="min-h-[5.5rem] space-y-1.5">
                {ITEMS.slice(0, items).map((item) => (
                  <li
                    key={item.name}
                    className="animate-in slide-in-from-bottom-1 flex justify-between duration-300"
                  >
                    <span>{item.name}</span>
                    <span className="font-mono tabular-nums">{item.price}</span>
                  </li>
                ))}
              </ul>
              <div
                className={`mt-2 space-y-0.5 border-t border-dashed border-black/25 pt-2 font-mono text-[11px] text-black/60 ${full ? "visible" : "invisible"}`}
              >
                <div className="flex justify-between">
                  <span>VAT 9%</span>
                  <span>0.69</span>
                </div>
                <div className="flex justify-between">
                  <span>VAT 23%</span>
                  <span>0.39</span>
                </div>
              </div>
              <div className="font-heading mt-2 flex items-baseline justify-between text-base font-semibold">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  {items === 0 ? "0.00" : items === 1 ? "3.80" : items === 2 ? "8.30" : "10.40"}
                </span>
              </div>
              <div
                className={`mt-3 rounded-full py-2 text-center text-sm font-semibold transition-all duration-200 ${
                  paying
                    ? "scale-95 bg-[#b8400f] text-white"
                    : full
                      ? "bg-[#e5561c] text-[#121211]"
                      : "bg-black/10 text-black/70"
                }`}
              >
                Pay 10.40
              </div>
            </div>
          </div>

          {/* cash sheet */}
          <div
            className={`absolute inset-x-0 bottom-0 border-t border-black/10 bg-[#1a1916] px-4 py-3 text-[#f4f1ea] transition-transform duration-300 ${
              paying ? "translate-y-0" : "translate-y-full"
            }`}
          >
            <div className="flex justify-between font-mono text-xs">
              <span>Cash 20.00</span>
              <span className="text-[#ff8a57]">Change 9.60</span>
            </div>
          </div>
        </div>

        {/* the receipt that comes out of the printer, hanging below the till */}
        <div
          className={`receipt-edge absolute top-[calc(100%-1.25rem)] left-8 w-36 -rotate-2 bg-white p-2.5 font-mono text-[9px] leading-tight text-[#1a1916] shadow-xl transition-transform duration-700 ${
            printed ? "visible translate-y-0" : "invisible -translate-y-6"
          }`}
        >
          <p className="font-semibold">Café Corner</p>
          <p className="mt-1">Flat white 3.80</p>
          <p>Toastie 4.50</p>
          <p>Sparkling water 2.10</p>
          <p className="mt-1 border-t border-dashed border-black/30 pt-1 font-semibold">
            Total 10.40
          </p>
          <p>VAT 9% 0.69</p>
          <p>VAT 23% 0.39</p>
          <p className="mt-1">Receipt 000042</p>
        </div>
      </div>
    </div>
  );
}
