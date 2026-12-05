/**
 * Every cookie the application sets, and its category. The cookie policy page prints this list.
 * "essential" cookies need no consent. Adding anything else here makes the consent banner appear
 * (see CookieBanner) and must come with a decision from the owner; a unit test checks the rule.
 */
export type ConsentCategory = "essential" | "preferences" | "analytics";

export type CookieInfo = {
  name: string;
  purpose: string;
  lasts: string;
  category: ConsentCategory;
};

export const cookieRegistry: readonly CookieInfo[] = [
  {
    name: "sb-…-auth-token",
    purpose: "Keeps you signed in (set by our sign-in provider)",
    lasts: "Session, refreshed while you use the service",
    category: "essential",
  },
  {
    name: "__Host-tf_device",
    purpose: "Identifies a paired till so it can sync sales (till only)",
    lasts: "Until a manager revokes the till",
    category: "essential",
  },
  {
    name: "theme (browser storage)",
    purpose: "Remembers light, dark or system theme",
    lasts: "Until cleared",
    category: "essential",
  },
  {
    name: "tf_consent",
    purpose: "Remembers your cookie choices (only set when a non-essential cookie exists)",
    lasts: "6 months",
    category: "essential",
  },
];

export const nonEssentialCategories = (): ConsentCategory[] =>
  Array.from(new Set(cookieRegistry.map((c) => c.category))).filter((c) => c !== "essential");
