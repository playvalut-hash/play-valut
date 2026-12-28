"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDownIcon } from "@/components/icons";
import { isAwayFromBottom } from "@/lib/chat-scroll";

/**
 * WhatsApp-style scroll-to-bottom behaviour for a chat thread
 * (2026-12-27), shared by the player chat and the admin thread:
 *
 * - The chat opens at the bottom (newest message).
 * - The down-arrow appears ONLY when scrolled up into older history;
 *   at the bottom it is hidden.
 * - One tap on the arrow scrolls back to the bottom.
 * - Incoming messages while scrolled up do NOT yank the view down;
 *   they count up as a badge on the arrow. Own sends always scroll.
 */
export function useChatScrollBottom({
  resetKey,
  lastMessageId,
  messageCount,
  lastMessageOwn,
}: {
  /** Changing this (e.g. switching player) reopens at the bottom. */
  resetKey: string;
  lastMessageId: string | undefined;
  messageCount: number;
  /** True when the newest message is the reader's own send. */
  lastMessageOwn: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const [unread, setUnread] = useState(0);
  const awayRef = useRef(false);
  const prevRef = useRef<{ resetKey: string; lastId: string | undefined; count: number }>({
    resetKey,
    lastId: lastMessageId,
    count: messageCount,
  });
  const openedRef = useRef(false);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    awayRef.current = false;
    setAway(false);
    setUnread(0);
  }, []);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const nowAway = isAwayFromBottom(el);
    awayRef.current = nowAway;
    setAway(nowAway);
    if (!nowAway) setUnread(0);
  }, []);

  // Open at the bottom, and reopen at the bottom on conversation switch.
  useEffect(() => {
    const prev = prevRef.current;
    if (!openedRef.current || prev.resetKey !== resetKey) {
      openedRef.current = true;
      prevRef.current = { resetKey, lastId: lastMessageId, count: messageCount };
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
      awayRef.current = false;
      setAway(false);
      setUnread(0);
      return;
    }
    if (lastMessageId === prev.lastId) {
      prevRef.current = { resetKey, lastId: lastMessageId, count: messageCount };
      return;
    }
    // Newest message changed: a genuinely new message arrived (older
    // pages prepend without touching the last id).
    const added = Math.max(1, messageCount - prev.count);
    prevRef.current = { resetKey, lastId: lastMessageId, count: messageCount };
    if (lastMessageOwn || !awayRef.current) {
      scrollToBottom(true);
    } else {
      setUnread((n) => n + added);
    }
  }, [resetKey, lastMessageId, messageCount, lastMessageOwn, scrollToBottom]);

  return { scrollRef, away, unread, onScroll, scrollToBottom, awayRef };
}

export function ScrollToBottomButton({
  away,
  unread,
  onClick,
}: {
  away: boolean;
  unread: number;
  onClick: () => void;
}) {
  if (!away) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={
        unread > 0
          ? `Scroll to latest messages, ${unread} new`
          : "Scroll to latest messages"
      }
      title="Latest messages"
      className="absolute bottom-4 right-4 z-20 flex h-11 w-11 items-center justify-center rounded-full border border-line-2 bg-card-2 text-text-primary shadow-lg shadow-black/40 transition hover:border-gold/60 hover:text-gold"
    >
      <ChevronDownIcon className="h-6 w-6" />
      {unread > 0 ? (
        <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1 text-[10px] font-extrabold text-gold-ink">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </button>
  );
}
