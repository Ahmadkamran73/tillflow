import type { Metadata } from "next";
import { Privacy } from "@/lib/legal/content/privacy";

export const metadata: Metadata = { title: "Privacy Policy · Tillflow POS" };

export default function Page() {
  return <Privacy />;
}
