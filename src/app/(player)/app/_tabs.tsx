"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BellIcon,
  ChartIcon,
  ChatIcon,
  FlameIcon,
  GamepadIcon,
  HomeIcon,
  LogoutIcon,
  MedalIcon,
  NoteIcon,
  PlusIcon,
  SearchIcon,
  ShieldIcon,
  SparklesIcon,
  StarIcon,
  TrophyIcon,
  UserIcon,
  WalletIcon,
  WheelIcon,
  XIcon,
} from "@/components/icons";
import { createClient } from "@/lib/supabase/client";
import { BrandMark, BrandName } from "../../_branding";
import { signOut } from "./_actions";
import { setActivateOpen } from "./_guest-activate-store";
import {
  getLobby,
  getServerLobby,
  setLobby,
  subscribeLobby,
} from "./_lobby-store";
import {
  isDrawerOpen,
  setDrawerOpen,
  subscribeDrawer,
} from "./_nav-drawer-store";

export interface NavProfile {
  id: string | null;
  name: string;
  avatarUrl: string | null;
  isGuest: boolean;
}

interface NavBrand {
  name: string;
  logoUrl: string | null;
}

type IconType = React.ComponentType<{ className?: string }>;

interface NavEntry {
  label: string;
  Icon: IconType;
  /** Missing href = the feature is not built yet: shown as "Soon". */
  href?: string;
  /** Lobby tab this entry selects on the way to /app. */
  lobbyTab?: "all" | "hot";
}

const SECTIONS: Array<{ title: string | null; items: NavEntry[] }> = [
  {
    title: null,
    items: [
      { label: "Home", Icon: HomeIcon, href: "/app", lobbyTab: "all" },
      { label: "Hot Games", Icon: FlameIcon, href: "/app", lobbyTab: "hot" },
      { label: "My Games", Icon: GamepadIcon, href: "/app/accounts" },
      { label: "Promotions", Icon: SparklesIcon, href: "/app/explore" },
      { label: "Leaderboard", Icon: TrophyIcon },
      { label: "Spin & Win", Icon: WheelIcon },
      { label: "Trending", Icon: ChartIcon },
    ],
  },
  {
    title: "Account",
    items: [
      { label: "Wallet", Icon: WalletIcon, href: "/app/wallet" },
      { label: "My Profile", Icon: UserIcon, href: "/app/menu" },
      { label: "Live Support", Icon: ChatIcon, href: "/app/chat" },
      { label: "KYC", Icon: ShieldIcon },
      { label: "Player Level", Icon: MedalIcon },
      { label: "Write a Review", Icon: StarIcon },
    ],
  },
  {
    title: "Legal",
    items: [
      { label: "Privacy Policy", Icon: NoteIcon, href: "/privacy" },
      { label: "Terms of Service", Icon: NoteIcon, href: "/terms" },
    ],
  },
];

const BOTTOM_TABS = [
  { href: "/app", label: "Home", Icon: HomeIcon },
  { href: "/app/accounts", label: "My Games", Icon: GamepadIcon },
  { href: "/app/chat", label: "Support", Icon: ChatIcon },
  { href: "/app/wallet", label: "Wallet", Icon: WalletIcon },
  { href: "/app/menu", label: "Profile", Icon: UserIcon },
] as const;

