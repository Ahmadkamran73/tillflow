import { nonEssentialCategories, type ConsentCategory } from "./categories";

export const CONSENT_COOKIE = "tf_consent";
/** Bump when the categories or their wording change, so everyone is asked again. */
export const CONSENT_VERSION = 1;
export const CONSENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 183;

export type Consent = { v: number; choices: Partial<Record<ConsentCategory, boolean>> };

/** Reads a stored value; anything malformed or from an older version counts as "not asked". */
export function parseConsent(raw: string | undefined | null): Consent | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(decodeURIComponent(raw)) as Consent;
    if (value?.v !== CONSENT_VERSION || typeof value.choices !== "object" || !value.choices)
      return null;
    return value;
  } catch {
    return null;
  }
}

export function serializeConsent(choices: Consent["choices"]): string {
  return encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION, choices }));
}

/** Essential is always allowed; anything else only after an explicit yes. */
export function hasConsent(consent: Consent | null, category: ConsentCategory): boolean {
  if (category === "essential") return true;
  return consent?.choices[category] === true;
}

/** The banner is needed only when something non-essential exists and no valid answer is stored. */
export function bannerNeeded(consent: Consent | null): boolean {
  return nonEssentialCategories().length > 0 && consent === null;
}
