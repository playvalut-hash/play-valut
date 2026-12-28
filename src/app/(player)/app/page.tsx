import { createClient, getCurrentUser } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getBranding } from "../../_branding-server";
import { tileBonusText } from "@/lib/utils";
import GameGrid from "./_game-grid";
import type { Game } from "./_types";
import {
  GAMES_LIST_COLUMNS,
  GAMES_LIST_COLUMNS_WITH_CUSTOM,
} from "./_types";

export interface TileData {
  game: Game;
  accountStatus: "creating" | "active" | null;
  bonusText: string;
}

/**
 * Games catalog cache (2026-12-27 speed): the lobby list is the
 * same for every player and changes rarely; a 30s in-memory copy
 * (catalog stale <=60s was already accepted) removes one DB round
 * trip from every home load. Accounts/tags stay live per player.
 */
let gamesCache: { at: number; games: Game[] } | null = null;
let gamesInFlight: Promise<Game[]> | null = null;

async function getGamesCatalog(): Promise<Game[]> {
  if (gamesCache && performance.now() - gamesCache.at < 30_000) {
    return gamesCache.games;
  }
  if (gamesInFlight) return gamesInFlight;
  gamesInFlight = (async () => {
    const service = createServiceClient();
    const run = (cols: string) =>
      service
        .from("games")
        .select(cols)
        .eq("is_active", true)
        .order("sort_order", { ascending: true });
    // Retry without custom_icon_path when migration 0024 has not
    // run yet, so the deploy never breaks on the old DB.
    let res = await run(GAMES_LIST_COLUMNS_WITH_CUSTOM);
    if (res.error && /custom_icon_path/.test(res.error.message ?? "")) {
      res = await run(GAMES_LIST_COLUMNS);
    }
    const games = (res.data ?? []) as unknown as Game[];
    if (!res.error) gamesCache = { at: performance.now(), games };
    return games;
  })().finally(() => {
    gamesInFlight = null;
  });
  return gamesInFlight;
}

/** Home lobby: games grid, search, account-ready tags, bonus lines (F3, F4). */
export default async function HomePage() {
  const supabase = await createClient();

  const [branding, user, games] = await Promise.all([
    getBranding(),
    getCurrentUser(),
    getGamesCatalog(),
  ]);

  let accounts: Array<{ game_id: string; status: "creating" | "active" }> = [];
  let isPaid = false;
  if (user) {
    // Accounts + tags in parallel (were sequential).
    const service = createServiceClient();
    const [{ data: accData }, { data: tagData }] = await Promise.all([
      supabase.from("game_accounts").select("game_id, status").eq("player_id", user.id),
      service.from("player_tags").select("tag").eq("player_id", user.id),
    ]);
    accounts = (accData ?? []) as unknown as typeof accounts;
    isPaid = ((tagData ?? []) as Array<{ tag: string }>).some(
      (t) => t.tag === "paid",
    );
  }

  const tiles: TileData[] = games.map((game) => {
    const account = accounts.find((a) => a.game_id === game.id) ?? null;
    return {
      game,
      accountStatus: account ? account.status : null,
      // R3: signup bonus hidden for Paid + Active. R4: bonus text on tiles only.
      bonusText: tileBonusText(
        { signupBonusPct: game.first_bonus_pct, reloadBonusPct: game.reg_bonus_pct },
        { onTile: true, isPaid, isActive: account?.status === "active" },
      ),
    };
  });

  return <GameGrid branding={branding} tiles={tiles} isPaid={isPaid} hasAccount={accounts.length > 0} />;
}
