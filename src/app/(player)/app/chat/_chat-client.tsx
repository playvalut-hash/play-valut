"use client";

import { useCallback, useEffect, useRef, useState } from "react";import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import {
  BellIcon,
  CardIcon,
  CheckIcon,
  ChevronLeftIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  GamepadIcon,
  HeadsetIcon,
  ImageIcon,
  LinkIcon,
  LockIcon,
  PhoneIcon,
  SendIcon,
  SmileIcon,
  UploadIcon,
  XIcon,
} from "@/components/icons";
import { validateDepositAmount } from "@/lib/utils";
import { bubbleColor } from "@/lib/bubble-colors";
import { useBubbleColor } from "@/lib/use-bubble-color";
import {
  ScrollToBottomButton,
  useChatScrollBottom,
} from "@/components/chat-scroll-bottom";
import { mergeThreadMessages } from "@/lib/thread-merge";
import {
  makeChatQuote,
  parseChatQuote,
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
  parseChatReactions,
  toggleReactionBody,
  type ReactionEmoji,
} from "@/lib/chat-reactions";
import { THUMBS_UP, isThumbsUpOnly } from "@/lib/chat-thumbs";
import {
  chatPick,
  getAccountCard,
  getChatCatalog,
  pickComposerGame,
  pickComposerMethod,
  getScreenshotUrl,
  getThread,
  getThreadOlder,
  markThreadRead,
  reactToMessage,
  sendChatMessage,
  sendChatImage,
  submitChatDeposit,
} from "../_actions";
import type { AccountCard, ChatMessage } from "../_types";
import { safeHref } from "@/lib/urls";
import {
  isStaleClientError,
  reportActionError,
} from "@/lib/stale-client";
import { parseChip, type ChipKind } from "@/lib/promotions";
import { promptInstall, requestNotifyPermission } from "../_notify-setup";
import { markPromotionOpened } from "../_notify-actions";
import { setDrawerOpen } from "../_nav-drawer-store";
import {
  ACCOUNT_CARD_CREATING,
  ACCOUNT_CARD_READY,
  ACTIVATE_CARD_TEXT,
  GAMES_LIST_TITLE,
  INSTALL_CARD_TEXT,
  INSTALL_DONE_TEXT,
  IVE_PAID_BUTTON,
  NOTIFY_CARD_TEXT,
  NOTIFY_DONE_TEXT,
  PAY_LIST_TITLE,
  PAYMENT_CARD_TEXT,
  PAYMENT_NO_LINK_TEXT,
  SCREENSHOT_RECEIVED_TEXT,
  depositCaption,
} from "@/lib/auto-messages";

/* ── body helpers ─────────────────────────────────────────────────────────── */

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/* Echo ids must stay unique even when two echoes are appended in the
   same tick. Module scope keeps the React Compiler purity lint happy. */
let echoSeq = 0;
function nextEchoId(): string {
  echoSeq += 1;
  return `echo-${Date.now()}-${echoSeq}`;
}

/* ── full-screen image viewer ─────────────────────────────────────────────── */

function ImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot viewer"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
      onClick={onClose}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close viewer"
        className="absolute right-4 top-4 rounded-full bg-surface-card p-2 text-text-primary"
      >
        <XIcon className="h-6 w-6" />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Chat screenshot full view"
        className="max-h-full max-w-full rounded-lg object-contain"
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}

/* ── screenshot message ───────────────────────────────────────────────────── */

function ShotMessage({
  message,
  resolvedUrl,
}: {
  message: ChatMessage;
  resolvedUrl?: string | null;
}) {
  const path = str(message.body["screenshot_path"]);
  const caption = str(message.body["caption"]);
  const mine = message.sender === "player";
  const [url, setUrl] = useState<string | null>(resolvedUrl ?? null);
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    // Server batch-resolved most URLs (page.tsx); only fetch when missing
    // (e.g. a screenshot that arrived live after the page loaded).
    if (resolvedUrl) return;
    let cancelled = false;
    if (path) {
      getScreenshotUrl(path).then((u) => {
        if (!cancelled) setUrl(u);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [path, resolvedUrl]);

  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className="flex max-w-[75%] flex-col">
        <p
          className={`mb-1 text-[10px] font-semibold tracking-wide ${
            mine ? "text-right text-text-muted" : "text-gold"
          }`}
        >
          {mine ? "You" : "Support"}
        </p>
        <button
          type="button"
          onClick={() => url && setViewerOpen(true)}
          className="block overflow-hidden rounded-xl border border-surface-border"
          aria-label="Open screenshot full screen"
        >
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={url}
              alt={caption || "Screenshot"}
              loading="lazy"
              decoding="async"
              className="max-h-56 w-full object-cover"
            />
          ) : (
            <span className="flex h-32 w-44 items-center justify-center bg-surface-card text-text-muted">
              <ImageIcon className="h-8 w-8" />
            </span>
          )}
        </button>
        {caption ? (
          <p className="mt-1 text-xs text-text-secondary">{caption}</p>
        ) : null}
        <p className="mt-0.5 text-right text-[10px] text-text-muted">
          {formatTime(message.created_at)}
        </p>
        {viewerOpen && url ? (
          <ImageViewer src={url} onClose={() => setViewerOpen(false)} />
        ) : null}
      </div>
    </div>
  );
}

/* ── account credential card ──────────────────────────────────────────────── */

