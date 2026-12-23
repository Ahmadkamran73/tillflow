// Server-side auth API for the rest of the app. Import from "@/lib/auth", never from a provider SDK.
// Server actions live in "@/lib/auth/actions"; pure helpers in "./schemas" and "./redirect".
export {
  authorizeApi,
  getAuthUser,
  listAuthenticators,
  provisionOrganisation,
  requireBackOffice,
  requireRole,
  requireSuperadmin,
  requireUser,
} from "./session";
export type { ApiAuth, Authenticator, AuthUser, Membership } from "./session";
export { createSupabaseServerClient } from "./server";
export { appRedirect, isGoogleAuthEnabled } from "./config";
export { roles } from "./schemas";
export type { Role } from "./schemas";
