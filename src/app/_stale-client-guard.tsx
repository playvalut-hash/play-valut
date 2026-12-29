"use client";

import { useEffect, useState } from "react";
import {
  isStaleClientError,
  recoverFromStaleClient,
} from "@/lib/stale-client";

/**
 * Stale-client guard (2026-12-29): mounted once in the root layout.
 *
 * 1. Any uncaught stale-build failure (Server Action id from the
 *    previous deploy, old lazy chunk) shows a plain "App updated"
 *    toast and reloads once — the raw Next error never reaches the
 *    player/admin. Catch blocks that handle their own errors use
 *    reportActionError() from lib/stale-client for the same rule.
 * 2. Service-worker update prompt: when a new SW finishes installing
 *    while an old one controls the page, offer a tap-to-refresh bar
 *    instead of silently running the old build until next launch.
 *    Registration itself stays where it was (player notify setup /
 *    admin shell); this only observes an existing registration.
 */
export default function StaleClientGuard() {
  const [notice, setNotice] = useState<string | null>(null);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    function onError(event: ErrorEvent) {
      const err = event.error ?? event.message;
      if (!isStaleClientError(err)) return;
      event.preventDefault();
      setNotice(recoverFromStaleClient(err));
    }
    function onRejection(event: PromiseRejectionEvent) {
      if (!isStaleClientError(event.reason)) return;
      event.preventDefault();
      setNotice(recoverFromStaleClient(event.reason));
    }
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);

    let registration: ServiceWorkerRegistration | null = null;
    let onUpdateFound: (() => void) | null = null;
    let onVisible: (() => void) | null = null;
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistration("/")
        .then((reg) => {
          if (!reg) return;
          registration = reg;
          // A worker already waiting (installed before this page
          // opened) means a new build is ready right now.
          if (reg.waiting && navigator.serviceWorker.controller) {
            setUpdateReady(true);
          }
          onUpdateFound = () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener("statechange", () => {
              // New build installed while the old one still controls
              // this page: prompt, never force a mid-chat reload.
              if (
                installing.state === "installed" &&
                navigator.serviceWorker.controller
              ) {
                setUpdateReady(true);
              }
            });
          };
          reg.addEventListener("updatefound", onUpdateFound);
          // Long-lived installed app: check for a new build when it
          // comes back to the foreground.
          onVisible = () => {
            if (document.visibilityState === "visible") {
              void reg.update().catch(() => {});
            }
          };
          document.addEventListener("visibilitychange", onVisible);
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      if (registration && onUpdateFound) {
        registration.removeEventListener("updatefound", onUpdateFound);
      }
      if (onVisible) {
        document.removeEventListener("visibilitychange", onVisible);
      }
    };
  }, []);

  if (!notice && !updateReady) return null;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-20 z-[90] flex justify-center px-4"
    >
      <div className="flex items-center gap-3 rounded-full border border-white/15 bg-[#101828] px-4 py-2 text-sm font-bold text-white shadow-2xl">
        <span>{notice ?? "New version available."}</span>
        {updateReady && !notice ? (
          <>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-full bg-emerald-500 px-3 py-1 text-sm font-extrabold text-white"
            >
              Update
            </button>
            <button
              type="button"
              aria-label="Dismiss update notice"
              onClick={() => setUpdateReady(false)}
              className="px-1 text-white/70"
            >
              ✕
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
