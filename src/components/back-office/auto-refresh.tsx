"use client";

import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";

const EVERY_MS = 60_000;
const KEY = "dashboard-auto-refresh"; // "off" on this device, or nothing
const CHANGED = "tillflow:auto-refresh";

const subscribe = (changed: () => void) => {
  window.addEventListener(CHANGED, changed);
  return () => window.removeEventListener(CHANGED, changed);
};
const isOn = () => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true; // storage blocked
  }
};

/**
 * Asks the server for the page again every minute, and when its tab comes back into view, so a
 * dashboard left open keeps up with the tills. Waits while somebody is using a form. Nothing is
 * announced, and the switch stops it (WCAG 2.2.2).
 */
export function AutoRefresh() {
  const router = useRouter();
  const on = useSyncExternalStore(subscribe, isOn, () => true);
  useEffect(() => {
    if (!on) return;
    let last = Date.now();
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (document.activeElement?.closest("form")) return;
      last = Date.now();
      router.refresh();
    };
    const back = () => {
      if (Date.now() - last > 5_000) refresh();
    };
    const timer = setInterval(refresh, EVERY_MS);
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [router, on]);

  return (
    <label className="flex min-h-12 items-center gap-3 self-start text-sm">
      <input
        type="checkbox"
        className="accent-primary size-5"
        checked={on}
        onChange={(e) => {
          try {
            localStorage.setItem(KEY, e.target.checked ? "on" : "off");
          } catch {
            // storage blocked: the switch cannot be remembered
          }
          window.dispatchEvent(new Event(CHANGED));
        }}
      />
      {t("dash.autoRefresh")}
    </label>
  );
}
