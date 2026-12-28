"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ChatQuote } from "@/lib/chat-quote";
import {
  REACTION_EMOJIS,
  type ChatReactions,
  type ReactionEmoji,
} from "@/lib/chat-reactions";

/**
 * WhatsApp-style quote-reply + reaction pieces shared by the player
 * chat and the admin thread (2026-12-28): swipe right / hover reply
 * button to quote, long-press / hover smiley for the reaction row
 * (❤️👍😂😮😢🙏, tap again removes), a preview strip above the
 * composer, and the quote block inside the sent bubble (click jumps
 * to the original).
 */

function SmileyIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0" />
      <path d="M9 9.5h.01M15 9.5h.01" strokeWidth="2.8" />
    </svg>
  );
}

function ReplyArrowIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 17l-5-5 5-5" />
      <path d="M4 12h9a7 7 0 0 1 7 7v1" />
    </svg>
  );
}

/**
 * Wraps one message: swipe right (touch) or the hover reply button
 * starts a quote reply; long-press (touch/mouse) or the hover smiley
 * opens the reaction row. Reactions show as a small badge under the
 * bubble; tapping the badge reopens the row (tap same emoji removes,
 * a different one replaces — the server toggles). Interactive
 * children (buttons, links, inputs) never trigger the gesture, and
 * vertical scrolling stays native (touch-pan-y).
 */
