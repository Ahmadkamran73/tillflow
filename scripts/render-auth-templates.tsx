/**
 * Renders the Supabase Auth email templates from the same React templates the app uses, so the
 * "confirm your email" message matches every other Tillflow email. Supabase fills in the
 * {{ .SiteURL }} and {{ .TokenHash }} placeholders itself.
 *
 *   pnpm exec tsx scripts/render-auth-templates.tsx
 *
 * Local Supabase reads supabase/templates/confirmation.html (config.toml). Hosted projects do NOT
 * read the file: paste the same HTML into Authentication > Email Templates > Confirm signup in each
 * project (staging and production), with the subject "Confirm your Tillflow account".
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@react-email/render";
import { verifyEmail } from "../src/lib/email/templates/account";

async function main() {
  // The app's own callback (src/app/auth/callback), not {{ .ConfirmationURL }}: it verifies the token
  // hash itself. Keep this link identical to what the old template used.
  const confirmUrl = "{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email&next=/o";
  const html = await render(verifyEmail.render({ confirmUrl }));
  writeFileSync(join(process.cwd(), "supabase", "templates", "confirmation.html"), html, "utf8");
  console.log("wrote supabase/templates/confirmation.html");
}

void main();
