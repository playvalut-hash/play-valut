"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AccountRow from "./_account-row";
import type { GameAccount } from "../_types";

/**
 * Live account list (user rule, 2026-12-23): when support resets or
 * edits a game password, this page must show the new one directly —
 * no hard refresh. Realtime on the player's game_accounts rows plus
 * a focus refetch for anything realtime misses. The nonce tells each
 * row to drop its cached password and refetch if it is showing.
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
            bump,
          )
          .subscribe() as unknown as { unsubscribe: () => void };
      } catch {
        // realtime unavailable — focus refetch still covers
      }
    }
    void setup();

    const onVisible = () => {
      if (document.visibilityState === "visible") bumpNonceOnly();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      channel?.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [playerId, router]);

  return (
    <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4 pb-6">
      {accounts.map((account) => (
        <AccountRow
          key={account.id}
          account={account}
          refreshNonce={refreshNonce}
        />
      ))}
    </div>
  );
}