function isActiveTab(pathname: string, href: string): boolean {
  if (href === "/app") return pathname === "/app";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function useLobby() {
  return useSyncExternalStore(subscribeLobby, getLobby, getServerLobby);
}

/**
 * Unseen updates (deposit decisions + activated accounts), the same
 * rows and watermark the Profile page uses. Read-only, runs after
 * paint so it never delays a screen, and fails soft to no badge.
 */
function useUpdatesCount(playerId: string | null, pathname: string): number {
  const [count, setCount] = useState(0);
  const onMenu = pathname === "/app/menu";
  useEffect(() => {
    if (!playerId) return;
    let on = true;
    void (async () => {
      try {
        const supabase = createClient();
        const { data: me, error } = await supabase
          .from("players")
          .select("updates_seen_at")
          .eq("id", playerId)
          .maybeSingle();
        if (error) return;
        const seen =
          (me as { updates_seen_at?: string | null } | null)?.updates_seen_at ??
          "1970-01-01T00:00:00Z";
        const [d, a] = await Promise.all([
          supabase
            .from("deposits")
            .select("id")
            .eq("player_id", playerId)
            .gt("decided_at", seen)
            .limit(10),
          supabase
            .from("game_accounts")
            .select("id")
            .eq("player_id", playerId)
            .eq("status", "active")
            .gt("activated_at", seen)
            .limit(10),
        ]);
        if (on) setCount((d.data?.length ?? 0) + (a.data?.length ?? 0));
      } catch {
        // No badge is better than a broken bar.
      }
    })();
    return () => {
      on = false;
    };
  }, [playerId, onMenu]);
  return count;
}

function Avatar({
  profile,
  className = "h-9 w-9 text-sm",
}: {
  profile: NavProfile;
  className?: string;
}) {
  if (profile.avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={profile.avatarUrl}
        alt=""
        width={36}
        height={36}
        className={`${className} shrink-0 rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={`${className} flex shrink-0 items-center justify-center rounded-full border border-gold/40 bg-gold/15 font-extrabold text-gold`}
    >
      {(profile.name.trim()[0] ?? "P").toUpperCase()}
    </span>
  );
}

function BrandLockup({ brand }: { brand: NavBrand }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {brand.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={brand.logoUrl}
          alt=""
          width={32}
          height={32}
          className="h-8 w-8 shrink-0 rounded-lg object-contain"
        />
      ) : (
        <BrandMark size={32} />
      )}
      <BrandName
        name={brand.name}
        className="truncate font-display text-lg font-extrabold tracking-tight"
      />
    </span>
  );
}

function SideContent({
  profile,
  activePath,
  onNavigate,
}: {
  profile: NavProfile;
  activePath: string;
  onNavigate: (href: string) => void;
}) {
  const { tab } = useLobby();
  return (
    <>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {SECTIONS.map((section) => (
          <div key={section.title ?? "main"} className="pt-3">
            {section.title ? (
              <p className="px-3 pb-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-text-muted">
                {section.title}
              </p>
            ) : null}
            {section.items.map(({ label, Icon, href, lobbyTab }) => {
              if (!href) {
                return (
                  <div
                    key={label}
                    aria-disabled="true"
                    className="flex min-h-[42px] items-center gap-3 rounded-xl px-3 text-sm font-semibold text-text-muted"
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0 opacity-70" />
                    <span className="flex-1">{label}</span>
                    <span className="rounded-full border border-line-2 px-2 py-0.5 text-[10px] font-bold">
                      Soon
                    </span>
                  </div>
                );
              }
              const active =
                isActiveTab(activePath, href) &&
                (lobbyTab === undefined || lobbyTab === tab);
              return (
                <Link
                  key={label}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    if (lobbyTab) setLobby({ tab: lobbyTab });
                    onNavigate(href);
                  }}
                  className={`flex min-h-[42px] items-center gap-3 rounded-xl border px-3 text-sm font-semibold transition-colors ${
                    active
                      ? "border-gold/30 bg-gold/15 text-gold"
                      : "border-transparent text-text-secondary hover:bg-gold/10 hover:text-text-primary"
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  <span className="flex-1">{label}</span>
                </Link>
              );
            })}
          </div>
        ))}
        {/* Guests always have a way to activate, even after the banner
            has scrolled out of view: it opens the banner's sheet. */}
        {profile.isGuest && profile.id ? (
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              setActivateOpen(true);
            }}
            className="mt-4 min-h-[44px] w-full rounded-xl bg-gold px-3 text-sm font-bold text-gold-ink transition hover:brightness-110"
          >
            Activate account
          </button>
        ) : null}
      </div>
      <div className="shrink-0 border-t border-line p-3">
        <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-black/15 py-2 pl-2 pr-1">
          <Avatar profile={profile} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold text-text-primary">
              {profile.name}
            </p>
            <span className="mt-0.5 inline-block rounded-full bg-gold/15 px-2 py-px text-[10px] font-bold text-gold">
              {profile.isGuest ? "Guest" : "Member"}
            </span>
          </div>
          <form action={signOut}>
            <button
              type="submit"
              aria-label="Log out"
              title="Log out"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-text-secondary transition hover:bg-danger/10 hover:text-danger"
            >
              <LogoutIcon className="h-[18px] w-[18px]" />
            </button>
          </form>
        </div>
      </div>
    </>
  );
}

