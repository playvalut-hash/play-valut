"use client";

import { useMemo, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  ChevronRightIcon,
  FlameIcon,
  SearchIcon,
  SparklesIcon,
} from "@/components/icons";
import { type Branding } from "../../_branding";
import { resolveGameIconUrl } from "@/lib/game-icon";
import {
  getLobby,
  getServerLobby,
  setLobby,
  subscribeLobby,
} from "./_lobby-store";
import { gameGradient } from "./_types";
import type { TileData } from "./page";

/** How many games carry the HOT badge: the best signup bonuses. */
const HOT_COUNT = 4;

function GameTile({
  tile,
  isPaid,
  hot,
  eager,
}: {
  tile: TileData;
  isPaid: boolean;
  hot: boolean;
  eager: boolean;
}) {
  const { game, accountStatus } = tile;
  const [c1, c2] = gameGradient(game.id);
  const paidRegular = accountStatus === "active" && isPaid;
  const badgePct = paidRegular ? game.reg_bonus_pct : game.first_bonus_pct;
  const iconUrl = resolveGameIconUrl(
    game.icon_path,
    game.custom_icon_path ?? null,
  );

  return (
    <Link
      href={`/app/game/${game.id}`}
      className="pv-tile group block w-full overflow-hidden rounded-2xl border border-line bg-surface-card text-ink active:scale-[0.98]"
      aria-label={`${game.name}, ${accountStatus ? "account ready" : "get an account"}`}
    >
      <span
        className="pv-tile-art relative block aspect-square w-full overflow-hidden"
        style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
      >
        {iconUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={iconUrl}
            alt={`${game.name} official game artwork`}
            width={256}
            height={256}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className="absolute inset-0 block h-full w-full object-cover"
          />
        ) : (
          <span
            aria-hidden
            className="absolute inset-0 flex items-center justify-center font-display text-5xl font-extrabold text-white/30"
          >
            {game.name.charAt(0).toUpperCase()}
          </span>
        )}
        <span className="absolute right-2 top-2 flex flex-col items-end gap-1">
          {badgePct ? (
            <span className="rounded-full bg-gold px-2 py-0.5 text-[11px] font-extrabold text-gold-ink shadow-md shadow-black/30">
              {badgePct}%
            </span>
          ) : null}
          {hot ? (
            <span className="flex items-center gap-0.5 rounded-full bg-[#c8372d] px-2 py-0.5 text-[10px] font-extrabold text-white shadow-md shadow-black/30">
              <FlameIcon className="h-3 w-3" />
              HOT
            </span>
          ) : null}
        </span>
        {accountStatus ? (
          <span className="absolute bottom-2 left-2 rounded-full bg-[#041f17]/90 px-2 py-0.5 text-[10px] font-bold text-[#7fe0ae]">
            {accountStatus === "active" ? "Account ready" : "Activating…"}
          </span>
        ) : null}
      </span>
      <span className="flex items-center gap-1 py-2.5 pl-3 pr-2">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold leading-tight text-text-primary">
            {game.name}
          </span>
          <span className="mt-0.5 block truncate text-[11px] font-medium text-text-muted">
            Reload +{game.reg_bonus_pct}%
          </span>
        </span>
        <ChevronRightIcon className="h-4 w-4 shrink-0 text-gold" />
      </span>
    </Link>
  );
}

