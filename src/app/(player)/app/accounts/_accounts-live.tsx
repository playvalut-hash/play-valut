"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GamepadIcon } from "@/components/icons";
import AccountRow from "./_account-row";
import type { GameAccount } from "../_types";

/**
 * Live account list (user rule, 2026-12-23): when support resets or
 * edits a game password, this page must show the new one directly —
 * no hard refresh. Realtime on the player's game_accounts rows plus
 * a focus refetch for anything realtime misses. The nonce tells each
 * row to drop its cached password and refetch if it is showing.
 *
 * Clear history (2026-12-27) deletes every game account: DELETE
 * events drop each card locally the instant they arrive (empty state
 * shows when the last one goes), and a 5s router-refresh poll is the
 * safety net if a delete event is ever missed.
 */
export default function AccountsLive({
  playerId,
  accounts,
}: {
  playerId: string;
  accounts: GameAccount[];
}) {
  const router = useRouter();
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const visibleAccounts = accounts.filter((a) => !deletedIds.has(a.id));

  useEffect(() => {
    let cancelled = false;
    let channel: { unsubscribe: () => void } | null = null;

    // Realtime change: full refresh. Focus return: only the nonce
    // (password refetch) — a router.refresh() on every tab focus
    // made the page feel like it reloads constantly.
    const bump = () => {
      if (cancelled) return;
      setRefreshNonce((n) => n + 1);
      router.refresh();
    };
    const bumpNonceOnly = () => {
      if (cancelled) return;
      setRefreshNonce((n) => n + 1);
    };

    async function setup() {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        channel = supabase
          .channel(`my-accounts:${playerId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "game_accounts",
              filter: `player_id=eq.${playerId}`,
            },
            (payload) => {
              if (payload.eventType === "DELETE") {
                const deletedId = (payload.old as { id?: string } | null)?.id;
                if (deletedId && !cancelled) {
                  setDeletedIds((prev) => new Set(prev).add(deletedId));
                }
              }
              bump();
            },
          )
          .subscribe() as unknown as { unsubscribe: () => void };
      } catch {
        // realtime unavailable — poll/focus refetch still covers
      }
    }
    void setup();

    // Safety net for a missed DELETE (clear history): server truth
    // within 5 seconds, no manual refresh.
    const poll = setInterval(() => {
      if (!cancelled) router.refresh();
    }, 5000);

    const onVisible = () => {
      if (document.visibilityState === "visible") bumpNonceOnly();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      clearInterval(poll);
      channel?.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [playerId, router]);

  if (visibleAccounts.length === 0) {
    return (
      <div className="mt-8 flex flex-col items-center rounded-2xl border border-surface-border bg-surface-card p-8 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gold/15 text-gold">
          <GamepadIcon className="h-7 w-7" />
        </span>
        <p className="mt-4 font-bold text-text-primary">No accounts yet</p>
        <p className="mt-1 text-sm text-text-secondary">
          Pick a game from the lobby and tap “Generate my account”.
        </p>
        <Link
          href="/app"
          className="mt-5 rounded-xl bg-gold px-6 py-3 text-sm font-bold text-gold-ink transition hover:brightness-110"
        >
          Browse games
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4 pb-6">
      {visibleAccounts.map((account) => (
        <AccountRow
          key={account.id}
          account={account}
          refreshNonce={refreshNonce}
        />
      ))}
    </div>
  );
}