function AccountCardMessage({
  message,
  resolvedCard,
}: {
  message: ChatMessage;
  resolvedCard?: AccountCard | null;
}) {
  const accountId = str(message.body["account_id"]);
  const bodyStatus = message.body["status"] === "active" ? "active" : "creating";
  const [card, setCard] = useState<AccountCard | null>(resolvedCard ?? null);
  // Deleted account (v2 Phase 2, audit M15): the row is gone, so the
  // fetch resolves null — show an explicit note instead of a "Creating…"
  // ghost card that never resolves. Transient errors keep the loading
  // state (catch below swallows them on purpose).
  const [deleted, setDeleted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedUser, setCopiedUser] = useState(false);

  useEffect(() => {
    // Server batch-resolved this card (page.tsx) and its status matches the
    // message body — nothing to fetch. Otherwise fetch (live-arrived cards,
    // and the approve flip: bodyStatus changes -> fresh credentials).
    if (resolvedCard && resolvedCard.status === bodyStatus) {
      return; // state was initialized from resolvedCard — already current
    }
    let cancelled = false;
    if (accountId) {
      getAccountCard(accountId)
        .then((c) => {
          if (cancelled) return;
          if (c) setCard(c);
          else setDeleted(true);
        })
        .catch(() => {
          // Transient fetch failure — stay in the loading state.
        });
    }
    return () => {
      cancelled = true;
    };
  }, [accountId, bodyStatus, resolvedCard]);

  // Live credential updates (user rule, 2026-12-23): when support
  // resets or edits this account's password, the card must show the
  // new one directly — no hard refresh. Realtime on the account row
  // plus a focus refetch for anything realtime misses.
  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const refetch = () => {
      getAccountCard(accountId)
        .then((c) => {
          if (cancelled) return;
          if (c) {
            setCard(c);
            setDeleted(false);
          } else {
            setDeleted(true);
          }
        })
        .catch(() => {
          // Transient failure — keep showing the current card.
        });
    };
    // One shared game_accounts channel for the whole thread lives in
    // ChatClient (2026-12-29 mobile speed: every card used to open
    // its own realtime subscription — a long thread meant dozens of
    // channels joining on open). It re-broadcasts row changes here.
    const onAccountChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string; deleted?: boolean }>)
        .detail;
      if (!detail || detail.id !== accountId) return;
      if (detail.deleted) {
        if (!cancelled) setDeleted(true);
      } else {
        refetch();
      }
    };
    window.addEventListener("pv:account-changed", onAccountChanged);
    const onVisible = () => {
      if (document.visibilityState === "visible") refetch();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      window.removeEventListener("pv:account-changed", onAccountChanged);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [accountId, message.id]);

  if (deleted) {
    return (
      <div className="flex justify-center">
        <p className="max-w-[85%] rounded-full bg-surface-card px-4 py-1.5 text-center text-xs italic text-text-secondary">
          This game account was deleted.
        </p>
      </div>
    );
  }

  // R2: the same card flips Creating… → Active in place (no second card).
  const status = card?.status ?? bodyStatus;
  const active = status === "active";

  async function copyPassword() {
    if (!card) return;
    // Fresh fetch first: never copy a password support just changed.
    let password = card.password;
    try {
      const fresh = await getAccountCard(accountId);
      if (fresh) {
        setCard(fresh);
        password = fresh.password;
      }
    } catch {
      // fall back to the shown password
    }
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  }

  async function copyUsername() {
    if (!card) return;
    try {
      await navigator.clipboard.writeText(card.username);
      setCopiedUser(true);
      setTimeout(() => setCopiedUser(false), 1500);
    } catch {
      // ignore
    }
  }

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[340px] overflow-hidden rounded-2xl border border-line-2 bg-surface-card shadow-lg shadow-black/20">
        <div className="flex items-center justify-between gap-2 border-b border-line bg-gold/15 px-4 py-3">
          <p className="min-w-0 truncate text-sm font-extrabold text-text-primary">
            {card?.gameName ?? "Game account"}
          </p>
          {active ? (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-black/25 px-2.5 py-1 text-[11px] font-bold text-gold">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              Active
            </span>
          ) : (
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-black/25 px-2.5 py-1 text-[11px] font-bold text-gold">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold" />
              Creating
            </span>
          )}
        </div>
        <div className="space-y-2.5 p-4">
          <div className="rounded-xl bg-surface-input px-3 py-2.5">
            <p className="text-[11px] font-semibold text-text-muted">
              Username
            </p>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <p className="truncate font-mono text-sm font-bold text-text-primary">
                {card?.username ?? "…"}
              </p>
              <button
                type="button"
                onClick={copyUsername}
                aria-label="Copy username"
                className="shrink-0 rounded-lg p-2.5 text-text-secondary transition hover:text-gold"
              >
                {copiedUser ? (
                  <CheckIcon className="h-4 w-4 text-success" />
                ) : (
                  <CopyIcon className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
          <div className="rounded-xl bg-surface-input px-3 py-2.5">
            <p className="text-[11px] font-semibold text-text-muted">
              Password
            </p>
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <p className="truncate font-mono text-sm font-bold text-text-primary">
                {showPassword ? (card?.password ?? "…") : "••••••••"}
              </p>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="rounded-lg p-2.5 text-text-secondary transition hover:text-gold"
                >
                  {showPassword ? (
                    <EyeOffIcon className="h-4 w-4" />
                  ) : (
                    <EyeIcon className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={copyPassword}
                  aria-label="Copy password"
                  className="rounded-lg p-2.5 text-text-secondary transition hover:text-gold"
                >
                  {copied ? (
                    <CheckIcon className="h-4 w-4 text-success" />
                  ) : (
                    <CopyIcon className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[11px] text-text-muted">
              {active ? ACCOUNT_CARD_READY : ACCOUNT_CARD_CREATING}
            </span>
            <span className="text-[10px] text-text-muted">
              {formatTime(message.created_at)}
            </span>
          </div>
          {active ? (
            <Link
              href="/app/accounts"
              className="block rounded-xl bg-gold py-2.5 text-center text-sm font-bold text-gold-ink transition hover:brightness-110"
            >
              Open my game account
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/* ── pickers: games_list / pay_list ───────────────────────────────────────── */

interface PickItem {
  id: string;
  name: string;
  handle?: string;
  brand_color?: string | null;
}

function PickerMessage({
  message,
  items,
  title,
  onPicked,
  onPickStart,
  onPickSettled,
}: {
  message: ChatMessage;
  items: PickItem[];
  title: string;
  onPicked: () => void;
  onPickStart?: () => void;
  onPickSettled?: () => void;
}) {
  const serverPicked = message.body["picked"] as
    | { id: string; at: string }
    | null
    | undefined;
  // Optimistic pick: the chip turns gold the instant it is tapped —
  // previously nothing visibly changed until the server round trip +
  // poll came back, so the screen looked dead after a pick.
  const [optimisticPicked, setOptimisticPicked] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const picked = optimisticPicked
    ? { id: optimisticPicked, at: new Date().toISOString() }
    : serverPicked;
  const [picking, setPicking] = useState(false);

  async function pick(id: string) {
    if (picked || picking) return;
    setPicking(true);
    setPickError(null);
    setOptimisticPicked(id);
    onPickStart?.();
    try {
      const res = await chatPick(message.id, id);
      if (res.ok) {
        onPicked();
      } else {
        setOptimisticPicked(null);
        setPickError(res.error || "Couldn't select, tap again.");
      }
    } catch {
      setOptimisticPicked(null);
      setPickError("Couldn't select, tap again.");
    } finally {
      setPicking(false);
      onPickSettled?.();
    }
  }

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[340px] overflow-hidden rounded-2xl border border-surface-border bg-surface-card shadow-lg shadow-black/20">
        <div className="border-b border-surface-border px-4 py-3">
          <p className="text-sm font-bold text-text-primary">{title}</p>
          <p className="mt-0.5 text-[11px] text-text-muted">
            {picked
              ? `Picked · ${formatTime(picked.at)}`
              : "Tap one to continue"}
          </p>
        </div>
        {/* After a pick the chips disappear — a picked card keeps only
            its choice as one compact line, so the thread never shows
            stale tappable chips. A failed pick restores the grid
            (optimistic pick is cleared), so the player can try again. */}
        {picked ? (
          <div className="flex items-center gap-2 px-4 py-3">
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gold text-gold-ink">
              <CheckIcon className="h-3.5 w-3.5 shrink-0" />
            </span>
            <span className="text-sm font-bold text-text-primary">
              {items.find((item) => item.id === picked.id)?.name ?? "Picked"}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5 p-3">
            {items.map((item) => {
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={picking}
                  onClick={() => pick(item.id)}
                  className="inline-flex items-center gap-1.5 min-h-[42px] rounded-full border px-3.5 py-2 text-[13px] font-bold leading-none transition border-surface-border bg-surface-elevated/70 text-text-primary hover:border-gold/60 hover:text-gold"
                >
                  <span
                    aria-hidden
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold bg-gold/15 text-gold"
                    style={
                      item.brand_color
                        ? { backgroundColor: item.brand_color, color: "#fff" }
                        : undefined
                    }
                  >
                    {item.name.charAt(0).toUpperCase()}
                  </span>
                  {item.name}
                  {item.handle ? (
                    <span className="text-[11px] font-semibold text-text-muted">
                      {item.handle}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
        {pickError ? (
          <p className="px-3 pb-2.5 text-[11px] font-medium text-danger">
            {pickError}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/* ── payment card (deposit via chat) ──────────────────────────────────────── */

function PaymentCardMessage({
  message,
  onDepositSend,
}: {
  message: ChatMessage;
  onDepositSend: (args: {
    methodId: string;
    methodName: string;
    amount: string;
    file: File;
  }) => Promise<{ ok: boolean; error?: string }>;
}) {
  const snapshot = (message.body["snapshot"] ?? {}) as {
    name?: string;
    account_name?: string | null;
    brand_color?: string | null;
    handle?: string;
    note?: string | null;
    pay_link?: string | null;
  };
  const methodId = str(message.body["payment_method_id"]);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copyHandle() {
    if (!snapshot.handle) return;
    try {
      await navigator.clipboard.writeText(snapshot.handle);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  async function handleUpload() {
    setError(null);
    const amountError = validateDepositAmount(Number(amount));
    if (amountError) {
      setError(amountError);
      return;
    }
    if (!file) {
      setError("Attach your payment screenshot.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("Screenshot must be under 8 MB.");
      return;
    }
    setSubmitting(true);
    // Form closes optimistically on tap (the screenshot echo is
    // already in the thread); failure reopens it with the error.
    setDone(true);
    setUploadOpen(false);
    try {
      const result = await onDepositSend({
        methodId,
        methodName: snapshot.name ?? "Payment method",
        amount,
        file,
      });
      if (!result.ok) {
        setDone(false);
        setUploadOpen(true);
        setError(
          result.error ??
            "Upload failed, try again.",
        );
      }
    } catch {
      setDone(false);
      setUploadOpen(true);
      // Never fail silently — the player must always see what happened.
      setError("Upload failed, try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const methodName = snapshot.name ?? "Payment method";
  const brandBg = snapshot.brand_color ?? undefined;

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[340px] overflow-hidden rounded-2xl border border-line-2 bg-surface-card shadow-lg shadow-black/20">
        {/* Header band — brand tile + label + Deposit tag */}
        <div
          className="flex items-center gap-3 px-4 py-3"
          style={{
            background: brandBg ?? "linear-gradient(135deg, var(--color-gold-2), var(--color-gold))",
            color: brandBg ? "#ffffff" : "var(--color-gold-ink)",
          }}
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 text-lg font-extrabold">
            {methodName.charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] font-bold uppercase tracking-widest opacity-80">
              Payment method
            </span>
            <span className="block truncate text-[16px] font-extrabold leading-tight">
              {methodName}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-black/25 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide">
            Deposit
          </span>
        </div>

        {/* Body — labelled rows */}
        <div className="p-4">
          <p className="text-[13px] leading-relaxed text-text-secondary">
{PAYMENT_CARD_TEXT}
          </p>
          <dl className="mt-3 space-y-2.5">
            {snapshot.account_name ? (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-xs font-semibold text-text-muted">
                  Name
                </dt>
                <dd className="text-right text-[13px] font-semibold text-text-primary">
                  {snapshot.account_name}
                </dd>
              </div>
            ) : null}
            <div className="flex items-center justify-between gap-3">
              <dt className="shrink-0 text-xs font-semibold text-text-muted">
                Send to
              </dt>
              <dd className="flex items-center gap-1.5">
                <span className="rounded-lg bg-surface-input px-2.5 py-1.5 font-mono text-[13px] font-bold text-gold">
                  {snapshot.handle ?? ""}
                </span>
                <button
                  type="button"
                  onClick={copyHandle}
                  aria-label="Copy payment handle"
                  className="rounded-lg border border-surface-border p-1.5 text-text-muted transition hover:text-gold"
                >
                  {copied ? (
                    <CheckIcon className="h-4 w-4 text-success" />
                  ) : (
                    <CopyIcon className="h-4 w-4" />
                  )}
                </button>
              </dd>
            </div>
            {snapshot.note ? (
              <div className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-xs font-semibold text-text-muted">
                  Note
                </dt>
                <dd className="text-right text-[13px] text-text-secondary">
                  {snapshot.note}
                </dd>
              </div>
            ) : null}
          </dl>
          {safeHref(snapshot.pay_link) ? (
            <a
              href={safeHref(snapshot.pay_link) ?? ""}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gold text-sm font-bold text-gold-ink transition hover:brightness-110"
            >
              <LinkIcon className="h-4 w-4" />
              Pay with {methodName}
            </a>
          ) : (
            <p className="mt-4 rounded-xl bg-gold/10 px-3 py-2.5 text-xs font-semibold text-gold-light">
{PAYMENT_NO_LINK_TEXT}
            </p>
          )}
        {done ? (
          <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-success/10 px-3 py-2.5 text-xs font-bold text-success">
            <CheckIcon className="h-4 w-4" />
            {SCREENSHOT_RECEIVED_TEXT}
          </p>
        ) : uploadOpen ? (
          <div className="mt-3 space-y-2.5 rounded-xl border border-surface-border p-3">
            <label className="block">
              <span className="text-xs font-semibold text-text-secondary">
                Amount paid ($)
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={5}
                max={5000}
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 w-full rounded-lg border border-surface-border bg-surface-input px-3 py-2.5 text-base font-bold text-text-primary focus:border-gold/60 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-text-secondary">
                Payment screenshot
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="mt-1 block w-full text-xs text-text-secondary file:mr-3 file:rounded-lg file:border-0 file:bg-gold file:px-3 file:py-2 file:text-xs file:font-bold file:text-gold-ink"
              />
            </label>
            {error ? (
              <p role="alert" className="text-xs text-danger">
                {error}
              </p>
            ) : null}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="rounded-lg border border-surface-border px-3 py-2 text-xs font-bold text-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUpload}
                disabled={submitting}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gold px-3 py-2 text-xs font-bold text-gold-ink disabled:opacity-60"
              >
                <UploadIcon className="h-4 w-4" />
                {submitting ? "Uploading…" : "Send screenshot"}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="mt-3 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-gold/60 text-sm font-bold text-gold transition hover:bg-gold/10"
          >
            <UploadIcon className="h-4 w-4" />
            {IVE_PAID_BUTTON}
          </button>
        )}
        </div>
      </div>
    </div>
  );
}

/* ── one message ──────────────────────────────────────────────────────────── */

/** Render chat text with http(s) URLs as tappable links. Admin-sent
 *  activation links must be tappable for guests — plain text URLs
 *  are not. React escapes the text nodes, so no HTML injection;
 *  safeHref rejects non-http(s) schemes, and trailing punctuation
 *  stays outside the anchor. */
function renderLinkedText(text: string) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, i) => {
    if (!/^https?:\/\//.test(part)) return <span key={i}>{part}</span>;
    const m = part.match(/^(.*?)([.,;:!?)]+)$/);
    const url = m ? m[1] : part;
    const tail = m ? m[2] : "";
    const href = safeHref(url);
    if (!href) return <span key={i}>{part}</span>;
    return (
      <span key={i}>
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="font-semibold underline decoration-gold/60 underline-offset-2"
          onClick={(e) => e.stopPropagation()}
        >
          {url}
        </a>
        {tail}
      </span>
    );
  });
}

/* ── Activation card (kind "activate", migration 0033) ────────────────
 * Gold card like the account/payment cards. The button is a real link
 * to the activate URL: the guest taps it, /app opens with ?activate=1,
 * and the activate sheet opens on its own. No raw URL is shown — the
 * button IS the tap target. */
function ActivateCardMessage({ message }: { message: ChatMessage }) {
  const url = str(message.body["url"]);
  if (!url) return null;
  return (
    <div className="flex flex-col items-start">
      <p className="mb-1 pl-1 text-[10px] font-semibold tracking-wide text-gold">
        Support
      </p>
      <div className="w-[400px] max-w-full overflow-hidden rounded-2xl border border-gold/30 bg-card-2 shadow-sm shadow-black/20">
        <div
          className="flex items-center gap-2.5 px-3 py-2.5"
          style={{
            background: "linear-gradient(135deg, var(--color-gold-2), var(--color-gold))",
            color: "var(--color-gold-ink)",
          }}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/20 text-base font-extrabold">
            <LockIcon className="h-5 w-5" />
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
{ACTIVATE_CARD_TEXT}
          </p>
          <a
            href={url}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-gold px-4 text-[13px] font-bold text-gold-ink hover:opacity-90"
          >
            Activate account
          </a>
        </div>
      </div>
    </div>
  );
}

/* ── Permission card (PVCHIP marker, 2026-12-26) ───────────────────────
 * An agent sent this from the details panel. The button is the player
 * gesture browsers require: tap → real permission / install prompt. */
function PermissionCardMessage({ kind }: { kind: ChipKind }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const isNotify = kind === "notify";
  return (
    <div className="flex flex-col items-start">
      <p className="mb-1 pl-1 text-[10px] font-semibold tracking-wide text-gold">
        Support
      </p>
      <div className="w-[400px] max-w-full overflow-hidden rounded-2xl border border-gold/30 bg-card-2 shadow-sm shadow-black/20">
        <div
          className="flex items-center gap-2.5 px-3 py-2.5"
          style={{
            background: "linear-gradient(135deg, var(--color-gold-2), var(--color-gold))",
            color: "var(--color-gold-ink)",
          }}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/20 text-base font-extrabold">
            {isNotify ? (
              <BellIcon className="h-5 w-5" />
            ) : (
              <PhoneIcon className="h-5 w-5" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[9px] font-bold uppercase tracking-widest opacity-80">
              {isNotify ? "Notifications" : "Home screen app"}
            </span>
            <span className="block truncate text-[14px] font-extrabold leading-tight">
              {isNotify ? "Turn on notifications" : "Add to home screen"}
            </span>
          </span>
        </div>
        <div className="space-y-2 px-3 py-2.5">
          <p className="text-xs leading-relaxed text-text-secondary">
{isNotify ? NOTIFY_CARD_TEXT : INSTALL_CARD_TEXT}
          </p>
          {note && <p className="text-xs font-medium text-gold">{note}</p>}
          <button
            type="button"
            disabled={busy || done}
            onClick={async () => {
              setBusy(true);
              const res = isNotify
                ? await requestNotifyPermission()
                : await promptInstall();
              setBusy(false);
              if (res.ok) {
                setDone(true);
                setNote(
isNotify ? NOTIFY_DONE_TEXT : INSTALL_DONE_TEXT,
                );
              } else {
                setNote(res.error ?? "That did not work. Try again.");
              }
            }}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-gold px-4 text-[13px] font-bold text-gold-ink hover:opacity-90 disabled:opacity-50"
          >
            {done
              ? "Done ✓"
              : busy
                ? "Please wait…"
                : isNotify
                  ? "Turn on notifications"
                  : "Add to home screen"}
          </button>
        </div>
      </div>
    </div>
  );
}

function MessageView({
  message,
  onPicked,
  onPickStart,
  onPickSettled,
  onDepositSend,
  receipt,
  resolvedCard,
  resolvedShotUrl,
  bubbleColorId,
  onQuoteJump,
}: {
  message: ChatMessage;
  onPicked: (kind: ChatMessage["kind"]) => void;
  onPickStart: (kind: ChatMessage["kind"]) => void;
  onPickSettled?: (kind: ChatMessage["kind"]) => void;
  onDepositSend: (args: {
    methodId: string;
    methodName: string;
    amount: string;
    file: File;
  }) => Promise<{ ok: boolean; error?: string }>;
  receipt?: "sent" | "seen";
  resolvedCard?: AccountCard | null;
  resolvedShotUrl?: string | null;
  bubbleColorId?: string;
  onQuoteJump?: (id: string) => void;
}) {
  const mine = message.sender === "player";

  if (message.kind === "shot")
    return <ShotMessage message={message} resolvedUrl={resolvedShotUrl} />;
  if (message.kind === "account")
    return <AccountCardMessage message={message} resolvedCard={resolvedCard} />;
  if (message.kind === "system") {
    const chip = parseChip(str(message.body["text"]));
    if (chip) return <PermissionCardMessage kind={chip} />;
    return (
      <div className="flex justify-center">
        <p className="max-w-[85%] rounded-full bg-surface-card px-4 py-1.5 text-center text-xs italic text-text-secondary">
          {str(message.body["text"])}
        </p>
      </div>
    );
  }
  if (message.kind === "games_list") {
    const items = arr<{ id: string; name: string }>(
      message.body["games"],
    ).filter((g) => g && typeof g.id === "string" && typeof g.name === "string");
    return (
      <PickerMessage
        message={message}
        items={items}
        title={str(message.body["title"]) || GAMES_LIST_TITLE}
        onPicked={() => onPicked(message.kind)}
        onPickStart={() => onPickStart(message.kind)}
        onPickSettled={() => onPickSettled?.(message.kind)}
      />
    );
  }
  if (message.kind === "pay_list") {
    const items = arr<{
      id: string;
      name: string;
      handle: string;
      brand_color: string | null;
    }>(message.body["methods"]).filter(
      (m) => m && typeof m.id === "string" && typeof m.name === "string",
    );
    return (
      <PickerMessage
        message={message}
        items={items}
        title={str(message.body["title"]) || PAY_LIST_TITLE}
        onPicked={() => onPicked(message.kind)}
        onPickStart={() => onPickStart(message.kind)}
        onPickSettled={() => onPickSettled?.(message.kind)}
      />
    );
  }
  if (message.kind === "payment_card") {
    return (
      <PaymentCardMessage message={message} onDepositSend={onDepositSend} />
    );
  }
  if (message.kind === "activate") {
    return <ActivateCardMessage message={message} />;
  }

  // text — own messages in the admin-picked bubble colour/right,
  // support messages dark/left, each with a small sender label so
  // the two sides are unmistakable.
  const own = bubbleColor(bubbleColorId);
  const text = str(message.body["text"]);
  // Meta-style thumbs up: one big emoji, no bubble background.
  const thumb = isThumbsUpOnly(text) && !parseChatQuote(message.body);
  return (
    <div className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
      <p
        className={`mb-1 text-[10px] font-semibold tracking-wide ${
          mine ? "pr-1 text-text-muted" : "pl-1 text-gold"
        }`}
      >
        {mine ? "You" : "Support"}
      </p>
      <div
        className={
          thumb
            ? "px-1 py-0.5"
            : `max-w-[340px] rounded-2xl px-[13px] py-[9px] text-[14.5px] leading-[1.45] shadow-sm shadow-black/20 ${
                mine
                  ? "rounded-br-[5px] font-semibold"
                  : "rounded-bl-[5px] border border-line bg-card-2 text-ink"
              }`
        }
        style={
          mine && !thumb
            ? { backgroundColor: own.bg, color: own.text }
            : undefined
        }
      >
        {parseChatQuote(message.body) ? (
          <QuoteBlock
            quote={parseChatQuote(message.body)!}
            label={quoteSenderLabel(parseChatQuote(message.body)!, "player")}
            onJump={onQuoteJump}
            tone={mine ? "mine" : "dark"}
          />
        ) : null}
        <p
          className={
            thumb
              ? "text-[44px] leading-none"
              : "whitespace-pre-wrap break-words"
          }
        >
          {thumb ? THUMBS_UP : renderLinkedText(text)}
        </p>
        <p
          className="mt-1 text-right text-[10px] text-ink-3"
          style={
            mine && !thumb ? { color: own.text, opacity: 0.7 } : undefined
          }
        >
          {formatTime(message.created_at)}
        </p>
      </div>
      {mine && receipt ? (
        <p className="mt-1 pr-1 text-[10px] font-medium text-text-muted">
          {receipt === "seen" ? (
            <span className="text-gold">{"\u2713\u2713"} Seen</span>
          ) : (
            "\u2713 Sent"
          )}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Row wrapper so the reaction handler reaches QuoteReplyWrap as a
 * bare callback (the React Compiler lint flags inline arrows that
 * call ref-reading callbacks as props — same pattern as pick ticks).
 */
function ReactableRow({
  message,
  onReactMessage,
  onReply,
  children,
}: {
  message: ChatMessage;
  onReactMessage: (message: ChatMessage, emoji: ReactionEmoji) => void;
  onReply?: () => void;
  children: React.ReactNode;
}) {
  const reactions = parseChatReactions(message.body);
  return (
    <QuoteReplyWrap
      align={message.sender === "player" ? "end" : "start"}
      onReply={onReply}
      reactions={reactions}
      myReaction={reactions.player}
      onReact={
        !message.id.startsWith("echo-") && isReactableKind(message.kind)
          ? (emoji) => onReactMessage(message, emoji)
          : undefined
      }
    >
      {children}
    </QuoteReplyWrap>
  );
}

const EMOJI = [
  "😀", "😂", "😊", "😍", "😎", "🤔", "😢", "🙏",
  "👍", "👌", "👏", "🙌", "🔥", "🎉", "💚", "⭐",
  "🎰", "🎮", "🍀", "🏆", "💰", "✅", "❌", "👋",
];

/* ── the chat screen ──────────────────────────────────────────────────────── */

export default function ChatClient({
  playerId,
  initialMessages,
  initialCards,
  initialShotUrls,
  bubbleColorId: initialBubbleColorId = "gold",
  embedded = false,
  onClose,
}: {
  playerId: string;
  initialMessages: ChatMessage[];
  initialCards: Record<string, AccountCard>;
  initialShotUrls: Record<string, string>;
  bubbleColorId?: string;
  /** Floating-chat overlay (2026-12-28): the panel owns the height,
   *  so the viewport measure is skipped and the header shows a
   *  close button instead of back/menu. */
  embedded?: boolean;
  onClose?: () => void;
}) {
  // Thread arrives server-rendered (see page.tsx) — no loading spinner.
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  // Live colour: admin Branding change applies without refresh.
  const bubbleColorId = useBubbleColor(initialBubbleColorId);
  // Older-history paging (audit M3): the button shows while a full
  // window is on screen and the server has not said "no more".
  const [olderExhausted, setOlderExhausted] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const hasOlderRef = useRef(false);
  const restoreRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState("");
  // WhatsApp-style quote reply: armed quote shown above the composer.
  const [quote, setQuote] = useState<ChatQuote | null>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  // Top action bar dropdowns (2026-12-29): Games + Payment Methods
  // chips like the admin SEND bar. Catalog loads lazily on first tap
  // so chat first paint pays nothing; picks reuse the games_list /
  // pay_list flows server-side.
  const [catalogOpen, setCatalogOpen] = useState<"games" | "pay" | null>(null);
  const [catalog, setCatalog] = useState<{
    games: { id: string; name: string }[];
    methods: { id: string; name: string; brand_color: string | null }[];
    ownedGameIds: string[];
  } | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogBusy, setCatalogBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Own sends render instantly (echoes) — previously a sent message
  // appeared only after the server round trip + refresh, so the player
  // saw nothing but the "agent is typing" dots after hitting send.
  // The refresh prunes each echo once its real message lands.
  const [echoes, setEchoes] = useState<ChatMessage[]>([]);
  // Blob URLs for image echoes, keyed by echo id. State (not a ref) so
  // rendering may read it — the React Compiler lint forbids ref reads
  // during render.
  const [echoShotUrls, setEchoShotUrls] = useState<Record<string, string>>({});
  // Send queue: rapid sends must never wait on the send button. Each
  // tap echoes instantly; server work runs in tap order, so no message
  // is lost and server order always matches send order.
  const sendQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Greeting flag read at server-work time, not tap time: with queued
  // sends the tap-time value can be stale and the welcome would repeat.
  const greetedRef = useRef(
    typeof window !== "undefined" &&
      sessionStorage.getItem("pv_greeted") === "1",
  );
  // Own sends + server thread, in order. Everything below renders this.
  const visibleMessages = [...messages, ...echoes];
  // WhatsApp-style scroll: opens at the bottom, down-arrow only when
  // scrolled up, incoming messages badge on the arrow instead of
  // yanking the view down (2026-12-27).
  const {
    scrollRef: threadScrollRef,
    away: chatAway,
    unread: chatUnread,
    onScroll: onChatScroll,
    scrollToBottom: scrollChatToBottom,
    awayRef: chatAwayRef,
  } = useChatScrollBottom({
    resetKey: playerId,
    lastMessageId: visibleMessages[visibleMessages.length - 1]?.id,
    messageCount: visibleMessages.length,
    lastMessageOwn:
      visibleMessages[visibleMessages.length - 1]?.sender === "player",
  });

  // Landed here from a promotion push/email (?promo=ID): mark opened
  // once, then clean the URL so a refresh does not re-mark.
  useEffect(() => {
    const promo = new URLSearchParams(window.location.search).get("promo");
    if (!promo) return;
    void markPromotionOpened(promo).catch(() => {});
    const url = new URL(window.location.href);
    url.searchParams.delete("promo");
    window.history.replaceState(null, "", url.toString());
  }, []);

  function makeEcho(
    kind: ChatMessage["kind"],
    body: Record<string, unknown>,
  ): ChatMessage {
    return {
      id: nextEchoId(),
      player_id: playerId,
      sender: "player",
      kind,
      body,
      is_read_by_admin: false,
      is_read_by_player: true,
      created_at: new Date().toISOString(),
    };
  }

  // Render-time derivation (the set-state-in-effect lint forbids
  // pruning this in an effect): only echoes still on screen keep a
  // URL for display. Revocation of pruned URLs happens in the effect
  // below, which sets no state.
  const liveEchoShotUrls = Object.fromEntries(
    Object.entries(echoShotUrls).filter(([id]) =>
      echoes.some((e) => e.id === id),
    ),
  );
  const prevEchoIdsForUrlsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const current = new Set(echoes.map((e) => e.id));
    for (const id of prevEchoIdsForUrlsRef.current) {
      if (!current.has(id) && echoShotUrls[id]) {
        URL.revokeObjectURL(echoShotUrls[id]);
      }
    }
    prevEchoIdsForUrlsRef.current = current;
  }, [echoes, echoShotUrls]);
  // Unmount: revoke anything still alive.
  const echoShotUrlsRef = useRef<Record<string, string>>({});
  useEffect(() => {
    echoShotUrlsRef.current = echoShotUrls;
  });
  useEffect(() => {
    const ref = echoShotUrlsRef;
    return () => {
      for (const url of Object.values(ref.current)) URL.revokeObjectURL(url);
    };
  }, []);
  const bottomRef = useRef<HTMLDivElement>(null);
  // Real-chat feel: live typing indicator (admin typing via Realtime
  // broadcast) + a short "agent is typing" beat while an auto-reply lands.
  const [agentTyping, setAgentTyping] = useState(false);
  const [awaitingReply, setAwaitingReply] = useState(false);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const awaitingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingChannelRef = useRef<ReturnType<
    ReturnType<typeof createClient>["channel"]
  > | null>(null);
  const lastTypingSentRef = useRef(0);

  const noteAwaiting = useCallback(() => {
    setAwaitingReply(true);
    if (awaitingTimeoutRef.current) clearTimeout(awaitingTimeoutRef.current);
    awaitingTimeoutRef.current = setTimeout(() => setAwaitingReply(false), 6000);
  }, []);

  // Build 57 — deterministic "agent is preparing" typing beat, driven HERE
  // because the server-side typing broadcast proved unreliable in live
  // tests: dots run after a game pick until the account card lands, and
  // after a card flips to Active until the "ready" message lands.
  const [preparing, setPreparing] = useState(false);
  const preparingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preparingTargetRef = useRef<{ kind: string; knownIds: Set<string> } | null>(null);
  const messagesRef = useRef<ChatMessage[]>(initialMessages);

  const stopPreparing = useCallback(() => {
    preparingTargetRef.current = null;
    setPreparing(false);
    if (preparingTimeoutRef.current) clearTimeout(preparingTimeoutRef.current);
  }, []);

  const startPreparing = useCallback(
    (targetKind: string) => {
      preparingTargetRef.current = {
        kind: targetKind,
        knownIds: new Set(messagesRef.current.map((m) => m.id)),
      };
      setPreparing(true);
      if (preparingTimeoutRef.current) clearTimeout(preparingTimeoutRef.current);
      preparingTimeoutRef.current = setTimeout(() => stopPreparing(), 3500);
    },
    [stopPreparing],
  );


  const refreshInFlightRef = useRef(false);
  const refreshQueuedRef = useRef(false);
  const refresh = useCallback(async () => {
    // One refresh in flight at a time — but an event that arrives DURING
    // a refresh queues one more run instead of being dropped (Build 54;
    // a dropped event used to leave the chat stale until the slow poll).
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return;
    }
    refreshInFlightRef.current = true;
    try {
      const thread = await getThread();
      // Build 57: detect an account card flipping to Active (admin approve)
      // so the typing beat can run until the "ready" text lands after it.
      const prevById = new Map(messagesRef.current.map((m) => [m.id, m]));
      const flippedActive = thread.some(
        (m) =>
          m.kind === "account" &&
          m.body["status"] === "active" &&
          prevById.has(m.id) &&
          prevById.get(m.id)?.body["status"] !== "active",
      );
      const newTextAlreadyLanded = thread.some(
        (m) => m.kind === "text" && !prevById.has(m.id),
      );
      // Merge keeps user-loaded older pages across polls (audit M3); a
      // short window means the full history fits, so stale older pages
      // drop and pagination resets.
      const merged = hasOlderRef.current
        ? mergeThreadMessages(messagesRef.current, thread, 30, (m) => m.created_at)
        : thread;
      if (thread.length < 30) {
        hasOlderRef.current = false;
        setOlderExhausted(false);
      }
      setMessages(merged);
      messagesRef.current = merged;
      setLoading(false);
      // Prune confirmed echoes: a local echo whose real message is in
      // this fresh thread drops out (the real one renders instead).
      // Sends are serialized by the queue, so at most one echo per
      // kind is unmatched at any refresh.
      setEchoes((prev) =>
        prev.filter(
          (e) =>
            !merged.some(
              (m) =>
                m.sender === e.sender &&
                m.kind === e.kind &&
                (e.kind !== "text" ||
                  str(m.body["text"]) === str(e.body["text"])) &&
                Date.parse(m.created_at) >= Date.parse(e.created_at) - 10000,
            ),
        ),
      );
      // A non-player message landing ends the "typing" beat.
      const last = thread[thread.length - 1];
      if (last && last.sender !== "player") setAwaitingReply(false);
      // Preparing beat ends when the awaited kind lands as a NEW message.
      const target = preparingTargetRef.current;
      if (
        target &&
        thread.some((m) => m.kind === target.kind && !target.knownIds.has(m.id))
      ) {
        stopPreparing();
      } else if (flippedActive && !newTextAlreadyLanded) {
        startPreparing("text");
      }
      void markThreadRead();
    } finally {
      refreshInFlightRef.current = false;
      if (refreshQueuedRef.current) {
        refreshQueuedRef.current = false;
        void refresh();
      }
    }
  }, [startPreparing, stopPreparing]);

  useEffect(() => {
    // Initial messages came with the page; just mark the thread read.
    void markThreadRead();
  }, []);

  // Safety net: Realtime does the live work; a 15s poll (visible tab
  // only) plus an instant refresh when the player returns to this
  // window/tab cover anything it might miss (Build 54).
  useEffect(() => {
    const poll = setInterval(() => {
      void refresh();
    }, 5000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [refresh]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`chat:${playerId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "chat_messages",
          filter: `player_id=eq.${playerId}`,
        },
        (payload) => {
          // Clear-history DELETEs land one row at a time: drop each
          // message locally the instant its event arrives so the
          // player chat empties live, then reconcile with the server.
          if (payload.eventType === "DELETE") {
            const deletedId = (payload.old as { id?: string } | null)?.id;
            if (deletedId) {
              const next = messagesRef.current.filter(
                (m) => m.id !== deletedId,
              );
              messagesRef.current = next;
              setMessages(next);
              if (next.length === 0) {
                hasOlderRef.current = false;
                setOlderExhausted(false);
                setEchoes([]);
              }
            }
          }
          void refresh();
        },
      )
      .subscribe();
    // Shared account-row channel: one subscription for every card in
    // the thread (see AccountCardMessage). Changes re-broadcast as a
    // window event; only the matching card refetches.
    const accountChannel = supabase
      .channel(`accounts:${playerId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "game_accounts",
          filter: `player_id=eq.${playerId}`,
        },
        (payload) => {
          const row = (payload.new ?? payload.old) as
            | { id?: string }
            | null;
          if (!row?.id) return;
          window.dispatchEvent(
            new CustomEvent("pv:account-changed", {
              detail: {
                id: row.id,
                deleted: payload.eventType === "DELETE",
              },
            }),
          );
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
      void supabase.removeChannel(accountChannel);
    };
  }, [playerId, refresh]);

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`typing:${playerId}`)
      .on("broadcast", { event: "typing" }, (msg) => {
        const from = (msg.payload as { from?: string } | null)?.from;
        if (from !== "admin") return;
        setAgentTyping(true);
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => setAgentTyping(false), 3000);
      })
      .subscribe();
    typingChannelRef.current = channel;
    return () => {
      typingChannelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [playerId]);

  const broadcastTyping = useCallback(() => {
    const now = Date.now();
    if (now - lastTypingSentRef.current < 2500) return;
    lastTypingSentRef.current = now;
    void typingChannelRef.current?.send({
      type: "broadcast",
      event: "typing",
      payload: { from: "player" },
    });
  }, []);

  // Typing dots follow the newest message only while the reader is
  // already at the bottom; scrolled up, the arrow badge does the job.
  useEffect(() => {
    if (!chatAwayRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentTyping, awaitingReply, preparing]);

  // After prepending older pages, keep the view stable: the height was
  // captured in loadOlder before the state change, so shift scrollTop
  // by exactly the added height.
  useEffect(() => {
    const el = threadScrollRef.current;
    const pending = restoreRef.current;
    if (el && pending) {
      el.scrollTop = pending.prevTop + (el.scrollHeight - pending.prevHeight);
      restoreRef.current = null;
    }
  }, [messages, threadScrollRef]);

  async function loadOlder() {
    const oldest = messagesRef.current[0];
    if (!oldest || loadingOlder) return;
    const el = threadScrollRef.current;
    restoreRef.current = el
      ? { prevHeight: el.scrollHeight, prevTop: el.scrollTop }
      : null;
    setLoadingOlder(true);
    try {
      const page = await getThreadOlder({
        beforeCreatedAt: new Date(oldest.created_at).toISOString(),
        beforeId: oldest.id,
      });
      const existing = new Set(messagesRef.current.map((m) => m.id));
      const fresh = page.messages.filter((m) => !existing.has(m.id));
      const merged = [...fresh, ...messagesRef.current];
      messagesRef.current = merged;
      setMessages(merged);
      hasOlderRef.current = true;
      if (!page.hasMore) setOlderExhausted(true);
    } catch {
      restoreRef.current = null;
    } finally {
      setLoadingOlder(false);
    }
  }

  const startQuote = useCallback((message: ChatMessage) => {
    const armed = makeChatQuote(message);
    if (!armed) return;
    setQuote(armed);
    requestAnimationFrame(() => document.getElementById("chat-input")?.focus());
  }, []);

  // Reaction: instant optimistic badge, server toggle behind it,
  // rollback + plain error if it fails (never silent). Realtime
  // UPDATE refresh reconciles with the admin side.
  const handleReact = useCallback(
    (message: ChatMessage, emoji: ReactionEmoji) => {
      let previous: ChatMessage[] = [];
      setMessages((prev) => {
        previous = prev;
        return prev.map((m) =>
          m.id === message.id
            ? { ...m, body: toggleReactionBody(m.body, "player", emoji) }
            : m,
        );
      });
      void (async () => {
        try {
          const res = await reactToMessage(message.id, emoji);
          if (!res.ok) throw new Error(res.error);
          void refresh();
        } catch (e) {
          setMessages(previous);
          setError(
            reportActionError(e, "Couldn't react. Try again."),
          );
        }
      })();
    },
    [refresh],
  );

  async function jumpToQuote(id: string) {
    if (jumpToChatMessage(id)) return;
    // Original may sit in an older page — load one page and retry.
    await loadOlder();
    window.setTimeout(() => jumpToChatMessage(id), 80);
  }

  async function toggleCatalog(kind: "games" | "pay") {
    setEmojiOpen(false);
    if (catalogOpen === kind) {
      setCatalogOpen(null);
      return;
    }
    setCatalogOpen(kind);
    if (!catalog && !catalogLoading) {
      setCatalogLoading(true);
      try {
        setCatalog(await getChatCatalog());
      } catch (e) {
        setError(reportActionError(e, "Couldn't load the list. Try again."));
        setCatalogOpen(null);
      } finally {
        setCatalogLoading(false);
      }
    }
  }

  // Game pick from the top bar: request echoes instantly, panel
  // closes, typing dots run until the account card lands (existing
  // account = old card re-mentioned, new = setup + card).
  async function pickGame(game: { id: string; name: string }) {
    if (catalogBusy) return;
    setCatalogBusy(game.id);
    setCatalogOpen(null);
    setError(null);
    const echo = makeEcho("text", {
      text: `Hi, I want a ${game.name} account please 🙏`,
    });
    setEchoes((prev) => [...prev, echo]);
    startPreparing("account");
    try {
      const res = await pickComposerGame(game.id);
      if (!res.ok) throw new Error(res.error);
      if (res.deduped) {
        setEchoes((prev) => prev.filter((e) => e.id !== echo.id));
        stopPreparing();
      }
      // Owned badge stays fresh for the next open.
      setCatalog((prev) =>
        prev && !prev.ownedGameIds.includes(game.id)
          ? { ...prev, ownedGameIds: [...prev.ownedGameIds, game.id] }
          : prev,
      );
    } catch (e) {
      setEchoes((prev) => prev.filter((x) => x.id !== echo.id));
      stopPreparing();
      setError(reportActionError(e, "Couldn't set that up. Try again."));
    } finally {
      setCatalogBusy(null);
      void refresh();
      scrollChatToBottom(true);
    }
  }

  // Payment pick from the top bar: own message names the method,
  // then the same payment card an admin send produces opens here.
  async function pickMethod(method: { id: string; name: string }) {
    if (catalogBusy) return;
    setCatalogBusy(method.id);
    setCatalogOpen(null);
    setError(null);
    const echo = makeEcho("text", { text: `I want to pay with ${method.name}` });
    setEchoes((prev) => [...prev, echo]);
    startPreparing("payment_card");
    try {
      const res = await pickComposerMethod(method.id);
      if (!res.ok) throw new Error(res.error);
      if (res.deduped) {
        setEchoes((prev) => prev.filter((e) => e.id !== echo.id));
        stopPreparing();
      }
    } catch (e) {
      setEchoes((prev) => prev.filter((x) => x.id !== echo.id));
      stopPreparing();
      setError(reportActionError(e, "Couldn't send. Try again."));
    } finally {
      setCatalogBusy(null);
      void refresh();
      scrollChatToBottom(true);
    }
  }

  function send(text: string, opts?: { ignoreQuote?: boolean }) {
    const t = text.trim();
    if (!t) return;
    // Thumbs-up quick send is standalone (Meta-style): it never
    // carries an armed quote and never clears it.
    const armedQuote = opts?.ignoreQuote ? null : quote;
    if (!opts?.ignoreQuote) setQuote(null);
    const echo = makeEcho(
      "text",
      armedQuote ? { text: t, quote: armedQuote } : { text: t },
    );
    setEchoes((prev) => [...prev, echo]);
    setError(null);
    noteAwaiting();
    const work = sendQueueRef.current.then(async () => {
      try {
        const result = await sendChatMessage(
          t,
          greetedRef.current,
          armedQuote?.id ?? null,
        );
        if (!result.ok) {
          setError(result.error);
          setEchoes((prev) => prev.filter((e) => e.id !== echo.id));
          // Restore the lost message without clobbering newer typing.
          setInput((prev) => (prev ? `${t}\n${prev}` : t));
          if (armedQuote) setQuote(armedQuote);
        } else if (result.greeted) {
          sessionStorage.setItem("pv_greeted", "1");
          greetedRef.current = true;
        }
      } catch (err) {
        setEchoes((prev) => prev.filter((e) => e.id !== echo.id));
        setInput((prev) => (prev ? `${t}\n${prev}` : t));
        if (armedQuote) setQuote(armedQuote);
        // Stale build after a deploy: plain note + one auto-reload
        // (draft above is restored first; ordinary failures keep
        // the existing silent-restore behaviour).
        if (isStaleClientError(err)) {
          setError(reportActionError(err, "Couldn't send. Try again."));
        }
      }
      void refresh();
    });
    sendQueueRef.current = work.catch(() => {});
  }

  // Offer-interest clicks (ticker): the click must show the text
  // INSTANTLY, not after a server round trip — so the ticker never
  // sends itself. Cross-page it stores the message and navigates
  // here; this mount effect consumes the key and sends through
  // send() above (instant echo, same failure handling as a typed
  // message). Same-page (the layout renders the ticker above and
  // beside the chat too) the ticker dispatches an event instead,
  // because navigating to the page you're already on remounts
  // nothing. The mount send runs on a tick after commit, not
  // synchronously in the effect, so the mount commit lands first.
  useEffect(() => {
    const pending = sessionStorage.getItem("pv_offer_interest");
    if (!pending) return;
    sessionStorage.removeItem("pv_offer_interest");
    const t = setTimeout(() => send(pending), 0);
    return () => clearTimeout(t);
    // send() is intentionally called once per mount here, not on
    // every render — the key is consumed above, so a remount
    // cannot resend it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    function onOfferInterest(e: Event) {
      const text = (e as CustomEvent<string>).detail;
      if (typeof text === "string" && text) send(text);
    }
    window.addEventListener("pv:offer-interest", onOfferInterest);
    return () =>
      window.removeEventListener("pv:offer-interest", onOfferInterest);
    // Same once-per-mount reasoning as above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keyboard-safe mobile height (2026-12-26 bug): the shell is
  // min-h-dvh, so on phones the composer sat at the bottom of the
  // FULL viewport and the on-screen keyboard covered it — only the
  // top border of the edit box showed. Measure the visual viewport
  // (which shrinks when the keyboard opens, incl. iOS Safari where
  // dvh does not) and cap the chat root to the visible space below
  // whatever sits above it (top bar / ticker / guest banner). Desktop
  // uses the same measure, so only the thread scrolls there too.
  const chatRootRef = useRef<HTMLDivElement>(null);
  const [chatRootH, setChatRootH] = useState<number | null>(null);
  useEffect(() => {
    if (embedded) return;
    const vv = window.visualViewport;
    let lastH = 0;
    const update = () => {
      const el = chatRootRef.current;
      if (!el) return;
      const visibleH = vv ? vv.height : window.innerHeight;
      const top = Math.max(el.getBoundingClientRect().top, 0);
      const nextH = Math.max(320, Math.floor(visibleH - top));
      if (nextH === lastH) return;
      lastH = nextH;
      setChatRootH(nextH);
      // Keep the newest message in view as the keyboard opens —
      // unless the reader is up in older history.
      const thread = threadScrollRef.current;
      if (thread && !chatAwayRef.current)
        thread.scrollTop = thread.scrollHeight;
    };
    update();
    // The guest banner and offers ticker can appear above the chat after
    // it mounts; re-measure then, so the composer never slips off screen.
    const observer = new ResizeObserver(update);
    for (const sibling of chatRootRef.current?.parentElement?.children ?? []) {
      if (sibling !== chatRootRef.current) observer.observe(sibling);
    }
    if (chatRootRef.current?.parentElement) {
      observer.observe(chatRootRef.current.parentElement);
    }
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      observer.disconnect();
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, [chatAwayRef, threadScrollRef, embedded]);

  // The first measured height lands after mount: jump to the newest
  // message then, so the thread always opens at the bottom.
  useEffect(() => {
    const thread = threadScrollRef.current;
    if (chatRootH && thread && !chatAwayRef.current)
      thread.scrollTop = thread.scrollHeight;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatRootH, emojiOpen]);

  // Auto-growing composer (Build 59): grows with the text up to a cap,
  // then scrolls — like a professional chat system.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 150)}px`;
  }, [input]);

  function sendImage(file: File) {
    if (!file.type.startsWith("image/")) {
      setError("That file isn't an image.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError("Image must be under 8 MB.");
      return;
    }
    const url = URL.createObjectURL(file);
    const echo = makeEcho("shot", {});
    setEchoShotUrls((prev) => ({ ...prev, [echo.id]: url }));
    setEchoes((prev) => [...prev, echo]);
    setError(null);
    noteAwaiting();
    const work = sendQueueRef.current.then(async () => {
      try {
        const fd = new FormData();
        fd.append("screenshot", file);
        const result = await sendChatImage(fd);
        if (!result.ok) {
          setError(result.error);
          setEchoes((prev) => prev.filter((e) => e.id !== echo.id));
          setEchoShotUrls((prev) => {
            const next = { ...prev };
            delete next[echo.id];
            return next;
          });
          URL.revokeObjectURL(url);
        }
      } catch {
        setEchoes((prev) => prev.filter((e) => e.id !== echo.id));
        setEchoShotUrls((prev) => {
          const next = { ...prev };
          delete next[echo.id];
          return next;
        });
        URL.revokeObjectURL(url);
      }
      void refresh();
    });
    sendQueueRef.current = work.catch(() => {});
  }

  // Deposit sends (payment card → "I've paid") get the same instant
  // treatment as image sends: the screenshot + caption echo appears
  // immediately, the server work runs on the send queue (order +
  // no-loss, same as text/image sends), a failure drops the echo and
  // reports back to the form, and refresh swaps the echo for the real
  // shot message when it lands.
  function sendDeposit(args: {
    methodId: string;
    methodName: string;
    amount: string;
    file: File;
  }): Promise<{ ok: boolean; error?: string }> {
    const url = URL.createObjectURL(args.file);
    const echo = makeEcho("shot", {
      caption: depositCaption(args.amount, args.methodName),
    });
    setEchoShotUrls((prev) => ({ ...prev, [echo.id]: url }));
    setEchoes((prev) => [...prev, echo]);
    noteAwaiting();
    const work = sendQueueRef.current.then(async () => {
      try {
        const fd = new FormData();
        fd.set("amount", args.amount);
        fd.set("methodId", args.methodId);
        fd.set("screenshot", args.file);
        const result = await submitChatDeposit(fd);
        if (!result.ok) {
          setEchoes((prev) => prev.filter((e) => e.id !== echo.id));
          setEchoShotUrls((prev) => {
            const next = { ...prev };
            delete next[echo.id];
            return next;
          });
          URL.revokeObjectURL(url);
        }
        return result;
      } catch {
        setEchoes((prev) => prev.filter((e) => e.id !== echo.id));
        setEchoShotUrls((prev) => {
          const next = { ...prev };
          delete next[echo.id];
          return next;
        });
        URL.revokeObjectURL(url);
        return {
          ok: false,
          error: "Upload failed, try again.",
        };
      } finally {
        void refresh();
      }
    });
    // The queue itself stays Promise<void> (the next send waits for this
    // one either way); the caller awaits `work` for the real result.
    sendQueueRef.current = work.then(
      () => {},
      () => {},
    );
    return work;
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void send(input);
    setInput("");
  }

  // Bare callback references (not inline arrows): the React Compiler
  // lint flags inline arrows that call ref-reading callbacks as props.
  // Pick ticks: while a game pick runs, the server inserts the
  // "On it!" text well before the account card (Build 56 sleeps
  // 1.2s between them) — but a single refresh at the end used to
  // show both at once, which reads as robotic. Ticking refresh
  // every 500ms during the pick surfaces the text first, then the
  // card, like a real agent typing. Capped at 12s so a hung pick
  // can never spin refreshes forever; cleared on settle/unmount.
  const pickTickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pickTickCapRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearPickTick = useCallback(() => {
    if (pickTickRef.current) {
      clearInterval(pickTickRef.current);
      pickTickRef.current = null;
    }
    if (pickTickCapRef.current) {
      clearTimeout(pickTickCapRef.current);
      pickTickCapRef.current = null;
    }
  }, []);
  useEffect(() => () => clearPickTick(), [clearPickTick]);
  const handlePickStart = useCallback(
    (kind: ChatMessage["kind"]) => {
      // Game pick AND pay-method pick get the preparing dots: the
      // card lands via background delivery + realtime either way.
      if (kind === "games_list" || kind === "pay_list") {
        startPreparing(kind === "games_list" ? "account" : "payment_card");
        clearPickTick();
        pickTickRef.current = setInterval(() => {
          void refresh();
        }, 500);
        pickTickCapRef.current = setTimeout(() => clearPickTick(), 12000);
      }
    },
    [startPreparing, refresh, clearPickTick],
  );
  const handlePicked = useCallback(() => {
    noteAwaiting();
    void refresh();
    clearPickTick();
  }, [noteAwaiting, refresh, clearPickTick]);
  const handlePickSettled = useCallback(() => {
    clearPickTick();
  }, [clearPickTick]);

  const showSlicks = !loading && visibleMessages.length === 0;
  const lastOwnTextId = (() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      const m = visibleMessages[i];
      if (m.sender === "player" && m.kind === "text") return m.id;
    }
    return null;
  })();

  return (
    // Flex-1 inside main's flex column (not a fixed 100dvh): the
    // guest banner above shares the viewport with the chat, so the
    // send bar always stays on screen for guests instead of dropping
    // below the fold by the banner's height.
    <div
      ref={chatRootRef}
      className="flex min-h-0 flex-1 flex-col"
      style={!embedded && chatRootH ? { height: chatRootH, flex: "none" } : undefined}
    >
      {/* Pinned chat head (2026-12-29): Live Support header + chips
          stick together under the offers ticker, so page scroll can
          never slide the header away and leave chips covering it. */}
      <div
        className={`pv-bar sticky z-20 shrink-0 ${
          embedded
            ? "top-0"
            : "top-[calc(env(safe-area-inset-top)+var(--pv-ticker-h,0px))] md:top-16"
        }`}
      >
      {/* Support card header. On phones it replaces the top bar, so
          back and menu live here and the chat gets the full screen. */}
      <header className="pv-bar z-10 flex shrink-0 items-center gap-2 px-2 py-2 md:gap-3 md:px-5 md:py-2.5">
        {embedded ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl text-text-primary transition hover:bg-gold/10"
          >
            <ChevronLeftIcon className="h-6 w-6" />
          </button>
        ) : (
          <Link
            href="/app"
            aria-label="Back to home"
            className="flex h-11 w-10 shrink-0 items-center justify-center rounded-xl text-text-primary transition hover:bg-gold/10 md:hidden"
          >
            <ChevronLeftIcon className="h-6 w-6" />
          </Link>
        )}
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-gold/40 bg-gold/15 text-gold">
          <HeadsetIcon className="h-5 w-5" />
          <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-bg bg-success" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-bold leading-tight text-text-primary">
            Live support
          </h1>
          <p className="mt-0.5 truncate text-xs leading-tight text-text-secondary">
            <span className="font-semibold text-success">Online</span> · replies
            within minutes
          </p>
        </div>
        {embedded ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-primary transition hover:bg-gold/10"
          >
            <XIcon className="h-6 w-6" />
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation menu"
          className={`${embedded ? "hidden" : "flex"} h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-primary transition hover:bg-gold/10 md:hidden`}
        >
          <span className="flex flex-col gap-[5px]" aria-hidden="true">
            <span className="block h-[2px] w-5 rounded bg-current" />
            <span className="block h-[2px] w-3.5 rounded bg-current" />
            <span className="block h-[2px] w-5 rounded bg-current" />
          </span>
        </button>
      </header>

        {/* Top action bar (2026-12-29): Games + Payment Methods sit
            compactly under the Live Support header, not in a bottom
            ribbon — the composer stays slim. Panel overlays the
            thread so opening it never shifts the layout. */}
      <div className="pv-bar relative z-20 shrink-0 border-b border-line px-2 py-1.5 md:px-5">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => void toggleCatalog("games")}
            aria-expanded={catalogOpen === "games"}
            className={`flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-bold transition active:scale-95 ${
              catalogOpen === "games"
                ? "border-gold bg-gold/15 text-white"
                : "border-gold/50 text-white hover:bg-gold/10"
            }`}
          >
            <GamepadIcon className="h-4 w-4 text-gold" />
            Games
            <span className={`transition-transform ${catalogOpen === "games" ? "rotate-180" : ""}`}>▾</span>
          </button>
          <button
            type="button"
            onClick={() => void toggleCatalog("pay")}
            aria-expanded={catalogOpen === "pay"}
            className={`flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-bold transition active:scale-95 ${
              catalogOpen === "pay"
                ? "border-gold bg-gold/15 text-white"
                : "border-surface-border text-white hover:border-gold/50"
            }`}
          >
            <CardIcon className="h-4 w-4 text-gold" />
            Payment Methods
            <span className={`transition-transform ${catalogOpen === "pay" ? "rotate-180" : ""}`}>▾</span>
          </button>
        </div>

        {catalogOpen ? (
          <div
            role="group"
            aria-label={catalogOpen === "games" ? "Choose a game" : "Choose a payment method"}
            className="absolute inset-x-2 top-full z-30 mt-1 max-h-[38dvh] overflow-y-auto rounded-2xl border border-line bg-surface-elevated p-2 shadow-2xl md:inset-x-5"
          >
            {catalogLoading || !catalog ? (
              <p className="px-2 py-3 text-center text-[13px] font-semibold text-text-secondary">
                Loading…
              </p>
            ) : catalogOpen === "games" ? (
              catalog.games.length === 0 ? (
                <p className="px-2 py-3 text-center text-[13px] font-semibold text-text-secondary">
                  No games right now. Ask support.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {catalog.games.map((g) => {
                    const owned = catalog.ownedGameIds.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        disabled={catalogBusy !== null}
                        onClick={() => void pickGame(g)}
                        className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-gold/40 px-3 py-1.5 text-[13px] font-extrabold text-white transition hover:bg-gold/10 active:scale-95 disabled:opacity-40"
                      >
                        {catalogBusy === g.id ? "Sending…" : g.name}
                        {owned ? (
                          <span className="rounded-full bg-gold/15 px-1.5 py-px text-[10px] font-extrabold text-white">
                            Your account
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              )
            ) : catalog.methods.length === 0 ? (
              <p className="px-2 py-3 text-center text-[13px] font-semibold text-text-secondary">
                No payment methods right now. Ask support.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {catalog.methods.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    disabled={catalogBusy !== null}
                    onClick={() => void pickMethod(m)}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-full border border-gold/40 px-3 py-1.5 text-[13px] font-extrabold text-white transition hover:bg-gold/10 active:scale-95 disabled:opacity-40"
                  >
                    {m.brand_color ? (
                      <span
                        aria-hidden
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: m.brand_color }}
                      />
                    ) : null}
                    {catalogBusy === m.id ? "Sending…" : m.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
      </div>

      {/* Thread */}
      <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={threadScrollRef}
        onScroll={onChatScroll}
        aria-live="polite"
        className="no-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-near-black/60 px-3 py-4 md:px-6"
      >
        {messages.length >= 30 && !olderExhausted ? (
          <button
            type="button"
            onClick={() => void loadOlder()}
            disabled={loadingOlder}
            className="w-full rounded-full border border-line bg-card-2 py-2 text-xs font-semibold text-text-primary transition hover:text-gold disabled:opacity-40"
          >
            {loadingOlder ? "Loading…" : "Load older messages"}
          </button>
        ) : null}
        {loading ? (
          <p className="mt-10 text-center text-sm text-text-muted">
            Loading your chat…
          </p>
        ) : null}
        {!loading ? (
          <p className="mx-auto flex w-fit items-center gap-1.5 rounded-full border border-line bg-surface-card px-3 py-1.5 text-[11px] font-medium text-text-secondary">
            <LockIcon className="h-3.5 w-3.5 text-gold" />
            Private and secure. Only support can see this chat.
          </p>
        ) : null}
        {showSlicks ? (
          <div className="flex min-h-[70%] flex-col items-center justify-center text-center">
            <p className="text-base font-bold text-text-primary">
              How can we help?
            </p>
            <p className="mt-1 max-w-[260px] text-sm text-text-secondary">
              Get a game account or make a deposit.
            </p>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => send("I want a game account")}
                className="min-h-[48px] rounded-full bg-gold px-6 text-sm font-bold text-gold-ink transition hover:brightness-110"
              >
                Get a game account
              </button>
              <button
                type="button"
                onClick={() => send("I want to deposit")}
                className="min-h-[48px] rounded-full border border-gold/60 px-6 text-sm font-bold text-gold transition hover:bg-gold/10"
              >
                Deposit
              </button>
            </div>
          </div>
        ) : (
          visibleMessages.map((m) => (
            <div key={m.id} id={`msg-${m.id}`} className="transition-shadow">
            <ReactableRow
              message={m}
              onReactMessage={handleReact}
              onReply={
                !m.id.startsWith("echo-") && makeChatQuote(m)
                  ? () => startQuote(m)
                  : undefined
              }
            >
            <MessageView
              message={m}
              resolvedCard={
                m.kind === "account"
                  ? (initialCards[str(m.body["account_id"])] ?? null)
                  : null
              }
              resolvedShotUrl={
                m.kind === "shot"
                  ? (liveEchoShotUrls[m.id] ??
                    initialShotUrls[str(m.body["screenshot_path"])] ??
                    null)
                  : null
              }
              onPickStart={handlePickStart}
              onPicked={handlePicked}
              onPickSettled={handlePickSettled}
              onDepositSend={sendDeposit}
              bubbleColorId={bubbleColorId}
              receipt={
                m.id === lastOwnTextId
                  ? m.is_read_by_admin
                    ? "seen"
                    : "sent"
                  : undefined
              }
              onQuoteJump={(id) => void jumpToQuote(id)}
            />
            </ReactableRow>
            </div>
          ))
        )}
        {(agentTyping || awaitingReply || preparing) && !loading ? (
          <div className="flex justify-start" aria-label="Agent is typing">
            <div className="flex items-center gap-1 rounded-2xl rounded-bl-[5px] border border-line bg-card-2 px-3.5 py-2.5">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-muted [animation-delay:0ms]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-muted [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-muted [animation-delay:300ms]" />
            </div>
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>
      <ScrollToBottomButton
        away={chatAway}
        unread={chatUnread}
        onClick={() => scrollChatToBottom(true)}
      />
      </div>

      {error ? (
        <p role="alert" className="bg-danger/10 px-4 py-2 text-xs text-danger">
          {error}
        </p>
      ) : null}

      {/* Send bar — WhatsApp-style on mobile: a pill input with a
          round send button (and the image button on the left), at the
          standard 44px touch size; desktop keeps its larger size. */}
      <form
        onSubmit={onSubmit}
        className="relative shrink-0 border-t border-line bg-bg px-2 py-1.5 md:px-5 md:py-2"
        style={{ paddingBottom: "calc(0.375rem + env(safe-area-inset-bottom))" }}
      >
        {quote ? (
          <ComposerQuotePreview
            quote={quote}
            label={quoteSenderLabel(quote, "player")}
            onCancel={() => setQuote(null)}
          />
        ) : null}
        {emojiOpen ? (
          <div
            role="group"
            aria-label="Emoji"
            className="mb-2 grid grid-cols-8 gap-1 rounded-2xl border border-line bg-surface-elevated p-2 sm:grid-cols-12 md:max-w-lg"
          >
            {EMOJI.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  // Thumbs up in the picker sends directly (Meta-style),
                  // it never inserts into the composer.
                  if (emoji === THUMBS_UP) {
                    setEmojiOpen(false);
                    send(THUMBS_UP, { ignoreQuote: true });
                    return;
                  }
                  setInput((prev) => prev + emoji);
                  setEmojiOpen(false);
                  broadcastTyping();
                  // Keep typing where the player left off: focus back
                  // into the composer with the caret after the emoji.
                  requestAnimationFrame(() => {
                    const el = composerRef.current;
                    if (!el) return;
                    el.focus();
                    const end = el.value.length;
                    el.setSelectionRange(end, end);
                  });
                }}
                className="flex h-10 items-center justify-center rounded-lg text-xl transition hover:bg-gold/15"
              >
                {emoji}
              </button>
            ))}
          </div>
        ) : null}
        <div className="flex items-end gap-1 md:gap-2">
          <label className="sr-only" htmlFor="chat-input">
            Type a message
          </label>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void sendImage(f);
            }}
          />
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            aria-label="Send an image"
            title="Send an image (or paste one)"
            className="flex h-10 w-9 shrink-0 items-center justify-center rounded-full text-text-secondary transition hover:bg-gold/10 hover:text-gold disabled:opacity-50"
          >
            <ImageIcon className="h-[22px] w-[22px]" />
          </button>
          <button
            type="button"
            onClick={() => { setCatalogOpen(null); setEmojiOpen((v) => !v); }}
            aria-label="Emoji"
            aria-expanded={emojiOpen}
            className={`flex h-10 w-8 shrink-0 items-center justify-center rounded-full transition hover:text-gold ${
              emojiOpen ? "text-gold" : "text-text-secondary"
            }`}
          >
            <SmileIcon className="h-[22px] w-[22px]" />
          </button>
          <textarea
            id="chat-input"
            ref={composerRef}
            rows={1}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              broadcastTyping();
            }}
            onPaste={(e) => {
              const file = e.clipboardData?.files?.[0];
              if (file && file.type.startsWith("image/")) {
                e.preventDefault();
                void sendImage(file);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
                setInput("");
              }
            }}
            placeholder="Type a message"
            autoComplete="off"
            onFocus={() => {
              window.setTimeout(() => {
                const thread = threadScrollRef.current;
                if (thread && !chatAwayRef.current)
                  thread.scrollTop = thread.scrollHeight;
                composerRef.current?.scrollIntoView({ block: "nearest" });
              }, 300);
            }}
            className="max-h-[150px] no-scrollbar min-h-[40px] min-w-0 flex-1 resize-none overflow-y-auto rounded-[20px] border border-surface-border bg-surface-input px-3.5 py-2 text-base leading-snug text-text-primary placeholder:text-text-muted focus:border-gold/60 focus:outline-none md:text-[15px]"
          />
          <button
            type="button"
            onClick={() => send(THUMBS_UP, { ignoreQuote: true })}
            aria-label="Send thumbs up"
            title="Send thumbs up"
            className="flex h-10 w-8 shrink-0 items-center justify-center rounded-full text-[19px] leading-none transition hover:scale-110 hover:bg-gold/10 active:scale-95"
          >
            {THUMBS_UP}
          </button>
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="Send message"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold text-gold-ink transition hover:brightness-110 disabled:opacity-50"
          >
            <SendIcon className="h-5 w-5" />
          </button>
        </div>
      </form>
    </div>
  );
}
