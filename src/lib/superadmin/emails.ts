/**
 * The /superadmin email allowlist. FAIL CLOSED: an unset, empty or unreadable list allows nobody.
 * Entries are comma-separated and must be whole addresses: a wildcard or a bare domain is dropped,
 * never widened. Being listed is not enough on its own: `requireSuperadmin` also needs a
 * platform_admins row and a two-step session.
 */
const ADDRESS = /^[^\s@,*]+@[^\s@,*]+\.[^\s@,*]+$/;

/** Reads SUPERADMIN_EMAILS. `email` must be the login's CONFIRMED address, from the auth server. */
export function superadminEmailAllowed(
  email: string | null | undefined,
  raw = process.env.SUPERADMIN_EMAILS,
): boolean {
  const mine = email?.trim().toLowerCase();
  if (!mine || !raw) return false;
  return raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .some((e) => ADDRESS.test(e) && e === mine);
}
