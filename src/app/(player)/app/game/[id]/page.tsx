import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  ArrowRightIcon,
  ChevronLeftIcon,
  DownloadIcon,
  SparklesIcon,
  WalletIcon,
} from "@/components/icons";
import { resolveGameIconUrl } from "@/lib/game-icon";
import { safeHref } from "@/lib/urls";
import { requestGameAccount } from "../../_actions";
import AccountRow from "../../accounts/_account-row";
import GenerateButton from "./_generate-button";
import { gameGradient, GAMES_LIST_COLUMNS, GAMES_LIST_COLUMNS_WITH_CUSTOM } from "../../_types";
import type { Game, GameAccount } from "../../_types";

async function getGame(id: string): Promise<Game | null> {
  const supabase = await createClient();
  const run = (cols: string) =>
    supabase
      .from("games")
      .select(cols)
      .eq("id", id)
      .eq("is_active", true)
      .maybeSingle();
  // Retry without custom_icon_path when migration 0024 has not run yet
  // (same fail-soft rule as the lobby).
  const first = await run(GAMES_LIST_COLUMNS_WITH_CUSTOM);
  const res =
    first.error && /custom_icon_path/.test(first.error.message ?? "")
      ? await run(GAMES_LIST_COLUMNS)
      : first;
  return (res.data ?? null) as unknown as Game | null;
}

function money(n: number | null | undefined): string {
  if (n == null) return "$0";
  return `$${Number(n).toLocaleString()}`;
}

/**
 * Game detail (F5, F6) — professional sheet: artwork hero with bonus
 * chips, stat cards (signup / reload / load range / playthrough),
 * official download, and one clear primary action. Players who
 * already hold an account see their account card + Play right here;
 * new players get Generate as the primary action and Play secondary.
 */
