import type { Metadata } from "next";
import { Cookies } from "@/lib/legal/content/cookies";

export const metadata: Metadata = { title: "Cookie policy · Tillflow POS" };

export default function Page() {
  return <Cookies />;
}
