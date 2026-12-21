import { describe, expect, it } from "vitest";
import { cookieRegistry, nonEssentialCategories } from "@/lib/consent/categories";
import {
  CONSENT_VERSION,
  bannerNeeded,
  hasConsent,
  parseConsent,
  serializeConsent,
} from "@/lib/consent/consent";
import { LEGAL_PUBLISHED, configStrings, placeholderPattern } from "@/lib/legal/config";

describe("legal pages", () => {
  it("cannot be published while a placeholder is left", () => {
    if (LEGAL_PUBLISHED) {
      expect(configStrings().filter((s) => placeholderPattern.test(s))).toEqual([]);
    }
  });
});

describe("cookie consent", () => {
  it("has no non-essential cookie today, so no banner", () => {
    expect(nonEssentialCategories()).toEqual([]);
    expect(bannerNeeded(null)).toBe(false);
  });

  it("lists every cookie with a purpose and lifetime", () => {
    for (const c of cookieRegistry) {
      expect(c.purpose.length).toBeGreaterThan(5);
      expect(c.lasts.length).toBeGreaterThan(2);
    }
  });

  it("round-trips a choice and treats bad or old values as not asked", () => {
    const raw = serializeConsent({ analytics: true });
    expect(parseConsent(raw)?.choices.analytics).toBe(true);
    expect(parseConsent("garbage")).toBeNull();
    expect(parseConsent(undefined)).toBeNull();
    expect(
      parseConsent(encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION + 1, choices: {} }))),
    ).toBeNull();
  });

  it("allows essential always and anything else only after a yes", () => {
    expect(hasConsent(null, "essential")).toBe(true);
    expect(hasConsent(null, "analytics")).toBe(false);
    expect(hasConsent(parseConsent(serializeConsent({ analytics: false })), "analytics")).toBe(
      false,
    );
    expect(hasConsent(parseConsent(serializeConsent({ analytics: true })), "analytics")).toBe(true);
  });
});