export function QuoteReplyWrap({
  onReply,
  align,
  reactions,
  myReaction,
  onReact,
  children,
}: {
  onReply?: () => void;
  /** Which side the bubble sits on — the hover buttons go opposite. */
  align: "start" | "end";
  reactions?: ChatReactions;
  myReaction?: ReactionEmoji;
  onReact?: (emoji: ReactionEmoji) => void;
  children: ReactNode;
}) {
  const startRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedRef = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Picker closes on outside tap / Escape, like WhatsApp.
  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setPickerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPickerOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pickerOpen]);

  if (!onReply && !onReact) return <>{children}</>;

  const badge = [reactions?.player, reactions?.admin].filter(Boolean);

  const clearLongPress = () => {
    if (longPressRef.current) {
      clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  return (
    <div
      ref={rootRef}
      className={`group/quote relative flex touch-pan-y items-center gap-1.5 ${align === "end" ? "justify-end" : "justify-start"}`}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("button,a,input,textarea,select")) {
          return;
        }
        startRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
        firedRef.current = false;
        clearLongPress();
        longPressRef.current = setTimeout(() => {
          firedRef.current = true;
          // Long-press = reaction row (WhatsApp); quote stays on
          // swipe / hover reply so the two never fight.
          if (onReact) setPickerOpen(true);
          else onReply?.();
        }, 550);
      }}
      onPointerMove={(e) => {
        const start = startRef.current;
        if (!start || firedRef.current) return;
        const dx = e.clientX - start.x;
        const dy = Math.abs(e.clientY - start.y);
        if (dy > 24) {
          clearLongPress();
          return;
        }
        // Swipe right past the threshold = reply, like WhatsApp.
        if (dx > 56 && dy < 32 && onReply) {
          firedRef.current = true;
          clearLongPress();
          onReply();
        }
      }}
      onPointerUp={() => {
        startRef.current = null;
        clearLongPress();
      }}
      onPointerCancel={() => {
        startRef.current = null;
        clearLongPress();
      }}
      onContextMenu={(e) => {
        // Long-press on mobile also fires context menu — the quote is
        // already set, so swallow the menu instead of selecting text.
        if (firedRef.current) e.preventDefault();
      }}
    >
      <div className="min-w-0 max-w-[calc(100%-4.75rem)]">
      {children}
      {badge.length > 0 ? (
        <div
          className={`relative z-[5] -mt-2.5 flex ${
            align === "end" ? "justify-end pr-2" : "justify-start pl-2"
          }`}
        >
          <button
            type="button"
            onClick={() => onReact && setPickerOpen(true)}
            aria-label={`Reactions: ${badge.join(" ")}`}
            title="React"
            className="flex items-center gap-0.5 rounded-full border border-line bg-card-2 px-1.5 py-0.5 text-[13px] leading-none shadow-md shadow-black/30"
          >
            {badge.map((emoji, i) => (
              <span key={`${emoji}-${i}`} aria-hidden="true">
                {emoji}
              </span>
            ))}
          </button>
        </div>
      ) : null}
      </div>
      {pickerOpen && onReact ? (
        <div
          role="group"
          aria-label="React to this message"
          className={`absolute -top-3 z-20 flex -translate-y-full items-center gap-0.5 rounded-full border border-line bg-card-2 p-1 shadow-xl shadow-black/40 ${
            align === "end" ? "right-0" : "left-0"
          }`}
        >
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-label={`React ${emoji}`}
              aria-pressed={myReaction === emoji}
              onClick={() => {
                setPickerOpen(false);
                onReact(emoji);
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-full text-[19px] leading-none transition hover:scale-125 hover:bg-white/10 ${
                myReaction === emoji ? "bg-gold/25 ring-1 ring-gold" : ""
              }`}
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : null}
      <div
        className={`z-10 flex shrink-0 gap-1 ${
          align === "end" ? "order-first" : "order-last"
        }`}
      >
        {onReact ? (
          <button
            type="button"
            onClick={() => setPickerOpen((open) => !open)}
            aria-label="React to this message"
            title="React"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-card-2 text-text-secondary opacity-70 shadow-md shadow-black/30 transition hover:text-gold focus-visible:opacity-100 lg:opacity-0 lg:group-hover/quote:opacity-100"
          >
            <SmileyIcon className="h-4 w-4" />
          </button>
        ) : null}
        {onReply ? (
          <button
            type="button"
            onClick={onReply}
            aria-label="Reply to this message"
            title="Reply"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-card-2 text-text-secondary opacity-70 shadow-md shadow-black/30 transition hover:text-gold focus-visible:opacity-100 lg:opacity-0 lg:group-hover/quote:opacity-100"
          >
            <ReplyArrowIcon className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The quoted block inside a sent bubble. Click jumps to the original. */
export function QuoteBlock({
  quote,
  label,
  onJump,
  tone = "dark",
}: {
  quote: ChatQuote;
  label: string;
  onJump?: (id: string) => void;
  /** "mine" sits on the coloured own-bubble, "dark" on the dark one. */
  tone?: "mine" | "dark";
}) {
  return (
    <button
      type="button"
      onClick={() => onJump?.(quote.id)}
      aria-label={`Jump to quoted message from ${label}`}
      className={`mb-1.5 block w-full rounded-lg border-l-[3px] px-2.5 py-1.5 text-left transition ${
        tone === "mine"
          ? "border-white/70 bg-black/20 hover:bg-black/30"
          : "border-gold bg-white/5 hover:bg-white/10"
      }`}
    >
      <span
        className={`block text-[11px] font-bold leading-tight ${
          tone === "mine" ? "text-white" : "text-gold"
        }`}
      >
        {label}
      </span>
      <span className="mt-0.5 line-clamp-2 block whitespace-pre-wrap break-words text-[12.5px] leading-snug opacity-90">
        {quote.text}
      </span>
    </button>
  );
}

/** Preview strip above the composer while a quote is armed. */
export function ComposerQuotePreview({
  quote,
  label,
  onCancel,
}: {
  quote: ChatQuote;
  label: string;
  onCancel: () => void;
}) {
  return (
    <div className="mb-2 flex items-stretch gap-2 rounded-xl border border-line bg-card-2 py-1.5 pl-3 pr-1.5">
      <span className="w-[3px] shrink-0 rounded bg-gold" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-bold leading-tight text-gold">
          Replying to {label}
        </span>
        <span className="mt-0.5 line-clamp-2 block whitespace-pre-wrap break-words text-[12.5px] leading-snug text-text-secondary">
          {quote.text}
        </span>
      </span>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel reply"
        className="flex h-8 w-8 shrink-0 items-center justify-center self-center rounded-full text-text-muted transition hover:bg-white/5 hover:text-text-primary"
      >
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}

/** Scroll to a message and flash a ring around it (search-jump style). */
export function jumpToChatMessage(id: string): boolean {
  const el = document.getElementById(`msg-${id}`);
  if (!el) return false;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("ring-2", "ring-gold", "rounded-2xl");
  window.setTimeout(
    () => el.classList.remove("ring-2", "ring-gold", "rounded-2xl"),
    2200,
  );
  return true;
}
