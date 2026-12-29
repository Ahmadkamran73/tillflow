import { describe, expect, it } from "vitest";
import { superadminEmailAllowed as allowed } from "@/lib/superadmin/emails";

describe("superadmin email allowlist", () => {
  it("fails closed when unset, empty or unreadable", () => {
    for (const raw of [undefined, "", " , ,", "not-an-email"]) {
      expect(allowed("boss@example.com", raw)).toBe(false);
    }
  });

  it("matches whole addresses, ignoring spaces and case", () => {
    expect(allowed("boss@example.com", " other@example.com , Boss@Example.com ")).toBe(true);
    expect(allowed("BOSS@example.com", "boss@example.com")).toBe(true);
    expect(allowed("boss@example.com", "bigboss@example.com")).toBe(false);
    expect(allowed("boss@example.com.evil.test", "boss@example.com")).toBe(false);
  });

  it("never widens to a domain or a wildcard", () => {
    for (const raw of ["@example.com", "example.com", "*@example.com", "*"]) {
      expect(allowed("boss@example.com", raw)).toBe(false);
      expect(allowed(raw, raw)).toBe(false);
    }
  });

  it("never matches a login without a confirmed address", () => {
    for (const email of [null, undefined, "", " "]) {
      expect(allowed(email, "boss@example.com")).toBe(false);
    }
  });
});
