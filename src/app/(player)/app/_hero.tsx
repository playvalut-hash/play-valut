"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  FlameIcon,
  ShieldIcon,
  VolumeIcon,
  VolumeOffIcon,
} from "@/components/icons";
import { splitHeadline, type HeroConfig } from "@/lib/hero";
import { resolveGameIconUrl } from "@/lib/game-icon";
import {
  setHeroMusicVolume,
  startHeroMusic,
  stopHeroMusic,
} from "@/lib/hero-music";
import { heroGameTap } from "./_actions";
import { gameGradient } from "./_types";
import type { TileData } from "./page";

/**
 * Player-home hero, jackpotslots-style (2026-12-28), one by one:
 * 1. Top promo ticker — admin lines move horizontally, exact text,
 *    speaker button mutes/unmutes the admin-chosen background music.
 * 2. Rotating headline — 5 built-in variations, admin-editable,
 *    last word in accent, trust chips under it.
 * 3. Games marquee — every admin-added game drifts slowly, hover
 *    (or touch-hold / keyboard focus) pauses, tap lands in chat
 *    with "Hi, I want a <game> account please" / "I want to play
 *    <game>" (heroGameTap reuses Generate / Play Again exactly).
 * 4. Bottom offers/winners ticker — admin lines, exact text.
 * All motion is CSS transform on a duplicated track; marquees
 * pause offscreen, on hidden tab, on hover and for reduced
 * motion. No extra queries — config rides the branding row.
 * Panel backdrop is the same Play Valut casino artwork as the
 * login screen, pre-sized WebP (640/1024/1600) so each screen
 * downloads only what it needs, behind a dark overlay that
 * keeps the bold white text readable.
 */

function useMarqueePause() {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let onScreen = true;
    const apply = () => setPaused(!onScreen || document.hidden);
    const io = new IntersectionObserver(
      (entries) => {
        onScreen = entries[0]?.isIntersecting ?? true;
        apply();
      },
      { threshold: 0.05 },
    );
    io.observe(el);
    document.addEventListener("visibilitychange", apply);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", apply);
    };
  }, []);
  return { ref, paused };
}

function Marquee({
  duration,
  className = "",
  children,
  label,
}: {
  duration: number;
  className?: string;
  /** Render prop: the duplicate half renders with duplicate=true so
      its images can all stay lazy — only the first copy may load
      eagerly (speed 2026-12-28: 18 games x marquee+duplicate+grid
      was 54 img elements, 16 of them eager, fighting the hero). */
  children: (duplicate: boolean) => React.ReactNode;
  label: string;
}) {
  const { ref, paused } = useMarqueePause();
  return (
    <div
      ref={ref}
      role="region"
      aria-label={label}
      className={`pv-marquee ${paused ? "pv-marquee-paused" : ""} ${className}`}
    >
      <div
        className="pv-marquee-track"
        style={{ animationDuration: `${duration}s` }}
      >
        {children(false)}
        {/* Duplicate half makes the -50% loop seamless; hidden from
            assistive tech and keyboard so nothing repeats. */}
        <div aria-hidden inert className="flex shrink-0">
          {children(true)}
        </div>
      </div>
    </div>
  );
}

/* Saved mute choice as an external store: server/first paint uses
 * the admin default, the player's saved choice applies after
 * hydration with no setState-in-effect and no flash of wrong icon
 * beyond one frame. */
let muteListeners: Array<() => void> = [];
function subscribeMute(cb: () => void) {
  muteListeners.push(cb);
  return () => {
    muteListeners = muteListeners.filter((l) => l !== cb);
  };
}
function savedMute(): boolean | null {
  try {
    const v = window.localStorage.getItem("pv-hero-muted");
    return v === null ? null : v === "1";
  } catch {
    return null;
  }
}
/* Saved player volume (0-100) as an external store, same shape
 * as mute: admin default first paint, player's slider choice
 * (localStorage) wins after hydration and on later visits. */
