"use client";

import { useEffect } from "react";
import {
  isStaleClientError,
  recoverFromStaleClient,
} from "@/lib/stale-client";

/**
 * Plain error boundary (2026-12-29): a raw red/technical error must
 * never reach the player or admin. Stale-build failures (old tab
 * after a deploy) auto-reload once; anything else shows a calm
 * message with a Refresh button.
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const stale = isStaleClientError(error);

  useEffect(() => {
    if (stale) recoverFromStaleClient(error);
  }, [error, stale]);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-navy px-6 text-center">
      <div className="max-w-sm">
        <h1 className="text-xl font-extrabold text-white">
          {stale ? "App updated" : "Something went wrong"}
        </h1>
        <p className="mt-2 text-sm font-semibold text-white/80">
          {stale
            ? "Refreshing to the new version…"
            : "Please refresh and try again. Your chat is safe."}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-5 rounded-full bg-emerald-500 px-6 py-2.5 text-sm font-extrabold text-white"
        >
          Refresh
        </button>
        {!stale ? (
          <button
            type="button"
            onClick={reset}
            className="ml-2 mt-5 rounded-full border border-white/25 px-6 py-2.5 text-sm font-extrabold text-white"
          >
            Try again
          </button>
        ) : null}
      </div>
    </main>
  );
}
