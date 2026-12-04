"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { nonEssentialCategories, type ConsentCategory } from "./categories";
import {
  CONSENT_COOKIE,
  CONSENT_MAX_AGE_SECONDS,
  bannerNeeded,
  hasConsent,
  parseConsent,
  serializeConsent,
  type Consent,
} from "./consent";

function readCookie(): Consent | null {
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${CONSENT_COOKIE}=`));
  return parseConsent(match?.slice(CONSENT_COOKIE.length + 1));
}

function save(choices: Consent["choices"]) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${CONSENT_COOKIE}=${serializeConsent(choices)}; Max-Age=${CONSENT_MAX_AGE_SECONDS}; Path=/; SameSite=Lax${secure}`;
  window.dispatchEvent(new Event("tf-consent"));
}

function useConsent(): { consent: Consent | null; ready: boolean } {
  const [state, setState] = useState<{ consent: Consent | null; ready: boolean }>({
    consent: null,
    ready: false,
  });
  useEffect(() => {
    const read = () => setState({ consent: readCookie(), ready: true });
    read();
    window.addEventListener("tf-consent", read);
    return () => window.removeEventListener("tf-consent", read);
  }, []);
  return state;
}

/** Renders children only once the visitor has said yes to the category. */
export function ConsentGate({
  category,
  children,
}: {
  category: ConsentCategory;
  children: ReactNode;
}) {
  const { consent, ready } = useConsent();
  return ready && hasConsent(consent, category) ? <>{children}</> : null;
}

/** Equal Accept all / Reject all. Shown only when a non-essential cookie exists and no answer is stored. */
export function CookieBanner() {
  const { consent, ready } = useConsent();
  const [reopened, setReopened] = useState(false);
  useEffect(() => {
    const open = () => setReopened(true);
    window.addEventListener("tf-consent-open", open);
    return () => window.removeEventListener("tf-consent-open", open);
  }, []);
  const visible = ready && (reopened || bannerNeeded(consent));
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  // Only a visitor who asked to change their choices has their focus moved here; a first-visit
  // banner must not steal it. While it is open the page gets bottom padding so it hides nothing.
  useEffect(() => {
    if (!visible || !ref.current) return;
    const el = ref.current;
    if (reopened) el.focus();
    const pad = () => {
      document.body.style.paddingBottom = `${el.offsetHeight}px`;
    };
    pad();
    const ro = new ResizeObserver(pad);
    ro.observe(el);
    return () => {
      ro.disconnect();
      document.body.style.paddingBottom = "";
    };
  }, [visible, reopened]);
  useEffect(() => {
    const open = () => {
      opener.current = document.activeElement;
    };
    window.addEventListener("tf-consent-open", open, true);
    return () => window.removeEventListener("tf-consent-open", open, true);
  }, []);

  if (!visible) return null;
  const answer = (value: boolean) => {
    save(Object.fromEntries(nonEssentialCategories().map((c) => [c, value])));
    const back = reopened ? opener.current : null;
    setReopened(false);
    if (back instanceof HTMLElement) requestAnimationFrame(() => back.focus());
  };
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="region"
      aria-label={t("consent.region")}
      onKeyDown={(e) => {
        if (e.key === "Escape" && reopened) {
          setReopened(false);
          if (opener.current instanceof HTMLElement) opener.current.focus();
        }
      }}
      className="bg-background fixed inset-x-0 bottom-0 z-50 border-t-2 p-4 outline-none focus-visible:ring-2"
    >
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3">
        <p className="flex-1 text-sm">
          {t("consent.text", { list: nonEssentialCategories().join(", ") })}{" "}
          <Link href="/cookies" className="underline underline-offset-4">
            {t("consent.policy")}
          </Link>
          .
        </p>
        <Button type="button" variant="outline" className="h-12" onClick={() => answer(false)}>
          {t("consent.reject")}
        </Button>
        <Button type="button" variant="outline" className="h-12" onClick={() => answer(true)}>
          {t("consent.accept")}
        </Button>
      </div>
    </div>
  );
}

/** Footer link that reopens the choices. */
export function CookieSettingsButton() {
  if (nonEssentialCategories().length === 0) return null;
  return (
    <button
      type="button"
      className="underline underline-offset-4"
      onClick={() => window.dispatchEvent(new Event("tf-consent-open"))}
    >
      {t("consent.settings")}
    </button>
  );
}