/** Top bar: logo, search, shortcuts, bell and avatar. On phones the
 *  chat screen hides it, because chat has its own header there. */
export function TopBar({
  profile,
  brand,
}: {
  profile: NavProfile;
  brand: NavBrand;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { query } = useLobby();
  const updates = useUpdatesCount(profile.id, pathname);
  const drawerOpen = useSyncExternalStore(
    subscribeDrawer,
    isDrawerOpen,
    () => false,
  );
  const chip =
    "hidden h-10 items-center gap-2 rounded-full border border-line bg-black/15 px-3.5 text-[13px] font-semibold text-text-secondary";
  return (
    <header
      className={`pv-bar sticky top-[env(safe-area-inset-top)] z-40 h-14 shrink-0 items-center gap-2 border-b border-line px-3 md:flex md:h-16 md:gap-3 md:px-5 ${
        pathname === "/app/chat" ? "hidden" : "flex"
      }`}
    >
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        aria-label="Open navigation menu"
        aria-expanded={drawerOpen}
        className="-ml-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-primary transition hover:bg-gold/10 md:hidden"
      >
        <span className="flex flex-col gap-[5px]" aria-hidden="true">
          <span className="block h-[2px] w-5 rounded bg-current" />
          <span className="block h-[2px] w-3.5 rounded bg-current" />
          <span className="block h-[2px] w-5 rounded bg-current" />
        </span>
      </button>
      <Link
        href="/app"
        aria-label={`${brand.name} home`}
        onClick={() => setLobby({ tab: "all" })}
        className="min-w-0 md:w-[204px] md:shrink-0"
      >
        <BrandLockup brand={brand} />
      </Link>

      <form
        role="search"
        className="hidden max-w-md flex-1 md:block"
        onSubmit={(e) => {
          e.preventDefault();
          if (pathname !== "/app") router.push("/app");
        }}
      >
        <label className="flex h-10 items-center gap-2.5 rounded-full border border-line bg-black/20 px-4 transition focus-within:border-gold/60">
          <span className="sr-only">Search games</span>
          <SearchIcon className="h-4 w-4 shrink-0 text-text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setLobby({ query: e.target.value })}
            placeholder="Search games"
            className="w-full min-w-0 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-muted"
          />
        </label>
      </form>

      <div className="ml-auto flex shrink-0 items-center gap-1.5 md:gap-2">
        <span className={`${chip} xl:flex`} title="Leaderboard is coming soon">
          <TrophyIcon className="h-4 w-4 text-[#d4af37]" />
          Leaderboard
          <span className="text-[10px] font-bold text-text-muted">Soon</span>
        </span>
        <Link
          href="/app/wallet"
          className={`${chip} transition hover:border-gold/50 hover:text-text-primary lg:flex`}
        >
          <WalletIcon className="h-4 w-4 text-gold" />
          Wallet
        </Link>
        <Link
          href="/app/deposit"
          className="flex h-10 items-center gap-1.5 rounded-full bg-gold px-3.5 text-[13px] font-bold text-gold-ink transition hover:brightness-110 md:px-4"
        >
          <PlusIcon className="h-4 w-4" />
          Deposit
        </Link>
        <Link
          href="/app/menu?updates=1"
          aria-label={
            updates > 0 ? `Notifications, ${updates} new` : "Notifications"
          }
          className="relative flex h-10 w-10 items-center justify-center rounded-full text-text-secondary transition hover:bg-gold/10 hover:text-text-primary"
        >
          <BellIcon className="h-5 w-5" />
          {updates > 0 ? (
            <span className="absolute right-0.5 top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-extrabold text-gold-ink">
              {updates}
            </span>
          ) : null}
        </Link>
        <Link
          href="/app/menu"
          aria-label="My profile"
          className="hidden md:block"
        >
          <Avatar profile={profile} />
        </Link>
      </div>
    </header>
  );
}

/**
 * Player navigation:
 * - Desktop/tablet: fixed sidebar with grouped sections and user card.
 * - Phone: the same content in a drawer, plus a bottom tab bar. The
 *   chat screen has no tab bar so the composer owns the bottom edge.
 */
export default function Tabs({
  profile,
  brand,
}: {
  profile: NavProfile;
  brand: NavBrand;
}) {
  const pathname = usePathname();
  // Optimistic active tab: the highlight moves on tap, navigation follows.
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [seenPathname, setSeenPathname] = useState(pathname);
  if (seenPathname !== pathname) {
    setSeenPathname(pathname);
    setPendingHref(null);
  }
  const activePath = pendingHref ?? pathname;
  const drawerOpen = useSyncExternalStore(
    subscribeDrawer,
    isDrawerOpen,
    () => false,
  );
  const go = (href: string) => {
    if (href.startsWith("/app")) setPendingHref(href);
    setDrawerOpen(false);
  };

  return (
    <>
      <nav
        aria-label="Player navigation"
        className="pv-side hidden w-[232px] shrink-0 flex-col border-r border-line md:sticky md:top-[calc(4rem+var(--pv-ticker-h))] md:flex md:h-[calc(100dvh-4rem-var(--pv-ticker-h))] lg:top-16 lg:h-[calc(100dvh-4rem)]"
      >
        <SideContent profile={profile} activePath={activePath} onNavigate={go} />
      </nav>

      {/* Drawer: always mounted, slides in from the left */}
      <div className="md:hidden" aria-hidden={!drawerOpen}>
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={() => setDrawerOpen(false)}
          tabIndex={drawerOpen ? 0 : -1}
          className={`fixed inset-0 z-[65] bg-black/65 transition-opacity ${
            drawerOpen ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        />
        <nav
          aria-label="Player navigation"
          inert={!drawerOpen}
          className={`pv-side pv-top-safe pv-bottom-safe fixed inset-y-0 left-0 z-[70] flex w-[290px] max-w-[84vw] flex-col border-r border-line transition-transform duration-200 ${
            drawerOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex h-14 shrink-0 items-center gap-2 border-b border-line pl-4 pr-2">
            <span className="min-w-0 flex-1">
              <BrandLockup brand={brand} />
            </span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="flex h-11 w-11 items-center justify-center rounded-xl text-text-secondary transition hover:bg-gold/10 hover:text-text-primary"
            >
              <XIcon className="h-5 w-5" />
            </button>
          </div>
          <SideContent
            profile={profile}
            activePath={activePath}
            onNavigate={go}
          />
        </nav>
      </div>

      {pathname !== "/app/chat" ? (
        <nav
          aria-label="Main tabs"
          className="pv-bar pv-bottom-safe fixed inset-x-0 bottom-0 z-40 border-t border-line md:hidden"
        >
          <div className="grid h-16 grid-cols-5">
            {BOTTOM_TABS.map(({ href, label, Icon }) => {
              const active = isActiveTab(activePath, href);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  onClick={() => go(href)}
                  className={`flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${
                    active ? "text-gold" : "text-text-muted"
                  }`}
                >
                  <span
                    className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                      active ? "bg-gold/15" : ""
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  {label}
                </Link>
              );
            })}
          </div>
        </nav>
      ) : null}
    </>
  );
}

/** Keeps page content clear of the fixed tab bar on phones. */
export function TabBarSpacer() {
  const pathname = usePathname();
  if (pathname === "/app/chat") return null;
  return (
    <div
      aria-hidden
      className="h-[calc(5rem+env(safe-area-inset-bottom))] shrink-0 md:h-8"
    />
  );
}
