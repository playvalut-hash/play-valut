"use client";

import { useEffect, useRef, useState } from "react";

import type {
  AdminAccountView,
  AdminInfo,
  ChatMessageView,
  PendingDepositView,
  PlayerDetailView,
} from "../../_actions";
import {
  addPlayerNote,
  addPlayerTag,
  approveDeposit,
  createGameAccountForPlayer,
  decryptAccountPassword,
  deleteGameAccount,
  deletePlayerNote,
  editGameAccount,
  markAccountActive,
  clearPlayerChat,
  deletePlayer,
  rejectDeposit,
  resendGameAccountCard,
  resetPlayerPassword,
  removePlayerTag,
  setPlayerBlocked,
} from "../../_actions";
import { cn, normalizeTag } from "@/lib/utils";
import { reportActionError } from "@/lib/stale-client";
import { displayTagLabel, tagColor } from "@/lib/tag-colors";
import {
  gameMenuPlacement,
  type GameMenuPlacement,
} from "@/lib/game-menu-placement";
import {
  getPlayerNotifyState,
  sendPermissionChip,
} from "../../_promo-actions";
import type { PlayerNotifyView } from "@/lib/promotions-server";
import { AdminPasswordInput } from "./admin-password-input";
import { useShortcutMap, type ShortcutMap } from "./use-shortcut-map";
import { expandShortcut } from "@/lib/text-expander";
import {
  accountCreating,
  depositApproved,
  depositRejected,
} from "@/lib/auto-messages";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  TrashIcon,
  XIcon,
} from "@/components/icons";
import dynamic from "next/dynamic";

// Speed: viewer loads only when a screenshot is opened.
const ScreenshotViewer = dynamic(() => import("./screenshot-viewer"), {
  ssr: false,
});
import {
  ApproveButton,
  StatusChip,
  fullDateTime,
  timeAgo,
} from "./ui-bits";

const TAG_PRESETS = [
  "VIP",
  "Paid",
  "High roller",
  "Follow-up",
  "Bonus hunter",
  "At risk",
  "New customer",
];

/* ── Collapsible section (matches reference screenshots) ──
   Default: minimized. When `attention` is true (e.g. a new account
   request is waiting), the section auto-expands and gets a gold ring. */

function Collapsible({
  title,
  count,
  defaultOpen = false,
  attention = false,
  openEvent,
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  attention?: boolean;
  /** Window event that force-opens this section (e.g. View existing account). */
  openEvent?: string;
  children: React.ReactNode;
}) {
  // null = user ne abhi toggle nahi kiya → default/attention decide karega.
  // Ek dafa toggle karne ke baad user ki choice hi chalegi.
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? (defaultOpen || attention);
  useEffect(() => {
    if (!openEvent) return;
    const onOpen = () => setUserOpen(true);
    window.addEventListener(openEvent, onOpen);
    return () => window.removeEventListener(openEvent, onOpen);
  }, [openEvent]);

  return (
    <div
      className={cn(
        "rounded-xl border bg-surface-card",
        attention ? "border-gold shadow-[0_0_0_1px_var(--color-gold)]" : "border-surface-border",
      )}
    >
      <button
        type="button"
        onClick={() => setUserOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center justify-between px-3.5 py-3 text-left"
      >
        <span className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-wider text-text-primary">
          {title}
          {attention && (
            <span className="rounded-full bg-amber px-2 py-0.5 text-[10px] font-extrabold normal-case tracking-normal text-[#2a1c02]">
              Action needed
            </span>
          )}
        </span>
        <span className="flex items-center gap-2">
          {typeof count === "number" && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-surface-elevated px-1.5 text-[11px] font-bold text-text-secondary">
              {count}
            </span>
          )}
          <ChevronDownIcon
            className={cn(
              "h-4 w-4 text-text-muted transition-transform",
              open && "rotate-180",
            )}
          />
        </span>
      </button>
      {open && <div className="border-t border-surface-border px-3.5 py-3">{children}</div>}
    </div>
  );
}

/* ── Password show/copy ── */

