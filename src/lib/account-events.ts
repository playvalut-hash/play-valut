import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Permanent created/deleted log for game accounts (migration 0034),
 * read by the admin Sheet Log. Best-effort by design: pre-migration
 * the table does not exist and every call quietly no-ops — account
 * creation/deletion must never break because logging failed.
 * Snapshot names survive player deletion.
 */
export async function logAccountEvent(
  client: SupabaseClient,
  entry: {
    playerId: string | null;
    playerName: string;
    playerEmail: string | null;
    gameId: string | null;
    gameName: string;
    username: string;
    event: "created" | "deleted";
  },
): Promise<void> {
  try {
    await client.from("account_events").insert({
      player_id: entry.playerId,
      player_name: entry.playerName,
      player_email: entry.playerEmail,
      game_id: entry.gameId,
      game_name: entry.gameName,
      username: entry.username,
      event: entry.event,
    });
  } catch {
    // Pre-migration or transient — never break the account action.
  }
}

/**
 * Log 'deleted' events for the game accounts a player currently has.
 * Call BEFORE deleting those rows (or the player, whose auth delete
 * cascades them). `createdBefore` scopes the log to a partial clear —
 * only accounts older than the cutoff are about to be deleted, so only
 * those get a deleted event. Returns how many accounts were in scope
 * (0 on a logging failure, which never breaks the caller).
 */
export async function logPlayerAccountsDeleted(
  client: SupabaseClient,
  playerId: string,
  opts: { markerIfEmpty?: boolean; createdBefore?: string } = {},
): Promise<number> {
  try {
    let accountsQuery = client
      .from("game_accounts")
      .select("username, game_id")
      .eq("player_id", playerId);
    if (opts.createdBefore) {
      accountsQuery = accountsQuery.lt("created_at", opts.createdBefore);
    }
    const [{ data: player }, { data: accounts }] = await Promise.all([
      client
        .from("players")
        .select("display_name, email")
        .eq("id", playerId)
        .maybeSingle(),
      accountsQuery,
    ]);
    const rows = (accounts ?? []) as Array<{
      username: string;
      game_id: string;
    }>;
    if (rows.length === 0) {
      // Manual player deletion with no game accounts still leaves a
      // marker row, so the deletion shows in the Sheet Log (user,
      // 2026-12-24). The guest sweep does NOT pass this flag — every
      // expired guest would flood the log.
      if (opts.markerIfEmpty) {
        const p0 = player as {
          display_name: string | null;
          email: string | null;
        } | null;
        await client.from("account_events").insert({
          player_id: playerId,
          player_name: p0?.display_name ?? "Player",
          player_email: p0?.email ?? null,
          game_id: null,
          game_name: "—",
          username: "—",
          event: "deleted",
        });
      }
      return 0;
    }
    const gameIds = [...new Set(rows.map((r) => r.game_id))];
    const { data: games } = await client
      .from("games")
      .select("id, name")
      .in("id", gameIds);
    const gameMap = new Map(
      ((games ?? []) as Array<{ id: string; name: string }>).map(
        (g) => [g.id, g.name] as const,
      ),
    );
    const p = player as {
      display_name: string | null;
      email: string | null;
    } | null;
    await client.from("account_events").insert(
      rows.map((r) => ({
        player_id: playerId,
        player_name: p?.display_name ?? "Player",
        player_email: p?.email ?? null,
        game_id: r.game_id,
        game_name: gameMap.get(r.game_id) ?? r.game_id,
        username: r.username,
        event: "deleted",
      })),
    );
    return rows.length;
  } catch {
    // Best-effort, same as logAccountEvent.
    return 0;
  }
}
