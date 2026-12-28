"use client";

import { useRef, type ReactNode } from "react";
import type { ChatQuote } from "@/lib/chat-quote";

/**
 * WhatsApp-style quote-reply pieces shared by the player chat and the
 * admin thread (2026-12-28): swipe right / long-press / hover reply
 * button to quote, a preview strip above the composer, and the quote
 * block inside the sent bubble (click jumps to the original).
 */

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
 * Wraps one message: swipe right (touch), long-press (touch/mouse),
 * or the hover reply button starts a quote reply. Interactive
 * children (buttons, links, inputs) never trigger the gesture, and
 * vertical scrolling stays native (touch-pan-y).
 */
export function QuoteReplyWrap({
  onReply,
  align,
  children,
}: {
  onReply?: () => void;
  /** Which side the bubble sits on — the hover button goes opposite. */
  align: "start" | "end";
  children: ReactNode;
}) {
  const startRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firedRef = useRef(false);

  if (!onReply) return <>{children}</>;

  const clearLongPress = () => {
    if (longPressRef.current) {
      clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  return (
    <div
      className="group/quote relative touch-pan-y"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest("button,a,input,textarea,select")) {
          return;
        }
        startRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
        firedRef.current = false;
        clearLongPress();
        longPressRef.current = setTimeout(() => {
          firedRef.current = true;
          onReply();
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
        if (dx > 56 && dy < 32) {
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
      {children}
      <button
        type="button"
        onClick={onReply}
        aria-label="Reply to this message"
        title="Reply"
        className={`absolute top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-line bg-card-2 text-text-secondary opacity-0 shadow-md shadow-black/30 transition hover:text-gold focus-visible:opacity-100 group-hover/quote:opacity-100 ${
          align === "end" ? "left-0" : "right-0"
        }`}
      >
        <ReplyArrowIcon className="h-4 w-4" />
      </button>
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
