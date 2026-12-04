import type { Metadata } from "next";
import { Accessibility } from "@/lib/legal/content/accessibility";

export const metadata: Metadata = { title: "Accessibility statement · Tillflow POS" };

export default function Page() {
  return <Accessibility />;
}
