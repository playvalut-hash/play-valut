import { getCurrentUser } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { brandLogoUrl } from "../../_branding";
import { getBranding } from "../../_branding-server";

import { getTickerState, signOut } from "./_actions";
import { LockIcon } from "@/components/icons";
import GuestBanner from "./_guest-banner";
import PresenceHeartbeat from "./_presence";
import HistoryLiveSync from "./_history-live-sync";
import NotifySetup from "./_notify-setup";
import Tabs, { TabBarSpacer, TopBar } from "./_tabs";
import { DesktopOffersRail, MobileOffersTicker } from "./_offers-ticker";
import TickerSync from "./_ticker-sync";
import FloatingContactButtons from "./_floating-contact";
import FloatingChat from "./_floating-chat";

/** All pages here are auth-gated: skip prerendering. */
export const instant = false;

/**
 * Player app shell: top bar, sidebar and offers rail on desktop, drawer
 * and bottom tab bar on phones. Zero admin surface (R8).
 *
 * Blocked players (Build 43) get a lockout screen instead of the app:
 * the players row is checked once per page load (PK lookup), and the
 * chat/deposit actions enforce the same block server-side.
 */
export default async function PlayerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Blocked check, ticker and branding are independent — fetch in
  // parallel so the shell paints after one round trip, not three
  // (speed rule 2026-12-24).
  const [blockedInfo, ticker, branding] = await Promise.all([
    (async () => {
      try {
        const user = await getCurrentUser();
        if (!user)
          return {
            blocked: false,
            playerId: null as string | null,
            isGuest: true,
            name: "Player",
            avatarUrl: null as string | null,
          };
        const { data } = await createServiceClient()
          .from("players")
          .select("is_blocked, email, display_name, avatar_url")
          .eq("id", user.id)
          .single();
        return {
          blocked: data?.is_blocked === true,
          playerId: user.id,
          // Guest marker is player.email === null (anonymous auth
          // user has no email either). Guests never get the
          // notification banner — Activate account is their only
          // prompt (2026-12-27).
          isGuest:
            user.is_anonymous === true ||
            !user.email ||
            data?.email === null,
          name: (data?.display_name as string | null) || "Player",
          avatarUrl: (data?.avatar_url as string | null) ?? null,
        };
      } catch {
        // Never lock everyone out on a lookup hiccup; hide the
        // notification banner until we know who this is.
        return {
          blocked: false,
          playerId: null as string | null,
          isGuest: true,
          name: "Player",
          avatarUrl: null as string | null,
        };
      }
    })(),
    getTickerState(),
    getBranding(),
  ]);

  if (blockedInfo.blocked) {
    return (
      <div className="pv-player-app flex min-h-dvh justify-center bg-near-black">
        <div className="flex w-full flex-col items-center justify-center bg-bg px-8 text-center">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-danger/40 bg-danger/10 text-danger">
            <LockIcon className="h-7 w-7" />
          </span>
          <h1 className="mt-5 text-xl font-extrabold text-text-primary">
            Account blocked
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-text-muted">
            Your PlayVault account has been blocked by the support team. If you
            think this is a mistake, please contact support through the page
            where you found us.
          </p>
          <form action={signOut} className="mt-6">
            <button
              type="submit"
              className="rounded-full bg-gold px-6 py-2.5 text-sm font-bold text-gold-ink hover:opacity-90"
            >
              Sign out
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Offers ticker (migrations 0026/0027): every live offer, every
  // player. Fails soft pre-migration (no ticker, no crash). The bar,
  // rail and sync engine render UNCONDITIONALLY — they return null
  // while hidden but stay subscribed, so the ticker appears,
  // disappears and reorders live with no page reload. The mobile bar
  // is 2.5rem tall and rides in-flow at the top of the shell on
  // mobile; the desktop rail needs no adjustment. Main is a flex
  // column, so the guest banner (when present) and the page share
  // the viewport: the chat page is flex-1 inside main instead of
  // owning a fixed 100dvh, so a guest's banner can no longer push
  // the chat composer below the fold.
  const initialTicker = { enabled: ticker.enabled, offers: ticker.offers };
  const showTicker = ticker.enabled && ticker.offers.length > 0;

  const profile = {
    id: blockedInfo.playerId,
    name: blockedInfo.name,
    avatarUrl: blockedInfo.avatarUrl,
    isGuest: blockedInfo.isGuest,
  };
  const brand = {
    name: branding.brand_name,
    logoUrl: brandLogoUrl(branding.logo_path),
  };

  return (
    <div className="pv-player-app min-h-dvh bg-bg">
      {/* Installed app: the page runs under the status bar, so a solid
          strip keeps scrolled content from showing behind the clock. */}
      <div
        aria-hidden
        className="fixed inset-x-0 top-0 z-50 h-[env(safe-area-inset-top)] bg-bg-2"
      />
      {/* Top bar over [sidebar | page | offers rail]. Phones get the
          drawer and a bottom tab bar instead of the sidebar; below
          desktop width the offers run as a ticker under the top bar. */}
      <div
        id="pv-player-shell"
        className="pv-top-safe relative flex min-h-dvh w-full flex-col"
        style={{ "--pv-ticker-h": showTicker ? "2.5rem" : "0px" } as React.CSSProperties}
      >
        <TopBar profile={profile} brand={brand} />
        <TickerSync
          initialEnabled={ticker.enabled}
          initialOffers={ticker.offers}
        />
        <MobileOffersTicker initial={initialTicker} />
        <div className="flex min-h-0 flex-1">
          <Tabs profile={profile} brand={brand} />
          <main className="flex min-w-0 flex-1 flex-col">
            <GuestBanner guestModeEnabled={branding.guest_mode_enabled} />
            {children}
            <TabBarSpacer />
          </main>
          <DesktopOffersRail initial={initialTicker} />
        </div>
        <PresenceHeartbeat />
        <HistoryLiveSync playerId={blockedInfo.playerId} />
        <NotifySetup
          playerId={blockedInfo.playerId}
          isGuest={blockedInfo.isGuest}
        />
        {/* Floating WhatsApp/Facebook/Telegram buttons (admin
            Branding toggles + links); guest and registered both. */}
        <FloatingContactButtons links={branding.contact_links} />
        {/* Floating green chat button + overlay inbox (2026-12-28):
            unread badge while on the dashboard, full chat inside. */}
        <FloatingChat
          playerId={blockedInfo.playerId}
          bubbleColorId={branding.chat_bubble_color}
        />
      </div>
    </div>
  );
}
