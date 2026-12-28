"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Clear-history live sync (user rule, 2026-12-27): when support
 * clears a player's history, every player screen must empty at once
 * — chat, accounts, wallet, home — with no manual refresh. Chat and
 * accounts handle their own rows locally; this shell-level watcher
 * refreshes the server-rendered pages (home owned-game state,
 * wallet deposits, menu counts) when any of the player's history
 * rows are DELETED. Debounced: a full clear fires many delete
 * events, they collapse into one refresh. Renders nothing.
 */
export default function HistoryLiveSync({
  playerId,
}: {
  playerId: string | null;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!playerId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const channels: Array<{ unsubscribe: () => void }> = [];

    const scheduleRefresh = () => {
      if (cancelled || timer) return;
      timer = setTimeout(() => {
        timer = null;
        if (!cancelled) router.refresh();
      }, 300);
    };

    async function setup() {
      try {
        const { createClient } = await import("@/lib/supabase/client");
        const supabase = createClient();
        for (const table of ["chat_messages", "game_accounts", "deposits"]) {
          channels.push(
            supabase
              .channel(`history-clear:${table}:${playerId}`)
              .on(
                "postgres_changes",
                {
                  event: "DELETE",
                  schema: "public",
                  table,
                  filter: `player_id=eq.${playerId}`,
                },
                scheduleRefresh,
              )
              .subscribe() as unknown as { unsubscribe: () => void },
          );
        }
      } catch {
        // Realtime unavailable — chat/accounts polls still cover
        // their own screens; other pages refresh on navigation.
      }
    }
    const setupTimer = setTimeout(() => void setup(), 1800);

    return () => {
      cancelled = true;
      clearTimeout(setupTimer);
      if (timer) clearTimeout(timer);
      for (const channel of channels) channel.unsubscribe();
    };
  }, [playerId, router]);

  return null;
}