function PasswordCell({
  admin,
  accountId,
  refreshKey = 0,
}: {
  admin: AdminInfo;
  accountId: string;
  /** Bumps when the account changes: a revealed password refetches
   *  in place so the new one shows directly, no hard refresh. */
  refreshKey?: number;
}) {
  const [revealed, setRevealed] = useState(false);
  const [password, setPassword] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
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
    decryptAccountPassword(admin.id, accountId)
      .then((pw) => {
        if (!cancelled) setPassword(pw);
      })
      .catch(() => {
        if (!cancelled) setPassword(null);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey, admin.id, accountId]);

  async function ensure(): Promise<string | null> {
    // Always fetch fresh: the password may have just been reset or
    // edited, and a cached copy would keep showing the old one
    // until a hard refresh (user rule, 2026-12-23).
    setBusy(true);
    try {
      const pw = await decryptAccountPassword(admin.id, accountId);
      setPassword(pw);
      return pw;
    } catch {
      return null;
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="flex items-center gap-1.5 font-mono text-[13px] text-text-primary">
      <span className="text-text-muted">Pass:</span>
      {revealed && password ? (
        <span className="select-all">{password}</span>
      ) : (
        <span>••••••••</span>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (revealed) {
            setRevealed(false);
            return;
          }
          const pw = await ensure();
          if (pw) setRevealed(true);
        }}
        aria-label={revealed ? "Hide password" : "Show password"}
        className="rounded p-0.5 text-text-muted hover:text-gold disabled:opacity-40"
      >
        {revealed ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={async () => {
          // Instant feedback on tap; the fresh fetch + clipboard
          // write finish behind it.
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
          const pw = await ensure();
          if (pw) {
            try {
              await navigator.clipboard.writeText(pw);
            } catch {
              // clipboard unavailable
            }
          }
        }}
        aria-label="Copy password"
        className="rounded p-0.5 text-text-muted hover:text-gold"
      >
        {copied ? (
          <CheckIcon className="h-4 w-4 text-emerald-400" />
        ) : (
          <CopyIcon className="h-4 w-4" />
        )}
      </button>
    </span>
  );
}

/* ── Game account card (matches screenshot) ── */

function AccountCard({
  admin,
  shortcutMap,
  account,
  accounts,
  playerId,
  onBusy,
  onMutated,
  onAccountsChanged,
  onDetailPatch,
  refreshKey = 0,
}: {
  admin: AdminInfo;
  shortcutMap: ShortcutMap;
  account: PlayerDetailView["accounts"][number];
  accounts: PlayerDetailView["accounts"];
  playerId: string;
  onBusy: (b: boolean) => void;
  onMutated?: () => Promise<void>;
  onAccountsChanged?: () => void;
  onDetailPatch?: (
    playerId: string,
    patch: { accounts?: AdminAccountView[] },
  ) => void;
  /** Bumps when this player's accounts change (reset/edit/realtime):
   *  remounts the password cell so no stale password survives. */
  refreshKey?: number;
}) {
  const [expanded, setExpanded] = useState(account.status === "creating");
  const [editing, setEditing] = useState(false);
  const [username, setUsername] = useState(account.username);
  const [editNonce, setEditNonce] = useState(0);
  // Keep the edit field in sync when the username changes elsewhere
  // (another agent, or this panel's reset flow) — render-adjust
  // pattern, no effect.
  const [prevAccountUsername, setPrevAccountUsername] = useState(account.username);
  if (account.username !== prevAccountUsername) {
    setPrevAccountUsername(account.username);
    if (!editing) setUsername(account.username);
  }
  const [newPassword, setNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  // Optimistic status: flips to "active" the moment Approve is tapped.
  const [optimisticActive, setOptimisticActive] = useState(false);
  const displayStatus = optimisticActive ? "active" : account.status;
  // View existing account (2026-12-26): expand this card, highlight
  // it, and scroll UP to it in the Game accounts section. User
  // correction (late): View must NOT jump into the chat — the chat
  // card may be far up the thread and Resend lives in this card's
  // Actions menu anyway.
  const [highlighted, setHighlighted] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onView = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== account.id) return;
      setExpanded(true);
      setHighlighted(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setHighlighted(false), 2400);
      requestAnimationFrame(() => {
        document
          .getElementById(`account-card-${account.id}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    };
    window.addEventListener("pv:view-account", onView);
    return () => {
      window.removeEventListener("pv:view-account", onView);
      if (timer) clearTimeout(timer);
    };
  }, [account.id]);

  async function approve() {
    if (approving) return;
    setApproving(true);
    setOptimisticActive(true); // instant visual feedback
    onBusy(true);
    try {
      await markAccountActive(admin.id, account.id);
      void onMutated?.();
    } catch {
      setOptimisticActive(false);
    } finally {
      setApproving(false);
      onBusy(false);
    }
  }

  async function saveEdit() {
    if (!username.trim()) return;
    setEditError(null);
    onBusy(true);
    try {
      const res = await editGameAccount(admin.id, {
        accountId: account.id,
        username: username.trim(),
        password: newPassword ? newPassword : undefined,
      });
      if (!res.ok) {
        // Returned error, shown inline. (Thrown messages redact to
        // React #441 in production, so the action returns its reason.)
        setEditError(res.error);
        return;
      }
      setEditing(false);
      setNewPassword("");
      setShowNewPassword(false);
      // Username shows instantly in the card; refresh reconciles.
      onDetailPatch?.(playerId, {
        accounts: accounts.map((a) =>
          a.id === account.id ? { ...a, username: username.trim() } : a,
        ),
      });
      setEditNonce((n) => n + 1);
      onAccountsChanged?.();
      void onMutated?.();
    } catch {
      setEditError("Could not save changes");
    } finally {
      onBusy(false);
    }
  }

  async function doDelete() {
    // Card vanishes instantly; failure restores it.
    const prevAccounts = accounts;
    onDetailPatch?.(playerId, {
      accounts: accounts.filter((a) => a.id !== account.id),
    });
    try {
      await deleteGameAccount(admin.id, account.id);
      void onMutated?.();
    } catch {
      onDetailPatch?.(playerId, { accounts: prevAccounts });
    }
  }

  async function doResend() {
    if (resending) return;
    setResending(true);
    setResendNotice(null);
    setResendError(null);
    onBusy(true);
    try {
      const res = await resendGameAccountCard(admin.id, account.id);
      if (res.ok) {
        setResendNotice("Account card sent.");
        void onMutated?.();
      } else {
        setResendError(res.error ?? "Could not send account card");
      }
    } finally {
      setResending(false);
      onBusy(false);
    }
  }

  return (
    <div
      id={`account-card-${account.id}`}
      className={cn(
        "rounded-xl border bg-navy p-3 transition-shadow",
        highlighted
          ? "border-gold shadow-[0_0_0_2px_var(--color-gold)]"
          : "border-surface-border",
      )}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="flex items-center gap-2">
          <span className="text-[14px] font-bold text-text-primary">{account.gameName}</span>
          <StatusChip status={displayStatus} />
        </span>
        <ChevronDownIcon
          className={cn("h-4 w-4 text-text-muted transition-transform", expanded && "rotate-180")}
        />
      </button>
      {displayStatus === "creating" && (
        <ApproveButton
          approving={approving}
          onApprove={approve}
          className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-lg bg-green px-4 py-2.5 text-[13px] font-bold text-[#03231a] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-50"
        />
      )}
      {expanded && (
        <div className="mt-2.5 space-y-1.5 border-t border-surface-border pt-2.5">
          {!editing ? (
            <>
              <div className="flex items-center gap-2 text-[13px]">
                <span className="text-text-muted">User:</span>
                <span className="font-mono text-text-primary">{account.username}</span>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      void navigator.clipboard.writeText(account.username);
                    } catch {
                      // noop
                    }
                  }}
                  className="rounded p-0.5 text-text-muted hover:text-gold"
                  aria-label="Copy username"
                >
                  <CopyIcon className="h-3.5 w-3.5" />
                </button>
              </div>
              <PasswordCell
                admin={admin}
                accountId={account.id}
                refreshKey={refreshKey + editNonce}
              />
              <div className="relative pt-1">
                <button
                  type="button"
                  onClick={() => setActionsOpen((v) => !v)}
                  aria-expanded={actionsOpen}
                  className="rounded-lg border border-surface-border px-3 py-1.5 text-xs font-semibold text-text-secondary hover:border-gold/50 hover:text-gold"
                >
                  Actions ▾
                </button>
                {actionsOpen && (
                  <div className="absolute left-0 top-9 z-40 w-48 rounded-xl border border-surface-border bg-surface-elevated p-1.5 shadow-[0_16px_40px_rgba(0,0,0,.55)]">
                    {[
                      {
                        label: "Go to in chat",
                        run: () =>
                          window.dispatchEvent(
                            new CustomEvent("pv:jump-account", { detail: account.id }),
                          ),
                      },
                      { label: resending ? "Sending…" : "Resend card", run: doResend },
                      { label: "Edit", run: () => setEditing(true) },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          setActionsOpen(false);
                          void item.run();
                        }}
                        className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-text-secondary transition hover:bg-surface-card hover:text-gold"
                      >
                        {item.label}
                      </button>
                    ))}
                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold text-danger transition hover:bg-danger/10"
                      >
                        Delete
                      </button>
                    ) : (
                      <div className="flex gap-1.5 p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActionsOpen(false);
                            void doDelete();
                          }}
                          className="flex-1 rounded-lg bg-danger px-2 py-1.5 text-xs font-bold text-white hover:opacity-90"
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className="flex-1 rounded-lg border border-surface-border px-2 py-1.5 text-xs text-text-muted"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              {resendNotice && (
                <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-[12px] leading-relaxed text-emerald-300">
                  {resendNotice}
                </p>
              )}
              {resendError && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-[12px] leading-relaxed text-red-300"
                >
                  {resendError}
                </p>
              )}
            </>
          ) : (
            <div className="space-y-2">
              <input
                value={username}
                onChange={(e) => {
                  const el = e.target;
                  const res =
                    shortcutMap.size > 0
                      ? expandShortcut(
                          el.value,
                          el.selectionStart ?? el.value.length,
                          shortcutMap,
                          { trailingSpace: false },
                        )
                      : null;
                  if (res) {
                    setUsername(res.value);
                    requestAnimationFrame(() => {
                      el.focus();
                      el.setSelectionRange(res.cursor, res.cursor);
                    });
                  } else {
                    setUsername(el.value);
                  }
                }}
                placeholder="Username"
                className="w-full rounded-lg border border-surface-border bg-surface-input px-3 py-2 text-sm text-text-primary"
              />
              <div className="flex gap-2">
                <AdminPasswordInput
                  name="account-new-password"
                  value={newPassword}
                  onChange={setNewPassword}
                  shortcutMap={shortcutMap}
                  placeholder="New password (optional)"
                  show={showNewPassword}
                  className="min-w-0 flex-1 rounded-lg border border-surface-border bg-surface-input px-3 py-2 text-sm text-text-primary"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-pressed={showNewPassword}
                  title={showNewPassword ? "Hide password" : "Show password"}
                  aria-label={showNewPassword ? "Hide password" : "Show password"}
                  className="rounded-lg border border-surface-border px-2.5 text-text-muted hover:border-gold/50 hover:text-gold"
                >
                  {showNewPassword ? (
                    <EyeOffIcon className="h-4 w-4" />
                  ) : (
                    <EyeIcon className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="text-[11px] text-text-muted">
                Minimum 6 characters. Leave blank to keep the current
                password. Use the eye to check it before entering it in
                the game.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={saveEdit}
                  className="rounded-lg bg-gold px-3 py-1.5 text-xs font-bold text-gold-ink"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setUsername(account.username);
                    setNewPassword("");
                    setShowNewPassword(false);
                    setEditError(null);
                  }}
                  className="rounded-lg border border-surface-border px-3 py-1.5 text-xs text-text-muted"
                >
                  Cancel
                </button>
              </div>
              {editError && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-[12px] leading-relaxed text-red-300"
                >
                  {editError}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Main details panel ── */

/* ── Pending deposit card: screenshot + Verify / Reject (Build 45) ── */
function PendingDepositCard({
  deposit,
  playerName,
  onApprove,
  onReject,
  onView,
}: {
  deposit: PendingDepositView;
  playerName: string;
  onApprove: () => void;
  onReject: (note: string) => void;
  onView: (src: string, caption: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  return (
    <div className="rounded-xl border border-gold/40 bg-surface-card p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[15px] font-extrabold text-text-primary">
            ${deposit.amount}
            <span className="ml-1.5 text-[12px] font-semibold text-text-muted">
              via {deposit.methodName}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-text-muted">
            {timeAgo(deposit.createdAt)} · waiting for verification
          </p>
        </div>
        <span className="rounded-full bg-amber/15 px-2.5 py-0.5 text-[11px] font-bold text-amber">
          Pending
        </span>
      </div>

      {deposit.screenshotUrl && (
        <button
          type="button"
          onClick={() =>
            onView(deposit.screenshotUrl!, `${playerName} · $${deposit.amount} via ${deposit.methodName}`)
          }
          className="mt-2.5 block w-full overflow-hidden rounded-lg border border-surface-border"
          aria-label="Open payment screenshot full screen"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={deposit.screenshotUrl}
            alt="Payment screenshot"
            className="max-h-44 w-full object-cover"
          />
        </button>
      )}

      {!rejecting ? (
        <div className="mt-2.5 flex gap-2">
          <button
            type="button"
            onClick={onApprove}
            className="flex-1 rounded-lg bg-emerald-600 px-3 py-2.5 text-[13px] font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            ✓ Verify
          </button>
          <button
            type="button"
            onClick={() => setRejecting(true)}
            className="flex-1 rounded-lg border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-[13px] font-bold text-red-400 hover:bg-red-500/20 disabled:opacity-40"
          >
            ✗ Reject
          </button>
        </div>
      ) : (
        <div className="mt-2.5 space-y-2">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Reason (optional) — sent to the customer"
            className="w-full rounded-lg border border-surface-border bg-surface-input px-3 py-2 text-[13px] text-text-primary placeholder:text-text-muted"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setRejecting(false)}
              className="flex-1 rounded-lg border border-surface-border px-3 py-2.5 text-[13px] font-semibold text-text-secondary hover:text-text-primary disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onReject(note.trim())}
              className="flex-1 rounded-lg bg-red-600 px-3 py-2.5 text-[13px] font-bold text-white hover:opacity-90 disabled:opacity-40"
            >
              Confirm reject
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Notifications section (2026-12-26) ────────────────────────────────
 * Per-player permission status, home-screen install state, on/off
 * counts and the full event history, plus the two cards an agent can
 * drop into the chat ("Turn on notifications" / "Add to home screen").
 * Fetched when the player opens; fails soft before migration 0039. */

const NOTIFY_STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  granted: { label: "On", cls: "border-emerald-500/50 bg-emerald-500/10 text-emerald-400" },
  off: { label: "Turned off", cls: "border-red-500/50 bg-red-500/10 text-red-400" },
  denied: { label: "Blocked in browser", cls: "border-red-500/50 bg-red-500/10 text-red-400" },
  default: { label: "Not asked yet", cls: "border-surface-border bg-surface-elevated text-text-secondary" },
  unknown: { label: "Unknown", cls: "border-surface-border bg-surface-elevated text-text-secondary" },
};

const NOTIFY_EVENT_LABEL: Record<string, string> = {
  granted: "Allowed notifications",
  on: "Turned notifications on",
  off: "Turned notifications off",
  denied: "Denied the permission prompt",
  installed: "Added to home screen",
  install_dismissed: "Dismissed install prompt",
};

function NotifySection({
  admin,
  playerId,
  onMutated,
}: {
  admin: AdminInfo;
  playerId: string;
  onMutated?: () => Promise<void>;
}) {
  const [state, setState] = useState<PlayerNotifyView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let settled = false;
    // Never "Loading…" forever: a thrown action (stale build after a
    // deploy, session hiccup) used to be swallowed by an empty catch
    // and the section spun until the tab was refreshed. Now any
    // failure — or 10s with no answer — shows a plain error + Retry.
    const timer = setTimeout(() => {
      if (!cancelled && !settled) {
        setLoadError("Notification state is taking too long to load.");
      }
    }, 10_000);
    void getPlayerNotifyState(admin.id, playerId)
      .then((v) => {
        settled = true;
        if (!cancelled) {
          setState(v);
          setLoadError(null);
        }
      })
      .catch((e: unknown) => {
        settled = true;
        if (!cancelled) {
          setLoadError(
            reportActionError(e, "Could not load notification state."),
          );
        }
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [admin.id, playerId, attempt]);

  async function sendChip(kind: "notify" | "install") {
    setSending(kind);
    setNote(null);
    const res = await sendPermissionChip(admin.id, playerId, kind).catch(
      () => ({ ok: false as const, error: "Could not send the card." }),
    );
    setSending(null);
    if (res.ok) {
      setNote(
        kind === "notify"
          ? "“Turn on notifications” card sent to the chat."
          : "“Add to home screen” card sent to the chat.",
      );
      void onMutated?.();
    } else {
      setNote(res.error);
    }
  }

  const status = state ? NOTIFY_STATUS_LABEL[state.status] : null;
  return (
    <Collapsible title="Notifications">
      {!state && loadError ? (
        <div className="space-y-2">
          <p className="text-[12px] leading-relaxed text-red-400">{loadError}</p>
          <button
            type="button"
            onClick={() => {
              setLoadError(null);
              setAttempt((a) => a + 1);
            }}
            className="rounded-lg border border-gold/50 px-3 py-1.5 text-[12px] font-bold text-gold hover:bg-gold/10"
          >
            Retry
          </button>
        </div>
      ) : !state ? (
        <p className="text-[12px] text-text-muted">Loading…</p>
      ) : (
        <div className="space-y-3">
          {state.needsMigration && (
            <p className="text-[12px] leading-relaxed text-gold">
              Run migration 0039 to start recording notification state.
              The cards below already work.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {status && (
              <span
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] font-bold",
                  status.cls,
                )}
              >
                🔔 {status.label}
              </span>
            )}
            <span
              className={cn(
                "rounded-full border px-2.5 py-1 text-[11px] font-bold",
                state.installed
                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-400"
                  : "border-surface-border bg-surface-elevated text-text-secondary",
              )}
            >
              📱 {state.installed ? "Home-screen app installed" : "Not installed"}
            </span>
            {state.emailUnsubscribed && (
              <span className="rounded-full border border-red-500/50 bg-red-500/10 px-2.5 py-1 text-[11px] font-bold text-red-400">
                Email unsubscribed
              </span>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px]">
            <dt className="text-text-muted">Turned on</dt>
            <dd className="text-right font-semibold text-text-primary">
              {state.onCount}×
              {state.summary.lastOnAt
                ? ` · ${new Date(state.summary.lastOnAt).toLocaleDateString()}`
                : ""}
            </dd>
            <dt className="text-text-muted">Turned off</dt>
            <dd className="text-right font-semibold text-text-primary">
              {state.offCount}×
              {state.summary.lastOffAt
                ? ` · ${new Date(state.summary.lastOffAt).toLocaleDateString()}`
                : ""}
            </dd>
            <dt className="text-text-muted">Denied prompt</dt>
            <dd className="text-right font-semibold text-text-primary">
              {state.summary.deniedCount}×
            </dd>
            <dt className="text-text-muted">Push devices</dt>
            <dd className="text-right font-semibold text-text-primary">
              {state.subscriptionCount}
            </dd>
            <dt className="text-text-muted">Last change</dt>
            <dd className="text-right font-semibold text-text-primary">
              {state.lastChangeAt
                ? `${timeAgo(state.lastChangeAt)} ago`
                : "—"}
            </dd>
          </dl>

          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              disabled={sending !== null}
              onClick={() => void sendChip("notify")}
              className="rounded-lg bg-gold px-3 py-2 text-[13px] font-bold text-gold-ink hover:opacity-90 disabled:opacity-50"
            >
              {sending === "notify"
                ? "Sending…"
                : "Send “Turn on notifications” card"}
            </button>
            <button
              type="button"
              disabled={sending !== null}
              onClick={() => void sendChip("install")}
              className="rounded-lg border border-gold/50 px-3 py-2 text-[13px] font-bold text-gold hover:bg-gold/10 disabled:opacity-50"
            >
              {sending === "install"
                ? "Sending…"
                : "Send “Add to home screen” card"}
            </button>
            {note && <p className="text-[12px] text-text-secondary">{note}</p>}
          </div>

          {state.history.length > 0 && (
            <div>
              <p className="text-[12px] font-extrabold uppercase tracking-wider text-text-primary">
                History ({state.history.length})
              </p>
              <ul className="mt-1.5 max-h-44 space-y-1 overflow-y-auto">
                {state.history.map((h, i) => (
                  <li
                    key={`${h.createdAt}-${i}`}
                    className="flex items-baseline justify-between gap-2 text-[12px]"
                  >
                    <span className="text-text-primary">
                      {NOTIFY_EVENT_LABEL[h.type] ?? h.type}
                    </span>
                    <span className="shrink-0 text-text-muted">
                      {fullDateTime(h.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Collapsible>
  );
}

export default function DetailsPanel({
  admin,
  detail,
  games,
  accountsLiveNonce = 0,
  onAccountsChanged,
  onMutated,
  onAppendOptimistic,
  onDropOptimistic,
  onClearOptimistic,
  onDetailPatch,
  onDeletePlayer,
}: {
  admin: AdminInfo;
  detail: PlayerDetailView;
  games: Array<{ id: string; name: string }>;
  /** Realtime game_accounts changes for this player (inbox shell). */
  accountsLiveNonce?: number;
  /** Own reset/edit changed an account: tell the shell so thread
   *  credential cards drop cached passwords at once, without
   *  waiting on realtime (user rule, 2026-12-23). */
  onAccountsChanged?: () => void;
  onMutated?: () => Promise<void>;
  /** Optimistic UI (same contract as the thread): instant local feedback,
   *  reverted on failure, overwritten by server truth on refresh. */
  onAppendOptimistic?: (msg: ChatMessageView) => void;
  onDropOptimistic?: (id: string) => void;
  /** Instant thread blank on clear confirm; the server delete runs after. */
  onClearOptimistic?: (playerId: string, olderThanDays?: number) => void;
  onDetailPatch?: (
    playerId: string,
    patch: {
      tags?: string[];
      accounts?: AdminAccountView[];
      notes?: PlayerDetailView["notes"];
      pendingDeposits?: PlayerDetailView["pendingDeposits"];
      isBlocked?: boolean;
    },
  ) => void;
  /** Optimistic player delete owned by the shell (row + selection
   *  clear instantly, revert + rethrow on failure). */
  onDeletePlayer?: (playerId: string) => Promise<void>;
}) {
  const [newTag, setNewTag] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [busy, setBusy] = useState(false);
  // Shortcut expansion in password/username fields too, not only
  // chat (user rule 2026-12-26: "mm" in the password box).
  const shortcutMap = useShortcutMap(admin.id);
  const [viewer, setViewer] = useState<{ src: string; caption: string } | null>(null);
  const [pending, setPending] = useState<null | "block" | "clear" | "delete">(null);
  const [clearMode, setClearMode] = useState<"all" | "5" | "10" | "custom">("all");
  const [clearError, setClearError] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirm, setResetConfirm] = useState("");
  // Which password to reset: "portal" sign-in, or a game account id.
  // User rule (2026-12-23): with several accounts on one player, the
  // admin picks the account instead of guessing which one resets.
  const [resetTarget, setResetTarget] = useState("portal");
  const [ownAccountsNonce, setOwnAccountsNonce] = useState(0);
  const [resetShow, setResetShow] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [customDays, setCustomDays] = useState("");
  const [selectedGame, setSelectedGame] = useState(
    games.find((g) => !detail.accounts.some((a) => a.gameId === g.id))?.id ??
      games[0]?.id ??
      "",
  );
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [gameMenuOpen, setGameMenuOpen] = useState(false);
  const [gameMenuPos, setGameMenuPos] = useState<GameMenuPlacement | null>(
    null,
  );
  const gameMenuRef = useRef<HTMLDivElement>(null);
  const gameTriggerRef = useRef<HTMLButtonElement>(null);
  // The picker menu is position:fixed (the panel scroll container
  // would clip a wider absolute menu) and opens up or down by
  // available space — user report 2026-12-26 late: it only opened
  // downward and was too narrow ("Juwa 77…" truncated).
  function placeGameMenu() {
    const rect = gameTriggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setGameMenuPos(
      gameMenuPlacement(
        rect,
        { width: window.innerWidth, height: window.innerHeight },
        games.length,
      ),
    );
  }
  // Close the custom game picker on outside click / Escape, and keep
  // it glued to the trigger while the panel scrolls or resizes.
  useEffect(() => {
    if (!gameMenuOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (!gameMenuRef.current?.contains(e.target as Node)) {
        setGameMenuOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setGameMenuOpen(false);
    }
    function onReposition() {
      const rect = gameTriggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setGameMenuPos(
        gameMenuPlacement(
          rect,
          { width: window.innerWidth, height: window.innerHeight },
          games.length,
        ),
      );
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [gameMenuOpen, games.length]);
  // Only games the player does NOT already have can be created (Build 62).
  const creatableGames = games.filter(
    (g) => !detail.accounts.some((a) => a.gameId === g.id),
  );
  const effectiveGame = creatableGames.some((g) => g.id === selectedGame)
    ? selectedGame
    : (creatableGames[0]?.id ?? "");
  const effectiveGameName =
    games.find((g) => g.id === effectiveGame)?.name ?? "Select a game";

  function viewExistingAccount(accountId: string) {
    setGameMenuOpen(false);
    // Scroll UP to the account in the Game accounts section only —
    // no chat jump (user correction 2026-12-26 late: the chat card
    // sits far up a long thread and Resend is in the account card's
    // Actions menu). The section may be collapsed, so open it first
    // and dispatch after the card mounts.
    window.dispatchEvent(new CustomEvent("pv:open-accounts"));
    const dispatchView = () =>
      window.dispatchEvent(
        new CustomEvent("pv:view-account", { detail: accountId }),
      );
    requestAnimationFrame(() => requestAnimationFrame(dispatchView));
    setTimeout(dispatchView, 160);
  }
  // Portal reset needs the super admin role or the password_reset
  // grant; game account passwords any admin can already edit.
  // Guests have no portal password, so their target is a game account.
  // A stale selection (different player opened) falls back the same way.
  const canResetPortal =
    admin.role === "super_admin" || admin.permissions.password_reset;
  const portalResetAvailable = canResetPortal && detail.player.email !== null;
  const resetAccount =
    detail.accounts.find((a) => a.id === resetTarget) ?? null;
  const effectiveResetTarget =
    resetTarget === "portal" && portalResetAvailable
      ? "portal"
      : resetAccount
        ? resetAccount.id
        : portalResetAvailable
          ? "portal"
          : (detail.accounts[0]?.id ?? "portal");
  const effectiveResetAccount =
    detail.accounts.find((a) => a.id === effectiveResetTarget) ?? null;

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
      void onMutated?.();
    } finally {
      setBusy(false);
    }
  }

  // Deposit decision: the card leaves the pending list and the
  // decision note echoes in the thread INSTANTLY; failure restores
  // both (speed rule 2026-12-24).
  async function decideDeposit(
    deposit: PendingDepositView,
    fn: () => Promise<void>,
    noteText: string,
  ) {
    const prevPending = detail.pendingDeposits;
    onDetailPatch?.(detail.player.id, {
      pendingDeposits: prevPending.filter((d) => d.id !== deposit.id),
    });
    const echo: ChatMessageView = {
      id: `echo-deposit-${deposit.id}`,
      playerId: detail.player.id,
      sender: "admin",
      kind: "text",
      createdAt: new Date().toISOString(),
      text: noteText,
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
    };
    onAppendOptimistic?.(echo);
    try {
      await fn();
      void onMutated?.();
    } catch {
      onDetailPatch?.(detail.player.id, { pendingDeposits: prevPending });
      onDropOptimistic?.(echo.id);
      void onMutated?.();
    }
  }

  async function doResetPassword() {
    if (resetPassword.length < 6) {
      setResetError("Password must be at least 6 characters");
      return;
    }
    if (resetPassword !== resetConfirm) {
      setResetError("Passwords do not match");
      return;
    }
    setBusy(true);
    setResetError(null);
    setResetNotice(null);
    try {
      if (effectiveResetTarget === "portal") {
        const res = await resetPlayerPassword(
          admin.id,
          detail.player.id,
          resetPassword,
        );
        if (res.ok) {
          setResetNotice("Portal sign-in password updated.");
          setResetPassword("");
          setResetConfirm("");
        } else {
          setResetError(res.error ?? "Could not update password");
        }
      } else if (effectiveResetAccount) {
        const res = await editGameAccount(admin.id, {
          accountId: effectiveResetAccount.id,
          username: effectiveResetAccount.username,
          password: resetPassword,
        });
        if (res.ok) {
          setResetNotice(
            `${effectiveResetAccount.gameName} password updated.`,
          );
          setResetPassword("");
          setResetConfirm("");
          setOwnAccountsNonce((n) => n + 1);
          onAccountsChanged?.();
          void onMutated?.();
        } else {
          setResetError(res.error);
        }
      }
    } catch {
      setResetError("Could not update password");
    } finally {
      setBusy(false);
    }
  }

  function addNote() {
    const body = noteBody.trim();
    if (!body) return;
    const prevNotes = detail.notes;
    const optimistic: PlayerDetailView["notes"][number] = {
      id: `optimistic-note-${prevNotes.length}-${body.length}-${detail.player.id}`,
      body,
      createdBy: admin.displayName,
      createdAt: new Date().toISOString(),
    };
    onDetailPatch?.(detail.player.id, { notes: [optimistic, ...prevNotes] });
    setNoteBody("");
    void addPlayerNote(admin.id, { playerId: detail.player.id, body })
      .then(() => void onMutated?.())
      .catch(() => {
        onDetailPatch?.(detail.player.id, { notes: prevNotes });
        setNoteBody(body);
      });
  }

  // Optimistic tags: the chip appears instantly; the refresh overwrites
  // with server truth (same tags on success). On failure the snapshot
  // goes back. Returns false on failure so callers can restore input.
  async function runTag(fn: () => Promise<void>, nextTags: string[]): Promise<boolean> {
    const prevTags = detail.tags;
    onDetailPatch?.(detail.player.id, { tags: nextTags });
    setBusy(true);
    try {
      await fn();
      void onMutated?.();
      return true;
    } catch {
      onDetailPatch?.(detail.player.id, { tags: prevTags });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const initials = (detail.player.displayName || "P")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto bg-navy p-4">
      {/* Player header */}
      <div className="flex flex-col items-center pt-2 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-amber-600 to-orange-800 text-lg font-extrabold text-white">
          {initials}
        </span>
        <p className="mt-2 text-[16px] font-bold text-text-primary">
          {detail.player.displayName}
        </p>
        <p className="text-[12px] text-text-muted">
          @{detail.player.displayName.toLowerCase().replace(/\s+/g, "")} ·{" "}
          {detail.tags.includes("vip") ? "Gold VIP" : (detail.tags.includes("new player") || detail.tags.includes("new customer")) ? "Silver VIP" : "Customer"}
        </p>
        <p className="mt-1.5 flex items-center gap-1.5 text-[12px] font-semibold">
          <span
            aria-hidden
            className={`h-2 w-2 rounded-full ${detail.player.isOnline ? "bg-emerald-400" : "bg-zinc-500"}`}
          />
          <span className={detail.player.isOnline ? "text-emerald-400" : "text-text-muted"}>
            {detail.player.isOnline ? "Active now" : "Offline"}
          </span>
        </p>
        {detail.player.isBlocked && (
          <span className="mt-1.5 rounded-full border border-red-500/50 bg-red-500/10 px-2.5 py-0.5 text-[11px] font-bold text-red-400">
            BLOCKED
          </span>
        )}
        {detail.guestDevice && (
          <p className="mt-1.5 max-w-[260px] text-[12px] leading-relaxed text-text-secondary">
            {detail.guestDevice.visitCount > 1 ? (
              <>
                Returning guest — this device visited{" "}
                {detail.guestDevice.visitCount} times, first seen{" "}
                {new Date(
                  detail.guestDevice.firstSeenAt,
                ).toLocaleDateString()}
              </>
            ) : (
              <>
                Guest — first seen{" "}
                {new Date(
                  detail.guestDevice.firstSeenAt,
                ).toLocaleDateString()}
              </>
            )}
          </p>
        )}
      </div>

      <NotifySection
        key={detail.player.id}
        admin={admin}
        playerId={detail.player.id}
        onMutated={onMutated}
      />

      {/* Pending deposits — action needed (Build 45) */}
      {detail.pendingDeposits.length > 0 && (
        <Collapsible
          title="Pending deposits"
          count={detail.pendingDeposits.length}
          attention
          defaultOpen
        >
          <div className="space-y-2">
            {detail.pendingDeposits.map((d) => (
              <PendingDepositCard
                key={d.id}
                deposit={d}
                playerName={detail.player.displayName}
                onApprove={() =>
                  void decideDeposit(
                    d,
                    () => approveDeposit(admin.id, d.id),
                    depositApproved(d.amount),
                  )
                }
                onReject={(note) =>
                  void decideDeposit(
                    d,
                    () =>
                      rejectDeposit(admin.id, {
                        depositId: d.id,
                        note,
                      }),
depositRejected(note),
                  )
                }
                onView={(src, caption) => setViewer({ src, caption })}
              />
            ))}
          </div>
        </Collapsible>
      )}

      {/* Tags — minimized by default */}
      <Collapsible title="Tags">
        <div className="flex flex-wrap gap-1.5">
          {detail.tags.map((tag) => {
            const c = tagColor(tag);
            return (
            <span
              key={tag}
              style={{ color: c.text, backgroundColor: c.bg, borderColor: c.border }}
              className="flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] [font-weight:600]"
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c.dot }} />
              {displayTagLabel(tag)}
              <button
                type="button"
                onClick={() =>
                  void runTag(
                    () => removePlayerTag(admin.id, { playerId: detail.player.id, tag }),
                    detail.tags.filter((t) => t !== tag),
                  )
                }
                className="ml-0.5 hover:text-text-primary"
                aria-label={`Remove ${displayTagLabel(tag)}`}
              >
                <XIcon className="h-3 w-3" />
              </button>
            </span>
            );
          })}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {TAG_PRESETS.filter((p) => !detail.tags.includes(normalizeTag(p))).map((p) => (
            <button
              style={{ color: tagColor(p).text, borderColor: tagColor(p).border }}
              key={p}
              type="button"
              disabled={busy}
              onClick={() =>
                void runTag(
                  () => addPlayerTag(admin.id, { playerId: detail.player.id, tag: p }),
                  [...detail.tags, normalizeTag(p)],
                )
              }
              className="rounded-full border border-dashed px-2.5 py-1 text-[11px] [font-weight:600] disabled:opacity-40"
            >
              + {p}
            </button>
          ))}
        </div>
        <div className="mt-2 flex gap-1.5">
          <input
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && newTag.trim()) {
                const tag = newTag.trim();
                setNewTag("");
                void runTag(
                  () => addPlayerTag(admin.id, { playerId: detail.player.id, tag }),
                  [...detail.tags, normalizeTag(tag)],
                ).then((ok) => {
                  if (!ok) setNewTag(tag);
                });
              }
            }}
            placeholder="Custom tag..."
            className="min-w-0 flex-1 rounded-lg border border-surface-border bg-surface-input px-3 py-2 text-[13px] text-text-primary placeholder:text-text-muted"
          />
          <button
            type="button"
            disabled={busy || !newTag.trim()}
            onClick={() => {
              const tag = newTag.trim();
              setNewTag("");
              void runTag(
                () => addPlayerTag(admin.id, { playerId: detail.player.id, tag }),
                [...detail.tags, normalizeTag(tag)],
              ).then((ok) => {
                if (!ok) setNewTag(tag);
              });
            }}
            className="rounded-lg bg-surface-elevated px-4 py-2 text-[13px] font-semibold text-text-primary hover:text-gold disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </Collapsible>

      {/* Notes */}
      <Collapsible title="Notes" count={detail.notes.length}>
        <div className="space-y-2">
          {detail.notes.map((n) => (
            <div key={n.id} className="rounded-lg border border-surface-border bg-navy p-2.5">
              <p className="whitespace-pre-wrap text-[13px] text-text-primary">{n.body}</p>
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-[10px] text-text-muted">
                  {n.createdBy} · {timeAgo(n.createdAt)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const prevNotes = detail.notes;
                    onDetailPatch?.(detail.player.id, {
                      notes: prevNotes.filter((x) => x.id !== n.id),
                    });
                    void deletePlayerNote(admin.id, n.id)
                      .then(() => void onMutated?.())
                      .catch(() => {
                        onDetailPatch?.(detail.player.id, { notes: prevNotes });
                      });
                  }}
                  className="rounded p-1 text-text-muted hover:text-danger"
                  aria-label="Delete note"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
          <div className="flex gap-1.5">
            <input
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addNote();
              }}
              placeholder="Add a note..."
              className="min-w-0 flex-1 rounded-lg border border-surface-border bg-surface-input px-3 py-2 text-[13px] text-text-primary placeholder:text-text-muted"
            />
            <button
              type="button"
              disabled={!noteBody.trim()}
              onClick={addNote}
              className="rounded-lg bg-gold px-3 py-2 text-gold-ink hover:opacity-90 disabled:opacity-40"
              aria-label="Add note"
            >
              <CheckIcon className="h-4 w-4" />
            </button>
          </div>
        </div>
      </Collapsible>

      {/* Game accounts — minimized by default; auto-expands when a new
          account request (status "creating") is waiting for approval. */}
      <Collapsible
        title="Game accounts"
        openEvent="pv:open-accounts"
        count={detail.accounts.length}
        attention={detail.accounts.some((a) => a.status === "creating")}
      >
        <div className="space-y-2">
          {detail.accounts.length === 0 && (
            <p className="text-[12px] text-text-muted">No accounts yet</p>
          )}
          {/* Optimistic placeholder rows render as a plain pending row,
              never as an AccountCard (their Approve action would hit a
              row that does not exist yet). The refresh replaces them
              with the real creating rows. */}
          {detail.accounts
            .filter((a) => !a.id.startsWith("optimistic-"))
            .map((a) => (
              <AccountCard
                key={a.id}
                admin={admin}
                shortcutMap={shortcutMap}
                account={a}
                accounts={detail.accounts}
                playerId={detail.player.id}
                onBusy={setBusy}
                onMutated={onMutated}
                onAccountsChanged={onAccountsChanged}
                onDetailPatch={onDetailPatch}
                refreshKey={accountsLiveNonce + ownAccountsNonce}
              />
            ))}
          {detail.accounts
            .filter((a) => a.id.startsWith("optimistic-"))
            .map((a) => (
              <div
                key={a.id}
                className="flex items-center gap-2 rounded-lg border border-dashed border-gold/40 bg-gold/5 px-3 py-2.5"
              >
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
                <span className="text-[13px] text-text-secondary">
                  Creating {a.gameName} account…
                </span>
              </div>
            ))}
        </div>
      </Collapsible>

      {/* Create game account — minimized by default */}
      <Collapsible title="Create game account">
        {/* Custom game picker (2026-12-26 correction): a native
            <select> cannot hold a button inside an <option>, and the
            View/Resend row under the dropdown duplicated the list.
            Owned games now carry a small View button INSIDE their
            dropdown row; there is no row below the dropdown. Owned
            games are not create-selectable; Resend stays on the
            account card's Actions menu. */}
        <div className="flex gap-2">
          <div ref={gameMenuRef} className="relative min-w-0 flex-1">
            <button
              ref={gameTriggerRef}
              type="button"
              aria-haspopup="listbox"
              aria-expanded={gameMenuOpen}
              onClick={() => {
                if (!gameMenuOpen) placeGameMenu();
                setGameMenuOpen((open) => !open);
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg border border-surface-border bg-surface-input px-3 py-2.5 text-left text-[14px] text-text-primary hover:border-gold/50"
            >
              <span className="min-w-0 truncate">
                {creatableGames.length === 0
                  ? "All games — already has account"
                  : effectiveGameName}
              </span>
              <ChevronDownIcon
                className={cn(
                  "h-4 w-4 shrink-0 text-text-muted transition-transform",
                  gameMenuOpen && "rotate-180",
                )}
              />
            </button>
            {gameMenuOpen && gameMenuPos && (
              <div
                role="listbox"
                aria-label="Games"
                style={{
                  left: gameMenuPos.left,
                  top: gameMenuPos.top,
                  width: gameMenuPos.width,
                  maxHeight: gameMenuPos.maxHeight,
                }}
                className="fixed z-[80] overflow-y-auto rounded-lg border border-surface-border bg-navy py-1 shadow-xl"
              >
                {games.map((g) => {
                  const ownedAccount =
                    detail.accounts.find(
                      (a) =>
                        a.gameId === g.id && !a.id.startsWith("optimistic-"),
                    ) ?? null;
                  const creatingAccount = detail.accounts.some(
                    (a) => a.gameId === g.id && a.id.startsWith("optimistic-"),
                  );
                  if (ownedAccount || creatingAccount) {
                    return (
                      <div
                        key={g.id}
                        className="flex items-center gap-2 px-3 py-2 text-[13px] text-text-muted"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {g.name} — already has account
                        </span>
                        {ownedAccount ? (
                          <button
                            type="button"
                            onClick={() => viewExistingAccount(ownedAccount.id)}
                            className="shrink-0 rounded-md border border-surface-border px-2 py-0.5 text-[11px] font-semibold text-text-secondary hover:border-gold/50 hover:text-gold"
                          >
                            View
                          </button>
                        ) : (
                          <span className="shrink-0 text-[11px] font-semibold">
                            Creating…
                          </span>
                        )}
                      </div>
                    );
                  }
                  return (
                    <button
                      key={g.id}
                      type="button"
                      role="option"
                      aria-selected={g.id === effectiveGame}
                      onClick={() => {
                        setSelectedGame(g.id);
                        setGameMenuOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center px-3 py-2 text-left text-[13px] hover:bg-gold/10",
                        g.id === effectiveGame
                          ? "font-semibold text-gold"
                          : "text-text-primary",
                      )}
                    >
                      <span className="min-w-0 truncate">{g.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
              <button
                type="button"
                disabled={creating || !effectiveGame}
                onClick={async () => {
                  const gameId = effectiveGame;
                  const game = games.find((g) => g.id === gameId);
                  if (!game) return;
                  // Optimistic: the setup note echoes in the thread and a
                  // "Creating…" row appears in the panel INSTANTLY; the
                  // refresh replaces both with server truth. On failure
                  // both revert and the error shows.
                  const noteEcho: ChatMessageView = {
                    id: `echo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                    playerId: detail.player.id,
                    sender: "system",
                    kind: "text",
                    createdAt: new Date().toISOString(),
                    text: accountCreating(game.name),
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
                  };
                  const prevAccounts = detail.accounts;
                  const placeholder: AdminAccountView = {
                    id: `optimistic-${gameId}`,
                    gameId,
                    gameName: game.name,
                    username: "Creating…",
                    status: "creating",
                    createdAt: new Date().toISOString(),
                    activatedAt: null,
                  };
                  onAppendOptimistic?.(noteEcho);
                  onDetailPatch?.(detail.player.id, {
                    accounts: [...prevAccounts, placeholder],
                  });
                  setCreating(true);
                  setCreateError(null);
                  try {
                    await createGameAccountForPlayer(admin.id, detail.player.id, gameId);
                    void onMutated?.();
                  } catch (e) {
                    onDropOptimistic?.(noteEcho.id);
                    onDetailPatch?.(detail.player.id, { accounts: prevAccounts });
                    setCreateError(
                      reportActionError(e, "Could not create account"),
                    );
                  } finally {
                    setCreating(false);
                  }
                }}
                className="rounded-lg bg-gold px-5 py-2.5 text-[14px] font-bold text-gold-ink hover:opacity-90 disabled:opacity-40"
              >
                {creating ? "…" : "Create"}
              </button>
        </div>
        {creatableGames.length === 0 && (
          <p className="mt-2 text-[12px] leading-relaxed text-text-muted">
            This customer already has an account for every game. Open the
            list and tap View on a game to jump to that account.
          </p>
        )}
        {createError && (
          <p role="alert" className="mt-2 text-[12px] font-medium text-red-400">
            {createError}
          </p>
        )}
        <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
          Generates the username &amp; password and sends the login to the customer as a
          card in this chat. Once the account is ready on the game, verify it from
          that card — the customer then gets the “account ready” message.
        </p>
      </Collapsible>

      {/* Moderation — permission-gated (Build 43) */}
      {(admin.permissions.player_block ||
        admin.permissions.chat_clear ||
        admin.permissions.player_delete) && (
        <Collapsible title="Moderation" defaultOpen={detail.player.isBlocked}>
          <div className="space-y-2">
            {detail.player.isBlocked && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-[12px] leading-relaxed text-red-300">
                This customer is blocked
                {detail.player.blockedAt
                  ? ` since ${fullDateTime(detail.player.blockedAt)}`
                  : ""}
                . They cannot use the app until unblocked.
              </p>
            )}
            {admin.permissions.player_block &&
              (detail.player.isBlocked ? (
                <button
                  type="button"
                  onClick={() => {
                    onDetailPatch?.(detail.player.id, { isBlocked: false });
                    void setPlayerBlocked(admin.id, detail.player.id, false)
                      .then(() => void onMutated?.())
                      .catch(() =>
                        onDetailPatch?.(detail.player.id, { isBlocked: true }),
                      );
                  }}
                  className="w-full rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3 py-2.5 text-[13px] font-bold text-emerald-400 hover:bg-emerald-500/20 disabled:opacity-40"
                >
                  Unblock customer
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setPending("block")}
                  className="w-full rounded-lg border border-red-500/50 bg-red-500/10 px-3 py-2.5 text-[13px] font-bold text-red-400 hover:bg-red-500/20 disabled:opacity-40"
                >
                  Block customer
                </button>
              ))}
            {admin.permissions.chat_clear && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setClearMode("all");
                  setCustomDays("");
                  setClearError(null);
                  setPending("clear");
                }}
                className="w-full rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 text-[13px] font-bold text-amber-400 hover:bg-amber-500/20 disabled:opacity-40"
              >
                Clear history (everything)
              </button>
            )}
            {admin.permissions.player_delete && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setPending("delete")}
                className="w-full rounded-lg border border-red-600/60 bg-red-600/15 px-3 py-2.5 text-[13px] font-bold text-red-400 hover:bg-red-600/25 disabled:opacity-40"
              >
                Delete customer (permanent)
              </button>
            )}
            {clearError && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-[12px] leading-relaxed text-red-300">
                {clearError}
              </p>
            )}
            <p className="px-1 text-[11px] leading-relaxed text-text-muted">
              Clear history removes everything — chat, game accounts, deposits,
              screenshots, tags and notes. Only the customer account itself stays.
              Delete removes the customer account too — it cannot be undone.
            </p>
          </div>
        </Collapsible>
      )}

      {/* Password reset with an account picker (user rules
          2026-12-23): portal sign-in (super admin, or agent with the
          password_reset grant), or any one of the player's game
          accounts (any admin, same power as account Edit). Guests
          have no portal password, so only game accounts list. */}
      {(portalResetAvailable || detail.accounts.length > 0) && (
        <Collapsible title="Password reset">
          <div className="space-y-2">
            <select
              value={effectiveResetTarget}
              onChange={(e) => {
                setResetTarget(e.target.value);
                setResetError(null);
                setResetNotice(null);
              }}
              aria-label="Account to reset"
              className="w-full rounded-lg border border-surface-border bg-surface-input px-3 py-2.5 text-[13px] text-text-primary"
            >
              {portalResetAvailable && (
                <option value="portal">
                  Portal sign-in (customer + admin app)
                </option>
              )}
              {detail.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.gameName} · {a.username}
                  {a.status === "creating" ? " (creating)" : ""}
                </option>
              ))}
            </select>
            <p className="px-1 text-[11px] leading-relaxed text-text-muted">
              {effectiveResetTarget === "portal"
                ? "Set a new sign-in password for this customer. It takes effect immediately for both the customer app and the admin app. Game account passwords stay unchanged."
                : `Set a new password for the ${effectiveResetAccount?.gameName ?? "game"} account. The username stays the same, and the customer sees the new password on their account card.`}
            </p>
            <AdminPasswordInput
              shortcutMap={shortcutMap}
              name="reset-new-password"
              value={resetPassword}
              onChange={(v) => {
                setResetPassword(v);
                setResetError(null);
                setResetNotice(null);
              }}
              placeholder="New password (min 6 characters)"
              show={resetShow}
              className="w-full rounded-lg border border-surface-border bg-surface-input px-3 py-2 text-[13px] text-text-primary placeholder:text-text-muted"
            />
            <AdminPasswordInput
              shortcutMap={shortcutMap}
              name="reset-confirm-password"
              value={resetConfirm}
              onChange={(v) => {
                setResetConfirm(v);
                setResetError(null);
                setResetNotice(null);
              }}
              placeholder="Confirm new password"
              show={resetShow}
              className="w-full rounded-lg border border-surface-border bg-surface-input px-3 py-2 text-[13px] text-text-primary placeholder:text-text-muted"
            />
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={() => setResetShow(!resetShow)}
                className="text-[12px] font-bold text-text-muted hover:text-text-primary"
              >
                {resetShow ? "Hide passwords" : "Show passwords"}
              </button>
            </div>
            <button
              type="button"
              disabled={
                busy ||
                resetPassword.length < 6 ||
                resetPassword !== resetConfirm
              }
              onClick={doResetPassword}
              className="w-full rounded-lg border border-gold/50 bg-gold/10 px-3 py-2.5 text-[13px] font-bold text-gold hover:bg-gold/20 disabled:opacity-40"
            >
              {busy ? "Resetting…" : "Reset password"}
            </button>
            {resetError && (
              <p
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-[12px] leading-relaxed text-red-300"
              >
                {resetError}
              </p>
            )}
            {resetNotice && (
              <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-[12px] leading-relaxed text-emerald-300">
                {resetNotice}
              </p>
            )}
          </div>
        </Collapsible>
      )}

      {/* Moderation confirmation popup (Build 44) */}
      {pending && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPending(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-surface-border bg-surface-card p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[15px] font-bold text-text-primary">
              {pending === "block"
                ? "Block this customer?"
                : pending === "clear"
                  ? "Clear all history?"
                  : "Delete this customer forever?"}
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-text-muted">
              {pending === "block"
                ? `${detail.player.displayName} will be locked out of the app until you unblock them.`
                : pending === "clear"
                  ? clearMode === "all"
                    ? `EVERYTHING for ${detail.player.displayName} will be permanently deleted: all chat messages, game accounts, deposits and screenshots, tags and notes — on the admin side and the customer side. Only the customer account itself stays. This cannot be undone.`
                    : `History older than ${clearMode === "custom" ? customDays || "…" : clearMode} days will be permanently deleted: chat, game accounts, deposits and screenshots from before that date. The recent days stay. This cannot be undone.`
                  : `${detail.player.displayName}'s account, game logins, deposits and chat will be permanently deleted from the database. This cannot be undone.`}
            </p>
            {pending === "clear" && (
              <div className="mt-3 space-y-1.5" role="radiogroup" aria-label="How much history to clear">
                {(
                  [
                    { key: "all", label: "Clear all — everything" },
                    { key: "5", label: "Older than 5 days (keep last 5 days)" },
                    { key: "10", label: "Older than 10 days (keep last 10 days)" },
                    { key: "custom", label: "Custom" },
                  ] as const
                ).map((opt) => (
                  <div
                    key={opt.key}
                    role="radio"
                    aria-checked={clearMode === opt.key}
                    onClick={() => setClearMode(opt.key)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-[13px] transition ${
                      clearMode === opt.key
                        ? "border-amber-500/70 bg-amber-500/10 font-semibold text-amber-300"
                        : "border-surface-border text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    <span>{opt.label}</span>
                    {opt.key === "custom" && (
                      <span className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={customDays}
                          onChange={(e) => {
                            setCustomDays(e.target.value);
                            setClearMode("custom");
                          }}
                          onFocus={() => setClearMode("custom")}
                          placeholder="30"
                          aria-label="Custom days"
                          className="w-16 rounded-md border border-surface-border bg-surface-input px-2 py-1 text-[13px] text-text-primary"
                        />
                        <span className="text-[12px] text-text-muted">days</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setPending(null)}
                className="flex-1 rounded-lg border border-surface-border px-3 py-2.5 text-[13px] font-semibold text-text-secondary hover:text-text-primary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  (pending === "clear" &&
                    clearMode === "custom" &&
                    (!Number.isFinite(Number.parseInt(customDays, 10)) ||
                      Number.parseInt(customDays, 10) < 1 ||
                      Number.parseInt(customDays, 10) > 3650))
                }
                onClick={async () => {
                  const action = pending;
                  setPending(null);
                  if (action === "block") {
                    onDetailPatch?.(detail.player.id, { isBlocked: true });
                    try {
                      await setPlayerBlocked(admin.id, detail.player.id, true);
                      void onMutated?.();
                    } catch {
                      onDetailPatch?.(detail.player.id, { isBlocked: false });
                    }
                  } else if (action === "clear") {
                    const days =
                      clearMode === "all"
                        ? undefined
                        : clearMode === "custom"
                          ? Number.parseInt(customDays, 10)
                          : Number.parseInt(clearMode, 10);
                    // UI blanks INSTANTLY; the server delete (rows +
                    // storage objects) takes seconds to catch up.
                    onClearOptimistic?.(detail.player.id, days);
                    setClearError(null);
                    setBusy(true);
                    try {
                      await clearPlayerChat(admin.id, detail.player.id, days);
                      void onMutated?.();
                    } catch {
                      // Rows are still in the DB — refetch restores them.
                      void onMutated?.();
                      setClearError(
                        "Clear failed — history was not fully deleted. Please try again.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  } else if (onDeletePlayer) {
                    try {
                      await onDeletePlayer(detail.player.id);
                    } catch {
                      setClearError(
                        "Delete failed — the customer was not deleted. Please try again.",
                      );
                    }
                  } else {
                    await run(() => deletePlayer(admin.id, detail.player.id));
                  }
                }}
                className={
                  pending === "clear"
                    ? "flex-1 rounded-lg bg-amber-500 px-3 py-2.5 text-[13px] font-bold text-black hover:opacity-90 disabled:opacity-40"
                    : "flex-1 rounded-lg bg-red-600 px-3 py-2.5 text-[13px] font-bold text-white hover:opacity-90 disabled:opacity-40"
                }
              >
                {pending === "block"
                  ? "Block customer"
                  : pending === "clear"
                    ? clearMode === "all"
                      ? "Clear everything"
                      : `Clear older than ${clearMode === "custom" ? customDays || "…" : clearMode} days`
                    : "Delete customer"}
              </button>
            </div>
          </div>
        </div>
      )}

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
