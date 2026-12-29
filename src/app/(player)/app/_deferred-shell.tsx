"use client";

import dynamic from "next/dynamic";
import type { ContactLinks } from "@/lib/contact-links";

/**
 * Non-critical shell pieces, split out of the first-load bundle
 * (2026-12-29 mobile speed): presence heartbeat, history live-sync,
 * notification setup/banner, floating contact buttons and the
 * floating chat button. None of them paint the first screen, so
 * their JS loads after the page is interactive instead of competing
 * with the chat/dashboard on a slow phone connection. Behaviour is
 * unchanged, just a beat later.
 */
const PresenceHeartbeat = dynamic(() => import("./_presence"), {
  ssr: false,
});
const HistoryLiveSync = dynamic(() => import("./_history-live-sync"), {
  ssr: false,
});
const NotifySetup = dynamic(() => import("./_notify-setup"), {
  ssr: false,
});
const FloatingContactButtons = dynamic(
  () => import("./_floating-contact"),
  { ssr: false },
);
const FloatingChat = dynamic(() => import("./_floating-chat"), {
  ssr: false,
});

export default function DeferredShell({
  playerId,
  isGuest,
  contactLinks,
  bubbleColorId,
}: {
  playerId: string | null;
  isGuest: boolean;
  contactLinks: ContactLinks;
  bubbleColorId: string;
}) {
  return (
    <>
      <PresenceHeartbeat />
      <HistoryLiveSync playerId={playerId} />
      <NotifySetup playerId={playerId} isGuest={isGuest} />
      {/* Floating WhatsApp/Facebook/Telegram buttons (admin
          Branding toggles + links); guest and registered both. */}
      <FloatingContactButtons links={contactLinks} />
      {/* Floating green chat button + overlay inbox (2026-12-28):
          unread badge while on the dashboard, full chat inside. */}
      <FloatingChat playerId={playerId} bubbleColorId={bubbleColorId} />
    </>
  );
}
