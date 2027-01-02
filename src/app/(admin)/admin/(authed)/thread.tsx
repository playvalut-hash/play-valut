"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";

import { createClient } from "@/lib/supabase/client";

import type { AdminInfo, ChatMessageView, PlayerOverview } from "../../_actions";
import {
  decryptAccountPassword,
  markAccountActive,
  reactToMessage,
  sendActivationCard,
  sendAdminMessage,
  adminSendChatImage,
  sendGamesList,
  sendPayList,
  sendSingleGame,
  sendSingleMethod,
  getThreadOlder,
} from "../../_actions";
import { cn } from "@/lib/utils";
import { reportActionError } from "@/lib/stale-client";
import {
  CardIcon,
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  GamepadIcon,
  ImageIcon,
  LinkIcon,
  SendIcon,
} from "@/components/icons";
import { expandShortcut } from "@/lib/text-expander";
import { bubbleColor } from "@/lib/bubble-colors";
import { displayTagLabel, tagColor } from "@/lib/tag-colors";
import {
  makeChatQuote,
  quoteSenderLabel,
  type ChatQuote,
} from "@/lib/chat-quote";
import {
  ComposerQuotePreview,
  QuoteBlock,
  QuoteReplyWrap,
  jumpToChatMessage,
} from "@/components/chat-quote";
import {
  isReactableKind,
  type ChatReactions,
  type ReactionEmoji,
} from "@/lib/chat-reactions";
import { THUMBS_UP, isThumbsUpOnly } from "@/lib/chat-thumbs";
import {
  ScrollToBottomButton,
  useChatScrollBottom,
} from "@/components/chat-scroll-bottom";
import { useShortcutMap } from "./use-shortcut-map";
import dynamic from "next/dynamic";

// Speed: viewer loads only when a screenshot is opened.
const ScreenshotViewer = dynamic(() => import("./screenshot-viewer"), {
  ssr: false,
});
import {
  ApproveButton,
  Avatar,
  StatusChip,
  bubbleTime,
  fullDateTime,
} from "./ui-bits";
import { safeHref } from "@/lib/urls";
import { chipAdminLabel, parseChip } from "@/lib/promotions";
import {
  GAMES_LIST_TITLE,
  PAY_LIST_TITLE,
  paymentDetailsLead,
  singleGameTitle,
} from "@/lib/auto-messages";

/* ── Account card (fixed 400px, never stretches — PRD Change 21a) ──────── */