export default async function GameDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Game row + auth in parallel (both depend only on the URL/cookies).
  const supabase = await createClient();
  const [game, authRes] = await Promise.all([
    getGame(id),
    supabase.auth.getUser(),
  ]);
  if (!game) notFound();
  const user = authRes.data.user;
  let account: GameAccount | null = null;
  if (user) {
    const { data } = await supabase
      .from("game_accounts")
      .select("id, game_id, username, status, created_at")
      .eq("player_id", user.id)
      .eq("game_id", game.id)
      .maybeSingle();
    if (data) {
      const row = data as unknown as Omit<GameAccount, "game">;
      account = {
        ...row,
        game: {
          id: game.id,
          name: game.name,
          link: game.link,
          web_link: game.web_link,
          access: game.access,
        },
      };
    }
  }

  const [c1, c2] = gameGradient(game.id);
  const iconUrl = resolveGameIconUrl(
    game.icon_path,
    game.custom_icon_path ?? null,
  );
  const canPlayApp =
    (game.access === "both" || game.access === "app") && !!game.link;
  const canPlayWeb =
    !!game.web_link && (game.access === "both" || game.access === "web");
  // Render-time link guard (audit H1): only safe http(s) URLs become anchors.
  const appHref = safeHref(game.link);
  const webHref = safeHref(game.web_link);
  const generateAction = requestGameAccount.bind(null, game.id);
  const hasPlay = (canPlayApp && appHref) || (canPlayWeb && webHref);

  const stats: Array<{ label: string; value: string; gold?: boolean }> = [
    { label: "Signup bonus", value: `+${game.first_bonus_pct}%`, gold: true },
    { label: "Reload bonus", value: `+${game.reg_bonus_pct}%`, gold: true },
    {
      label: "Load range",
      value: `${money(game.min_load)} – ${money(game.max_load)}`,
    },
    ...(game.redeem_info
      ? [{ label: "Redeem playthrough", value: game.redeem_info }]
      : []),
  ];

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-4 pb-8">
      <Link
        href="/app"
        className="inline-flex min-h-[40px] items-center gap-1 text-sm font-semibold text-text-secondary transition hover:text-text-primary"
      >
        <ChevronLeftIcon className="h-5 w-5" />
        All games
      </Link>

      {/* Hero: official artwork full-bleed, gradient + name over it.
          No artwork = game gradient with a big initial, never a flat
          empty banner. */}
      <section
        className="relative mt-2 overflow-hidden rounded-3xl border border-white/10 shadow-[0_18px_50px_rgba(0,0,0,0.45)]"
        style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
      >
        <div className="relative aspect-[16/10] w-full sm:aspect-[21/9]">
          {iconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={iconUrl}
              alt={`${game.name} official game artwork`}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <span
              aria-hidden
              className="absolute inset-0 flex items-center justify-center text-[120px] font-extrabold text-white/25 select-none"
            >
              {game.name.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-gold-2 backdrop-blur">
              <SparklesIcon className="h-3.5 w-3.5" />
              {game.category ?? "Game"}
            </span>
            <h1 className="mt-2.5 text-3xl font-extrabold tracking-tight text-white drop-shadow sm:text-4xl">
              {game.name}
            </h1>
            <div className="mt-3 flex flex-wrap gap-2">
              <span className="rounded-full bg-gold px-3 py-1 text-xs font-extrabold text-gold-ink">
                Signup +{game.first_bonus_pct}%
              </span>
              <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-extrabold text-gold-2 backdrop-blur">
                Reload +{game.reg_bonus_pct}%
              </span>
              <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-bold text-white backdrop-blur">
                Load {money(game.min_load)}–{money(game.max_load)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Stat cards */}
      <section
        aria-label="Game details"
        className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {stats.map((s) => (
          <div
            key={s.label}
            className="rounded-2xl border border-surface-border bg-surface-card px-4 py-4"
          >
            <p className="text-[11px] font-bold uppercase tracking-wider text-text-muted">
              {s.label}
            </p>
            <p
              className={`mt-1.5 text-xl font-extrabold ${
                s.gold ? "text-gold" : "text-text-primary"
              }`}
            >
              {s.value}
            </p>
          </div>
        ))}
      </section>

      {/* Official download */}
      {appHref ? (
        <a
          href={appHref}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex items-center gap-3 rounded-2xl border border-surface-border bg-surface-card px-4 py-4 transition hover:border-gold/60"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gold/15 text-gold">
            <DownloadIcon className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-bold text-text-primary">
              Official download
            </span>
            <span className="block truncate text-xs text-text-secondary">
              Get the {game.name} app from the official link
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-gold">
            Open link
            <ArrowRightIcon className="h-4 w-4" />
          </span>
        </a>
      ) : null}

      {/* Primary action */}
      <section className="mt-6">
        {account ? (
          <>
            <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-text-primary">
              <WalletIcon className="h-5 w-5 text-gold" />
              Your {game.name} account
            </h2>
            <AccountRow account={account} />
            {canPlayWeb && webHref && appHref ? (
              <a
                href={webHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-gold/60 text-base font-bold text-gold transition hover:bg-gold/10"
              >
                Play on web instead
                <ArrowRightIcon className="h-5 w-5" />
              </a>
            ) : null}
          </>
        ) : (
          <>
            <form action={generateAction}>
              <GenerateButton />
              <p className="mt-2.5 text-center text-xs text-text-muted">
                Free to create — we will take you straight to support chat,
                where your login lands within a few minutes.
              </p>
            </form>
            {hasPlay ? (
              <div
                className={`mt-4 grid gap-3 ${
                  canPlayApp && appHref && canPlayWeb && webHref
                    ? "grid-cols-2"
                    : "grid-cols-1"
                }`}
              >
                {canPlayApp && appHref ? (
                  <a
                    href={appHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-gold/60 text-base font-bold text-gold transition hover:bg-gold/10"
                  >
                    Play {game.name}
                    <ArrowRightIcon className="h-5 w-5" />
                  </a>
                ) : null}
                {canPlayWeb && webHref ? (
                  <a
                    href={webHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-surface-border text-base font-bold text-text-primary transition hover:border-gold/60 hover:text-gold"
                  >
                    Play on web
                    <ArrowRightIcon className="h-5 w-5" />
                  </a>
                ) : null}
              </div>
            ) : null}
            {hasPlay ? (
              <p className="mt-2.5 text-center text-xs text-text-muted">
                Already have a login? Open the game above and sign in there.
              </p>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