let volumeListeners: Array<() => void> = [];
function subscribeVolume(cb: () => void) {
  volumeListeners.push(cb);
  return () => {
    volumeListeners = volumeListeners.filter((l) => l !== cb);
  };
}
function savedVolume(): number | null {
  try {
    const v = window.localStorage.getItem("pv-hero-volume");
    if (v === null) return null;
    const num = Number(v);
    return Number.isFinite(num) ? Math.min(100, Math.max(0, num)) : null;
  } catch {
    return null;
  }
}
function saveVolume(volume: number) {
  try {
    window.localStorage.setItem("pv-hero-volume", String(volume));
  } catch {
    /* session-only choice */
  }
  volumeListeners.forEach((l) => l());
}

function saveMute(muted: boolean) {
  try {
    window.localStorage.setItem("pv-hero-muted", muted ? "1" : "0");
  } catch {
    /* session-only choice */
  }
  muteListeners.forEach((l) => l());
}

function TickerItems({ items, className }: { items: string[]; className: string }) {
  return (
    <div className="flex shrink-0 items-center">
      {items.map((item, i) => (
        <span key={i} className={`whitespace-nowrap ${className}`}>
          {item}
        </span>
      ))}
    </div>
  );
}

export default function HomeHero({
  hero,
  brandName,
  tiles,
  hasAccount,
}: {
  hero: HeroConfig;
  brandName: string;
  tiles: TileData[];
  hasAccount: boolean;
}) {
  const [headlineIdx, setHeadlineIdx] = useState(0);
  // Muted state: player's own choice (localStorage) wins; otherwise
  // the admin default. Starts from the admin default on first paint
  // (no hydration flash), then the saved choice applies.
  const saved = useSyncExternalStore(subscribeMute, savedMute, () => null);
  const muted = saved ?? hero.mutedDefault;
  const savedVol = useSyncExternalStore(
    subscribeVolume,
    savedVolume,
    () => null,
  );
  const volume = savedVol ?? hero.volume;
  const [tappingId, setTappingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Headline rotation.
  useEffect(() => {
    if (hero.headlines.length <= 1) return;
    const t = setInterval(() => {
      if (document.hidden) return;
      setHeadlineIdx((i) => (i + 1) % hero.headlines.length);
    }, 4000);
    return () => clearInterval(t);
  }, [hero.headlines.length]);

  // Background MUSIC (casino-lobby loop, low volume): plays while
  // unmuted. Browsers block audio before a tap, so when the admin
  // default is unmuted we arm it on the first interaction instead
  // of pretending autoplay works. Hidden tab pauses the loop.
  useEffect(() => {
    if (muted) {
      stopHeroMusic();
      return;
    }
    const start = () => {
      if (!document.hidden) startHeroMusic(hero.sound, volume);
    };
    const onVisibility = () => {
      if (document.hidden) stopHeroMusic();
      else start();
    };
    if (navigator.userActivation?.hasBeenActive) start();
    window.addEventListener("pointerdown", start);
    window.addEventListener("keydown", start);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
      document.removeEventListener("visibilitychange", onVisibility);
      stopHeroMusic();
    };
  }, [hero.sound, muted, volume]);

  // Slider moves apply live without restarting the loop.
  useEffect(() => {
    setHeroMusicVolume(volume);
  }, [volume]);

  function toggleMute() {
    const next = !muted;
    saveMute(next);
    if (next) stopHeroMusic();
    else startHeroMusic(hero.sound, volume);
  }

  function onGameTap(gameId: string) {
    if (tappingId) return;
    setTappingId(gameId);
    startTransition(async () => {
      try {
        await heroGameTap(gameId);
      } catch {
        // Redirect throws through; a real failure re-enables taps.
        setTappingId(null);
      }
    });
  }

  const headline = hero.headlines[headlineIdx % hero.headlines.length] ?? "";
  const [plain, accent] = splitHeadline(headline);
  // Repeat short game lists so the loop always fills the row.
  const marqueeTiles =
    tiles.length === 0
      ? []
      : Array.from(
          { length: Math.max(1, Math.ceil(8 / tiles.length)) },
          () => tiles,
        ).flat();

  return (
    <div>
      {/* 1 ─ Top promo ticker + sound/mute */}
      <div className="relative flex items-center overflow-hidden rounded-2xl border border-gold/25 bg-[linear-gradient(90deg,#062b20,#0b3d2e_55%,#062b20)]">
        <Marquee
          label="Promotions"
          duration={Math.max(18, hero.ticker.length * 7)}
          className="min-w-0 flex-1 py-2.5"
        >
          {() => (
            <TickerItems
              items={hero.ticker}
              className="px-6 text-[12px] font-extrabold uppercase tracking-wide text-white sm:text-[13px]"
            />
          )}
        </Marquee>
        <button
          type="button"
          onClick={toggleMute}
          aria-label={muted ? "Music off — tap to play" : "Music on — tap to mute"}
          aria-pressed={!muted}
          title={muted ? "Music off" : "Music on"}
          className="mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-black/25 text-white transition hover:border-gold/60 hover:text-gold active:scale-95"
        >
          {muted ? (
            <VolumeOffIcon className="h-5 w-5" />
          ) : (
            <VolumeIcon className="h-5 w-5" />
          )}
        </button>
        {!muted ? (
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={volume}
            onChange={(e) => saveVolume(Number(e.target.value))}
            aria-label="Music volume"
            title={`Music volume ${volume}%`}
            className="mr-3 w-16 shrink-0 accent-emerald-400 sm:w-24"
          />
        ) : null}
      </div>

      {/* 2 ─ Hero panel: rotating headline, chips, games, bottom ticker */}
      <section className="relative mt-3 overflow-hidden rounded-3xl border border-gold/20 bg-[#04150f] shadow-[0_18px_44px_rgba(0,0,0,0.4)]">
        {/* Casino artwork backdrop, same as the login screen.
            Responsive pre-sized WebP: mobile pulls the 41KB 640w
            file, desktop the 1600w one — never the full PNG.
            Normal priority + async decoding: the backdrop never
            blocks or outranks the text and first game tiles. */}
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          {/* Decorative backdrop: normal priority (never fights the
              first game tiles / text), and phones always get the
              41KB 640w file via the picture source — srcset+sizes
              alone let retina phones pull the 75KB 1024w file. */}
          <picture>
            <source media="(max-width: 768px)" srcSet="/login-bg-640.webp" />
            {/* plain img: pre-sized WebP, next/image would re-encode */}
            <img
              src="/login-bg-1024.webp"
              srcSet="/login-bg-1024.webp 1024w, /login-bg-1600.webp 1600w"
              sizes="1200px"
              alt=""
              decoding="async"
              className="h-full w-full object-cover object-center"
            />
          </picture>
          {/* Readability overlay: darkens the middle where the
              headline/games sit, artwork still shows at edges */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse 95% 85% at 50% 42%, rgba(2,18,13,0.62) 0%, rgba(2,18,13,0.78) 62%, rgba(2,18,13,0.92) 100%), linear-gradient(to bottom, rgba(2,18,13,0.55), transparent 28%, transparent 58%, rgba(2,18,13,0.82))",
            }}
          />
        </div>
        <div className="relative z-10 px-4 pb-2 pt-6 text-center sm:pt-8">
          <p className="text-[10px] font-extrabold uppercase tracking-[0.28em] text-gold sm:text-[11px]">
            {brandName} · Online sweeps &amp; instant games
          </p>
          {/* 2 ─ Rotating headline, last word in accent */}
          <h1
            key={headlineIdx}
            className="pv-headline-in mt-2 font-display text-[34px] font-extrabold uppercase leading-[1.05] text-white [text-shadow:0_2px_18px_rgba(0,0,0,0.75)] sm:text-5xl"
            aria-live="off"
          >
            {plain}
            <span className="text-gold">{accent}</span>
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm font-bold text-white [text-shadow:0_1px_10px_rgba(0,0,0,0.8)]">
            {hasAccount
              ? "Your game logins are ready to play."
              : "Get your game login from live support in minutes."}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <span className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-3 py-1.5 text-[12px] font-bold text-white">
              <ShieldIcon className="h-3.5 w-3.5 text-gold" /> Safe &amp; secure
            </span>
            <span className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-3 py-1.5 text-[12px] font-bold text-white">
              <FlameIcon className="h-3.5 w-3.5 text-gold" /> {tiles.length} games
            </span>
            <span className="flex items-center gap-1.5 rounded-full border border-white/20 bg-black/25 px-3 py-1.5 text-[12px] font-bold text-white">
              ⚡ Fast &amp; fun
            </span>
            <Link
              href={hasAccount ? "/app/accounts" : "/app/chat"}
              className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-gold px-5 text-[13px] font-extrabold text-gold-ink transition hover:brightness-110 active:scale-[0.98]"
            >
              Play now
              <ArrowRightIcon className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {/* 3 ─ Games marquee: slow drift, hover pauses, tap → chat */}
        {marqueeTiles.length > 0 ? (
          <Marquee
            label="Games — tap a game to play"
            duration={Math.max(36, marqueeTiles.length * 5)}
            className="relative z-10 py-4"
          >
            {(duplicate) => (
            <div className="flex shrink-0 items-start gap-3 pr-3 sm:gap-4 sm:pr-4">
              {marqueeTiles.map((tile, i) => {
                const { game, accountStatus } = tile;
                const [c1, c2] = gameGradient(game.id);
                const iconUrl = resolveGameIconUrl(
                  game.icon_path,
                  game.custom_icon_path ?? null,
                );
                const tapping = tappingId === game.id;
                return (
                  <button
                    key={`${game.id}-${i}`}
                    type="button"
                    onClick={() => onGameTap(game.id)}
                    disabled={tappingId !== null}
                    aria-label={
                      accountStatus
                        ? `Play ${game.name} — message support`
                        : `Get a ${game.name} account — message support`
                    }
                    title={game.name}
                    className="group w-[76px] shrink-0 text-center sm:w-[104px]"
                  >
                    <span
                      className="relative block aspect-square w-full overflow-hidden rounded-2xl border border-white/15 shadow-lg shadow-black/40 transition duration-200 group-hover:-translate-y-1 group-hover:border-gold/60"
                      style={{
                        background: `linear-gradient(135deg, ${c1}, ${c2})`,
                      }}
                    >
                      {iconUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={iconUrl}
                          alt=""
                          width={208}
                          height={208}
                          loading={!duplicate && i < 3 ? "eager" : "lazy"}
                          fetchPriority={!duplicate && i < 3 ? "auto" : "low"}
                          decoding="async"
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      ) : (
                        <span
                          aria-hidden
                          className="absolute inset-0 flex items-center justify-center font-display text-3xl font-extrabold text-white/40"
                        >
                          {game.name.charAt(0).toUpperCase()}
                        </span>
                      )}
                      {accountStatus === "active" ? (
                        <span className="absolute bottom-1.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#041f17]/90 px-2 py-0.5 text-[9px] font-bold text-[#7fe0ae]">
                          Account ready
                        </span>
                      ) : null}
                      {tapping ? (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/55">
                          <span className="h-6 w-6 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-1.5 block truncate text-[11px] font-bold text-white/90 sm:text-xs">
                      {game.name}
                    </span>
                  </button>
                );
              })}
            </div>
            )}
          </Marquee>
        ) : null}

        {/* 4 ─ Bottom offers / winners ticker */}
        <div className="relative z-10 border-t border-white/10 bg-black/45">
          <Marquee
            label="Offers"
            duration={Math.max(20, hero.bottom.length * 8)}
            className="py-2.5"
          >
            {() => (
              <TickerItems
                items={hero.bottom}
                className="px-7 text-[12px] font-bold text-white/90 sm:text-[13px]"
              />
            )}
          </Marquee>
          <p className="pb-3 text-center text-[10px] font-extrabold uppercase tracking-[0.22em] text-white/60">
            Endless games · Non-stop thrills · 24/7 support
          </p>
        </div>
      </section>
    </div>
  );
}