function AccountCard({
  admin,
  playerName,
  msg,
  onMutated,
  refreshKey = 0,
}: {
  admin: AdminInfo;
  playerName: string;
  msg: ChatMessageView & { account: NonNullable<ChatMessageView["account"]> };
  onMutated?: () => void;
  /** Bumps when the account changes: a revealed password refetches
   *  in place so the new one shows directly, no hard refresh. */
  refreshKey?: number;
}) {
  const { account } = msg;
  const [revealed, setRevealed] = useState(false);
  const [password, setPassword] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [approving, setApproving] = useState(false);
  // Optimistic status: flips to "active" the moment Approve is tapped.
  const [optimisticActive, setOptimisticActive] = useState(false);
  const status = optimisticActive ? "active" : account.status;
  const seenRefreshKey = useRef(refreshKey);
  const revealedRef = useRef(revealed);
  useEffect(() => {
    revealedRef.current = revealed;
  }, [revealed]);

  useEffect(() => {
    if (seenRefreshKey.current === refreshKey) return;
    seenRefreshKey.current = refreshKey;
    if (!revealedRef.current) {
      setPassword(null);
      return;
    }
    let cancelled = false;
    decryptAccountPassword(admin.id, account.accountId)
      .then((pw) => {
        if (!cancelled) setPassword(pw);
      })
      .catch(() => {
        if (!cancelled) setPassword(null);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey, admin.id, account.accountId]);

  async function approve() {
    if (approving) return;
    setApproving(true);
    setOptimisticActive(true); // instant visual feedback
    try {
      await markAccountActive(admin.id, account.accountId);
      void onMutated?.();
    } catch {
      setOptimisticActive(false); // revert on failure
    } finally {
      setApproving(false);
    }
  }

  async function reveal() {
    if (revealed) {
      setRevealed(false);
      return;
    }
    // Always fetch fresh: the password may have just been reset or
    // edited, and a cached copy would keep showing the old one
    // until a hard refresh (user rule, 2026-12-23).
    setBusy(true);
    try {
      const pw = await decryptAccountPassword(admin.id, account.accountId);
      setPassword(pw);
      setRevealed(true);
    } catch {
      // leave masked
    } finally {
      setBusy(false);
    }
  }

  // Username copy is its own action (v2 Phase 3): the old username
  // button reused copy(), which writes the PASSWORD to the clipboard.
  async function copyUsername() {
    try {
      await navigator.clipboard.writeText(account.username);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  async function copy() {
    // Fresh fetch, same reason as reveal(): never copy a stale password.
    setBusy(true);
    let pw: string;
    try {
      pw = await decryptAccountPassword(admin.id, account.accountId);
      setPassword(pw);
    } catch {
      setBusy(false);
      return;
    }
    setBusy(false);
    try {
      await navigator.clipboard.writeText(pw);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <div className="w-[400px] max-w-full rounded-2xl border border-gold/30 bg-surface-elevated p-3 shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-gold">{account.gameName}</span>
        <StatusChip status={status} />
      </div>
      <dl className="mt-2 space-y-1.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-text-muted">Username</dt>
          <dd className="flex items-center gap-1.5 font-mono text-text-primary">
            {account.username}
            <button
              type="button"
              onClick={copyUsername}
              aria-label="Copy username"
              className="admin-focus rounded p-0.5 text-text-muted hover:text-gold"
            >
              {copied ? (
                <CheckIcon className="h-3.5 w-3.5 text-success" />
              ) : (
                <CopyIcon className="h-3.5 w-3.5" />
              )}
            </button>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-text-muted">Password</dt>
          <dd className="flex items-center gap-1.5 font-mono text-text-primary">
            {revealed && password ? password : "••••••••"}
            <button
              type="button"
              onClick={reveal}
              disabled={busy}
              aria-label={revealed ? "Hide password" : "Show password"}
              className="admin-focus rounded p-0.5 text-text-muted hover:text-gold disabled:opacity-40"
            >
              {revealed ? (
                <EyeOffIcon className="h-3.5 w-3.5" />
              ) : (
                <EyeIcon className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={copy}
              aria-label="Copy password"
              className="admin-focus rounded p-0.5 text-text-muted hover:text-gold"
            >
              <CopyIcon className="h-3.5 w-3.5" />
            </button>
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-[10px] text-text-muted">
        For {playerName} · created {fullDateTime(msg.createdAt)}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const pw = await decryptAccountPassword(admin.id, account.accountId);
            await navigator.clipboard.writeText(
              `${account.gameName}\nUsername: ${account.username}\nPassword: ${pw}`,
            );
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            // clipboard unavailable
          } finally {
            setBusy(false);
          }
        }}
        className="admin-focus mt-2 w-full rounded-lg border border-gold/40 px-3 py-1.5 text-xs font-semibold text-gold transition hover:bg-gold/10 disabled:opacity-40"
      >
        {copied ? "Copied ✓" : "Copy card"}
      </button>
      {status === "creating" && (
        <ApproveButton
          approving={approving}
          onApprove={approve}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-green px-4 py-2.5 text-[13px] font-bold text-[#03231a] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-50"
        />
      )}
    </div>
  );
}

/* ── Message bubble ────────────────────────────────────────────────────── */

/* Echo ids must stay unique even when two echoes are appended in the
   same tick (sendOneMethod appends text + card). Module scope keeps the
   React Compiler purity lint happy: no impure calls inside the
   component body. */
let echoSeq = 0;
function nextEchoId(): string {
  echoSeq += 1;
  return `echo-${Date.now()}-${echoSeq}`;
}

/* ── Activation card (kind "activate", migration 0033) ─────────────────
 * Admin side: a preview of what the guest sees. The button is visual
 * only here (admins never activate) — the raw link stays selectable
 * below so the admin can verify or copy it. The player side renders
 * the same card with a real link button. */
function ActivateCard({ url }: { url: string }) {
  return (
    <div className="w-[400px] max-w-full overflow-hidden rounded-2xl border border-gold/30 bg-surface-card shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
      <div
        className="flex items-center gap-2.5 px-3 py-2.5"
        style={{
          background: "linear-gradient(135deg, var(--color-gold-2), var(--color-gold))",
          color: "var(--color-gold-ink)",
        }}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/20 text-base font-extrabold">
          🔑
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[9px] font-bold uppercase tracking-widest opacity-80">
            Guest activation
          </span>
          <span className="block truncate text-[14px] font-extrabold leading-tight">
            Activate your account
          </span>
        </span>
      </div>
      <div className="space-y-2 px-3 py-2.5">
        <p className="text-xs leading-relaxed text-text-secondary">
          Keep your chat, games and deposits — tap the button, then
          Continue with Google.
        </p>
        <span className="inline-flex items-center gap-1 rounded-lg bg-gold px-3 py-1.5 text-xs font-bold text-gold-ink">
          Activate account
        </span>
        <p className="break-all font-mono text-[10px] text-text-muted">
          {url}
        </p>
      </div>
    </div>
  );
}

const MessageItem = memo(function MessageItem({
  admin,
  playerName,
  msg,
  onViewShot,
  onMutated,
  receipt,
  accountsLiveNonce = 0,
  bubbleColorId,
  onQuoteJump,
}: {
  admin: AdminInfo;
  playerName: string;
  msg: ChatMessageView;
  onViewShot: (src: string, caption: string | null) => void;
  onMutated?: () => void;
  receipt?: "delivered" | "seen";
  /** Bumps on game_accounts changes: remounts credential cards. */
  accountsLiveNonce?: number;
  /** Admin-picked player bubble colour (same as player site). */
  bubbleColorId?: string;
  onQuoteJump?: (id: string) => void;
}) {
  if (msg.kind === "system") {
    const chip = parseChip(msg.text);
    return (
      <div className="admin-msg-in flex justify-center py-1">
        <span className="max-w-[80%] rounded-full border border-surface-border bg-surface-elevated px-3 py-1 text-center text-[11px] text-text-secondary">
          {chip ? chipAdminLabel(chip) : msg.text}
        </span>
      </div>
    );
  }

  if (msg.kind === "account" && msg.account) {
    const mine = msg.sender !== "player"; // support side = admin-typed AND system auto messages (Build 58 separation fix)
    return (
      <div className={cn("admin-msg-in flex py-1", mine ? "justify-end" : "justify-start")}>
        <AccountCard
          admin={admin}
          playerName={playerName}
          msg={{ ...msg, account: msg.account }}
          onMutated={onMutated}
          refreshKey={accountsLiveNonce}
        />
      </div>
    );
  }

  // Deleted account (v2 Phase 2, audit M15): the card row is gone, so
  // render an explicit note instead of a silent gap in the thread.
  if (msg.kind === "account" && !msg.account) {
    return (
      <div className="admin-msg-in flex justify-center py-1">
        <span className="max-w-[80%] rounded-full border border-surface-border bg-surface-elevated px-3 py-1 text-center text-[11px] text-text-secondary">
          {msg.deletedGameName
            ? `${msg.deletedGameName} account was deleted.`
            : "This game account was deleted."}
        </span>
      </div>
    );
  }

  if (msg.kind === "games_list" || msg.kind === "pay_list") {
    return (
      <div className="admin-msg-in flex justify-end py-1">
        <div className="w-[400px] max-w-full rounded-2xl border border-surface-border bg-surface-card p-3.5">
          <p className="text-xs font-semibold text-text-primary">{msg.listTitle}</p>
          <p className="mt-1 text-[11px] text-text-secondary">
            {msg.picked
              ? `Customer picked: ${msg.pickedName ?? msg.picked.id}`
              : "Waiting for the customer to pick…"}
          </p>
        </div>
      </div>
    );
  }

  if (msg.kind === "payment_card" && msg.paymentCard) {
    const card = msg.paymentCard;
    return (
      <div className="admin-msg-in flex justify-end py-1">
        <div className="w-[400px] max-w-full overflow-hidden rounded-2xl border border-gold/30 bg-surface-card shadow-[0_4px_16px_rgba(0,0,0,0.35)]">
          {/* Header band — brand tile + label + Deposit tag */}
          <div
            className="flex items-center gap-2.5 px-3 py-2.5"
            style={{
              background: card.brandColor ?? "linear-gradient(135deg, var(--color-gold-2), var(--color-gold))",
              color: card.brandColor ? "#ffffff" : "var(--color-gold-ink)",
            }}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/20 text-base font-extrabold">
              {card.name.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[9px] font-bold uppercase tracking-widest opacity-80">
                Payment method
              </span>
              <span className="block truncate text-[14px] font-extrabold leading-tight">
                {card.name}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-black/25 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide">
              Deposit
            </span>
          </div>
          {/* Body — labelled rows */}
          <div className="space-y-2 px-3 py-2.5">
            {card.accountName && (
              <div className="flex items-baseline justify-between gap-3">
                <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                  Name
                </span>
                <span className="text-right text-xs font-semibold text-text-primary">
                  {card.accountName}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                Send to
              </span>
              <span className="flex items-center gap-1.5">
                <span className="rounded-md bg-surface-input px-2 py-1 font-mono text-xs font-bold text-gold">
                  {card.handle}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      void navigator.clipboard.writeText(card.handle);
                    } catch {
                      // noop
                    }
                  }}
                  aria-label="Copy payment handle"
                  className="admin-focus rounded p-1 text-text-muted hover:text-gold"
                >
                  <CopyIcon className="h-3.5 w-3.5" />
                </button>
              </span>
            </div>
            {card.note && (
              <div className="flex items-baseline justify-between gap-3">
                <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                  Note
                </span>
                <span className="text-right text-xs text-text-secondary">{card.note}</span>
              </div>
            )}
            {safeHref(card.payLink) && (
              <a
                href={safeHref(card.payLink) ?? ""}
                target="_blank"
                rel="noreferrer"
                className="admin-focus inline-flex items-center gap-1 pt-0.5 text-[11px] font-semibold text-gold hover:underline"
              >
                <LinkIcon className="h-3 w-3" /> Open pay link
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (msg.kind === "shot" && msg.screenshotUrl) {
    const mine = msg.sender !== "player"; // support side = admin-typed AND system auto messages (Build 58 separation fix)
    return (
      <div className={cn("admin-msg-in flex py-1", mine ? "justify-end" : "justify-start")}>
        <button
          type="button"
          onClick={() => onViewShot(msg.screenshotUrl!, msg.screenshotCaption)}
          className="admin-focus overflow-hidden rounded-2xl border border-surface-border"
          aria-label="Open screenshot full screen"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={msg.screenshotUrl}
            alt={msg.screenshotCaption ?? "Screenshot"}
            className="max-h-48 max-w-[240px] object-cover"
          />
        </button>
      </div>
    );
  }

  if (msg.kind === "activate" && msg.activateUrl) {
    return (
      <div className="admin-msg-in flex justify-end py-1">
        <ActivateCard url={msg.activateUrl} />
      </div>
    );
  }

  // text — own (support) bubbles use the admin-picked colour/right,
  // same rule as the player site (own = chosen colour); player
  // bubbles dark/left so the two sides stay unmistakable.
  const mine = msg.sender !== "player"; // support side = admin-typed AND system auto messages (Build 58 separation fix)
  const ownBubble = bubbleColor(bubbleColorId);
  // Meta-style thumbs up: one big emoji, no bubble background.
  const thumb = isThumbsUpOnly(msg.text) && !msg.quote;
  return (
    <div className={cn("admin-msg-in flex items-end gap-1.5 py-0.5", mine ? "justify-end" : "justify-start")}>
      {!mine && <Avatar name={playerName} size="sm" />}
      <div
        className={
          thumb
            ? "px-1 py-0.5"
            : cn(
                "max-w-[400px] rounded-2xl px-3 py-2 shadow-sm shadow-black/20",
                mine
                  ? "rounded-br-md font-medium"
                  : "rounded-bl-md border border-surface-border bg-surface-card text-text-primary",
              )
        }
        style={
          mine && !thumb
            ? { backgroundColor: ownBubble.bg, color: ownBubble.text }
            : undefined
        }
      >
        {msg.quote ? (
          <QuoteBlock
            quote={msg.quote}
            label={quoteSenderLabel(msg.quote, "admin", playerName)}
            onJump={onQuoteJump}
            tone={mine ? "mine" : "dark"}
          />
        ) : null}
        <p
          className={
            thumb
              ? "text-[44px] leading-none"
              : "whitespace-pre-wrap break-words text-[13.5px] leading-normal"
          }
        >
          {thumb ? THUMBS_UP : msg.text}
        </p>
        <p
          className={cn(
            "mt-0.5 text-right text-[10px]",
            mine && !thumb ? "" : "text-text-muted",
          )}
          style={
            mine && !thumb
              ? { color: ownBubble.text, opacity: 0.7 }
              : undefined
          }
          title={fullDateTime(msg.createdAt)}
        >
          {bubbleTime(msg.createdAt)}
          {mine && receipt ? (
            <span className="ml-1 font-semibold">
              {receipt === "seen" ? "\u2713\u2713 Seen" : "\u2713 Delivered"}
            </span>
          ) : null}
        </p>
      </div>
    </div>
  );
});

/* ── Thread ────────────────────────────────────────────────────────────── */

function PanelRightIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M14.5 4v16" />
    </svg>
  );
}

export default function ThreadView({
  admin,
  player,
  thread,
  games,
  gamesCount,
  methods,
  methodsCount,
  onMutated,
  accountsLiveNonce = 0,
  onAppendOptimistic,
  onDropOptimistic,
  onPrependOlder,
  onBack,
  onShowDetails,
  panelCollapsed,
  onTogglePanel,
  bubbleColorId = "gold",
}: {
  admin: AdminInfo;
  player: PlayerOverview;
  thread: ChatMessageView[];
  games: Array<{ id: string; name: string }>;
  gamesCount: number;
  methods: Array<{
    id: string;
    name: string;
    brandColor: string | null;
    accountName: string;
    handle: string;
    note: string | null;
    payLink: string | null;
  }>;
  methodsCount: number;
  onMutated?: () => void;
  /** Realtime game_accounts changes for this player (inbox shell). */
  accountsLiveNonce?: number;
  /** Optimistic sends: append a local echo instantly, drop it on failure
   *  (the shell prunes it once the real message arrives on refresh). */
  onAppendOptimistic?: (msg: ChatMessageView) => void;
  onDropOptimistic?: (id: string) => void;
  /** Prepend older pages loaded by the thread itself (audit M3). */
  onPrependOlder?: (messages: ChatMessageView[]) => void;
  /** Mobile only: back to the player list / open the details panel. The
   *  thread header owns these now (Build 39 merged the shell's separate
   *  mobile nav bar into this one bar). */
  onBack?: () => void;
  onShowDetails?: () => void;
  /** Desktop: details-panel collapse (Build 50). */
  panelCollapsed?: boolean;
  onTogglePanel?: () => void;
  bubbleColorId?: string;
}) {
  const [draft, setDraft] = useState("");
  // WhatsApp-style quote reply, keyed by player: switching chats
  // never carries an armed quote into another player's thread.
  const [quoteState, setQuoteState] = useState<{
    playerId: string;
    quote: ChatQuote;
  } | null>(null);
  const quote = quoteState?.playerId === player.id ? quoteState.quote : null;
  // Optimistic reaction overrides by message id (thread state lives
  // in the inbox shell; realtime refresh reconciles and the override
  // then matches the server copy).
  const [reactionOverrides, setReactionOverrides] = useState<
    Record<string, ChatReactions>
  >({});
  const [reactError, setReactError] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  // Composer send queue: rapid sends must never wait on the send
  // button. Each click echoes instantly and clears the composer at
  // once; the server work runs in click order on this chain, so no
  // message is lost and server order always matches send order. The
  // button is therefore never disabled by an in-flight send.
  const sendQueueRef = useRef<Promise<void>>(Promise.resolve());
  const [sendListBusy, setSendListBusy] = useState<"games" | "pay" | "single" | "single-method" | null>(null);
  const [gamesOpen, setGamesOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [viewer, setViewer] = useState<{ src: string; caption: string | null } | null>(null);
  // WhatsApp-style scroll: opens at the bottom, down-arrow only when
  // scrolled up, player messages badge on the arrow instead of
  // yanking the agent down (2026-12-27).
  const {
    scrollRef,
    away: chatAway,
    unread: chatUnread,
    onScroll: onChatScroll,
    scrollToBottom: scrollChatToBottom,
  } = useChatScrollBottom({
    resetKey: player.id,
    lastMessageId: thread[thread.length - 1]?.id,
    messageCount: thread.length,
    lastMessageOwn: thread[thread.length - 1]?.sender === "admin",
  });
  const [chatSearch, setChatSearch] = useState("");
  const [searchIdx, setSearchIdx] = useState(0);
  const searchMatches = chatSearch.trim()
    ? thread.filter((m) => {
        const haystack =
          `${m.text ?? ""} ${m.account?.username ?? ""} ${m.account?.gameName ?? ""} ${m.listTitle ?? ""} ${m.pickedName ?? ""}`.toLowerCase();
        return chatSearch
          .trim()
          .toLowerCase()
          .split(/\s+/)
          .every((word) => haystack.includes(word));
      })
    : [];
  const jumpToMessage = (id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ring-2", "ring-gold", "rounded-2xl");
    window.setTimeout(() => el.classList.remove("ring-2", "ring-gold", "rounded-2xl"), 2200);
  };
  // Details panel account click -> jump to that account card in chat.
  useEffect(() => {
    const onJump = (e: Event) => {
      const accountId = (e as CustomEvent<string>).detail;
      const target = [...thread].reverse().find(
        (m) => m.kind === "account" && m.account?.accountId === accountId,
      );
      if (target) jumpToMessage(target.id);
    };
    window.addEventListener("pv:jump-account", onJump);
    return () => window.removeEventListener("pv:jump-account", onJump);
  }, [thread]);
  // Older-history paging (audit M3): the button shows while a full
  // window is on screen and the server has not said "no more".
  // Per-player exhaustion flags (audit M3): keyed by player so switching
  // conversations needs no reset effect (set-state-in-effect is linted).
  const [olderExhaustedByPlayer, setOlderExhaustedByPlayer] = useState<
    Record<string, boolean>
  >({});
  const olderExhausted = olderExhaustedByPlayer[player.id] ?? false;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const restoreRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);

  // Live "player is typing" via Realtime broadcast (Meta Business style).
  const [playerTyping, setPlayerTyping] = useState(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingChannelRef = useRef<ReturnType<
    ReturnType<typeof createClient>["channel"]
  > | null>(null);
  const lastTypingSentRef = useRef(0);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`typing:${player.id}`)
      .on("broadcast", { event: "typing" }, (msg) => {
        const from = (msg.payload as { from?: string } | null)?.from;
        if (from !== "player") return;
        setPlayerTyping(true);
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => setPlayerTyping(false), 3000);
      })
      .subscribe();
    typingChannelRef.current = channel;
    return () => {
      typingChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [player.id]);

  const broadcastAdminTyping = useCallback(() => {
    const now = Date.now();
    if (now - lastTypingSentRef.current < 2500) return;
    lastTypingSentRef.current = now;
    void typingChannelRef.current?.send({
      type: "broadcast",
      event: "typing",
      payload: { from: "admin" },
    });
  }, []);

  // Background reconcile after any send/action: never awaited, so
  // the send queue and chip busy states release on the insert, not
  // on the refetch (speed rule 2026-12-24).
  const changed = useCallback(() => {
    void onMutated?.();
  }, [onMutated]);
  const viewShot = useCallback(
    (src: string, caption: string | null) => setViewer({ src, caption }),
    [setViewer],
  );

  // Newest-message scrolling lives in useChatScrollBottom above:
  // bottom on open/player switch, own sends scroll, player messages
  // while scrolled up badge on the arrow instead of yanking down.

  // After prepending older pages, keep the view stable instead of
  // jumping: the height was captured in loadOlder before the state
  // change, so shift scrollTop by exactly the added height.
  useEffect(() => {
    const el = scrollRef.current;
    const pending = restoreRef.current;
    if (el && pending) {
      el.scrollTop = pending.prevTop + (el.scrollHeight - pending.prevHeight);
      restoreRef.current = null;
    }
  }, [thread, scrollRef]);

  async function loadOlder() {
    const oldest = thread[0];
    if (!oldest || loadingOlder) return;
    const playerIdAtStart = player.id;
    const el = scrollRef.current;
    restoreRef.current = el
      ? { prevHeight: el.scrollHeight, prevTop: el.scrollTop }
      : null;
    setLoadingOlder(true);
    try {
      const page = await getThreadOlder(playerIdAtStart, {
        beforeCreatedAt: new Date(oldest.createdAt).toISOString(),
        beforeId: oldest.id,
      });
      if (player.id !== playerIdAtStart) return;
      onPrependOlder?.(page.messages);
      if (!page.hasMore) {
        setOlderExhaustedByPlayer((prev) => ({ ...prev, [playerIdAtStart]: true }));
      }
    } catch {
      restoreRef.current = null;
    } finally {
      setLoadingOlder(false);
    }
  }

  // Optimistic echoes: a send shows instantly (like typing in the
  // editor) instead of waiting out the server round trip. The shell
  // prunes an echo once the refreshed thread contains its real message;
  // on failure the sender drops it and restores the draft.
  function makeEcho(
    kind: ChatMessageView["kind"],
    fields: Partial<ChatMessageView>,
  ): ChatMessageView {
    return {
      id: nextEchoId(),
      playerId: player.id,
      sender: "admin",
      kind,
      createdAt: new Date().toISOString(),
      text: null,
      account: null,
      listTitle: null,
      picked: null,
      pickedName: null,
      paymentCard: null,
      screenshotUrl: null,
      screenshotCaption: null,
      readByPlayer: false,
      readByAdmin: true,
      activateUrl: null,
      ...fields,
    };
  }

  // Image echoes use blob URLs — revoke them once the echo leaves the
  // thread (cleanup only, no state change, so no effect-setState issue).
  const echoUrlsRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    const ids = new Set(thread.map((m) => m.id));
    for (const [id, url] of echoUrlsRef.current) {
      if (!ids.has(id)) {
        URL.revokeObjectURL(url);
        echoUrlsRef.current.delete(id);
      }
    }
  }, [thread]);
  useEffect(
    () => () => {
      for (const url of echoUrlsRef.current.values()) URL.revokeObjectURL(url);
      echoUrlsRef.current.clear();
    },
    [],
  );

  const startQuote = useCallback((msg: ChatMessageView) => {
    const armed = makeChatQuote({
      id: msg.id,
      sender: msg.sender,
      kind: msg.kind,
      body: {
        text: msg.text ?? undefined,
        caption: msg.screenshotCaption ?? undefined,
        title: msg.listTitle ?? undefined,
        snapshot: msg.paymentCard
          ? { name: msg.paymentCard.name }
          : undefined,
      },
    });
    if (!armed) return;
    setQuoteState({ playerId: player.id, quote: armed });
    requestAnimationFrame(() => document.getElementById("admin-chat-input")?.focus());
  }, [player.id]);

  async function jumpToQuote(id: string) {
    if (jumpToChatMessage(id)) return;
    await loadOlder();
    window.setTimeout(() => jumpToChatMessage(id), 80);
  }

  // Reaction: instant optimistic badge, server toggle behind it,
  // rollback + plain error if it fails (never silent).
  const handleReact = useCallback(
    (msg: ChatMessageView, emoji: ReactionEmoji) => {
      const current = reactionOverrides[msg.id] ?? msg.reactions ?? {};
      const optimistic: ChatReactions = { ...current };
      if (optimistic.admin === emoji) delete optimistic.admin;
      else optimistic.admin = emoji;
      setReactError(null);
      setReactionOverrides((prev) => ({ ...prev, [msg.id]: optimistic }));
      void (async () => {
        try {
          const res = await reactToMessage(admin.id, {
            playerId: player.id,
            messageId: msg.id,
            emoji,
          });
          if (!res.ok) throw new Error(res.error);
          setReactionOverrides((prev) => ({
            ...prev,
            [msg.id]: res.reactions,
          }));
          changed();
        } catch (e) {
          setReactionOverrides((prev) => ({ ...prev, [msg.id]: current }));
          setReactError(
            reportActionError(e, "Couldn't react. Try again."),
          );
        }
      })();
    },
    [admin.id, player.id, reactionOverrides, changed],
  );

  async function sendText(override?: string) {
    const text = (override ?? draft).trim();
    if (!text) return;
    // Thumbs-up quick send is standalone (Meta-style): it never
    // carries an armed quote, never clears it, and leaves any
    // typed draft untouched.
    const armedQuote = override ? null : quote;
    if (!override) setQuoteState(null);
    const echo = makeEcho("text", { text, quote: armedQuote });
    onAppendOptimistic?.(echo);
    if (!override) setDraft("");
    const work = sendQueueRef.current.then(async () => {
      try {
        await sendAdminMessage(admin.id, {
          playerId: player.id,
          text,
          ...(armedQuote ? { quoteId: armedQuote.id } : {}),
        });
        changed();
      } catch {
        onDropOptimistic?.(echo.id);
        // Restore the lost message without clobbering text typed since.
        setDraft((prev) => (prev ? `${text}\n${prev}` : text));
        if (armedQuote)
          setQuoteState({ playerId: player.id, quote: armedQuote });
      }
    });
    sendQueueRef.current = work.catch(() => {});
  }

  // Text shortcuts (Build 59): enabled shortcuts load once per admin and
  // expand inline while typing (key + space). Fails soft to none.
  const shortcutMap = useShortcutMap(admin.id);

  // Auto-growing composer (Build 59): grows with the text up to a cap,
  // then scrolls — like a professional chat system. The cap is also
  // viewport-relative so the box never eats a small window: at most
  // 150px, and at most a quarter of the window height.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150, Math.floor(window.innerHeight * 0.25))}px`;
  }, [draft]);

  const imageInputRef = useRef<HTMLInputElement>(null);

  async function sendImageFile(file: File) {
    if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) return;
    const url = URL.createObjectURL(file);
    const echo = makeEcho("shot", {
      screenshotUrl: url,
      screenshotCaption: "Image from support",
    });
    echoUrlsRef.current.set(echo.id, url);
    onAppendOptimistic?.(echo);
    const work = sendQueueRef.current.then(async () => {
      try {
        const fd = new FormData();
        fd.append("screenshot", file);
        await adminSendChatImage(admin.id, player.id, fd);
        changed();
      } catch {
        onDropOptimistic?.(echo.id);
        URL.revokeObjectURL(url);
        echoUrlsRef.current.delete(echo.id);
      }
    });
    sendQueueRef.current = work.catch(() => {});
  }

  const [sendLinkBusy, setSendLinkBusy] = useState(false);

  // Guest activation link (guests have no email — that is the guest
  // marker: every registered account, email or Google, has one).
  // Sent as a gold CARD (kind "activate"), not a text bubble: the guest
  // taps the button in their own session, so /app opens with
  // ?activate=1 and the activate sheet opens on its own. Same
  // send/echo pattern as sendText.
  async function sendActivationLink() {
    if (sendLinkBusy) return;
    setSendLinkBusy(true);
    const url = `${window.location.origin}/app?activate=1`;
    const echo = makeEcho("activate", { activateUrl: url });
    onAppendOptimistic?.(echo);
    try {
      await sendActivationCard(admin.id, player.id, url);
      changed();
    } catch {
      onDropOptimistic?.(echo.id);
    } finally {
      setSendLinkBusy(false);
    }
  }

  async function sendList(kind: "games" | "pay") {
    if (sendListBusy) return;
    setSendListBusy(kind);
    // Optimistic: the list card shows on click, not after the round trip.
    const echo = makeEcho(kind === "games" ? "games_list" : "pay_list", {
      listTitle: kind === "games" ? GAMES_LIST_TITLE : PAY_LIST_TITLE,
      picked: null,
    });
    onAppendOptimistic?.(echo);
    try {
      if (kind === "games") await sendGamesList(admin.id, player.id);
      else await sendPayList(admin.id, player.id);
      changed();
    } catch {
      onDropOptimistic?.(echo.id);
    } finally {
      setSendListBusy(null);
    }
  }

  async function sendOneGame(gameId: string, gameName: string) {
    if (sendListBusy) return;
    setSendListBusy("single");
    setGamesOpen(false); // Chips disappear immediately
    // Professional single-game flow: the card IS the message — it says
    // "How about X? Tap to get your account". The old lead-in ("Sure!
    // Let me set up your X account — one moment…") contradicted it:
    // it promised the admin was creating the account while the card
    // waited for the player to tap. One clean card, no mixed message.
    const cardEcho = makeEcho("games_list", {
      listTitle: singleGameTitle(gameName),
      picked: null,
    });
    onAppendOptimistic?.(cardEcho);
    try {
      await sendSingleGame(admin.id, player.id, gameId);
      changed();
    } catch {
      onDropOptimistic?.(cardEcho.id);
    } finally {
      setSendListBusy(null);
    }
  }

  async function sendOneMethod(methodId: string, methodName: string) {
    if (sendListBusy) return;
    setSendListBusy("single-method");
    setPayOpen(false); // Panel closes immediately, same as games
    // Optimistic: lead-in text + card show on click. The card echo is
    // exact — the full method snapshot already rides in props — so no
    // "Loading…" handle flickers while the server round trip runs.
    const method = methods.find((m) => m.id === methodId);
    const textEcho = makeEcho("text", {
      text: paymentDetailsLead(methodName),
    });
    const cardEcho = makeEcho("payment_card", {
      paymentCard: {
        name: methodName,
        accountName: method?.accountName ?? null,
        brandColor: method?.brandColor ?? null,
        handle: method?.handle ?? "Loading…",
        note: method?.note ?? null,
        payLink: method?.payLink ?? null,
      },
    });
    onAppendOptimistic?.(textEcho);
    onAppendOptimistic?.(cardEcho);
    try {
      // 1. Short lead-in so the card doesn't land without context
      await sendAdminMessage(admin.id, {
        playerId: player.id,
        text: paymentDetailsLead(methodName),
      });
      // 2. Send that method's payment card
      await sendSingleMethod(admin.id, player.id, methodId);
      changed();
    } catch {
      onDropOptimistic?.(textEcho.id);
      onDropOptimistic?.(cardEcho.id);
    } finally {
      setSendListBusy(null);
    }
  }

  const lastAdminTextId = (() => {
    for (let i = thread.length - 1; i >= 0; i--) {
      const m = thread[i];
      if (m.sender === "admin" && m.kind === "text") return m.id;
    }
    return null;
  })();

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      {/* Thread header — ONE merged bar (Build 39): mobile back + details
          live here; the shell's separate mobile nav bar is gone. */}
      <div className="flex shrink-0 items-center gap-2 border-b border-surface-border bg-navy px-4 py-2 md:px-6">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to customer list"
            className="admin-focus -ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[22px] leading-none text-gold transition hover:bg-surface-elevated md:hidden"
          >
            ‹
          </button>
        ) : null}
        <Avatar name={player.displayName} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-bold text-text-primary">
            {player.displayName}
            {player.isOnline && (
              <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-success align-middle" />
            )}
          </p>
          {player.tags.length > 0 ? (
            <p className="flex flex-wrap gap-1 pt-0.5">
              {player.tags.map((t) => {
                const c = tagColor(t);
                return (
                  <span
                    key={t}
                    style={{ color: c.text, backgroundColor: c.bg, borderColor: c.border }}
                    className="rounded-full border px-1.5 py-px text-[10px] normal-case [font-weight:600]"
                  >
                    {displayTagLabel(t)}
                  </span>
                );
              })}
            </p>
          ) : (
            <p className="truncate text-[11px] normal-case text-text-muted [font-weight:400]">
              No tags
            </p>
          )}
        </div>
        {(player.pendingDeposits > 0 || player.creatingAccounts > 0) && (
          <span className="hidden shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-[10px] font-semibold text-gold min-[420px]:inline-block">
            Needs your action
          </span>
        )}
        {onShowDetails ? (
          <button
            type="button"
            onClick={onShowDetails}
            className="admin-focus shrink-0 rounded-full border border-gold/40 px-3 py-1.5 text-xs font-semibold text-gold transition hover:bg-gold/10 md:hidden"
          >
            Details
          </button>
        ) : null}
        {onTogglePanel ? (
          <button
            type="button"
            onClick={onTogglePanel}
            aria-label={panelCollapsed ? "Show customer details panel" : "Hide customer details panel"}
            title={panelCollapsed ? "Show details panel" : "Hide details panel"}
            className={`admin-focus hidden h-9 w-9 shrink-0 items-center justify-center rounded-full transition hover:bg-surface-elevated md:flex ${
              panelCollapsed ? "text-gold" : "text-text-muted hover:text-gold"
            }`}
          >
            <PanelRightIcon className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      {/* SEND bar — expandable games + payment methods (compact toolbar) */}
      <div className="shrink-0 border-b border-surface-border bg-surface-card/60 px-4 py-1.5 md:px-6">
        <div className="admin-thin-scroll flex items-center gap-1.5 overflow-x-auto">
          <span className="hidden shrink-0 text-[10px] font-medium uppercase tracking-wide text-text-muted min-[420px]:block">
            Send
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5 rounded-full border border-surface-border bg-surface-input py-0.5 pl-3 pr-1.5 transition focus-within:border-gold/60">
            <svg className="h-3.5 w-3.5 shrink-0 text-text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input
              value={chatSearch}
              onChange={(e) => { setChatSearch(e.target.value); setSearchIdx(0); }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && searchMatches.length) {
                  const next = searchMatches[searchIdx % searchMatches.length];
                  jumpToMessage(next.id);
                  setSearchIdx((i) => i + 1);
                }
                if (e.key === "Escape") setChatSearch("");
              }}
              placeholder="Search in chat"
              className="w-32 bg-transparent text-[12px] text-text-primary outline-none placeholder:text-text-muted"
            />
            {chatSearch.trim() && (
              <>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${searchMatches.length ? "bg-gold/15 text-gold" : "bg-danger/15 text-danger"}`}>
                  {searchMatches.length ? `${(searchIdx % searchMatches.length) + 1}/${searchMatches.length}` : "0"}
                </span>
                <button type="button" aria-label="Previous match" disabled={!searchMatches.length}
                  onClick={() => { const i = (searchIdx - 1 + searchMatches.length) % searchMatches.length; setSearchIdx(i); jumpToMessage(searchMatches[i].id); }}
                  className="rounded-full px-1 text-text-muted transition hover:text-gold disabled:opacity-30">↑</button>
                <button type="button" aria-label="Next match" disabled={!searchMatches.length}
                  onClick={() => { const i = searchIdx % searchMatches.length; jumpToMessage(searchMatches[i].id); setSearchIdx(i + 1); }}
                  className="rounded-full px-1 text-text-muted transition hover:text-gold disabled:opacity-30">↓</button>
                <button type="button" aria-label="Clear search" onClick={() => setChatSearch("")}
                  className="rounded-full px-1 text-text-muted transition hover:text-danger">✕</button>
              </>
            )}
          </span>
          <button
            type="button"
            onClick={() => {
              setGamesOpen((v) => !v);
              setPayOpen(false);
            }}
            disabled={sendListBusy !== null || gamesCount === 0}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-gold/50 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-gold/10 disabled:opacity-40"
          >
            <GamepadIcon className="h-4 w-4 text-gold" />
            Games
            <span className={cn("transition-transform", gamesOpen && "rotate-180")}>▾</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPayOpen((v) => !v);
              setGamesOpen(false);
            }}
            disabled={sendListBusy !== null || methodsCount === 0}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-surface-border px-2.5 py-1 text-[11px] font-bold text-white transition hover:border-gold/50 disabled:opacity-40"
          >
            <CardIcon className="h-4 w-4 text-gold" />
            Payment methods
            <span className={cn("transition-transform", payOpen && "rotate-180")}>▾</span>
          </button>
          {player.email === null ? (
            <button
              type="button"
              onClick={() => void sendActivationLink()}
              disabled={sendLinkBusy}
              title="Send the guest an activation link"
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-gold/50 px-2.5 py-1 text-[11px] font-semibold text-gold transition hover:bg-gold/10 disabled:opacity-40"
            >
              🔗 {sendLinkBusy ? "Sending…" : "Activation link"}
            </button>
          ) : null}
        </div>
        {gamesOpen && (
          <div className="mt-1.5 flex flex-wrap gap-1.5 rounded-xl border border-surface-border bg-navy p-2">
            <button
              type="button"
              onClick={() => sendList("games")}
              disabled={sendListBusy !== null}
              className="rounded-full bg-gold px-3 py-1.5 text-[11px] font-bold text-white hover:opacity-90 disabled:opacity-40"
            >
              {sendListBusy === "games" ? "Sending…" : `Send all ${gamesCount}`}
            </button>
            {games.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => sendOneGame(g.id, g.name)}
                disabled={sendListBusy !== null}
                className="rounded-full border border-gold/40 px-3 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-gold/10 disabled:opacity-40"
              >
                {g.name}
              </button>
            ))}
          </div>
        )}
        {payOpen && (
          <div className="mt-1.5 flex flex-wrap gap-1.5 rounded-xl border border-surface-border bg-navy p-2">
            <button
              type="button"
              onClick={() => sendList("pay")}
              disabled={sendListBusy !== null}
              className="rounded-full bg-gold px-3 py-1.5 text-[11px] font-bold text-white hover:opacity-90 disabled:opacity-40"
            >
              {sendListBusy === "pay" ? "Sending…" : `Send all ${methodsCount}`}
            </button>
            {methods.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => sendOneMethod(m.id, m.name)}
                disabled={sendListBusy !== null}
                className="flex items-center gap-1.5 rounded-full border border-gold/40 px-3 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-gold/10 disabled:opacity-40"
              >
                {m.brandColor ? (
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: m.brandColor }}
                  />
                ) : null}
                {m.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Messages */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={onChatScroll}
        aria-live="polite"
        className="admin-chat-scroll min-h-0 flex-1 overflow-y-auto bg-near-black px-4 py-3 md:px-6"
      >
        {thread.length >= 200 && !olderExhausted ? (
          <button
            type="button"
            onClick={() => void loadOlder()}
            disabled={loadingOlder}
            className="admin-focus mb-2 w-full rounded-md border border-surface-border bg-surface-card py-2 text-xs font-semibold text-text-primary transition hover:text-gold disabled:opacity-40"
          >
            {loadingOlder ? "Loading…" : "Load older messages"}
          </button>
        ) : null}
        {thread.length === 0 ? (
          <p className="mt-8 text-center text-xs text-text-muted">
            No messages yet. Say hello or send the game list above.
          </p>
        ) : (
          thread.map((m) => (
            <div key={m.id} id={`msg-${m.id}`} className="transition-shadow">
            <QuoteReplyWrap
              align={m.sender === "player" ? "start" : "end"}
              onReply={
                !m.id.startsWith("echo-") &&
                ["text", "shot", "account", "games_list", "pay_list", "payment_card"].includes(m.kind)
                  ? () => startQuote(m)
                  : undefined
              }
              reactions={reactionOverrides[m.id] ?? m.reactions}
              myReaction={(reactionOverrides[m.id] ?? m.reactions)?.admin}
              onReact={
                !m.id.startsWith("echo-") && isReactableKind(m.kind)
                  ? (emoji) => handleReact(m, emoji)
                  : undefined
              }
            >
            <MessageItem
              admin={admin}
              playerName={player.displayName}
              msg={m}
              onViewShot={viewShot}
              onMutated={changed}
              accountsLiveNonce={accountsLiveNonce}
              bubbleColorId={bubbleColorId}
              receipt={
                m.id === lastAdminTextId
                  ? m.readByPlayer
                    ? "seen"
                    : "delivered"
                  : undefined
              }
              onQuoteJump={(id) => void jumpToQuote(id)}
            />
            </QuoteReplyWrap>
            </div>
          ))
        )}
      </div>
      <ScrollToBottomButton
        away={chatAway}
        unread={chatUnread}
        onClick={() => scrollChatToBottom(true)}
      />
      </div>

      {reactError ? (
        <p role="alert" className="shrink-0 bg-danger/10 px-4 py-1.5 text-[11px] text-danger md:px-6">
          {reactError}
        </p>
      ) : null}

      {/* Player typing indicator */}
      {playerTyping ? (
        <div className="flex shrink-0 items-center gap-2 border-t border-surface-border bg-navy px-4 py-1.5 md:px-6">
          <span className="flex items-center gap-1">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gold [animation-delay:0ms]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gold [animation-delay:150ms]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-gold [animation-delay:300ms]" />
          </span>
          <span className="text-[11px] text-text-muted">
            {player.displayName} is typing\u2026
          </span>
        </div>
      ) : null}

      {/* Composer — round pill input + round send, player-chat parity */}
      <div
        className="shrink-0 border-t border-surface-border bg-navy px-4 py-2 md:px-6"
        style={{ paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom))" }}
      >
        {quote ? (
          <ComposerQuotePreview
            quote={quote}
            label={quoteSenderLabel(quote, "admin", player.displayName)}
            onCancel={() => setQuoteState(null)}
          />
        ) : null}
        <div className="flex items-center gap-2">
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void sendImageFile(f);
          }}
        />
        <button
          type="button"
          onClick={() => imageInputRef.current?.click()}
          aria-label="Send an image"
          title="Send an image (or paste one)"
          className="admin-focus flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border border-surface-border text-text-secondary transition hover:text-gold disabled:opacity-40"
        >
          <ImageIcon className="h-[18px] w-[18px]" />
        </button>
        <textarea
          id="admin-chat-input"
          ref={composerRef}
          rows={1}
          value={draft}
          onChange={(e) => {
            const el = e.target;
            // Text expander (Build 59): "key + space" expands inline,
            // cursor lands right after the expansion.
            const res =
              shortcutMap.size > 0
                ? expandShortcut(
                    el.value,
                    el.selectionStart ?? el.value.length,
                    shortcutMap,
                  )
                : null;
            if (res) {
              setDraft(res.value);
              requestAnimationFrame(() => {
                el.focus();
                el.setSelectionRange(res.cursor, res.cursor);
              });
            } else {
              setDraft(el.value);
            }
            broadcastAdminTyping();
          }}
          onPaste={(e) => {
            const file = e.clipboardData?.files?.[0];
            if (file && file.type.startsWith("image/")) {
              e.preventDefault();
              void sendImageFile(file);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              sendText();
            }
          }}
          placeholder={`Message ${player.displayName}…`}
          aria-label="Message"
          className="admin-focus max-h-[min(150px,25vh)] min-h-[42px] min-w-0 flex-1 resize-none overflow-y-auto rounded-[22px] border border-surface-border bg-surface-input px-3.5 py-2.5 text-[13.5px] leading-snug text-text-primary placeholder:text-text-muted"
        />
        <button
          type="button"
          onClick={() => void sendText(THUMBS_UP)}
          aria-label="Send thumbs up"
          title="Send thumbs up"
          className="admin-focus flex h-[42px] w-[36px] shrink-0 items-center justify-center rounded-full text-[19px] leading-none transition hover:scale-110 hover:bg-gold/10 active:scale-95"
        >
          {THUMBS_UP}
        </button>
        <button
          type="button"
          onClick={() => void sendText()}
          disabled={!draft.trim()}
          aria-label="Send message"
          className="admin-focus flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-gold text-gold-ink transition-opacity hover:opacity-90 disabled:opacity-40"
        >
          <SendIcon className="h-[18px] w-[18px]" />
        </button>
        </div>
      </div>

      {viewer && (
        <ScreenshotViewer
          src={viewer.src}
          caption={viewer.caption}
          onClose={() => setViewer(null)}
        />
      )}
    </div>
  );
}
