import { z } from "zod";

export const roles = ["owner", "manager", "cashier"] as const;
export type Role = (typeof roles)[number];

const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
// Supabase (bcrypt) ignores anything past 72 bytes; refuse it instead of silently truncating.
const password = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(72, "Use at most 72 characters.")
  .regex(/[a-z]/, "Include a lower-case letter.")
  .regex(/[A-Z]/, "Include an upper-case letter.")
  .regex(/[0-9]/, "Include a digit.");

export const businessName = z.string().trim().min(1, "Enter your business name.").max(120);

export const createOrganisationInput = z.object({ businessName });
export const signUpInput = z.object({
  email,
  password,
  businessName,
  acceptTerms: z.literal("on", { error: "Tick the box to accept the Terms and Privacy Policy." }),
});
export const signInInput = z.object({ email, password: z.string().min(1).max(72) });
export const emailOnlyInput = z.object({ email });
export const resetPasswordInput = z
  .object({ password, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "The passwords do not match.",
  });
export const totpCodeInput = z.object({
  code: z
    .string()
    // Authenticator apps show "123 456", so a pasted or copied-out code often has the space.
    .transform((v) => v.replace(/\s/g, ""))
    .pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code from your authenticator app.")),
});
export const mfaEnrolVerifyInput = totpCodeInput.extend({ factorId: z.uuid() });
/** `maxLength` of a code input: six digits and the space apps show in the middle. */
export const TOTP_INPUT_LENGTH = 7;
/** Most authenticator apps one login may have: a main phone plus backups. */
export const MAX_AUTHENTICATORS = 5;

/** A label the owner picks for an extra authenticator, e.g. "Backup phone". */
export const authenticatorName = z
  .string()
  // Control and bidi-override characters could make the list misleading; drop them.
  .transform((v) => v.replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "").trim())
  .pipe(
    z
      .string()
      .min(1, "Give this authenticator a name, for example Backup phone.")
      .max(40, "Use 40 characters or fewer."),
  );

/** Auth callback query: either a PKCE `code` (OAuth) or an email `token_hash` + `type`. */
export const callbackTypes = ["email", "signup", "magiclink", "recovery"] as const;
export const callbackParams = z.object({
  code: z.string().min(1).max(512).optional(),
  token_hash: z.string().min(1).max(512).optional(),
  type: z.enum(callbackTypes).optional(),
});

/** What the UI shows after a server action. Never contains raw provider errors. */
export type FormState = {
  ok?: boolean;
  message?: string;
  error?: string;
  fieldErrors?: Partial<Record<string, string[]>>;
};

export function fieldErrorsOf(error: z.ZodError): FormState["fieldErrors"] {
  return z.flattenError(error).fieldErrors as FormState["fieldErrors"];
}
