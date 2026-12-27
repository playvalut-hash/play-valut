import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getBranding } from "../../_branding-server";

import { getTickerState, signOut } from "./_actions";
import GuestBanner from "./_guest-banner";
import PresenceHeartbeat from "./_presence";
import HistoryLiveSync from "./_history-live-sync";
import NotifySetup from "./_notify-setup";
import Tabs from "./_tabs";
import { DesktopOffersRail, MobileOffersTicker } from "./_offers-ticker";
import TickerSync from "./_ticker-sync";

/** All pages here are auth-gated: skip prerendering. */
export const instant = false;

/**
 * Player app shell: phone frame on mobile (max-width 440px), full-width
 * like the admin app on desktop, bottom tab bar. Zero admin surface (R8).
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
        const supabase = await createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user)
          return {
            blocked: false,
            playerId: null as string | null,
            isGuest: true,
          };
        const { data } = await createServiceClient()
          .from("players")
          .select("is_blocked, email")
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
        };
      } catch {
        // Never lock everyone out on a lookup hiccup; hide the
        // notification banner until we know who this is.
        return {
          blocked: false,
          playerId: null as string | null,
          isGuest: true,
        };
      }
    })(),
    getTickerState(),
    getBranding(),
  ]);

  if (blockedInfo.blocked) {
    return (
      <div className="pv-player-app flex min-h-dvh justify-center bg-near-black">
        <div className="flex w-full max-w-[440px] flex-col items-center justify-center bg-bg px-8 text-center md:max-w-none">
          <span className="flex h-16 w-16 items-center justify-center rounded-full border border-red-500/40 bg-red-500/10 text-3xl">
            🚫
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

  return (
    <div className="pv-player-app min-h-dvh bg-near-black flex justify-center">
      {/* Full-width on desktop like the admin app; the phone frame
          applies on mobile only. Navigation is a left sidebar on
          desktop (like the admin's player-list column) and a slim
          header + hamburger drawer on mobile (the header scrolls away
          with the page; on the chat page it is hidden and its
          hamburger lives in the Support header instead). Main gets
          side padding on desktop so nothing sits flush against the
          window edges. The offers ticker rides on the right on
          desktop and pinned at the very top on mobile. */}
      <div
        id="pv-player-shell"
        className="relative flex min-h-dvh w-full max-w-[440px] flex-col bg-bg md:max-w-none md:flex-row"
        style={{ "--pv-ticker-h": showTicker ? "2.5rem" : "0px" } as React.CSSProperties}
      >
        <Tabs />
        <TickerSync
          initialEnabled={ticker.enabled}
          initialOffers={ticker.offers}
        />
        <MobileOffersTicker initial={initialTicker} />
        <main className="flex flex-1 flex-col pb-4 md:min-w-0 md:px-10 md:pb-0">
          <GuestBanner guestModeEnabled={branding.guest_mode_enabled} />
          {children}
        </main>
        <DesktopOffersRail initial={initialTicker} />
        <PresenceHeartbeat />
        <HistoryLiveSync playerId={blockedInfo.playerId} />
        <NotifySetup
          playerId={blockedInfo.playerId}
          isGuest={blockedInfo.isGuest}
        />
      </div>
    </div>
  );
}
