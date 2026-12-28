"use client";

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { ChatIcon } from "@/components/icons";
import { getThread, getUnreadChatCount } from "./_actions";
import type { ChatMessage } from "./_types";

/**
 * Floating green chat button (2026-12-28), bottom-right like the
 * reference site. Tap opens the support inbox as an overlay right
 * there — full chat inside (same ChatClient, embedded), no page
 * change. While the player is on the dashboard (or anywhere in
 * /app except the chat screen) an agent message raises the unread
 * badge live. The heavy chat bundle loads only on first tap, so
 * home speed never pays for it.
 */
const ChatClient = dynamic(() => import("./chat/_chat-client"), {
  ssr: false,
  loading: () => (
    <div className="flex flex-1 items-center justify-center text-sm font-bold text-text-secondary">
      Loading your chat…
    </div>
  ),
});

export default function FloatingChat({
  playerId,
  bubbleColorId,
}: {
  playerId: string | null;
  bubbleColorId: string;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [initialMessages, setInitialMessages] = useState<ChatMessage[] | null>(
    null,
  );
  const openRef = useRef(false);
  useEffect(() => {
    openRef.current = open;
    // NotifySetup alert rule: overlay open = same chat open, silent.
    (window as { __pvPlayerChatOpen?: boolean }).__pvPlayerChatOpen = open;
    return () => {
      (window as { __pvPlayerChatOpen?: boolean }).__pvPlayerChatOpen = false;
    };
  }, [open]);
  const onChatPage = pathname === "/app/chat";

  // Initial unread count after first paint (never blocks home).
  useEffect(() => {
    if (!playerId) return;
    const t = setTimeout(() => {
      void getUnreadChatCount().then((n) => {
        if (!openRef.current) setUnread(n);
      });
    }, 1200);
    return () => clearTimeout(t);
  }, [playerId]);

  // Live badge: agent/system message while overlay closed and not
  // on the chat screen. Same delayed dynamic import as the alert
  // channel, so first paint stays light.
  useEffect(() => {
    if (!playerId) return;
    let channel: { unsubscribe: () => void } | null = null;
    const seen = new Set<string>();
    const t = setTimeout(() => {
      void (async () => {
        try {
          const { createClient } = await import("@/lib/supabase/client");
          const supabase = createClient();
          channel = supabase
            .channel(`floating-chat:${playerId}`)
            .on(
              "postgres_changes",
              {
                event: "INSERT",
                schema: "public",
                table: "chat_messages",
                filter: `player_id=eq.${playerId}`,
              },
              (payload: { new?: Record<string, unknown> }) => {
                const rec = payload.new;
                if (!rec || rec.sender === "player") return;
                if (rec.kind === "admin_note") return;
                const id = String(rec.id ?? "");
                if (id && seen.has(id)) return;
                if (id) seen.add(id);
                if (openRef.current) return;
                if (window.location.pathname === "/app/chat") return;
                setUnread((n) => n + 1);
              },
            )
            .subscribe() as unknown as { unsubscribe: () => void };
        } catch {
          /* badge still refreshes on next page load */
        }
      })();
    }, 1800);
    return () => {
      clearTimeout(t);
      channel?.unsubscribe();
    };
  }, [playerId]);

  // Escape closes the overlay.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!playerId || onChatPage) return null;

  async function openChat() {
    setOpen(true);
    setUnread(0);
    // Fresh thread each open; ChatClient then keeps it live itself
    // (realtime + poll + mark-read on mount).
    try {
      setInitialMessages(await getThread());
    } catch {
      setInitialMessages([]);
    }
  }

  return (
    <>
      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Live support chat"
          className="fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-50 flex h-[min(78dvh,640px)] flex-col overflow-hidden rounded-3xl border border-line-2 bg-bg shadow-2xl shadow-black/60 animate-fade-up sm:inset-x-auto sm:right-5 sm:w-[400px] md:bottom-24"
        >
          {initialMessages === null ? (
            <div className="flex flex-1 items-center justify-center text-sm font-bold text-text-secondary">
              Loading your chat…
            </div>
          ) : (
            <ChatClient
              key={initialMessages[initialMessages.length - 1]?.id ?? "empty"}
              playerId={playerId}
              initialMessages={initialMessages}
              initialCards={{}}
              initialShotUrls={{}}
              bubbleColorId={bubbleColorId}
              embedded
              onClose={() => setOpen(false)}
            />
          )}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => (open ? setOpen(false) : void openChat())}
        aria-label={
          open
            ? "Close support chat"
            : unread > 0
              ? `Open support chat, ${unread} unread`
              : "Open support chat"
        }
        aria-expanded={open}
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-3 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-[#1fe07f] text-[#041f17] shadow-[0_10px_28px_rgba(31,224,127,0.45)] ring-1 ring-white/30 transition hover:scale-105 active:scale-95 md:bottom-6 md:right-5"
      >
        <ChatIcon className="h-7 w-7" />
        {unread > 0 && !open ? (
          <span className="absolute -right-1 -top-1 flex h-6 min-w-6 items-center justify-center rounded-full bg-[#e5484d] px-1 text-[12px] font-extrabold text-white ring-2 ring-bg animate-pulse-soft">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>
    </>
  );
}
