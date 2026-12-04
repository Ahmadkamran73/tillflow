import type { Metadata } from "next";
import { Terms } from "@/lib/legal/content/terms";

export const metadata: Metadata = { title: "Terms of Service · Tillflow POS" };

export default function Page() {
  return <Terms />;
}
