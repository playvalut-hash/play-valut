"use client";

import { useState } from "react";

import type { AdminInfo } from "../../../_actions";
import { runStorageCleanup } from "../../../_actions";
import { reportActionError } from "@/lib/stale-client";

type Result = {
  orphans: number;
  capped: boolean;
};

/** Manual storage cleanup (v2 Phase 1, audit H7). */
export default function StorageManager({ admin }: { admin: AdminInfo }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function onRun() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await runStorageCleanup(admin.id));
    } catch (e) {
      setError(reportActionError(e, "Cleanup failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-thin-scroll min-h-0 flex-1 overflow-y-auto p-4">
      <div className="mx-auto max-w-xl">
        <h1 className="text-lg font-bold text-text-primary">Storage</h1>
        <p className="mt-1 text-xs leading-relaxed text-text-secondary">
          Screenshots live in the private screenshots bucket. Payment and
          deposit screenshots and chat images are kept{" "}
          <span className="font-semibold text-text-primary">forever</span>{" "}
          until an admin clears that customer&apos;s history or deletes the
          customer — nothing deletes them automatically.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-text-secondary">
          Run cleanup below to remove only orphaned screenshots left
          behind by older clears and deletes (objects with no deposit or
          chat message pointing at them). Referenced screenshots are
          never touched.
        </p>

        <div className="mt-4 rounded-xl border border-surface-border bg-surface-card p-4">
          <button
            type="button"
            onClick={() => void onRun()}
            disabled={busy}
            className="admin-focus rounded-md bg-gold px-4 py-2 text-sm font-bold text-gold-ink transition hover:brightness-110 disabled:opacity-40"
          >
            {busy ? "Cleaning…" : "Run cleanup"}
          </button>
          {error && (
            <p className="mt-3 text-xs font-semibold text-error">{error}</p>
          )}
          {result && (
            <div className="mt-3 space-y-1 text-xs text-text-secondary">
              <p>
                Orphaned screenshots deleted:{" "}
                <span className="font-semibold text-text-primary">
                  {result.orphans}
                </span>
              </p>
              {result.capped && (
                <p className="font-semibold text-gold">
                  The run hit its safety cap — run cleanup again to continue.
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-4 rounded-xl border border-surface-border bg-surface-card p-4">
          <h2 className="text-sm font-bold text-text-primary">
            Database backup
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-text-secondary">
            One JSON file with every registered customer (name + email),
            all game accounts, and the last 10 days of chat, deposits and
            screenshots (signed links, valid 1 hour). Keep it somewhere
            safe, e.g. Google Drive. Game passwords stay encrypted.
          </p>
          <a
            href="/api/backup/export"
            download
            className="admin-focus mt-3 inline-block rounded-md bg-gold px-4 py-2 text-sm font-bold text-gold-ink transition hover:brightness-110"
          >
            Download backup now
          </a>
        </div>
      </div>
    </div>
  );
}