export default function GameGrid({
  branding,
  tiles,
  isPaid,
  hasAccount,
}: {
  branding: Branding;
  tiles: TileData[];
  isPaid: boolean;
  /** The player already holds at least one game account. */
  hasAccount: boolean;
}) {
  const { query, tab } = useSyncExternalStore(
    subscribeLobby,
    getLobby,
    getServerLobby,
  );

  const hotIds = useMemo(() => {
    const ranked = tiles
      .filter((t) => t.game.first_bonus_pct > 0)
      .sort((a, b) => b.game.first_bonus_pct - a.game.first_bonus_pct);
    return new Set(ranked.slice(0, HOT_COUNT).map((t) => t.game.id));
  }, [tiles]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tiles.filter(
      (t) =>
        (tab === "all" || hotIds.has(t.game.id)) &&
        (!q ||
          t.game.name.toLowerCase().includes(q) ||
          (t.game.category ?? "").toLowerCase().includes(q)),
    );
  }, [tiles, query, tab, hotIds]);

  return (
    <div className="px-4 pt-4 md:pt-6">
      {/* Hero: brand artwork behind one line and one action */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-bg-2 shadow-[0_14px_36px_rgba(0,0,0,0.3)]">
        {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP srcset */}
        <img
          src="/login-bg-640.webp"
          srcSet="/login-bg-640.webp 640w, /login-bg-1024.webp 1024w"
          sizes="(min-width: 1024px) 700px, 100vw"
          alt=""
          width={1024}
          height={576}
          fetchPriority="high"
          className="absolute bottom-0 right-0 h-[155%] w-full object-cover object-[62%_100%] sm:h-full sm:w-3/4 sm:object-[50%_72%]"
        />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,#0b0e14_12%,rgba(11,14,20,0.82)_45%,rgba(11,14,20,0.1)_100%)] sm:bg-[linear-gradient(90deg,#0b0e14_28%,rgba(11,14,20,0.75)_52%,rgba(11,14,20,0)_100%)]" />
        <div className="relative max-w-[17rem] px-5 py-6 sm:max-w-sm sm:px-8 sm:py-9">
          <h1 className="font-display text-2xl font-extrabold leading-tight text-white sm:text-[32px]">
            Welcome to {branding.brand_name}
          </h1>
          <p className="mt-1.5 text-sm text-text-secondary">
            {hasAccount
              ? "Your game logins are ready to play."
              : "Get your game login from live support."}
          </p>
          {/* Players with an account go to their games; new players go
              to support chat to get set up. */}
          <Link
            href={hasAccount ? "/app/accounts" : "/app/chat"}
            className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-full bg-gold px-6 text-sm font-bold text-gold-ink transition hover:brightness-110"
          >
            Play now
            <ArrowRightIcon className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* Phone search (tablet and desktop search lives in the top bar) */}
      <label className="mt-4 flex h-12 items-center gap-3 rounded-2xl border border-line bg-surface-input px-4 transition focus-within:border-gold/60 md:hidden">
        <span className="sr-only">Search games</span>
        <SearchIcon className="h-5 w-5 shrink-0 text-text-muted" />
        <input
          type="search"
          placeholder="Search games"
          value={query}
          onChange={(e) => setLobby({ query: e.target.value })}
          className="w-full min-w-0 bg-transparent text-base text-text-primary placeholder:text-text-muted focus:outline-none"
        />
      </label>

      <Link
        href="/app/explore"
        className="mt-4 flex min-h-[60px] items-center gap-3 rounded-2xl border border-line bg-surface-card px-4 py-3 transition hover:border-gold/50"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
          <SparklesIcon className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-text-primary">
            Promotions and rewards
          </span>
          <span className="block text-xs text-text-secondary">
            Announcements and your promo code
          </span>
        </span>
        <ChevronRightIcon className="h-5 w-5 shrink-0 text-text-muted" />
      </Link>

      <section id="games" aria-label="Games" className="scroll-mt-20">
        <div className="mt-6 flex items-center gap-2">
          <h2 className="mr-auto text-lg font-bold text-text-primary">
            Games
            <span className="ml-2 text-sm font-semibold text-text-muted">
              {filtered.length}
            </span>
          </h2>
          {(["all", "hot"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              aria-label={id === "hot" ? "Hot" : "All"}
              onClick={() => setLobby({ tab: id })}
              className={`flex h-10 items-center gap-1.5 rounded-full border px-4 text-[13px] font-bold transition-colors ${
                tab === id
                  ? "border-gold bg-gold text-gold-ink"
                  : "border-line bg-surface-card text-text-secondary hover:text-text-primary"
              }`}
            >
              {id === "hot" ? <FlameIcon className="h-4 w-4" /> : null}
              {id === "all" ? "All" : "Hot"}
            </button>
          ))}
        </div>
        {filtered.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-line bg-surface-card p-8 text-center text-sm text-text-secondary">
            {query ? `No games match “${query}”.` : "No games here yet."}
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] md:gap-4">
            {filtered.map((tile, i) => (
              <GameTile
                key={tile.game.id}
                tile={tile}
                isPaid={isPaid}
                hot={hotIds.has(tile.game.id)}
                eager={i < 4}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
