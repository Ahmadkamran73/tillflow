import Link from "next/link";
import { LiveTill } from "@/components/brand/live-till";
import { BrandMark } from "./brand-mark";

/**
 * The left half of the sign-in screens: a miniature till ringing up a sale. The till is decorative
 * and hidden from assistive technology; the sentences under it say the same in text.
 */
export function Showcase() {
  return (
    <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0f0f0e] p-10 text-[#eceae4] lg:sticky lg:top-0 lg:flex lg:h-screen">
      <Link href="/" className="inline-flex min-h-12 w-fit items-center gap-2.5">
        <BrandMark onDark />
        <span className="font-heading text-lg font-semibold tracking-tight">Tillflow POS</span>
      </Link>

      <div className="mx-auto w-full max-w-md origin-center lg:scale-[1.1] xl:scale-[1.3] 2xl:-translate-y-6 2xl:scale-[1.55]">
        <LiveTill />
      </div>

      <ul className="font-heading max-w-md space-y-1.5 text-lg leading-snug text-[#a8a59d] 2xl:max-w-xl 2xl:text-2xl">
        <li>VAT worked out per line, at the right Irish rate.</li>
        <li>Offline? The sale is kept and sent when you&apos;re back.</li>
      </ul>
    </div>
  );
}
