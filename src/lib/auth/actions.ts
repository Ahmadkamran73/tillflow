"use server";

import { redirect } from "next/navigation";
import { logger } from "@/lib/logger";
import { authRateLimitError, clientIp } from "@/lib/rate-limit";
import { appUrl, isGoogleAuthEnabled } from "./config";
import { safeNext } from "./redirect";
import {
  MAX_AUTHENTICATORS,
  authenticatorName,
  emailOnlyInput,
  fieldErrorsOf,
  mfaEnrolVerifyInput,
  resetPasswordInput,
  signInInput,
  createOrganisationInput,
  signUpInput,
  totpCodeInput,
  type FormState,
} from "./schemas";
import { createSupabaseServerClient } from "./server";
import { provisionOrganisation, requireUser } from "./session";

// Server actions reachable without a session. Every one validates with Zod, rate-limits by
// IP + email, and answers the same way whether or not the account exists. Raw provider errors are
// never shown; only the error *code* is logged (never emails, tokens or names).

const str = (formData: FormData, key: string) => {
  const v = formData.get(key);
  return typeof v === "string" ? v : "";
};

function logAuthError(action: string, error: { code?: string; status?: number }) {
  logger.error({ code: error.code, status: error.status }, `auth ${action} failed`);
}

export async function signUpAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signUpInput.safeParse({
    email: str(formData, "email"),
    password: str(formData, "password"),
    businessName: str(formData, "businessName"),
    acceptTerms: str(formData, "acceptTerms"),
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  const { email, password, businessName } = parsed.data;

  const limited = await authRateLimitError("sign-up", await clientIp(), email);
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { business_name: businessName, terms_accepted_at: new Date().toISOString() },
      emailRedirectTo: `${appUrl()}/auth/callback?next=/o`,
    },
  });
  if (error) {
    if (error.code === "weak_password") {
      return { fieldErrors: { password: ["Choose a stronger password."] } };
    }
    logAuthError("signUp", error);
    return { error: "We could not create your account. Please try again." };
  }
  // Same message for a new and an already-registered email, so sign-up cannot be used to find accounts.
  return { ok: true, message: "Check your email for a link to confirm your account." };
}

export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = signInInput.safeParse({
    email: str(formData, "email"),
    password: str(formData, "password"),
  });
  if (!parsed.success) return { error: "Enter your email and password." };
  const { email, password } = parsed.data;

  const limited =
    (await authRateLimitError("login", await clientIp(), email)) ??
    (await authRateLimitError("login-account", email));
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "email_not_confirmed") {
      return { error: "Confirm your email first. We sent you a link when you signed up." };
    }
    if (error.code !== "invalid_credentials") logAuthError("signIn", error);
    return { error: "Incorrect email or password." };
  }
  redirect(safeNext(str(formData, "next")));
}

export async function sendMagicLinkAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = emailOnlyInput.safeParse({ email: str(formData, "email") });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  const { email } = parsed.data;

  const limited = await authRateLimitError("magic-link", await clientIp(), email);
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  // shouldCreateUser: false. Sign-in links never create accounts; sign-up has its own form.
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${appUrl()}/auth/callback?next=/o` },
  });
  if (error && error.code !== "otp_disabled" && error.status !== 422)
    logAuthError("magicLink", error);
  return { ok: true, message: "If that email has an account, a sign-in link is on its way." };
}

export async function requestPasswordResetAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = emailOnlyInput.safeParse({ email: str(formData, "email") });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  const { email } = parsed.data;

  // 3 an hour per email and 10 an hour per IP (docs/specs/auth.md).
  const limited =
    (await authRateLimitError("reset-account", email)) ??
    (await authRateLimitError("reset-ip", await clientIp()));
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${appUrl()}/auth/callback?next=/reset-password`,
  });
  if (error) logAuthError("resetRequest", error);
  return { ok: true, message: "If that email has an account, a reset link is on its way." };
}

