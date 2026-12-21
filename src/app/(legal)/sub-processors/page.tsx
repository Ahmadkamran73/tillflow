import type { Metadata } from "next";
import { SubProcessors } from "@/lib/legal/content/sub-processors";

export const metadata: Metadata = { title: "Sub-processors · Tillflow POS" };

export default function Page() {
  return <SubProcessors />;
}
