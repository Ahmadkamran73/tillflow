"use client";

import { useEffect, useState } from "react";
import { BrandMark } from "./brand-mark";

const STEPS = [
  { caption: "Ring up the sale", chip: "3 items" },
  { caption: "Take cash or card", chip: "Cash 20.00 · change 9.60" },
  { caption: "Receipt printed", chip: "Receipt 000042" },
  { caption: "Synced when you are back online", chip: "Saved on the server" },
] as const;

const LINES = [
  ["Flat white", "3.80"],
  ["Sourdough", "4.50"],
  ["Sparkling water", "2.10"],
] as const;

/**
 * The left half of the sign-in screens: one sale, told in four steps. Purely decorative (hidden
 * from assistive technology, and the sign-in form says everything that matters). The steps rotate
 * every few seconds unless the person has asked for reduced motion; then the first step stays.
 */
export function Showcase() {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => setStep((s) => (s + 1) % STEPS.length), 2800);
    return () => clearInterval(timer);
  }, []);

  const current = STEPS[step]!;

  return (
    <div
      aria-hidden
      className="relative hidden flex-col justify-between overflow-hidden bg-[#0f0f0e] p-10 text-[#eceae4] lg:sticky lg:top-0 lg:flex lg:h-screen"
    >
      <div className="flex items-center gap-2.5">
        <BrandMark onDark />
        <span className="font-heading text-lg font-semibold tracking-tight">Tillflow POS</span>
      </div>

      <div className="flex flex-col items-center gap-8">
        <div className="w-72 rounded-xl border border-white/10 bg-[#181816] p-5 font-mono text-sm shadow-2xl">
          <p className="text-[#a8a59d]">Till 1</p>
          <ul className="mt-3 flex flex-col gap-1.5">
            {LINES.map(([name, price]) => (
              <li key={name} className="flex justify-between">
                <span>{name}</span>
                <span className="tabular-nums">{price}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex justify-between border-t border-white/10 pt-3 font-semibold">
            <span>Total</span>
            <span className="tabular-nums">10.40</span>
          </div>
          <p
            key={step}
            className="animate-in fade-in mt-4 flex items-center gap-2 text-xs text-[#a8a59d] duration-500"
          >
            <span className="bg-ember size-1.5 rounded-full" />
            {current.chip}
          </p>
        </div>
      </div>

      <div className="flex items-end justify-between gap-6">
        <p
          key={step}
          className="animate-in fade-in font-heading max-w-xs text-2xl leading-snug font-semibold tracking-tight duration-500"
        >
          {current.caption}
        </p>
        <div className="flex gap-1.5 pb-2">
          {STEPS.map((s, i) => (
            <span
              key={s.caption}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i === step ? "bg-ember w-6" : "w-1.5 bg-white/25"
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
