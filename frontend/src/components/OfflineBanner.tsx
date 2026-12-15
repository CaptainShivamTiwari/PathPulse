"use client";

import { useEffect, useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

export interface OfflineBannerProps {
  lastVerifiedDate: string | null;
}

function subscribeOnlineStatus(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function getOnlineSnapshot(): boolean {
  return navigator.onLine;
}

function getOnlineServerSnapshot(): boolean {
  return true;
}

export function OfflineBanner({ lastVerifiedDate }: OfflineBannerProps) {
  const isOnline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getOnlineServerSnapshot
  );

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !window.isSecureContext
    ) {
      return;
    }

    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => {
        // Fail silently in unsupported or restricted contexts without console errors.
      });
  }, []);

  if (isOnline) {
    return null;
  }

  return (
    <section
      role="status"
      aria-live="polite"
      aria-label="Offline cached view notice"
      data-testid="offline-banner"
      className="border-b border-slate-700 bg-slate-900 px-4 py-2.5 text-white sm:px-6"
    >
      <div className="mx-auto flex max-w-7xl items-center gap-2.5 text-xs sm:text-sm">
        <WifiOff
          className="h-4 w-4 shrink-0 text-sky-300"
          aria-hidden="true"
        />
        <p className="font-medium">
          Offline — showing last cached view (verified{" "}
          <span className="font-semibold text-sky-200">
            {lastVerifiedDate ?? "date unavailable"}
          </span>
          ).
        </p>
      </div>
    </section>
  );
}