/** Runs on /reset-password after the recovery link created a session. */
export async function updatePasswordAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  // Enforced here as well as on the page: a recovery link alone must not change an MFA account's password.
  if (user.hasVerifiedFactor && user.aal !== "aal2") {
    return { error: "Confirm your authenticator code first." };
  }
  const parsed = resetPasswordInput.safeParse({
    password: str(formData, "password"),
    confirmPassword: str(formData, "confirmPassword"),
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };

  const limited = await authRateLimitError("reset-account", user.id);
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    if (error.code === "weak_password" || error.code === "same_password") {
      return { fieldErrors: { password: ["Choose a different, stronger password."] } };
    }
    logAuthError("updatePassword", error);
    return { error: "We could not change your password. Request a new reset link and try again." };
  }
  // A reset usually means a lost or shared credential: end every other session.
  await supabase.auth.signOut({ scope: "others" });
  redirect("/o");
}

/** "Continue with Google". Owners and managers only; see the callback for the role check. */
export async function signInWithGoogleAction(): Promise<void> {
  if (!isGoogleAuthEnabled()) redirect("/login?error=google_disabled");
  if (await authRateLimitError("login", await clientIp(), "google")) redirect("/login?error=rate");

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${appUrl()}/auth/callback?next=/o` },
  });
  if (error || !data.url) {
    if (error) logAuthError("google", error);
    redirect("/login?error=callback");
  }
  redirect(data.url);
}

/**
 * The explicit “Create your business” step for a signed-in user who has no organisation yet.
 * A form POST (Next checks the origin), not a side effect of rendering a page.
 */
export async function createOrganisationAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const parsed = createOrganisationInput.safeParse({ businessName: str(formData, "businessName") });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  const limited = await authRateLimitError("sign-up", "org", user.id);
  if (limited) return { error: limited };

  try {
    await provisionOrganisation(parsed.data.businessName);
  } catch {
    logger.error("auth createOrganisation failed");
    return { error: "We could not create your business. Please try again." };
  }
  // The new owner is at aal1: set up the authenticator first, then onboarding.
  redirect("/mfa?next=%2Fonboarding");
}

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}

// ---------------------------------------------------------------- TOTP MFA

const WRONG_CODE = "That code is not correct. Check your app and try again.";
const CHECK_UNAVAILABLE = "We could not check your code just now. Wait a minute and try again.";
const SETUP_EXPIRED = "That set-up has expired. Reload the page and start again.";

/** The message for a refused set-up code. Only a wrong code is called wrong. */
function enrolCodeError(action: string, error: { code?: string; status?: number }): string {
  if (error.code === "mfa_verification_failed") return WRONG_CODE;
  logAuthError(action, error);
  // Starting set-up again (for example in another tab) replaces the earlier one.
  return error.code === "mfa_factor_not_found" ? SETUP_EXPIRED : CHECK_UNAVAILABLE;
}

type AuthClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

type CodeCheck =
  { status: "ok" | "none" | "wrong" | "unavailable" } | { status: "limited"; message: string };

/**
 * Checks a code against each of the user's verified authenticators and stops at the first that
 * accepts it, so a code from a backup phone works as well as one from the main phone. Success
 * upgrades the session to aal2. Callers rate-limit each submission ("mfa"); on top of that every
 * authenticator checked counts against "mfa-check", so more backups do not mean more guesses.
 */
async function verifyWithAnyAuthenticator(
  supabase: AuthClient,
  userId: string,
  code: string,
  action: string,
): Promise<CodeCheck> {
  const { data, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) {
    logAuthError(action, listError);
    return { status: "unavailable" };
  }
  const factors = (data?.totp ?? []).filter((f) => f.status === "verified");
  if (factors.length === 0) return { status: "none" };
  let unchecked = false;
  for (const factor of factors) {
    const limited = await authRateLimitError("mfa-check", userId);
    if (limited) return { status: "limited", message: limited };
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (!error) return { status: "ok" };
    if (error.code !== "mfa_verification_failed") {
      // The auth server was busy or unreachable: this says nothing about the code.
      logAuthError(action, error);
      unchecked = true;
    }
  }
  return { status: unchecked ? "unavailable" : "wrong" };
}

/** The message for a failed check, or null when the code was accepted. */
function codeCheckError(result: CodeCheck): string | null {
  if (result.status === "ok") return null;
  if (result.status === "limited") return result.message;
  if (result.status === "unavailable") return CHECK_UNAVAILABLE;
  if (result.status === "none") return "No authenticator app is set up for this account.";
  return WRONG_CODE;
}

export type MfaEnrolStart =
  { error: string; field?: "name" | "code" } | { factorId: string; qrCode: string; secret: string };

/** Starts TOTP enrolment: returns the QR code and the manual key. Nothing is trusted until verified. */
export async function startMfaEnrolAction(): Promise<MfaEnrolStart> {
  const user = await requireUser();
  if (user.hasVerifiedFactor) return { error: "An authenticator app is already set up." };
  const limited = await authRateLimitError("mfa", user.id);
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  // Abandoned earlier attempts would otherwise pile up against the factor limit.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const f of factors?.all ?? []) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Tillflow POS",
  });
  if (error || !data) {
    if (error) logAuthError("mfaEnroll", error);
    return { error: "We could not start set-up. Please try again." };
  }
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

export async function verifyMfaEnrolAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const parsed = mfaEnrolVerifyInput.safeParse({
    factorId: str(formData, "factorId"),
    code: str(formData, "code"),
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  // Someone who already has an authenticator must use the challenge, never enrol a second factor.
  if (user.hasVerifiedFactor) return { error: "An authenticator app is already set up." };
  const limited = await authRateLimitError("mfa", user.id);
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  // challengeAndVerify on an unverified factor activates it and upgrades this session to aal2.
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: parsed.data.factorId,
    code: parsed.data.code,
  });
  if (error) return { error: enrolCodeError("mfaEnrolVerify", error) };
  redirect(safeNext(str(formData, "next"), "/onboarding"));
}

export async function verifyMfaChallengeAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const parsed = totpCodeInput.safeParse({ code: str(formData, "code") });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  const limited = await authRateLimitError("mfa", user.id);
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  const failed = codeCheckError(
    await verifyWithAnyAuthenticator(supabase, user.id, parsed.data.code, "mfaChallenge"),
  );
  if (failed) return { error: failed };
  redirect(safeNext(str(formData, "next")));
}

// ------------------------------------------------- Managing authenticators (Account > Security)

const SECURITY_PAGE = "/account/security";

/**
 * Starts adding an extra authenticator (a backup phone). Needs aal2 AND a fresh code from one the
 * user already has: a signed-in browser left open, or a stolen session cookie, must not be enough
 * to add the attacker's own phone (which could then pass every "fresh code" check).
 */
export async function startAddAuthenticatorAction(
  rawName: string,
  rawCode: string,
): Promise<MfaEnrolStart> {
  const user = await requireUser();
  if (!user.hasVerifiedFactor) return { error: "Set up your first authenticator app first." };
  if (user.aal !== "aal2") return { error: "Enter a code from your authenticator app first." };
  const name = authenticatorName.safeParse(rawName);
  if (!name.success) {
    return { error: name.error.issues[0]?.message ?? "Check the name.", field: "name" };
  }
  const code = totpCodeInput.safeParse({ code: rawCode });
  if (!code.success) {
    return { error: code.error.issues[0]?.message ?? WRONG_CODE, field: "code" };
  }

  const supabase = await createSupabaseServerClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const all = factors?.all ?? [];
  const verified = all.filter((f) => f.status === "verified");
  if (verified.length >= MAX_AUTHENTICATORS) {
    return { error: `You already have ${MAX_AUTHENTICATORS} authenticators. Remove one first.` };
  }
  const taken = verified.some(
    (f) => (f.friendly_name ?? "").toLowerCase() === name.data.toLowerCase(),
  );
  if (taken) return { error: "You already have an authenticator with that name.", field: "name" };

  const limited = await authRateLimitError("mfa", user.id);
  if (limited) return { error: limited, field: "code" };
  const failed = codeCheckError(
    await verifyWithAnyAuthenticator(supabase, user.id, code.data.code, "mfaAddCheck"),
  );
  if (failed) return { error: failed, field: "code" };
  for (const f of all) {
    if (f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Tillflow POS",
    friendlyName: name.data,
  });
  if (error || !data) {
    if (error) logAuthError("mfaAddEnroll", error);
    return { error: "We could not start set-up. Please try again." };
  }
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

/** Confirms the extra authenticator with a code from it; it only counts once this succeeds. */
export async function verifyAddAuthenticatorAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  if (user.aal !== "aal2") return { error: "Enter a code from your authenticator app first." };
  const parsed = mfaEnrolVerifyInput.safeParse({
    factorId: str(formData, "factorId"),
    code: str(formData, "code"),
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  const limited = await authRateLimitError("mfa", user.id);
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const pending = (factors?.all ?? []).find(
    (f) => f.id === parsed.data.factorId && f.status === "unverified",
  );
  if (!pending) return { error: "That set-up has expired. Start again." };
  // Two parallel starts could each pass the cap; check again before this one counts.
  const verifiedCount = (factors?.all ?? []).filter((f) => f.status === "verified").length;
  if (verifiedCount >= MAX_AUTHENTICATORS) {
    await supabase.auth.mfa.unenroll({ factorId: pending.id });
    return { error: `You already have ${MAX_AUTHENTICATORS} authenticators. Remove one first.` };
  }
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: pending.id,
    code: parsed.data.code,
  });
  if (error) return { error: enrolCodeError("mfaAddVerify", error) };
  redirect(`${SECURITY_PAGE}?result=added`);
}

/**
 * Removes one authenticator. Needs a fresh code from any of them first, so an unattended signed-in
 * browser cannot turn two-step verification off. Removing the last one turns it off for this login
 * (allowed: two-step is optional, see migration 0024).
 */
export async function removeAuthenticatorAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  if (!user.hasVerifiedFactor) return { error: "There is no authenticator to remove." };
  if (user.aal !== "aal2") return { error: "Enter a code from your authenticator app first." };
  const parsed = mfaEnrolVerifyInput.safeParse({
    factorId: str(formData, "factorId"),
    code: str(formData, "code"),
  });
  if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
  const limited = await authRateLimitError("mfa", user.id);
  if (limited) return { error: limited };

  const supabase = await createSupabaseServerClient();
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const target = (factors?.totp ?? []).find(
    (f) => f.id === parsed.data.factorId && f.status === "verified",
  );
  if (!target) return { error: "That authenticator is already gone. Reload the page." };

  // App-level rule: the auth server itself only asks for aal2 to remove a factor, so the real
  // backstop for a hijacked session is the security email Supabase sends on removal.
  const failed = codeCheckError(
    await verifyWithAnyAuthenticator(supabase, user.id, parsed.data.code, "mfaRemoveCheck"),
  );
  if (failed) return { fieldErrors: { code: [failed] } };

  const { error } = await supabase.auth.mfa.unenroll({ factorId: target.id });
  if (error) {
    logAuthError("mfaRemove", error);
    return { error: "We could not remove it. Please try again." };
  }
  redirect(`${SECURITY_PAGE}?result=removed`);
}

/**
 * Proves who is at the keyboard again before a sensitive step (the whole-account export). With
 * two-step verification: a fresh authenticator code. Without it: the password again. Either makes
 * the session carry a sign-in proof from this minute, which the database checks (app.recent_auth).
 */
export async function reauthenticateAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const next = safeNext(str(formData, "next"));
  const supabase = await createSupabaseServerClient();

  if (user.hasVerifiedFactor) {
    const parsed = totpCodeInput.safeParse({ code: str(formData, "code") });
    if (!parsed.success) return { fieldErrors: fieldErrorsOf(parsed.error) };
    const limited = await authRateLimitError("mfa", user.id);
    if (limited) return { error: limited };
    const failed = codeCheckError(
      await verifyWithAnyAuthenticator(supabase, user.id, parsed.data.code, "reauthMfa"),
    );
    if (failed) return { error: failed };
    redirect(next);
  }

  const password = signInInput.shape.password.safeParse(str(formData, "password"));
  if (!password.success) return { error: "Enter your password." };
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email;
  if (!email) return { error: "Sign in again with your password to continue." };
  const limited = await authRateLimitError("login-account", email);
  if (limited) return { error: limited };
  const { error } = await supabase.auth.signInWithPassword({ email, password: password.data });
  if (error) {
    if (error.code !== "invalid_credentials") logAuthError("reauth", error);
    return { error: "Incorrect password." };
  }
  redirect(next);
}
