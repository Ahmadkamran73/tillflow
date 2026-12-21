/** Public base URL of the app, no trailing slash. */
export const appUrl = () =>
  (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");

export const billingPage = (orgId: string) => `${appUrl()}/o/${orgId}/billing`;
