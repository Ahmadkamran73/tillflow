import type { Metadata } from "next";
import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { isGoogleAuthEnabled } from "@/lib/auth";
import { signInWithGoogleAction, signUpAction } from "@/lib/auth/actions";
import { AuthForm } from "../_components/auth-form";

export const metadata: Metadata = { title: "Create account · Tillflow POS" };

const BENEFITS = [
  "14 days free, no card needed",
  "Irish VAT rates built in",
  "Keeps selling when you are offline",
] as const;

export default function SignUpPage() {
  return (
    <>
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
        <ul className="text-muted-foreground flex flex-col gap-1.5 text-sm">
          {BENEFITS.map((b) => (
            <li key={b} className="flex items-center gap-2">
              <CheckIcon aria-hidden className="text-ember size-4 shrink-0" />
              {b}
            </li>
          ))}
        </ul>
      </div>
      <AuthForm
        action={signUpAction}
        submitLabel="Create account"
        checkboxes={[
          {
            name: "acceptTerms",
            label: (
              <>
                I accept the{" "}
                <Link href="/terms" className="underline underline-offset-4">
                  Terms of Service
                </Link>{" "}
                and have read the{" "}
                <Link href="/privacy" className="underline underline-offset-4">
                  Privacy Policy
                </Link>
                .
              </>
            ),
          },
        ]}
        fields={[
          { name: "businessName", label: "Business name", autoComplete: "organization" },
          { name: "email", label: "Email", type: "email", autoComplete: "email" },
          {
            name: "password",
            label: "Password",
            type: "password",
            autoComplete: "new-password",
            hint: "At least 10 characters with upper-case, lower-case and a number.",
          },
        ]}
      />

      {isGoogleAuthEnabled() ? (
        <form action={signInWithGoogleAction}>
          <Button type="submit" variant="outline" className="h-12 w-full">
            Continue with Google
          </Button>
        </form>
      ) : null}

      <p className="text-sm">
        Already have an account?{" "}
        <Link href="/login" className="underline underline-offset-4">
          Log in
        </Link>
      </p>
    </>
  );
}
