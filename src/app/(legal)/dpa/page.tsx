import type { Metadata } from "next";
import { Dpa } from "@/lib/legal/content/dpa";

export const metadata: Metadata = { title: "Data Processing Agreement · Tillflow POS" };

export default function Page() {
  return <Dpa />;
}
