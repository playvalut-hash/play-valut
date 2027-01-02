/**
 * Admin server actions — the ONLY data-access path for the admin back office.
 *
 * Every action uses the service-role client (RLS bypass is intentional, PRD §5.2).
 * Every mutating action takes the acting admin's id and writes an audit line.
 * This file is server-only: never import it into a "use client" module directly
 * (client components import only the action functions, which Next proxies).
 */
"use server";

import { cache } from "react";

import { z } from "zod";
import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import { computeOnline } from "@/lib/presence";
import { isGuestExpired, isGuestHiddenFromInbox } from "@/lib/guest-lifecycle";
import { createServiceClient } from "@/lib/supabase/service";
import { decryptPassword, encryptPassword } from "@/lib/crypto";
import { escapeLikePattern, normalizeTag } from "@/lib/utils";
import { isSafeHttpUrl } from "@/lib/urls";
import { maskEmail } from "@/lib/email";
import { resolveGameIconUrl } from "@/lib/game-icon";
import { validateImageFile } from "@/lib/uploads";
import { background } from "@/lib/background";
import { maybeProcessPromotionQueueOnActivity } from "@/lib/promotions-server";
import { pushToPlayer } from "@/lib/push-to-player";
import { compareInboxPlayers } from "@/lib/inbox-order";
import {
  logAccountEvent,
  logPlayerAccountsDeleted,
} from "@/lib/account-events";
import { QUICK_REPLIES } from "./_quick-replies";
import {
  GAMES_LIST_TITLE,
  PAY_LIST_TITLE,
  PUSH_ACTIVATE,
  PUSH_GAMES_LIST,
  PUSH_PAY_LIST,
  accountCreating,
  accountReady,
  depositApproved,
  depositRejected,
  singleGameTitle,
} from "@/lib/auto-messages";
import { isBubbleColorId } from "@/lib/bubble-colors";
import { isThemeColorId } from "@/lib/theme-colors";
import {
  normalizeSpinPrizes,
  parseSpinPrizesText,
  type SpinPrize,
} from "@/lib/spin";
import {
  validateContactValue,
  type ContactLinks,
} from "@/lib/contact-links";
import {
  normalizeHeroConfig,
  validateHeroConfig,
  type HeroConfig,
} from "@/lib/hero";
import { assertSessionMatches, getSessionUserId } from "./_auth";
import {
  makeChatQuote,
  parseChatQuote,
  type ChatQuote,
} from "@/lib/chat-quote";
import {
  isReactableKind,
  isReactionEmoji,
  parseChatReactions,
  toggleReactionBody,
  type ChatReactions,
} from "@/lib/chat-reactions";

/* ── Types ─────────────────────────────────────────────────────────────── */

export type AdminRole = "super_admin" | "agent";

/** Grantable staff permissions (Build 43). Super admin always has all. */
export type StaffPermissionKey =
  | "player_block"
  | "chat_clear"
  | "player_delete"
  | "shortcuts_manage"
  | "password_reset"
  | "sheet_log"
  | "sheet_log_export";

export interface StaffPermissions {
  player_block: boolean;
  chat_clear: boolean;
  player_delete: boolean;
  shortcuts_manage: boolean;
  password_reset: boolean;
  sheet_log: boolean;
  sheet_log_export: boolean;
}

const ALL_PERMISSIONS: StaffPermissions = {
  player_block: true,
  chat_clear: true,
  player_delete: true,
  shortcuts_manage: true,
  password_reset: true,
  sheet_log: true,
  sheet_log_export: true,
};

function parsePermissions(raw: unknown, role: AdminRole): StaffPermissions {
  if (role === "super_admin") return { ...ALL_PERMISSIONS };
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    player_block: r.player_block === true,
    chat_clear: r.chat_clear === true,
    player_delete: r.player_delete === true,
    shortcuts_manage: r.shortcuts_manage === true,
    password_reset: r.password_reset === true,
    sheet_log: r.sheet_log === true,
    sheet_log_export: r.sheet_log_export === true,
  };
}

export interface AdminInfo {
  id: string;
  role: AdminRole;
  displayName: string;
  email: string;
  permissions: StaffPermissions;
}

export interface PlayerOverview {
  id: string;
  displayName: string;
  email: string | null;
  avatarUrl: string | null;
  isOnline: boolean;
  createdAt: string;
  tags: string[];
  unreadCount: number;
  pendingDeposits: number;
  creatingAccounts: number;
  lastMessageAt: string | null;
  lastPreview: string | null;
  /** True when this guest's device guest-visited before (migration
   *  0031). Only ever true for guests (email null) — the chip in the
   *  inbox row also checks email, so an activated player never shows it. */
  returningGuest: boolean;
  /** Device visit count behind the Returning chip (migration 0031's
   *  guest_devices.visit_count): how many times this device has shown
   *  up as a guest, current guest included. Null when unknown (a
   *  pre-0031 guest, or the device lookup failed) — the chip then shows
   *  plain "Returning" with no count. */
  returningVisits: number | null;
}

export type ChatSender = "player" | "admin" | "system";
export type ChatKind =
  | "text"
  | "account"
  | "games_list"
  | "pay_list"
  | "payment_card"
  | "shot"
  | "system"
  // Side-specific notes (already-active picks): a note only its own side
  // may see. Admin read paths filter the player side's kind out (plus
  // the legacy kind="text" wordings below, which predate these kinds).
  | "player_note"
  | "admin_note"
  // Guest activation card: the admin's activation link, rendered as a
  // gold card (like account/payment cards) instead of a text bubble
  // with a raw URL. Body is {url}. Migration 0033.
  | "activate";

export interface ThreadAccountCard {
  gameId: string;
  accountId: string;
  status: "creating" | "active";
  gameName: string;
  username: string;
}

export interface ThreadPick {
  id: string;
  at: string;
}

export interface ChatMessageView {
  id: string;
  playerId: string;
  sender: ChatSender;
  kind: ChatKind;
  createdAt: string;
  text: string | null;
  account: ThreadAccountCard | null;
  // Deleted-account placeholder (v2 Phase 2, audit M15): set when an
  // account-kind message's row is gone — the thread renders an explicit
  // "account was deleted" note instead of silently dropping the card.
  deletedGameName?: string | null;
  listTitle: string | null;
  picked: ThreadPick | null;
  pickedName: string | null;
  paymentCard: {
    name: string;
    accountName: string | null;
    brandColor: string | null;
    handle: string;
    note: string | null;
    payLink: string | null;
  } | null;
  screenshotUrl: string | null;
  screenshotCaption: string | null;
  readByPlayer: boolean;
  readByAdmin: boolean;
  /** Activation card link (kind "activate" only, migration 0033). */
  activateUrl: string | null;
  /** WhatsApp-style quote snapshot (body.quote), when this message
   *  replies to an earlier one. Optional: echoes may omit it. */
  quote?: ChatQuote | null;
  /** WhatsApp-style reactions (body.reactions), one per side. */
  reactions?: ChatReactions;
}

export interface AdminNoteView {
  id: string;
  body: string;
  createdBy: string | null;
  createdAt: string;
}

export interface AdminAccountView {
  id: string;
  gameId: string;
  gameName: string;
  username: string;
  status: "creating" | "active";
  createdAt: string;
  activatedAt: string | null;
}

export interface PendingDepositView {
  id: string;
  amount: string;
  methodName: string;
  screenshotUrl: string | null;
  createdAt: string;
}

export interface PlayerDetailView {
  player: {
    id: string;
    displayName: string;
    email: string | null;
    avatarUrl: string | null;
    isOnline: boolean;
    isBlocked: boolean;
    blockedAt: string | null;
  };
  tags: string[];
  notes: AdminNoteView[];
  accounts: AdminAccountView[];
  pendingDeposits: PendingDepositView[];
  /** Device memory for guests (migration 0031). Null for registered
   *  players and pre-migration. Survives the guest's own deletion, so
   *  the panel can say "this device came before" on a return visit. */
  guestDevice: {
    visitCount: number;
    firstSeenAt: string;
    lastSeenAt: string;
    lastGuestName: string | null;
  } | null;
}

export interface NotificationView {
  id: string;
  kind:
    | "message"
    | "account_request"
    | "deposit"
    | "player_blocked"
    | "player_unblocked"
    | "chat_cleared"
    | "player_deleted";
  playerId: string | null;
  playerName: string;
  preview: string | null;
  createdAt: string;
}

export interface GameRow {
  id: string;
  name: string;
  category: string | null;
  iconPath: string | null;
  iconUrl: string | null;
  /** True when an admin-uploaded icon overrides the original artwork. */
  hasCustomIcon: boolean;
  /** The original artwork (what Remove restores), resolved like iconUrl. */
  originalIconUrl: string | null;
  link: string | null;
  webLink: string | null;
  access: "both" | "app" | "web";
  firstBonusPct: number;
  regBonusPct: number;
  minLoad: string | null;
  maxLoad: string | null;
  redeemInfo: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface PaymentMethodRow {
  id: string;
  name: string;
  brandColor: string | null;
  accountName: string;
  handle: string;
  payLink: string | null;
  note: string | null;
  sortOrder: number;
  isActive: boolean;
}

export interface BrandingRow {
  brandName: string;
  logoPath: string | null;
  logoUrl: string | null;
  signinHeading: string;
  signinSubtext: string;
  guestModeEnabled: boolean;
  marketingPageEnabled: boolean;
  emailSignupEnabled: boolean;
  chatBubbleColor: string;
  themeColor: string;
  spinPrizes: SpinPrize[];
  contactLinks: ContactLinks;
  hero: HeroConfig;
  recentSpins: Array<{
    playerName: string;
    prizeLabel: string;
    createdAt: string;
  }>;
}

export interface SheetLogRow {
  accountId: string;
  username: string;
  playerName: string;
  playerEmail: string | null;
  gameName: string;
  /** Log event (migration 0034); pre-migration rows are all "created". */
  event: "created" | "deleted";
  status: "creating" | "active" | "created" | "deleted";
  createdAt: string;
}

export interface AgentRow {
  id: string;
  email: string;
  displayName: string;
  role: AdminRole;
  isActive: boolean;
  createdAt: string;
  permissions: StaffPermissions;
}

/* ── Audit + auth guards ───────────────────────────────────────────────── */

/**
 * Admin audit record (v2 Phase 1, audit H9). Writes to stdout AND, since
 * migration 0017, to the audit_log table. Best-effort by design: a failed
 * insert must never break the action being audited — and before the
 * migration runs, the insert simply fails silently while stdout still has
 * the record. The insert runs via after() (background) — durable in
 * serverless, but the click never waits on it (speed rule 2026-12-24).
 */
async function audit(
  adminId: string,
  action: string,
  detail?: string,
): Promise<void> {
  console.info(
    JSON.stringify({
      scope: "admin",
      adminId,
      action,
      detail: detail ?? null,
      at: new Date().toISOString(),
    }),
  );
  await background(async () => {
    try {
      await svc()
        .from("audit_log")
        .insert({
          admin_id: adminId,
          action,
          detail: detail ?? null,
        });
    } catch {
      // stdout above still has the record.
    }
  });
}

/* ── Presence (Build 63) ───────────────────────────────────────────────
 * A player counts as online only when is_online is set AND the last
 * heartbeat is fresh. last_seen_at arrives with migration 0013; until
 * then the separate fail-soft lookup just yields an empty map and the
 * flag alone decides — the inbox never breaks either way.
 * computeOnline itself lives in @/lib/presence (v2 Phase 4, testable). */


async function fetchLastSeenMap(
  client: ReturnType<typeof svc>,
  ids: string[],
): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  if (ids.length === 0) return map;
  const { data, error } = await client
    .from("players")
    .select("id, last_seen_at")
    .in("id", ids);
  if (error || !data) return map;
  for (const r of data as Array<{ id: string; last_seen_at: string | null }>) {
    map.set(r.id, r.last_seen_at ?? null);
  }
  return map;
}

function svc() {
  return createServiceClient();
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Best-effort "agent is typing…" on the player's chat while the next message
 * is prepared (Build 56 — human pacing). Decoration only; failures ignored.
 */
async function broadcastAgentTyping(playerId: string): Promise<void> {
  try {
    await svc()
      .channel(`typing:${playerId}`)
      .send({ type: "broadcast", event: "typing", payload: { from: "admin" } });
  } catch {
    /* typing is decoration — never break the flow */
  }
}

// Cached per request (speed pass 2): parallel inbox reads each
// re-fetched the same admin row. Same active check, one query.
const requireAdminRow = cache(async (adminId: string): Promise<AdminInfo> => {
  const { data, error } = await svc()
    .from("admin_users")
    .select("id, role, display_name, email, is_active, permissions")
    .eq("id", adminId)
    .single();
  if (error || !data || data.is_active !== true) {
    throw new Error("Not authorized");
  }
  const role = data.role as AdminRole;
  return {
    id: data.id as string,
    role,
    displayName: (data.display_name as string) || (data.email as string),
    email: data.email as string,
    permissions: parsePermissions(data.permissions, role),
  };
});

/**
 * Session-bound admin check (v2 Phase 1, audit C1). Every mutating admin
 * action funnels through here: the caller must BE the admin id it claims
 * to be, and that admin must be active. requirePermission and
 * requireSuperAdmin delegate to this, so they inherit the binding.
 */
async function requireAdmin(adminId: string): Promise<AdminInfo> {
  await assertSessionMatches(adminId);
  return requireAdminRow(adminId);
}

/**
 * Session-derived admin check for read actions that take no adminId
 * (v2 Phase 1, audit C2). Proves the caller is a signed-in, active admin
 * without trusting anything the client sent.
 */
async function requireSessionAdmin(): Promise<AdminInfo> {
  const sessionId = await getSessionUserId();
  if (!sessionId) throw new Error("Not authorized");
  return requireAdminRow(sessionId);
}

/** Guard for a single grantable permission (super admin always passes). */
async function requirePermission(
  adminId: string,
  key: StaffPermissionKey,
): Promise<AdminInfo> {
  const me = await requireAdmin(adminId);
  if (!me.permissions[key]) {
    throw new Error("Not authorized — this permission is not granted to your account");
  }
  return me;
}

async function requireSuperAdmin(adminId: string): Promise<AdminInfo> {
  const me = await requireAdmin(adminId);
  if (me.role !== "super_admin") throw new Error("Not authorized");
  return me;
}

/**
 * Scoped revalidation for the server-rendered section pages only.
 * Inbox actions must NOT revalidate: the inbox is client-state driven and
 * refetches itself (onMutated) — a layout revalidation here re-rendered the
 * whole inbox inside every click's POST response (the #1 speed killer).
 */
function revalidateSection(path: string): void {
  revalidatePath(path);
}

/* ── Auth ──────────────────────────────────────────────────────────────── */

const signInSchema = z.object({
  email: z.email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});

/** Admin sign-in. Every failure returns the SAME message (v2 Phase 2,
 * audit M8): the old code answered "No account found with this email"
 * for unknown emails and "Incorrect password" for known ones — a trivial
 * admin-account enumeration oracle. Now the message reveals nothing,
 * whichever step failed. Residual note: a valid-but-unauthorized account
 * takes one extra round trip (sign-out), so timing still differs
 * slightly; closing that needs dummy-work comparison and is beyond
 * this fix.
 *
 * Returns {ok, error} instead of throwing: production redacts thrown
 * server-action messages, so a throw reached the login form as
 * "Minified React error #441" instead of the generic message
 * (2026-12-22). */
export async function adminSignIn(
  input: z.input<typeof signInSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = signInSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid email or password",
    };
  }
  const { email, password } = parsed.data;
  const supabase = await createClient();

  const { error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (signInError) {
    return { ok: false, error: "Invalid email or password" };
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Invalid email or password" };

  const { data: adminRow } = await svc()
    .from("admin_users")
    .select("id, is_active")
    .eq("id", user.id)
    .single();

  if (!adminRow || adminRow.is_active !== true) {
    await supabase.auth.signOut();
    return { ok: false, error: "Invalid email or password" };
  }
  await audit(user.id, "admin.sign_in");
  return { ok: true };
}

/** Admin sign-out (clears the session cookie). */
export async function adminSignOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
}

/**
 * Session check for server components (layout + login page).
 * Returns the admin info, or null when there is no session / not an admin.
 */
export const getAdminSession = cache(
  async (): Promise<AdminInfo | null> => {
    // Shares the per-request session + admin-row caches with the
    // read actions beside it (speed pass 2) — layout, page and
    // overview together now cost one auth validation + one row.
    const sessionId = await getSessionUserId();
    if (!sessionId) return null;
    try {
      return await requireAdminRow(sessionId);
    } catch {
      return null;
    }
  },
);

/* ── Notifications ─────────────────────────────────────────────────────── */

const NOTIF_LIMIT = 30;

/**
 * Unread notifications, paged (v2 Phase 1, audit H3). The old hard cap of
 * 30 with no way to see older alerts meant staff missed deposit/account
 * alerts during bursts. Defaults preserve the old first page.
 */
export async function getNotifications(opts?: {
  limit?: number;
  offset?: number;
}): Promise<NotificationView[]> {
  const me = await requireSessionAdmin();
  const limit = Math.min(Math.max(opts?.limit ?? NOTIF_LIMIT, 1), 100);
  const offset = Math.max(opts?.offset ?? 0, 0);

  // Super-admin-only alerts (migration 0032) travel with the row.
  // Pre-migration the columns don't exist, so the flagged select
  // errors and we fall back to the old select — and since no
  // super-only row can exist before 0032, the fallback is exact.
  type Row = {
    id: string;
    kind: string;
    player_id: string | null;
    player_name?: string | null;
    super_admin_only?: boolean | null;
    preview: string | null;
    created_at: string;
  };
  let rows: Row[] = [];
  try {
    const res = await svc()
      .from("notifications")
      .select("id, kind, player_id, player_name, super_admin_only, preview, created_at")
      .eq("is_read", false)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (res.error) throw res.error;
    rows = (res.data ?? []) as Row[];
  } catch {
    const res = await svc()
      .from("notifications")
      .select("id, kind, player_id, preview, created_at")
      .eq("is_read", false)
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    rows = (res.data ?? []) as Row[];
  }
  if (rows.length === 0) return [];

  // Agents never see super-admin-only alerts; the super admin sees all.
  const visible =
    me.role === "super_admin"
      ? rows
      : rows.filter((n) => !n.super_admin_only);
  if (visible.length === 0) return [];

  const playerIds = [
    ...new Set(
      visible
        .map((n) => n.player_id)
        .filter((v): v is string => !!v),
    ),
  ];
  const names = new Map<string, string>();
  if (playerIds.length > 0) {
    const { data: players } = await svc()
      .from("players")
      .select("id, display_name")
      .in("id", playerIds);
    for (const p of (players ?? []) as Array<{
      id: string;
      display_name: string;
    }>) {
      names.set(p.id, p.display_name);
    }
  }

  return visible.map((n) => ({
    id: n.id,
    kind: n.kind as NotificationView["kind"],
    playerId: n.player_id,
    // Delete alerts snapshot the name at insert time (the player row
    // is gone), so prefer it over the lookup.
    playerName:
      n.player_name ?? (n.player_id ? (names.get(n.player_id) ?? "Player") : "Player"),
    preview: n.preview,
    createdAt: n.created_at,
  }));
}

export async function getUnreadNotificationCount(): Promise<number> {
  const me = await requireSessionAdmin();
  try {
    let query = svc()
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("is_read", false);
    // Agents don't count super-admin-only alerts. Pre-migration this
    // errors (unknown column) and the fallback below runs — exact,
    // because no super-only row can exist before 0032.
    if (me.role !== "super_admin") {
      query = query.eq("super_admin_only", false);
    }
    const { count, error } = await query;
    if (error) throw error;
    return count ?? 0;
  } catch {
    const { count } = await svc()
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("is_read", false);
    return count ?? 0;
  }
}

/**
 * Exact unread player-message count for the sidebar Inbox badge and tab
 * title. This intentionally uses the same definition as each inbox row:
 * sender=player and is_read_by_admin=false. It is separate from the bell,
 * which counts notification alerts (deposits, moderation, etc.).
 */
export async function getUnreadMessageCount(): Promise<number> {
  await requireSessionAdmin();
  const { count, error } = await svc()
    .from("chat_messages")
    .select("id", { count: "exact", head: true })
    .eq("sender", "player")
    .eq("is_read_by_admin", false);
  if (error) throw error;
  return count ?? 0;
}

/** Newest player message (read or not), for the admin shell's
 *  poll-fallback alert. Read state must NOT filter this: when the
 *  inbox has that chat selected, the thread poll marks a new
 *  message read within seconds — an unread-only poll then never
 *  sees it and the admin hears nothing (2026-12-28 root cause). */
export async function getLatestPlayerMessage(): Promise<{
  id: string;
  playerId: string;
  preview: string | null;
  createdAt: string | null;
} | null> {
  await requireSessionAdmin();
  const { data, error } = await svc()
    .from("chat_messages")
    .select("id, player_id, kind, body, created_at")
    .eq("sender", "player")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  const body = data.body as { text?: unknown } | string | null;
  const text = typeof body === "string" ? body : body?.text;
  return {
    id: String(data.id),
    playerId: String(data.player_id ?? ""),
    preview:
      data.kind === "text" && typeof text === "string" && text
        ? text.slice(0, 140)
        : null,
    createdAt: typeof data.created_at === "string" ? data.created_at : null,
  };
}

export async function markNotificationRead(
  adminId: string,
  notificationId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(notificationId);
  await svc().from("notifications").update({ is_read: true }).eq("id", notificationId);
  await audit(adminId, "notifications.mark_read", notificationId);
}

/** Mark every unread notification read at once (bell "Mark all read").
 *  Returns instead of throwing so the panel shows the real message
 *  (React #441). One audit entry with the count as detail. */
export async function markAllNotificationsRead(
  adminId: string,
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const me = await requireAdmin(adminId);
  try {
    // Agents mark only their own visible rows read — a super-only
    // alert must survive an agent's "Mark all read", or the super
    // admin would never see it. Pre-migration the filtered update
    // errors (unknown column) and the fallback below runs — exact,
    // because no super-only row can exist before 0032.
    let query = svc()
      .from("notifications")
      .update({ is_read: true })
      .eq("is_read", false);
    if (me.role !== "super_admin") {
      query = query.eq("super_admin_only", false);
    }
    const { data, error } = await query.select("id");
    if (error) throw error;
    const count = data?.length ?? 0;
    await audit(adminId, "notifications.mark_all_read", `${count} notifications`);
    return { ok: true, count };
  } catch {
    try {
      const { data, error } = await svc()
        .from("notifications")
        .update({ is_read: true })
        .eq("is_read", false)
        .select("id");
      if (error) return { ok: false, error: "Could not mark all read" };
      const count = data?.length ?? 0;
      await audit(adminId, "notifications.mark_all_read", `${count} notifications`);
      return { ok: true, count };
    } catch {
      return { ok: false, error: "Could not mark all read" };
    }
  }
}

/**
 * Super-admin-only bell alert for moderation actions (migration 0032):
 * block, unblock, chat clear, player delete. Best-effort — moderation
 * itself never fails because an alert did. Pre-migration the insert
 * errors (unknown columns) and is skipped; alerts start working once
 * 0032 runs. Delete alerts carry player_id null (the row is gone and
 * the FK cascade would erase a linked alert) plus a name snapshot.
 */
async function alertSuperAdmin(opts: {
  actorId: string;
  kind: "player_blocked" | "player_unblocked" | "chat_cleared" | "player_deleted";
  playerId: string | null;
  playerName: string;
  verb: string;
}): Promise<void> {
  try {
    const client = svc();
    const { data: actor } = await client
      .from("admin_users")
      .select("display_name, email")
      .eq("id", opts.actorId)
      .single();
    const actorRow = actor as {
      display_name: string | null;
      email: string;
    } | null;
    const actorName =
      actorRow?.display_name || actorRow?.email || "An agent";
    await client.from("notifications").insert({
      kind: opts.kind,
      player_id: opts.playerId,
      player_name: opts.playerName,
      super_admin_only: true,
      preview: `${actorName} ${opts.verb} ${opts.playerName}`,
    });
  } catch {
    // Alerts are informational only.
  }
}

/* ── Super-admin dashboard (migration 0032) ─────────────────────────── */

export type DashboardWindow = "24h" | "5d" | "10d" | "30d";

const DASHBOARD_WINDOW_MS: Record<DashboardWindow, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "5d": 5 * 24 * 60 * 60 * 1000,
  "10d": 10 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};

export interface SuperAdminDashboard {
  window: DashboardWindow;
  windowStart: string;
  newPlayers: number;
  newGuests: number;
  guestActivated: number;
  returningGuests: number;
  accountsCreated: number;
  depositsApprovedCount: number;
  depositsApprovedTotal: number;
  pendingDepositsCount: number;
  pendingDepositsTotal: number;
  totalPlayers: number;
  totalGuests: number;
  onlineNow: number;
  unreadMessages: number;
  creatingAccounts: number;
  blocks: { total: number; byAgent: Array<{ name: string; count: number }> };
  deletes: { total: number; byAgent: Array<{ name: string; count: number }> };
  unblocks: number;
  chatsCleared: number;
  moderationFeed: Array<{
    action: string;
    label: string;
    agentName: string;
    playerName: string;
    createdAt: string;
  }>;
  contactCount: number;
  contactMessages: Array<{
    id: string;
    name: string;
    email: string;
    message: string;
    createdAt: string;
  }>;
}

const MODERATION_LABELS: Record<string, string> = {
  "player.block": "Blocked player",
  "player.unblock": "Unblocked player",
  "player.clear_chat": "Cleared history",
  "player.delete": "Deleted player",
};

/** Super-admin-only overview. Window counts come from created_at /
 *  decided_at / activated_at timestamps, so switching the window is a
 *  fresh query, not a stored rollup. Guest activations count only
 *  conversions after migration 0032 (earlier ones have no
 *  activated_at). Contact reads fail soft pre-migration. */
export async function getSuperAdminDashboard(
  window: string,
): Promise<SuperAdminDashboard> {
  const me = await requireSessionAdmin();
  if (me.role !== "super_admin") throw new Error("Not authorized");
  const key: DashboardWindow =
    window === "5d" || window === "10d" || window === "30d" ? window : "24h";
  const start = new Date(Date.now() - DASHBOARD_WINDOW_MS[key]).toISOString();
  const client = svc();

  const [
    windowPlayersRes,
    activatedRes,
    accountsCreatedRes,
    approvedRes,
    pendingRes,
    totalPlayersRes,
    totalGuestsRes,
    onlineRes,
    unreadRes,
    creatingRes,
    auditRes,
    contactsRes,
    contactCountRes,
  ] = await Promise.all([
    client
      .from("players")
      .select("email, returning_guest")
      .gte("created_at", start),
    // Fail-soft: activated_at arrives with 0032.
    client
      .from("players")
      .select("id", { count: "exact", head: true })
      .gte("activated_at", start),
    client
      .from("game_accounts")
      .select("id", { count: "exact", head: true })
      .gte("created_at", start),
    client
      .from("deposits")
      .select("amount")
      .eq("status", "approved")
      .gte("decided_at", start),
    client.from("deposits").select("amount").eq("status", "pending"),
    client.from("players").select("id", { count: "exact", head: true }),
    client
      .from("players")
      .select("id", { count: "exact", head: true })
      .is("email", null),
    client
      .from("players")
      .select("id", { count: "exact", head: true })
      .eq("is_online", true),
    client
      .from("chat_messages")
      .select("id", { count: "exact", head: true })
      .eq("sender", "player")
      .eq("is_read_by_admin", false),
    client
      .from("game_accounts")
      .select("id", { count: "exact", head: true })
      .eq("status", "creating"),
    client
      .from("audit_log")
      .select("admin_id, action, detail, created_at")
      .in("action", [
        "player.block",
        "player.unblock",
        "player.clear_chat",
        "player.delete",
      ])
      .gte("created_at", start)
      .order("created_at", { ascending: false })
      .limit(100),
    // Fail-soft: contact_messages arrives with 0032.
    client
      .from("contact_messages")
      .select("id, name, email, message, created_at")
      .order("created_at", { ascending: false })
      .limit(10),
    client
      .from("contact_messages")
      .select("id", { count: "exact", head: true })
      .gte("created_at", start),
  ]);

  const windowPlayers = (windowPlayersRes.data ?? []) as Array<{
    email: string | null;
    returning_guest: boolean | null;
  }>;
  const newPlayers = windowPlayers.filter((p) => p.email !== null).length;
  const newGuests = windowPlayers.filter((p) => p.email === null).length;
  const returningGuests = windowPlayers.filter(
    (p) => p.email === null && p.returning_guest === true,
  ).length;

  const approvedRows = (approvedRes.data ?? []) as Array<{
    amount: string | number;
  }>;
  const pendingRows = (pendingRes.data ?? []) as Array<{
    amount: string | number;
  }>;
  const sum = (rows: Array<{ amount: string | number }>) =>
    rows.reduce((acc, r) => acc + Number(r.amount || 0), 0);

  // Moderation: group counts + per-agent tables + recent feed.
  const auditRows = (auditRes.data ?? []) as Array<{
    admin_id: string;
    action: string;
    detail: string;
    created_at: string;
  }>;
  const actorIds = [...new Set(auditRows.map((r) => r.admin_id))];
  const playerIds = [
    ...new Set(
      auditRows.map((r) => r.detail.split(":")[0]).filter((v) => !!v),
    ),
  ];
  const [actorsRes, playersRes] = await Promise.all([
    actorIds.length > 0
      ? client.from("admin_users").select("id, display_name, email").in("id", actorIds)
      : Promise.resolve({ data: [] as Array<{ id: string; display_name: string | null; email: string }> }),
    playerIds.length > 0
      ? client.from("players").select("id, display_name").in("id", playerIds)
      : Promise.resolve({ data: [] as Array<{ id: string; display_name: string }> }),
  ]);
  const actorNames = new Map<string, string>();
  for (const a of (actorsRes.data ?? []) as Array<{
    id: string;
    display_name: string | null;
    email: string;
  }>) {
    actorNames.set(a.id, a.display_name || a.email);
  }
  const playerNames = new Map<string, string>();
  for (const p of (playersRes.data ?? []) as Array<{
    id: string;
    display_name: string;
  }>) {
    playerNames.set(p.id, p.display_name);
  }
  const groupByAgent = (action: string) => {
    const by = new Map<string, number>();
    for (const r of auditRows) {
      if (r.action !== action) continue;
      const name = actorNames.get(r.admin_id) ?? "Unknown";
      by.set(name, (by.get(name) ?? 0) + 1);
    }
    return [...by.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  };
  const blocks = groupByAgent("player.block");
  const deletes = groupByAgent("player.delete");
  const moderationFeed = auditRows.slice(0, 20).map((r) => {
    const pid = r.detail.split(":")[0];
    return {
      action: r.action,
      label: MODERATION_LABELS[r.action] ?? r.action,
      agentName: actorNames.get(r.admin_id) ?? "Unknown",
      playerName:
        playerNames.get(pid) ?? `Player ${pid.slice(0, 8)}`,
      createdAt: r.created_at,
    };
  });

  return {
    window: key,
    windowStart: start,
    newPlayers,
    newGuests,
    guestActivated: activatedRes.error ? 0 : (activatedRes.count ?? 0),
    returningGuests,
    accountsCreated: accountsCreatedRes.count ?? 0,
    depositsApprovedCount: approvedRows.length,
    depositsApprovedTotal: sum(approvedRows),
    pendingDepositsCount: pendingRows.length,
    pendingDepositsTotal: sum(pendingRows),
    totalPlayers: totalPlayersRes.count ?? 0,
    totalGuests: totalGuestsRes.count ?? 0,
    onlineNow: onlineRes.count ?? 0,
    unreadMessages: unreadRes.count ?? 0,
    creatingAccounts: creatingRes.count ?? 0,
    blocks: {
      total: blocks.reduce((acc, b) => acc + b.count, 0),
      byAgent: blocks,
    },
    deletes: {
      total: deletes.reduce((acc, d) => acc + d.count, 0),
      byAgent: deletes,
    },
    unblocks: auditRows.filter((r) => r.action === "player.unblock").length,
    chatsCleared: auditRows.filter((r) => r.action === "player.clear_chat")
      .length,
    moderationFeed,
    contactCount: contactCountRes.error ? 0 : (contactCountRes.count ?? 0),
    contactMessages: ((contactsRes.data ?? []) as Array<{
      id: string;
      name: string;
      email: string;
      message: string;
      created_at: string;
    }>).map((m) => ({
      id: m.id,
      name: m.name,
      email: m.email,
      message: m.message,
      createdAt: m.created_at,
    })),
  };
}

/* ── Inbox: players overview ───────────────────────────────────────────── */

interface DbPlayer {
  id: string;
  display_name: string;
  email: string | null;
  avatar_url: string | null;
  is_online: boolean;
  created_at: string;
}

function messagePreview(kind: string, body: Record<string, unknown>): string {
  // A malformed row must never break the whole inbox (the M2 RPC feeds
  // this same renderer, so guard the shape once, here).
  if (!body || typeof body !== "object") return "—";
  const text = typeof body.text === "string" ? body.text : "";
  switch (kind) {
    case "text":
    case "system":
      return text.slice(0, 90) || "—";
    case "account":
      return `Game account · ${text || "credentials"}`.slice(0, 90);
    case "games_list":
      return typeof body.title === "string" ? body.title.slice(0, 90) : "Game list";
    case "pay_list":
      return typeof body.title === "string"
        ? body.title.slice(0, 90)
        : "Payment methods";
    case "payment_card":
      return "Payment details";
    case "activate":
      return "Activation card";
    case "shot":
      return typeof body.caption === "string" && body.caption
        ? body.caption.slice(0, 90)
        : "Screenshot";
    default:
      return "—";
  }
}

/** Full player list for the inbox, with tags, unread counts, last message and action flags. */
export type AuditLogRow = {
  id: string;
  adminId: string;
  adminName: string;
  action: string;
  detail: string | null;
  createdAt: string;
};

/**
 * Audit trail viewer rows (v2 Phase 1, audit H9). Super-admin only — the
 * log records every admin's actions. Paged newest-first. Before migration
 * 0017 runs, the table does not exist and this returns [] (same safe
 * pattern as the H5 RPC fallback).
 */
export async function getAuditLog(
  adminId: string,
  opts?: { limit?: number; offset?: number },
): Promise<AuditLogRow[]> {
  await requireSuperAdmin(adminId);
  const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 200);
  const offset = Math.max(opts?.offset ?? 0, 0);
  const client = svc();
  const { data: rows } = await client
    .from("audit_log")
    .select("id, admin_id, action, detail, created_at")
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);
  const list = (rows ?? []) as Array<{
    id: string;
    admin_id: string;
    action: string;
    detail: string | null;
    created_at: string;
  }>;
  if (list.length === 0) return [];
  const adminIds = [...new Set(list.map((r) => r.admin_id))];
  const { data: admins } = await client
    .from("admin_users")
    .select("id, display_name, email")
    .in("id", adminIds);
  const names = new Map(
    ((admins ?? []) as Array<{
      id: string;
      display_name: string;
      email: string;
    }>).map(
      (a) => [a.id, a.display_name || a.email] as const,
    ),
  );
  return list.map((r) => ({
    id: r.id,
    adminId: r.admin_id,
    adminName: names.get(r.admin_id) ?? "Unknown",
    action: r.action,
    detail: r.detail,
    createdAt: r.created_at,
  }));
}

/**
 * Per-player inbox counts (v2 Phase 1, audit H5). One grouped RPC instead
 * of three unbounded row fetches (unread messages, pending deposits,
 * creating accounts) on every poll. Falls back to the old row fetches when
 * the function is not deployed yet (migration 0015), so the inbox never
 * breaks between the code deploy and the SQL run.
 */
/**
 * Latest message per loaded player (v2 Phase 2, audit M2). One RPC call
 * returns exactly one row per messaged player — the old newest-500 window
 * let chatty players crowd quiet ones out, so their rows wrongly showed
 * "No messages yet". Falls back to the old window when the RPC is missing
 * (pre-migration), so the inbox never breaks between code deploy and
 * SQL run.
 */
async function getLatestMessages(
  client: ReturnType<typeof svc>,
  ids: string[],
): Promise<
  Array<{
    player_id: string;
    kind: string;
    body: Record<string, unknown>;
    created_at: string;
  }>
> {
  const { data, error } = await client.rpc("player_latest_messages", {
    player_ids: ids,
  });
  if (!error && data) {
    return data as Array<{
      player_id: string;
      kind: string;
      body: Record<string, unknown>;
      created_at: string;
    }>;
  }
  const { data: recent } = await client
    .from("chat_messages")
    .select("player_id, kind, body, created_at")
    .in("player_id", ids)
    .order("created_at", { ascending: false })
    .limit(500);
  return (recent ?? []) as Array<{
    player_id: string;
    kind: string;
    body: Record<string, unknown>;
    created_at: string;
  }>;
}

async function getOverviewCounts(
  client: ReturnType<typeof svc>,
  ids: string[],
): Promise<{
  unread: Map<string, number>;
  pending: Map<string, number>;
  creating: Map<string, number>;
}> {
  const { data, error } = await client.rpc("player_overview_counts", {
    player_ids: ids,
  });
  if (!error && data) {
    const unread = new Map<string, number>();
    const pending = new Map<string, number>();
    const creating = new Map<string, number>();
    for (const row of data as Array<{
      player_id: string;
      unread_count: number;
      pending_count: number;
      creating_count: number;
    }>) {
      unread.set(row.player_id, Number(row.unread_count));
      pending.set(row.player_id, Number(row.pending_count));
      creating.set(row.player_id, Number(row.creating_count));
    }
    return { unread, pending, creating };
  }
  // Pre-migration fallback: the old row fetches, unchanged behavior.
  const [unreadRes, pendingRes, creatingRes] = await Promise.all([
    client
      .from("chat_messages")
      .select("player_id")
      .in("player_id", ids)
      .eq("sender", "player")
      .eq("is_read_by_admin", false),
    client
      .from("deposits")
      .select("player_id")
      .in("player_id", ids)
      .eq("status", "pending"),
    client
      .from("game_accounts")
      .select("player_id")
      .in("player_id", ids)
      .eq("status", "creating"),
  ]);
  const count = (rows: unknown) => {
    const map = new Map<string, number>();
    for (const r of (rows ?? []) as Array<{ player_id: string }>) {
      map.set(r.player_id, (map.get(r.player_id) ?? 0) + 1);
    }
    return map;
  };
  return {
    unread: count(unreadRes.data),
    pending: count(pendingRes.data),
    creating: count(creatingRes.data),
  };
}

/**
 * Guest sweep (migration 0031): delete unactivated guests who have
 * been gone for 24h — logged out 24h ago, or idle 24h (presence stamps
 * last_seen_at every 25s while the app is open, so 24h without a stamp
 * means the tab is closed). Runs on every inbox load: normally zero
 * rows match, so it costs one cheap select. Deleting the auth user
 * cascades players, chat, accounts, deposits, tags, notes and
 * notifications (all FK cascades in 0001); their screenshots are
 * removed by prefix too, best-effort. Pre-migration the lifecycle
 * columns don't exist, the select errors, and the sweep is skipped —
 * the inbox still loads. Capped so one bad day can't stall the inbox.
 */
async function sweepExpiredGuests(
  client: ReturnType<typeof svc>,
): Promise<void> {
  try {
    const { data, error } = await client
      .from("players")
      .select("id, email, guest_left_at, last_seen_at, created_at")
      .is("email", null)
      .limit(50);
    if (error || !data) return;
    const now = Date.now();
    for (const p of data as Array<{
      id: string;
      email: string | null;
      guest_left_at: string | null;
      last_seen_at: string | null;
      created_at: string;
    }>) {
      if (
        !isGuestExpired(
          {
            email: p.email,
            guestLeftAt: p.guest_left_at,
            lastSeenAt: p.last_seen_at,
            createdAt: p.created_at,
          },
          now,
        )
      ) {
        continue;
      }
      await logPlayerAccountsDeleted(client, p.id);
      try {
        await client.auth.admin.deleteUser(p.id);
      } catch {
        // A failed delete stays for the next sweep; inbox still loads.
      }
      try {
        const { data: files } = await client.storage
          .from("screenshots")
          .list(p.id, { limit: 100 });
        const names = (files ?? [])
          .map((f) => f.name)
          .filter((n) => n && !n.endsWith("/"));
        if (names.length > 0) {
          await client.storage
            .from("screenshots")
            .remove(names.map((n) => `${p.id}/${n}`));
        }
      } catch {
        // Leftovers are caught by the manual storage sweep.
      }
    }
  } catch {
    // Pre-migration or transient — inbox still loads.
  }
}

/** Guest lifecycle columns per player id. Empty map pre-migration
 *  (the columns don't exist yet), so callers treat everyone as a
 *  plain player until 0031 runs. */
async function fetchGuestLifecycleMap(
  client: ReturnType<typeof svc>,
  ids: string[],
): Promise<
  Map<
    string,
    {
      guestLeftAt: string | null;
      returningGuest: boolean;
      deviceVisits: number | null;
    }
  >
> {
  const map = new Map<
    string,
    {
      guestLeftAt: string | null;
      returningGuest: boolean;
      deviceVisits: number | null;
    }
  >();
  try {
    const { data, error } = await client
      .from("players")
      .select("id, guest_left_at, returning_guest, guest_device_key")
      .in("id", ids);
    if (error || !data) return map;
    const keyByPlayer = new Map<string, string>();
    for (const r of data as Array<{
      id: string;
      guest_left_at: string | null;
      returning_guest: boolean | null;
      guest_device_key: string | null;
    }>) {
      map.set(r.id, {
        guestLeftAt: r.guest_left_at,
        returningGuest: r.returning_guest ?? false,
        deviceVisits: null,
      });
      if (r.guest_device_key) keyByPlayer.set(r.id, r.guest_device_key);
    }
    // Device visit counts for the chip ("Returning ×N"). Best-effort
    // on purpose: a failure here must not wipe the lifecycle map —
    // the chip just falls back to plain "Returning" with no count.
    if (keyByPlayer.size > 0) {
      try {
        const { data: devices, error: devError } = await client
          .from("guest_devices")
          .select("device_key, visit_count")
          .in("device_key", [...keyByPlayer.values()]);
        if (!devError && devices) {
          const counts = new Map<string, number>();
          for (const d of devices as Array<{
            device_key: string;
            visit_count: number;
          }>) {
            counts.set(d.device_key, d.visit_count);
          }
          for (const [id, entry] of map) {
            const key = keyByPlayer.get(id);
            if (key !== undefined && counts.has(key)) {
              entry.deviceVisits = counts.get(key) ?? null;
            }
          }
        }
      } catch {
        // Keep deviceVisits null — plain "Returning" chip.
      }
    }
  } catch {
    // Pre-migration — empty map, no filtering, no chip.
  }
  return map;
}

/**
 * Inbox player list (v2 Phase 1, audit H2). Pages of visible players,
 * most recently seen first — a player who just messaged has a fresh
 * heartbeat and surfaces at the top even if their account is old, so
 * 100 brand-new no-message signups cannot bury an active player
 * (user scale question, 2026-12-23: 2,000 players must all be
 * reachable by scrolling). Hidden guests are filtered DURING the
 * scan, not after taking a page slot, and offset counts visible
 * players only, so paging never skips or repeats anyone. Search
 * matches the whole base server-side. Limit is clamped so a caller
 * cannot ask for an unbounded window.
 */
export async function getInboxOverview(opts?: {
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<PlayerOverview[]> {
  const me = await requireSessionAdmin();
  const client = svc();
  // Expired guests are swept in the background; the hidden-guest
  // filter below already keeps them out of this list, so the inbox
  // never waits on deletions (speed rule 2026-12-24).
  await background(() => sweepExpiredGuests(client));
  const limit = Math.min(Math.max(opts?.limit ?? 100, 1), 1000);
  const offset = Math.max(opts?.offset ?? 0, 0);
  const search = opts?.search?.trim();
  const now = Date.now();

  type Life = {
    guestLeftAt: string | null;
    returningGuest: boolean;
    deviceVisits: number | null;
  };
  const lifeMap = new Map<string, Life>();
  const lastSeenMap = new Map<string, string | null>();
  const visible: DbPlayer[] = [];

  // Scan in chunks until the requested visible page is filled (or the
  // base is exhausted). The scan cap bounds one call's work; at the
  // 10,000-player target a deep page still resolves in a few chunks
  // because hidden guests are the only rows skipped.
  const CHUNK = 200;
  const MAX_SCAN = 10000;
  let scanned = 0;
  while (visible.length < offset + limit && scanned < MAX_SCAN) {
    let query = client
      .from("players")
      .select("id, display_name, email, avatar_url, is_online, created_at")
      .order("last_seen_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false });
    if (search) {
      const pattern = `%${escapeLikePattern(search)}%`;
      query = query.or(`display_name.ilike.${pattern},email.ilike.${pattern}`);
    }
    let { data: players } = await query.range(scanned, scanned + CHUNK - 1);
    const error = players === null;
    if (error) {
      // Pre-0013 fallback: no last_seen_at column to order by.
      let fallback = client
        .from("players")
        .select("id, display_name, email, avatar_url, is_online, created_at")
        .order("created_at", { ascending: false });
      if (search) {
        const pattern = `%${escapeLikePattern(search)}%`;
        fallback = fallback.or(
          `display_name.ilike.${pattern},email.ilike.${pattern}`,
        );
      }
      ({ data: players } = await fallback.range(
        scanned,
        scanned + CHUNK - 1,
      ));
    }
    const chunk = (players ?? []) as DbPlayer[];
    if (chunk.length === 0) break;
    scanned += chunk.length;

    const chunkIds = chunk.map((p) => p.id);
    const [chunkLife, chunkSeen] = await Promise.all([
      fetchGuestLifecycleMap(client, chunkIds),
      fetchLastSeenMap(client, chunkIds),
    ]);
    for (const [id, life] of chunkLife) lifeMap.set(id, life);
    for (const [id, seen] of chunkSeen) lastSeenMap.set(id, seen);

    // Guest lifecycle (migration 0031): a logged-out guest vanishes
    // from the inbox at once; an idle-24h guest too (the sweep above
    // already deleted them — this covers any it capped or missed).
    // Registered players are never filtered.
    for (const p of chunk) {
      const life = lifeMap.get(p.id);
      if (
        !isGuestHiddenFromInbox(
          {
            email: p.email,
            guestLeftAt: life?.guestLeftAt ?? null,
            lastSeenAt: lastSeenMap.get(p.id) ?? null,
            createdAt: p.created_at,
          },
          now,
        )
      ) {
        visible.push(p);
      }
    }
    if (chunk.length < CHUNK) break;
  }

  const playerList = visible.slice(offset, offset + limit);
  if (playerList.length === 0) return [];
  const ids = playerList.map((p) => p.id);

  const [tagsRes, recent, countMaps] = await Promise.all([
    client.from("player_tags").select("player_id, tag").in("player_id", ids),
    getLatestMessages(client, ids),
    getOverviewCounts(client, ids),
  ]);

  const { data: tags } = tagsRes;
  const tagMap = new Map<string, string[]>();
  for (const t of ((tags ?? []) as Array<{ player_id: string; tag: string }>)) {
    const arr = tagMap.get(t.player_id) ?? [];
    arr.push(t.tag);
    tagMap.set(t.player_id, arr);
  }

  const unreadMap = countMaps.unread;
  const pendingMap = countMaps.pending;
  const creatingMap = countMaps.creating;

  const lastMap = new Map<
    string,
    { kind: string; body: Record<string, unknown>; created_at: string }
  >();
  for (const m of ((recent ?? []) as Array<{
    player_id: string;
    kind: string;
    body: Record<string, unknown>;
    created_at: string;
  }>)) {
    if (!lastMap.has(m.player_id)) lastMap.set(m.player_id, m);
  }

  const overview: PlayerOverview[] = playerList.map((p) => {
    const last = lastMap.get(p.id) ?? null;
    return {
      id: p.id,
      displayName: p.display_name,
      // Player emails are visible in full to the super admin only;
      // agents get the masked form (server-side, so the full value
      // never reaches an agent's browser). Server-side search above
      // still matches full addresses.
      email:
        me.role === "super_admin" ? p.email : maskEmail(p.email),
      avatarUrl: p.avatar_url,
      isOnline: computeOnline(p.is_online, lastSeenMap.get(p.id)),
      createdAt: p.created_at,
      tags: (tagMap.get(p.id) ?? []).sort(),
      unreadCount: unreadMap.get(p.id) ?? 0,
      pendingDeposits: pendingMap.get(p.id) ?? 0,
      creatingAccounts: creatingMap.get(p.id) ?? 0,
      lastMessageAt: last ? last.created_at : null,
      lastPreview: last ? messagePreview(last.kind, last.body) : null,
      returningGuest: lifeMap.get(p.id)?.returningGuest ?? false,
      returningVisits: lifeMap.get(p.id)?.deviceVisits ?? null,
    };
  });

  // Most recent activity first within the page, where account
  // creation counts as activity: a just-registered player with no
  // messages surfaces at the top of All ("No messages yet") instead
  // of sinking below every older conversation (2026-12-26 bug).
  overview.sort(compareInboxPlayers);
  return overview;
}

/* ── Inbox: thread ─────────────────────────────────────────────────────── */

function publicUrl(bucket: string, path: string): string {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return `${base}/storage/v1/object/public/${bucket}/${path}`;
}

async function signedScreenshotUrl(path: string | null): Promise<string | null> {
  if (!path) return null;
  const { data, error } = await svc()
    .storage.from("screenshots")
    .createSignedUrl(path, 3600);
  if (error || !data) return null;
  return data.signedUrl;
}

/**
 * Resolve raw thread rows into ChatMessageView cards (v2 Phase 2, audit
 * M3). Extracted verbatim from getThread so the older-pages action
 * renders identical cards — one resolver, not two copies.
 */
async function resolveThreadViews(
  client: ReturnType<typeof svc>,
  messagesDesc: unknown,
  gamesData: unknown,
  methodsData: unknown,
): Promise<ChatMessageView[]> {
  const messages = ((messagesDesc ?? []) as unknown[]).slice().reverse();
  const games = gamesData;
  const methods = methodsData;
  const gameNames = new Map(
    ((games ?? []) as Array<{ id: string; name: string }>).map(
      (g) => [g.id, g.name] as const,
    ),
  );
  const methodNames = new Map(
    ((methods ?? []) as Array<{ id: string; name: string }>).map(
      (m) => [m.id, m.name] as const,
    ),
  );

  // Resolve account cards (username + current status) in one query.
  const rows = ((messages ?? []) as Array<{
    id: string;
    player_id: string;
    sender: string;
    kind: string;
    body: Record<string, unknown>;
    created_at: string;
    is_read_by_player: boolean;
    is_read_by_admin: boolean;
  }>);
  const accountIds = rows
    .filter((m) => m.kind === "account")
    .map((m) => m.body.account_id)
    .filter((v): v is string => typeof v === "string");
  const accountMap = new Map<
    string,
    { game_id: string; username: string; status: string }
  >();
  if (accountIds.length > 0) {
    const { data: accounts } = await client
      .from("game_accounts")
      .select("id, game_id, username, status")
      .in("id", [...new Set(accountIds)]);
    for (const a of ((accounts ?? []) as Array<{
      id: string;
      game_id: string;
      username: string;
      status: string;
    }>)) {
      accountMap.set(a.id, a);
    }
  }

  const views: ChatMessageView[] = [];
  const shotPaths: Array<{ index: number; path: string }> = [];
  for (const m of rows) {
    const body = m.body ?? {};
    let account: ThreadAccountCard | null = null;
    let deletedGameName: string | null = null;
    if (m.kind === "account" && typeof body.account_id === "string") {
      const acc = accountMap.get(body.account_id);
      if (!acc) {
        deletedGameName =
          typeof body.game_id === "string"
            ? (gameNames.get(body.game_id) ?? body.game_id)
            : null;
      } else {
        account = {
          gameId: acc.game_id,
          accountId: body.account_id,
          status: (typeof body.status === "string" ? body.status : acc.status) as
            | "creating"
            | "active",
          gameName: gameNames.get(acc.game_id) ?? acc.game_id,
          username: acc.username,
        };
      }
    }

    const pickedRaw = body.picked as { id?: string; at?: string } | null;
    const picked: ThreadPick | null =
      pickedRaw && typeof pickedRaw.id === "string"
        ? { id: pickedRaw.id, at: typeof pickedRaw.at === "string" ? pickedRaw.at : "" }
        : null;
    let pickedName: string | null = null;
    if (picked) {
      pickedName =
        m.kind === "games_list"
          ? (gameNames.get(picked.id) ?? picked.id)
          : m.kind === "pay_list"
            ? (methodNames.get(picked.id) ?? picked.id)
            : picked.id;
    }

    const snapshot = body.snapshot as
      | {
          name?: string;
          account_name?: string;
          brand_color?: string;
          handle?: string;
          note?: string;
          pay_link?: string;
        }
      | undefined;

    const screenshotPath =
      m.kind === "shot" && typeof body.screenshot_path === "string"
        ? body.screenshot_path
        : null;
    const index = views.length;
    if (screenshotPath) shotPaths.push({ index, path: screenshotPath });

    views.push({
      id: m.id,
      playerId: m.player_id,
      sender: m.sender as ChatSender,
      kind: m.kind as ChatKind,
      createdAt: m.created_at,
      text: typeof body.text === "string" ? body.text : null,
      account,
      deletedGameName,
      listTitle: typeof body.title === "string" ? body.title : null,
      picked,
      pickedName,
      paymentCard:
        m.kind === "payment_card" && snapshot
          ? {
              name: snapshot.name ?? "",
              accountName: snapshot.account_name ?? null,
              brandColor: snapshot.brand_color ?? null,
              handle: snapshot.handle ?? "",
              note: snapshot.note ?? null,
              payLink: snapshot.pay_link ?? null,
            }
          : null,
      screenshotUrl: null,
      readByPlayer: m.is_read_by_player,
      readByAdmin: m.is_read_by_admin,
      activateUrl:
        m.kind === "activate" && typeof body.url === "string"
          ? body.url
          : null,
      screenshotCaption:
        m.kind === "shot" && typeof body.caption === "string"
          ? body.caption
          : null,
      quote: parseChatQuote(body),
      reactions: parseChatReactions(body),
    });
  }
  // Mint ALL screenshot URLs in ONE Storage batch call (was one HTTP
  // round trip per screenshot, on every thread fetch).
  if (shotPaths.length > 0) {
    const { data: signed } = await svc()
      .storage.from("screenshots")
      .createSignedUrls(
        shotPaths.map((s) => s.path),
        3600,
      );
    const byPath = new Map(
      (signed ?? [])
        .filter((s) => s.path && s.signedUrl)
        .map((s) => [s.path as string, s.signedUrl as string]),
    );
    for (const { index, path } of shotPaths) {
      views[index].screenshotUrl = byPath.get(path) ?? null;
    }
  }
  return views;
}

/** Full chat thread for one player, with card/list payloads resolved server-side. */
/**
 * True when a thread row must NOT reach the admin app: the player's
 * already-created note, new kind or legacy wording. Callers filter with
 * this after fetching (one mechanism for new + legacy rows).
 */
function isPlayerOnlyMessage(m: {
  kind: string;
  sender: string;
  body: Record<string, unknown>;
}): boolean {
  if (m.kind === "player_note") return true;
  if (m.kind !== "text" || m.sender !== "system") return false;
  const text = typeof m.body["text"] === "string" ? m.body["text"] : "";
  if (text === "Your this account is already created — please check here.")
    return true;
  return (
    text.startsWith("You already have a ") &&
    text.includes("right here in our chat")
  );
}

/**
 * Game/method id->name rows for thread cards (speed pass 2): the
 * same two tiny catalogs were re-queried on every thread open and
 * every realtime refetch. 30s in-memory copy + in-flight dedupe;
 * a renamed game shows its new name within 30s.
 */
let threadNamesCache: {
  at: number;
  games: Array<{ id: string; name: string }>;
  methods: Array<{ id: string; name: string }>;
} | null = null;
let threadNamesInFlight: Promise<{
  games: Array<{ id: string; name: string }>;
  methods: Array<{ id: string; name: string }>;
}> | null = null;

async function getThreadNameMaps(client: ReturnType<typeof svc>): Promise<
  [
    Array<{ id: string; name: string }>,
    Array<{ id: string; name: string }>,
  ]
> {
  if (threadNamesCache && performance.now() - threadNamesCache.at < 30_000) {
    return [threadNamesCache.games, threadNamesCache.methods];
  }
  if (!threadNamesInFlight) {
    threadNamesInFlight = (async () => {
      const [gamesRes, methodsRes] = await Promise.all([
        client.from("games").select("id, name"),
        client.from("payment_methods").select("id, name"),
      ]);
      const games = (gamesRes.data ?? []) as Array<{
        id: string;
        name: string;
      }>;
      const methods = (methodsRes.data ?? []) as Array<{
        id: string;
        name: string;
      }>;
      if (!gamesRes.error && !methodsRes.error) {
        threadNamesCache = { at: performance.now(), games, methods };
      }
      return { games, methods };
    })().finally(() => {
      threadNamesInFlight = null;
    });
  }
  const { games, methods } = await threadNamesInFlight;
  return [games, methods];
}

export async function getThread(playerId: string): Promise<ChatMessageView[]> {
  await requireSessionAdmin();
  z.string().uuid().parse(playerId);
  const client = svc();

  // Messages + cached game/method names in parallel.
  const [messagesRes, [gamesRes, methodsRes]] = await Promise.all([
    client
      .from("chat_messages")
      .select("id, player_id, sender, kind, body, created_at, is_read_by_player, is_read_by_admin")
      .eq("player_id", playerId)
      // LATEST 200, not the OLDEST 200 (Build 42 window, speed
      // pass 2 shrank it from 500: this refetches on realtime
      // events + the 5s poll) — older history pages via
      // getThreadOlder below; rows are reversed back to ascending.
      // Secondary id order makes the window boundary deterministic, so
      // the older-pages cursor never skips or repeats a tied row.
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(200),
    getThreadNameMaps(client),
  ]);

  // Side-specific notes: the player's already-created note never reaches
  // the admin app (new kind + legacy wordings, see isPlayerOnlyMessage).
  const visibleRows = (
    (messagesRes.data ?? []) as Array<{
      kind: string;
      sender: string;
      body: Record<string, unknown>;
    }>
  ).filter((m) => !isPlayerOnlyMessage(m));
  return resolveThreadViews(client, visibleRows, gamesRes, methodsRes);
}

const threadOlderCursorSchema = z.object({
  beforeCreatedAt: z.string().datetime({ offset: true }),
  beforeId: z.string().uuid(),
});

/**
 * One older page of a thread (v2 Phase 2, audit M3). Cursor is the
 * oldest message currently shown: strictly older rows, with (created_at,
 * id) ordering so same-timestamp ties never gap or repeat. Limit+1
 * reports hasMore exactly. Same card resolution as getThread.
 */
export async function getThreadOlder(
  playerId: string,
  rawCursor: z.input<typeof threadOlderCursorSchema>,
): Promise<{ messages: ChatMessageView[]; hasMore: boolean }> {
  await requireSessionAdmin();
  const { beforeCreatedAt, beforeId } = threadOlderCursorSchema.parse(rawCursor);
  const client = svc();
  const [messagesRes, [gamesRes, methodsRes]] = await Promise.all([
    client
      .from("chat_messages")
      .select("id, player_id, sender, kind, body, created_at, is_read_by_player, is_read_by_admin")
      .eq("player_id", playerId)
      .or(
        `created_at.lt.${beforeCreatedAt},and(created_at.eq.${beforeCreatedAt},id.lt.${beforeId})`,
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(201),
    getThreadNameMaps(client),
  ]);
  const rows = ((messagesRes.data ?? []) as unknown[]).slice();
  const hasMore = rows.length > 200;
  const page = hasMore ? rows.slice(0, 200) : rows;
  // Side-specific notes (see isPlayerOnlyMessage): the player's
  // already-created note never reaches the admin app. hasMore stays
  // computed on raw rows — there are more rows below, just filtered.
  const visiblePage = (
    page as Array<{
      kind: string;
      sender: string;
      body: Record<string, unknown>;
    }>
  ).filter((m) => !isPlayerOnlyMessage(m));
  const views = await resolveThreadViews(
    client,
    visiblePage,
    gamesRes,
    methodsRes,
  );
  return { messages: views, hasMore };
}

/** Mark the whole thread as read by admin when the agent opens it. */
export async function markThreadRead(
  adminId: string,
  playerId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  await svc()
    .from("chat_messages")
    .update({ is_read_by_admin: true })
    .eq("player_id", playerId)
    .eq("sender", "player")
    .eq("is_read_by_admin", false);
}

/* ── Inbox: sending ────────────────────────────────────────────────────── */

const textSchema = z.object({
  playerId: z.string().uuid(),
  text: z.string().trim().min(1).max(4000),
  quoteId: z.string().uuid().optional(),
});

async function insertAdminText(
  adminId: string,
  playerId: string,
  text: string,
  quoteId?: string,
): Promise<void> {
  // Quote reply (2026-12-28): snapshot rebuilt server-side from the
  // original row in THIS player's thread; missing/foreign/unquotable
  // id = plain message (fail-soft).
  let quote: ChatQuote | null = null;
  if (quoteId) {
    const { data: original } = await svc()
      .from("chat_messages")
      .select("id, sender, kind, body")
      .eq("id", quoteId)
      .eq("player_id", playerId)
      .maybeSingle();
    if (original && !isPlayerOnlyMessage(original)) {
      quote = makeChatQuote(original);
    }
  }
  const { error } = await svc().from("chat_messages").insert({
    player_id: playerId,
    sender: "admin",
    kind: "text",
    body: quote ? { text, quote } : { text },
    is_read_by_player: false,
    is_read_by_admin: true,
  });
  if (error) throw new Error("Could not send message");
  // Player push (2026-12-26): admin replies must reach a minimized /
  // closed player tab, not just promotions. Background, fail-soft.
  void background(async () => {
    await pushToPlayer(svc() as never, playerId, {
      title: "PlayVault support",
      body: text,
      url: "/app/chat",
    });
  });
}

/** Admin sends a free-text message in the thread. */
export async function sendAdminMessage(
  adminId: string,
  input: z.input<typeof textSchema>,
): Promise<void> {
  await requireAdmin(adminId);
  const { playerId, text, quoteId } = textSchema.parse(input);
  await insertAdminText(adminId, playerId, text, quoteId);
  await audit(adminId, "chat.send_message", playerId);
}

const reactSchema = z.object({
  playerId: z.string().uuid(),
  messageId: z.string().uuid(),
  emoji: z.string().min(1).max(8),
});

/**
 * WhatsApp-style reaction (2026-12-28): toggle the admin side's
 * emoji on one message in this player's thread. Same emoji removes,
 * a different one replaces; the player's side is never touched.
 * Rides in body jsonb (no migration); the UPDATE fires realtime on
 * both sides. Plain {ok,error} — never a thrown redacted message.
 */
export async function reactToMessage(
  adminId: string,
  input: z.input<typeof reactSchema>,
): Promise<
  { ok: true; reactions: ChatReactions } | { ok: false; error: string }
> {
  await requireAdmin(adminId);
  const parsed = reactSchema.safeParse(input);
  if (!parsed.success || !isReactionEmoji(parsed.data.emoji)) {
    return { ok: false, error: "That reaction is not available." };
  }
  const { playerId, messageId, emoji } = parsed.data;
  const { data: row } = await svc()
    .from("chat_messages")
    .select("id, sender, kind, body")
    .eq("id", messageId)
    .eq("player_id", playerId)
    .maybeSingle();
  if (
    !row ||
    !isReactableKind(row.kind) ||
    isPlayerOnlyMessage({
      kind: row.kind,
      sender: row.sender,
      body: (row.body ?? {}) as Record<string, unknown>,
    })
  ) {
    return { ok: false, error: "That message can't be reacted to." };
  }
  const body = toggleReactionBody(
    row.body as Record<string, unknown> | null,
    "admin",
    emoji,
  );
  const { error } = await svc()
    .from("chat_messages")
    .update({ body })
    .eq("id", row.id)
    .eq("player_id", playerId);
  if (error) return { ok: false, error: "Couldn't react. Try again." };
  await audit(adminId, "chat.react", `${playerId}:${messageId}`);
  return { ok: true, reactions: parseChatReactions(body) };
}

const quickReplySchema = z.object({
  playerId: z.string().uuid(),
  key: z.string().min(1),
});

/** Send a preset quick reply (short label → full message). */
export async function sendQuickReply(
  adminId: string,
  input: z.input<typeof quickReplySchema>,
): Promise<void> {
  await requireAdmin(adminId);
  const { playerId, key } = quickReplySchema.parse(input);
  const preset = QUICK_REPLIES[key];
  if (!preset) throw new Error("Unknown quick reply");
  await insertAdminText(adminId, playerId, preset.message);
  await audit(adminId, "chat.quick_reply", `${playerId}:${key}`);
}

/** SEND bar: push the full active games list to the player's chat. The items
 *  MUST be embedded in the body — the player picker renders from the body,
 *  and a list without items shows as an empty card (Build 38 fix). */
export async function sendGamesList(
  adminId: string,
  playerId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  const { data: games } = await svc()
    .from("games")
    .select("id, name")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  const { error } = await svc().from("chat_messages").insert({
    player_id: playerId,
    sender: "admin",
    kind: "games_list",
    body: {
      title: GAMES_LIST_TITLE,
      games: (games ?? []).map((g) => ({
        id: g.id as string,
        name: g.name as string,
      })),
      picked: null,
    },
    is_read_by_player: false,
    is_read_by_admin: true,
  });
  if (error) throw new Error("Could not send game list");
  await audit(adminId, "chat.send_games_list", playerId);
  void background(async () => { await pushToPlayer(svc() as never, playerId, { title: "PlayVault support", body: PUSH_GAMES_LIST, url: "/app/chat" }); });
}

/** SEND bar: push the full active payment-methods list to the player's chat.
 *  Items embedded in the body — same empty-picker fix as sendGamesList. */
export async function sendPayList(
  adminId: string,
  playerId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  const { data: methods } = await svc()
    .from("payment_methods")
    .select("id, name, handle, brand_color")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  const { error } = await svc().from("chat_messages").insert({
    player_id: playerId,
    sender: "admin",
    kind: "pay_list",
    body: {
      title: PAY_LIST_TITLE,
      methods: (methods ?? []).map((m) => ({
        id: m.id as string,
        name: m.name as string,
        handle: m.handle as string,
        brand_color: (m.brand_color as string | null) ?? null,
      })),
      picked: null,
    },
    is_read_by_player: false,
    is_read_by_admin: true,
  });
  if (error) throw new Error("Could not send payment list");
  await audit(adminId, "chat.send_pay_list", playerId);
  void background(async () => { await pushToPlayer(svc() as never, playerId, { title: "PlayVault support", body: PUSH_PAY_LIST, url: "/app/chat" }); });
}

/**
 * SEND bar: push the guest activation link as a gold card (kind
 * "activate", body {url}) instead of a text bubble with a raw URL —
 * the player side renders a real "Activate account" button from it.
 * The URL comes from the admin client (window.location.origin), so it
 * works on any domain; the server only accepts the product's own
 * activate route (/app?activate=1), never an arbitrary link.
 * Requires migration 0033 (kind allowlist) — pre-migration the insert
 * fails with a check violation and the caller drops the echo.
 */
export async function sendActivationCard(
  adminId: string,
  playerId: string,
  url: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  let parsed: URL;
  try {
    parsed = new URL(z.string().url().parse(url));
  } catch {
    throw new Error("Invalid activation link");
  }
  if (parsed.pathname !== "/app" || parsed.searchParams.get("activate") !== "1") {
    throw new Error("Invalid activation link");
  }
  const { error } = await svc().from("chat_messages").insert({
    player_id: playerId,
    sender: "admin",
    kind: "activate",
    body: { url },
    is_read_by_player: false,
    is_read_by_admin: true,
  });
  if (error) throw new Error("Could not send activation card");
  await audit(adminId, "chat.send_activation_card", playerId);
  void background(async () => { await pushToPlayer(svc() as never, playerId, { title: "PlayVault support", body: PUSH_ACTIVATE, url: "/app/chat" }); });
}

/** SEND bar: push ONE payment method's detail card straight to the chat —
 *  same payment_card shape a player pick produces (Build 38). */
export async function sendSingleMethod(
  adminId: string,
  playerId: string,
  methodId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  z.string().min(1).parse(methodId); // payment_methods.id is TEXT (slug), not uuid — uuid parse here killed every single-method send (Build 41)
  const { data: method } = await svc()
    .from("payment_methods")
    .select("id, name, account_name, brand_color, handle, note, pay_link")
    .eq("id", methodId)
    .single();
  if (!method) throw new Error("Payment method not found");
  const m = method as {
    id: string;
    name: string;
    account_name: string;
    brand_color: string | null;
    handle: string;
    note: string | null;
    pay_link: string | null;
  };
  const { error } = await svc().from("chat_messages").insert({
    player_id: playerId,
    sender: "admin",
    kind: "payment_card",
    body: {
      payment_method_id: m.id,
      snapshot: {
        name: m.name,
        account_name: m.account_name,
        brand_color: m.brand_color,
        handle: m.handle,
        note: m.note,
        pay_link: m.pay_link,
      },
    },
    is_read_by_player: false,
    is_read_by_admin: true,
  });
  if (error) throw new Error("Could not send payment method");
  await audit(adminId, "chat.send_single_method", `${playerId}/${methodId}`);
}

/* ── Inbox: player detail (tags, notes, accounts, deposits) ─────────────── */

export async function getPlayerDetail(
  playerId: string,
): Promise<PlayerDetailView | null> {
  const me = await requireSessionAdmin();
  z.string().uuid().parse(playerId);
  const client = svc();
  // Speed (2027-01-02): every read that only needs playerId runs in ONE
  // parallel round — was player -> last-seen -> guest -> batch, four
  // sequential Mumbai round-trips before the panel could render.
  const [
    { data: player },
    lastSeenMap,
    { data: tags },
    { data: notes },
    { data: accounts },
    { data: deposits },
    { data: guestLife },
  ] = await Promise.all([
    client
      .from("players")
      .select("id, display_name, email, avatar_url, is_online, is_blocked, blocked_at")
      .eq("id", playerId)
      .single(),
    fetchLastSeenMap(client, [playerId]),
    client.from("player_tags").select("tag").eq("player_id", playerId),
    client
      .from("player_notes")
      .select("id, body, created_by, created_at")
      .eq("player_id", playerId)
      .order("created_at", { ascending: false }),
    client
      .from("game_accounts")
      .select("id, game_id, username, status, created_at, activated_at")
      .eq("player_id", playerId)
      .order("created_at", { ascending: false }),
    client
      .from("deposits")
      .select("id, amount, payment_method_id, screenshot_path, created_at")
      .eq("player_id", playerId)
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
    // Guest device key rides the same round (fail-soft pre-0031: the
    // column missing just returns an error + null data).
    client
      .from("players")
      .select("guest_device_key")
      .eq("id", playerId)
      .maybeSingle(),
  ]);
  if (!player) return null;

  // Guest device memory (migration 0031): only for unactivated
  // guests — registered players never get a device row. Fail-soft:
  // pre-migration the column/table don't exist, so this stays null.
  let guestDevice: PlayerDetailView["guestDevice"] = null;
  if ((player.email as string | null) === null) {
    try {
      const deviceKey = (
        guestLife as { guest_device_key: string | null } | null
      )?.guest_device_key;
      if (deviceKey) {
        const { data: dev } = await client
          .from("guest_devices")
          .select("visit_count, first_seen_at, last_seen_at, last_guest_name")
          .eq("device_key", deviceKey)
          .single();
        if (dev) {
          const d = dev as {
            visit_count: number;
            first_seen_at: string;
            last_seen_at: string;
            last_guest_name: string | null;
          };
          guestDevice = {
            visitCount: d.visit_count,
            firstSeenAt: d.first_seen_at,
            lastSeenAt: d.last_seen_at,
            lastGuestName: d.last_guest_name,
          };
        }
      }
    } catch {
      guestDevice = null;
    }
  }

  const accountList = (accounts ?? []) as Array<{
    id: string;
    game_id: string;
    username: string;
    status: string;
    created_at: string;
    activated_at: string | null;
  }>;
  const depositList = (deposits ?? []) as Array<{
    id: string;
    amount: string;
    payment_method_id: string;
    screenshot_path: string | null;
    created_at: string;
  }>;
  const gameIds = [...new Set(accountList.map((a) => a.game_id))];
  const methodIds = [...new Set(depositList.map((d) => d.payment_method_id))];
  const creatorIds = [
    ...new Set(
      ((notes ?? []) as Array<{ created_by: string | null }>)
        .map((n) => n.created_by)
        .filter((v): v is string => !!v),
    ),
  ];

  // Name lookups + screenshot signing in parallel (signing used to wait
  // for the names, then run at the very end of the return).
  const [gamesRes, methodsRes, creatorsRes, screenshotUrls] = await Promise.all([
    gameIds.length > 0
      ? client.from("games").select("id, name").in("id", gameIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    methodIds.length > 0
      ? client.from("payment_methods").select("id, name").in("id", methodIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    creatorIds.length > 0
      ? client.from("admin_users").select("id, display_name, email").in("id", creatorIds)
      : Promise.resolve({
          data: [] as Array<{ id: string; display_name: string | null; email: string }>,
        }),
    Promise.all(depositList.map((d) => signedScreenshotUrl(d.screenshot_path))),
  ]);
  const gameNames = new Map<string, string>();
  for (const g of ((gamesRes.data ?? []) as Array<{ id: string; name: string }>)) {
    gameNames.set(g.id, g.name);
  }
  const methodNames = new Map<string, string>();
  for (const m of ((methodsRes.data ?? []) as Array<{ id: string; name: string }>)) {
    methodNames.set(m.id, m.name);
  }
  const creatorNames = new Map<string, string>();
  for (const c of ((creatorsRes.data ?? []) as Array<{
    id: string;
    display_name: string | null;
    email: string;
  }>)) {
    creatorNames.set(c.id, c.display_name || c.email);
  }

  return {
    player: {
      id: player.id as string,
      displayName: player.display_name as string,
      email:
        me.role === "super_admin"
          ? ((player.email as string | null) ?? null)
          : maskEmail(player.email as string | null),
      avatarUrl: (player.avatar_url as string | null) ?? null,
      isOnline: computeOnline((player.is_online as boolean) ?? false, lastSeenMap.get(playerId)),
      isBlocked: (player.is_blocked as boolean) ?? false,
      blockedAt: (player.blocked_at as string | null) ?? null,
    },
    tags: ((tags ?? []) as Array<{ tag: string }>)
      .map((t) => t.tag)
      .sort(),
    notes: ((notes ?? []) as Array<{
      id: string;
      body: string;
      created_by: string | null;
      created_at: string;
    }>).map((n) => ({
      id: n.id,
      body: n.body,
      createdBy: n.created_by ? (creatorNames.get(n.created_by) ?? "Agent") : "Agent",
      createdAt: n.created_at,
    })),
    accounts: accountList.map((a) => ({
      id: a.id,
      gameId: a.game_id,
      gameName: gameNames.get(a.game_id) ?? a.game_id,
      username: a.username,
      status: a.status as "creating" | "active",
      createdAt: a.created_at,
      activatedAt: a.activated_at,
    })),
    pendingDeposits: depositList.map((d, i) => ({
      id: d.id,
      amount: d.amount,
      methodName: methodNames.get(d.payment_method_id) ?? d.payment_method_id,
      screenshotUrl: screenshotUrls[i] ?? null,
      createdAt: d.created_at,
    })),
    guestDevice,
  };
}

/* ── Inbox: tags + notes ───────────────────────────────────────────────── */

const tagSchema = z.object({
  playerId: z.string().uuid(),
  tag: z.string().trim().min(1).max(40),
});

export async function addPlayerTag(
  adminId: string,
  input: z.input<typeof tagSchema>,
): Promise<void> {
  await requireAdmin(adminId);
  const { playerId, tag } = tagSchema.parse(input);
  const normalized = normalizeTag(tag);
  const { error } = await svc()
    .from("player_tags")
    .upsert({ player_id: playerId, tag: normalized }, { onConflict: "player_id,tag" });
  if (error) throw new Error("Could not add tag");
  await audit(adminId, "tags.add", `${playerId}:${normalized}`);
}

export async function removePlayerTag(
  adminId: string,
  input: z.input<typeof tagSchema>,
): Promise<void> {
  await requireAdmin(adminId);
  const { playerId, tag } = tagSchema.parse(input);
  const normalized = normalizeTag(tag);
  const { error } = await svc()
    .from("player_tags")
    .delete()
    .eq("player_id", playerId)
    .eq("tag", normalized);
  if (error) throw new Error("Could not remove tag");
  await audit(adminId, "tags.remove", `${playerId}:${normalized}`);
}

const noteSchema = z.object({
  playerId: z.string().uuid(),
  body: z.string().trim().min(1).max(2000),
});

export async function addPlayerNote(
  adminId: string,
  input: z.input<typeof noteSchema>,
): Promise<void> {
  await requireAdmin(adminId);
  const { playerId, body } = noteSchema.parse(input);
  const { error } = await svc().from("player_notes").insert({
    player_id: playerId,
    body,
    created_by: adminId,
  });
  if (error) throw new Error("Could not add note");
  await audit(adminId, "notes.add", playerId);
}

export async function deletePlayerNote(
  adminId: string,
  noteId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(noteId);
  const { error } = await svc().from("player_notes").delete().eq("id", noteId);
  if (error) throw new Error("Could not delete note");
  await audit(adminId, "notes.delete", noteId);
}

/* ── Inbox: game accounts (edit / delete / mark active) ─────────────────── */

const editAccountSchema = z.object({
  accountId: z.string().uuid(),
  username: z.string().trim().min(3).max(64),
  // Manual-edit floor is 6 (NOT the generated 8): an admin setting a
  // password by hand is an explicit per-account choice, and players type
  // these into third-party game apps. This supersedes the v2 audit M12
  // rule ("manual edits must not be weaker than generated") at the
  // user's explicit demand for short, typable credentials (2026-10-27).
  password: z.string().min(6).max(128).optional(),
});

export async function editGameAccount(
  adminId: string,
  input: z.input<typeof editAccountSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin(adminId);
  // Friendly validation errors, RETURNED not thrown: production
  // redacts thrown server-action messages to React error #441, so
  // the panel could never show why an edit failed. The raw zod
  // message also tells the admin nothing about WHICH field failed.
  const parsed = editAccountSchema.safeParse(input);
  if (!parsed.success) {
    const paths = parsed.error.issues.map((i) => i.path[0]);
    if (paths.includes("password")) {
      return { ok: false, error: "Password must be at least 6 characters" };
    }
    if (paths.includes("username")) {
      return {
        ok: false,
        error: "Username must be between 3 and 64 characters",
      };
    }
    return { ok: false, error: "Could not update account" };
  }
  const { accountId, username, password } = parsed.data;
  const client = svc();
  const { data: existing } = await client
    .from("game_accounts")
    .select("id, player_id, game_id")
    .eq("id", accountId)
    .single();
  if (!existing) return { ok: false, error: "Account not found" };

  // Per-game username uniqueness on manual edit (v2 Phase 2, audit
  // M12): the H6 unique index already rejects duplicates at the DB,
  // but with a cryptic error — this pre-check gives the admin a clear
  // message instead. The account itself is excluded, so saving
  // unchanged still works.
  const { data: clash } = await client
    .from("game_accounts")
    .select("id")
    .eq("game_id", (existing as { game_id: string }).game_id)
    .eq("username", username)
    .neq("id", accountId)
    .maybeSingle();
  if (clash) {
    return {
      ok: false,
      error: "Another account already uses this username for this game",
    };
  }

  const patch: Record<string, string> = { username };
  if (password) patch.password_enc = encryptPassword(password);
  const { error } = await client
    .from("game_accounts")
    .update(patch)
    .eq("id", accountId);
  if (error) return { ok: false, error: "Could not update account" };
  await audit(adminId, "accounts.edit", `${accountId} player=${existing.player_id}`);
  return { ok: true };
}

export async function deleteGameAccount(
  adminId: string,
  accountId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(accountId);
  const client = svc();
  const { data: existing } = await client
    .from("game_accounts")
    .select("id, player_id, username, game_id")
    .eq("id", accountId)
    .single();
  if (!existing) throw new Error("Account not found");
  const row = existing as {
    player_id: string;
    username: string;
    game_id: string;
  };
  const [{ data: player }, { data: game }] = await Promise.all([
    client
      .from("players")
      .select("display_name, email")
      .eq("id", row.player_id)
      .maybeSingle(),
    client.from("games").select("name").eq("id", row.game_id).maybeSingle(),
  ]);
  const { error } = await client.from("game_accounts").delete().eq("id", accountId);
  if (error) throw new Error("Could not delete account");
  const p = player as {
    display_name: string | null;
    email: string | null;
  } | null;
  await logAccountEvent(client, {
    playerId: row.player_id,
    playerName: p?.display_name ?? "Player",
    playerEmail: p?.email ?? null,
    gameId: row.game_id,
    gameName: (game as { name: string } | null)?.name ?? row.game_id,
    username: row.username,
    event: "deleted",
  });
  await audit(adminId, "accounts.delete", `${accountId} player=${row.player_id}`);
}

/**
 * Mark an account as active (dual update): flip the game_accounts row,
 * flip the in-chat account card in place, and notify the player.
 */
/**
 * Send an image into a player's chat (Build 58 — attach button / paste).
 * Stored in the same screenshots bucket as deposit shots; renders as a
 * normal photo message on both sides.
 */
export async function adminSendChatImage(
  adminId: string,
  playerId: string,
  formData: FormData,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  const entry = formData.get("screenshot");
  if (!(entry instanceof File) || entry.size === 0) {
    throw new Error("No image attached");
  }
  const validated = await validateImageFile(entry, 8 * 1024 * 1024);
  const client = svc();
  const path = `${playerId}/${crypto.randomUUID()}.${validated.extension}`;
  const { error: upError } = await client.storage
    .from("screenshots")
    .upload(path, validated.bytes, {
      contentType: validated.contentType,
      upsert: false,
    });
  if (upError) throw new Error("Couldn't upload the image. Try again.");
  const { error } = await client.from("chat_messages").insert({
    player_id: playerId,
    sender: "admin",
    kind: "shot",
    body: { screenshot_path: path, caption: "Image from support" },
    is_read_by_player: false,
    is_read_by_admin: true,
  });
  if (error) {
    // Orphaned-upload cleanup (v2 Phase 2, audit M11): the file is
    // already in storage under a random path nothing references, so a
    // failed message insert must remove it now — not leave it for the
    // Storage-page sweep. Best-effort: a failed remove never masks the
    // original error, and the sweep remains the backstop.
    await client.storage.from("screenshots").remove([path]);
    throw new Error("Couldn't send the image. Try again.");
  }
}

export async function markAccountActive(
  adminId: string,
  accountId: string,
): Promise<void> {
  const me = await requireAdmin(adminId);
  z.string().uuid().parse(accountId);
  const client = svc();

  const { data: account } = await client
    .from("game_accounts")
    .select("id, player_id, game_id, status")
    .eq("id", accountId)
    .single();
  if (!account) throw new Error("Account not found");
  if (account.status === "active") return;

  // Status flip + card lookup + game name are independent — ONE parallel
  // batch (this action used to be 8 strictly sequential round trips).
  // The flip itself is conditional (audit H8): a concurrent activation
  // wins the row, and this call sees zero affected rows and returns early
  // — before any card flip or ready message — exactly like the sequential
  // already-active return above.
  const [updateRes, cardMsgRes, gameRes] = await Promise.all([
    client
      .from("game_accounts")
      .update({ status: "active", activated_at: new Date().toISOString() })
      .eq("id", accountId)
      .eq("status", "creating")
      .select("id"),
    client
      .from("chat_messages")
      .select("id, body")
      .eq("player_id", account.player_id as string)
      .eq("kind", "account")
      .order("created_at", { ascending: false })
      .limit(10),
    client
      .from("games")
      .select("name")
      .eq("id", account.game_id as string)
      .maybeSingle(),
  ]);
  if (updateRes.error) throw new Error("Could not activate account");
  if (!updateRes.data || (updateRes.data as unknown[]).length === 0) {
    return; // Activated concurrently — nothing left to do.
  }

  // Flip the existing in-chat card (R2: one account = one card).
  const target = ((cardMsgRes.data ?? []) as Array<{
    id: string;
    body: Record<string, unknown>;
  }>).find((m) => m.body.account_id === accountId);

  // Notify the player with a warm, human-style chat message naming the game
  // (kind "text" so it renders as a normal agent bubble, not a robotic
  // centered system pill). Flip the card + clear the notification first…
  const gameName = (gameRes.data?.name as string | undefined) ?? "your game";
  await Promise.all([
    target
      ? client
          .from("chat_messages")
          .update({
            body: {
              ...(target.body as Record<string, unknown>),
              status: "active",
            },
          })
          .eq("id", target.id)
      : Promise.resolve(),
    client
      .from("notifications")
      .update({ is_read: true })
      .eq("player_id", account.player_id as string)
      .eq("kind", "account_request")
      .eq("ref_id", accountId),
  ]);

  // …then a human beat (Build 56): the agent "types" for ~1s and the ready
  // message lands after the card flip — like a person, not a robot dumping
  // everything in the same instant.
  void broadcastAgentTyping(account.player_id as string);
  await sleep(1000);
  await client.from("chat_messages").insert({
    player_id: account.player_id,
    sender: "system",
    kind: "text",
    body: {
      text: accountReady(gameName),
    },
    is_read_by_player: false,
    is_read_by_admin: true,
  });

  await audit(adminId, `accounts.mark_active by=${me.displayName}`, accountId);
}

/**
 * Resend an ACTIVE game account's card into the player's chat (player
 * detail panel, next to Edit/Delete). The player asked for a game they
 * already have active — the admin gets the notification but had no way
 * to send the details again. This sends the SAME card form as the
 * original (kind "account", body game_id/account_id/status) — the card
 * renders the stored credentials, so nothing is retyped and nothing is
 * re-decrypted here. Active accounts only: a "creating" card is already
 * in the thread awaiting approval, and resending it would only duplicate
 * it. Any active admin may resend (same as creating an account — no
 * special grant). Returns {ok, error} (never throws). Audited as
 * accounts.resend.
 */
export async function resendGameAccountCard(
  adminId: string,
  accountId: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await requireAdmin(adminId);
  } catch {
    return { ok: false, error: "Not authorized" };
  }
  const parsed = z.string().uuid().safeParse(accountId);
  if (!parsed.success) return { ok: false, error: "Account not found" };
  const client = svc();
  const { data: account } = await client
    .from("game_accounts")
    .select("id, player_id, game_id, status")
    .eq("id", accountId)
    .single();
  if (!account) return { ok: false, error: "Account not found" };
  // Any account can be resent as-is (user, 2026-12-25): the player
  // asking for an old account gets the same card again.
  const { error } = await client.from("chat_messages").insert({
    player_id: (account as { player_id: string }).player_id,
    sender: "system",
    kind: "account",
    body: {
      game_id: (account as { game_id: string }).game_id,
      account_id: (account as { id: string }).id,
      status: (account as { status: string }).status,
    },
    is_read_by_player: false,
    is_read_by_admin: true,
  });
  if (error) return { ok: false, error: "Could not send account card" };
  await audit(
    adminId,
    "accounts.resend",
    `${(account as { player_id: string }).player_id}/${(account as { game_id: string }).game_id}/${(account as { id: string }).id}`,
  );
  return { ok: true };
}

/**
 * Reveal a game account password (explicit show/copy action — R7).
 * The plaintext is decrypted server-side and returned only to the admin.
 */
export async function decryptAccountPassword(
  adminId: string,
  accountId: string,
): Promise<string> {
  await requireAdmin(adminId);
  z.string().uuid().parse(accountId);
  const { data } = await svc()
    .from("game_accounts")
    .select("password_enc")
    .eq("id", accountId)
    .single();
  if (!data) throw new Error("Account not found");
  await audit(adminId, "accounts.reveal_password", accountId);
  return decryptPassword(data.password_enc as string);
}

/* ── Inbox: deposit verification ───────────────────────────────────────── */

const rejectSchema = z.object({
  depositId: z.string().uuid(),
  note: z.string().trim().max(500).default(""),
});

export async function approveDeposit(
  adminId: string,
  depositId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(depositId);
  const client = svc();

  const { data: deposit } = await client
    .from("deposits")
    .select("id, player_id, amount, status, payment_method_id")
    .eq("id", depositId)
    .single();
  if (!deposit) throw new Error("Deposit not found");
  if (deposit.status !== "pending") throw new Error("Deposit already decided");

  // Atomic decision (v2 Phase 1, audit H8): the update itself carries the
  // status condition, so two concurrent approves cannot both succeed — the
  // loser sees zero affected rows and throws BEFORE any chat message is
  // sent. The read above stays for existence + the message payload only.
  const { data: decided, error } = await client
    .from("deposits")
    .update({
      status: "approved",
      decided_at: new Date().toISOString(),
      decided_by: adminId,
    })
    .eq("id", depositId)
    .eq("status", "pending")
    .select("id");
  if (error) throw new Error("Could not approve deposit");
  if (!decided || decided.length === 0) {
    throw new Error("Deposit already decided");
  }

  // Independent writes — one parallel batch instead of two round trips.
  await Promise.all([
    client.from("chat_messages").insert({
      player_id: deposit.player_id,
      sender: "admin",
      kind: "text",
      body: {
        text: depositApproved(deposit.amount as number),
      },
      is_read_by_player: false,
      is_read_by_admin: true,
    }),
    client
      .from("notifications")
      .update({ is_read: true })
      .eq("kind", "deposit")
      .eq("ref_id", depositId),
  ]);

  await audit(adminId, "deposits.approve", `${depositId} amount=${deposit.amount}`);
  // Retention sweep in background — never blocks the decision.
  await background(sweepScreenshotRetentionBestEffort);
}

export async function rejectDeposit(
  adminId: string,
  input: z.input<typeof rejectSchema>,
): Promise<void> {
  await requireAdmin(adminId);
  const { depositId, note } = rejectSchema.parse(input);
  const client = svc();

  const { data: deposit } = await client
    .from("deposits")
    .select("id, player_id, amount, status")
    .eq("id", depositId)
    .single();
  if (!deposit) throw new Error("Deposit not found");
  if (deposit.status !== "pending") throw new Error("Deposit already decided");

  // Atomic decision (audit H8) — see approveDeposit.
  const { data: decided, error } = await client
    .from("deposits")
    .update({
      status: "rejected",
      admin_note: note || null,
      decided_at: new Date().toISOString(),
      decided_by: adminId,
    })
    .eq("id", depositId)
    .eq("status", "pending")
    .select("id");
  if (error) throw new Error("Could not reject deposit");
  if (!decided || decided.length === 0) {
    throw new Error("Deposit already decided");
  }

  await Promise.all([
    client.from("chat_messages").insert({
      player_id: deposit.player_id,
      sender: "admin",
      kind: "text",
      body: {
text: depositRejected(note),
      },
      is_read_by_player: false,
      is_read_by_admin: true,
    }),
    client
      .from("notifications")
      .update({ is_read: true })
      .eq("kind", "deposit")
      .eq("ref_id", depositId),
  ]);

  await audit(adminId, "deposits.reject", depositId);
  // Retention sweep in background — never blocks the decision.
  await background(sweepScreenshotRetentionBestEffort);
}

/** Mint a 1-hour signed URL for a private deposit screenshot. */
export async function mintScreenshotUrl(
  adminId: string,
  path: string,
): Promise<string> {
  await requireAdmin(adminId);
  z.string().min(1).max(500).parse(path);
  const url = await signedScreenshotUrl(path);
  if (!url) throw new Error("Could not load screenshot");
  await audit(adminId, "screenshots.mint_url", path);
  return url;
}

/* ── Games Library ─────────────────────────────────────────────────────── */

function toGameRow(g: Record<string, unknown>): GameRow {
  const iconPath = (g.icon_path as string | null) ?? null;
  const customIconPath = (g.custom_icon_path as string | null) ?? null;
  return {
    id: g.id as string,
    name: g.name as string,
    category: (g.category as string | null) ?? null,
    iconPath,
    // One shared rule (see src/lib/game-icon.ts): a custom upload wins
    // everywhere; otherwise the original artwork shows. getGames uses
    // select("*"), so a not-yet-migrated DB simply yields no custom
    // column and the original shows — no error before migration 0024.
    iconUrl: resolveGameIconUrl(iconPath, customIconPath),
    hasCustomIcon: !!customIconPath,
    originalIconUrl: resolveGameIconUrl(iconPath, null),
    link: (g.link as string | null) ?? null,
    webLink: (g.web_link as string | null) ?? null,
    access: (g.access as GameRow["access"]) ?? "both",
    firstBonusPct: Number(g.first_bonus_pct ?? 0),
    regBonusPct: Number(g.reg_bonus_pct ?? 0),
    minLoad: g.min_load != null ? String(g.min_load) : null,
    maxLoad: g.max_load != null ? String(g.max_load) : null,
    redeemInfo: (g.redeem_info as string | null) ?? null,
    sortOrder: Number(g.sort_order ?? 0),
    isActive: (g.is_active as boolean) ?? true,
  };
}

export async function getGames(): Promise<GameRow[]> {
  await requireSessionAdmin();
  const { data } = await svc()
    .from("games")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  return ((data ?? []) as Array<Record<string, unknown>>).map(toGameRow);
}

const gameSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "ID must be lowercase letters, digits and hyphens"),
  name: z.string().trim().min(1).max(80),
  category: z.string().trim().max(60).optional().default(""),
  link: z.string().trim().max(500).optional().default("").refine(
    (v) => v === "" || isSafeHttpUrl(v),
    "Link must start with http:// or https://",
  ),
  webLink: z.string().trim().max(500).optional().default("").refine(
    (v) => v === "" || isSafeHttpUrl(v),
    "Link must start with http:// or https://",
  ),
  access: z.enum(["both", "app", "web"]).default("both"),
  firstBonusPct: z.coerce.number().int().min(0).max(1000).default(0),
  regBonusPct: z.coerce.number().int().min(0).max(1000).default(0),
  minLoad: z.coerce.number().min(0).max(100000).optional(),
  maxLoad: z.coerce.number().min(0).max(100000).optional(),
  redeemInfo: z.string().trim().max(120).optional().default(""),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});

/** Concrete form payload for upsertGame (zod coerce makes z.input too loose for JSX). */
export interface GameFormData {
  id: string;
  name: string;
  category?: string;
  link?: string;
  webLink?: string;
  access?: "both" | "app" | "web";
  firstBonusPct?: number;
  regBonusPct?: number;
  minLoad?: number;
  maxLoad?: number;
  redeemInfo?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export async function upsertGame(
  adminId: string,
  input: GameFormData,
): Promise<void> {
  await requireAdmin(adminId);
  const g = gameSchema.parse(input);
  const row = {
    id: g.id,
    name: g.name,
    category: g.category || null,
    link: g.link || null,
    web_link: g.webLink || null,
    access: g.access,
    first_bonus_pct: g.firstBonusPct,
    reg_bonus_pct: g.regBonusPct,
    min_load: g.minLoad ?? null,
    max_load: g.maxLoad ?? null,
    redeem_info: g.redeemInfo || null,
    sort_order: g.sortOrder,
    is_active: g.isActive,
  };
  const { error } = await svc().from("games").upsert(row, { onConflict: "id" });
  if (error) throw new Error("Could not save game");
  await audit(adminId, "games.upsert", g.id);
  revalidateSection("/admin/games");
}

/** Delete a game — blocked when players hold accounts for it. */
export async function deleteGame(adminId: string, gameId: string): Promise<void> {
  await requireAdmin(adminId);
  z.string().min(1).parse(gameId);
  const client = svc();
  const { count } = await client
    .from("game_accounts")
    .select("id", { count: "exact", head: true })
    .eq("game_id", gameId);
  if ((count ?? 0) > 0) {
    throw new Error(
      `Cannot delete: ${count} player account${count === 1 ? "" : "s"} exist for this game.`,
    );
  }
  const { error } = await client.from("games").delete().eq("id", gameId);
  if (error) throw new Error("Could not delete game");
  await audit(adminId, "games.delete", gameId);
  revalidateSection("/admin/games");
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

/** Upload a game icon to the public game-icons bucket.
 *  The upload becomes the game's CUSTOM icon (custom_icon_path) — the
 *  original artwork in icon_path is never overwritten, so Remove can
 *  always bring it back. Needs migration 0024 (custom_icon_path).
 *
 *  Returns (never throws) a result: thrown action errors surface in
 *  production as a minified React digest instead of the message, so a
 *  user-facing explanation must travel as data. Auth failures still
 *  throw, as elsewhere. */
export async function uploadGameIcon(
  adminId: string,
  formData: FormData,
): Promise<
  | { ok: true; path: string; url: string }
  | { ok: false; error: string }
> {
  await requireAdmin(adminId);
  const gameId = String(formData.get("gameId") ?? "");
  const file = formData.get("file");
  if (!gameId) return { ok: false, error: "No game selected" };
  if (!(file instanceof File)) return { ok: false, error: "No file provided" };
  const validated = await validateImageFile(file, MAX_UPLOAD_BYTES);
  const path = `${gameId}.${validated.extension}`;
  const client = svc();
  const { data: current } = await client
    .from("games")
    .select("custom_icon_path")
    .eq("id", gameId)
    .maybeSingle();
  const oldPath =
    (current as { custom_icon_path?: string | null } | null)
      ?.custom_icon_path ?? null;
  const { error: uploadError } = await client.storage
    .from("game-icons")
    .upload(path, validated.bytes, { contentType: validated.contentType, upsert: true });
  if (uploadError) return { ok: false, error: "Could not upload icon" };

  const { error: updateError } = await client
    .from("games")
    .update({ custom_icon_path: path })
    .eq("id", gameId);
  if (updateError) {
    // Don't leave an orphan behind when the DB write fails.
    await client.storage.from("game-icons").remove([path]);
    if (/custom_icon_path/.test(updateError.message ?? "")) {
      return {
        ok: false,
        error:
          "Custom icons need migration 0024 — please run it in the SQL Editor first.",
      };
    }
    return { ok: false, error: "Could not upload icon" };
  }
  // A replaced upload with a different extension orphans the old file.
  if (oldPath && oldPath !== path) {
    await client.storage.from("game-icons").remove([oldPath]);
  }
  await audit(adminId, "games.upload_icon", gameId);
  revalidateSection("/admin/games");
  return { path, url: publicUrl("game-icons", path), ok: true };
}

/** Remove a game's custom icon — the original artwork shows everywhere again.
 *  The stored upload is deleted too (best-effort); the column clear is
 *  what restores the original, so a storage failure never blocks it.
 *  Returns a result (see uploadGameIcon for why it never throws). */
export async function clearCustomGameIcon(
  adminId: string,
  gameId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin(adminId);
  z.string().min(1).parse(gameId);
  const client = svc();
  const { data: current } = await client
    .from("games")
    .select("custom_icon_path")
    .eq("id", gameId)
    .maybeSingle();
  const oldPath =
    (current as { custom_icon_path?: string | null } | null)
      ?.custom_icon_path ?? null;
  const { error } = await client
    .from("games")
    .update({ custom_icon_path: null })
    .eq("id", gameId);
  if (error) {
    if (/custom_icon_path/.test(error.message ?? "")) {
      return {
        ok: false,
        error:
          "Custom icons need migration 0024 — please run it in the SQL Editor first.",
      };
    }
    return { ok: false, error: "Could not remove icon" };
  }
  if (oldPath) {
    await client.storage.from("game-icons").remove([oldPath]);
  }
  await audit(adminId, "games.clear_custom_icon", gameId);
  revalidateSection("/admin/games");
  return { ok: true };
}

/* ── Payment Methods ───────────────────────────────────────────────────── */

export async function getPaymentMethods(): Promise<PaymentMethodRow[]> {
  await requireSessionAdmin();
  const { data } = await svc()
    .from("payment_methods")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  return ((data ?? []) as Array<Record<string, unknown>>).map((m) => ({
    id: m.id as string,
    name: m.name as string,
    brandColor: (m.brand_color as string | null) ?? null,
    accountName: m.account_name as string,
    handle: m.handle as string,
    payLink: (m.pay_link as string | null) ?? null,
    note: (m.note as string | null) ?? null,
    sortOrder: Number(m.sort_order ?? 0),
    isActive: (m.is_active as boolean) ?? true,
  }));
}

const methodSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, "ID must be lowercase letters, digits and hyphens"),
  name: z.string().trim().min(1).max(80),
  brandColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #D4AF37")
    .optional()
    .default(""),
  accountName: z.string().trim().min(1).max(120),
  handle: z.string().trim().min(1).max(120),
  payLink: z.string().trim().max(500).optional().default("").refine(
    (v) => v === "" || isSafeHttpUrl(v),
    "Link must start with http:// or https://",
  ),
  note: z.string().trim().max(500).optional().default(""),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
  isActive: z.boolean().default(true),
});

/** Concrete form payload for upsertPaymentMethod. */
export interface MethodFormData {
  id: string;
  name: string;
  brandColor?: string;
  accountName: string;
  handle: string;
  payLink?: string;
  note?: string;
  sortOrder?: number;
  isActive?: boolean;
}

export async function upsertPaymentMethod(
  adminId: string,
  input: MethodFormData,
): Promise<void> {
  await requireAdmin(adminId);
  const m = methodSchema.parse(input);
  const row = {
    id: m.id,
    name: m.name,
    brand_color: m.brandColor || null,
    account_name: m.accountName,
    handle: m.handle,
    pay_link: m.payLink || null,
    note: m.note || null,
    sort_order: m.sortOrder,
    is_active: m.isActive,
  };
  const { error } = await svc()
    .from("payment_methods")
    .upsert(row, { onConflict: "id" });
  if (error) throw new Error("Could not save payment method");
  await audit(adminId, "methods.upsert", m.id);
  revalidateSection("/admin/methods");
}

/** Delete a payment method — blocked while deposits reference it. */
export async function deletePaymentMethod(
  adminId: string,
  methodId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().min(1).parse(methodId);
  const client = svc();
  const { count } = await client
    .from("deposits")
    .select("id", { count: "exact", head: true })
    .eq("payment_method_id", methodId);
  if ((count ?? 0) > 0) {
    throw new Error(
      `Cannot delete: ${count} deposit${count === 1 ? "" : "s"} reference this method.`,
    );
  }
  const { error } = await client.from("payment_methods").delete().eq("id", methodId);
  if (error) throw new Error("Could not delete payment method");
  await audit(adminId, "methods.delete", methodId);
  revalidateSection("/admin/methods");
}

/* ── Branding ──────────────────────────────────────────────────────────── */

/* Intentionally public (audit C2 review): returns ONLY brand display fields
 * (name, logo URL, sign-in heading/subtext) and is rendered by the public
 * login/signup pages and the player app. No admin data, no secrets — gating
 * it would break those pages, so it is excluded from requireSessionAdmin. */
export async function getBranding(): Promise<BrandingRow> {
  const { data } = await svc().from("branding").select("*").eq("id", 1).single();
  const row = (data ?? {}) as Record<string, unknown>;
  const logoPath = (row.logo_path as string | null) ?? null;
  return {
    brandName: (row.brand_name as string) ?? "PlayVault",
    logoPath,
    logoUrl: logoPath ? publicUrl("brand-logos", logoPath) : null,
    signinHeading: (row.signin_heading as string) ?? "Welcome Back",
    signinSubtext:
      (row.signin_subtext as string) ?? "Sign in to continue your lobby journey",
    // Pre-migration (0029) the column is absent — default on, same
    // as today's behaviour, so the toggle shows ON until it is run.
    guestModeEnabled: (row.guest_mode_enabled as boolean | null) ?? true,
    // Same pre-migration story as guestModeEnabled (0030).
    marketingPageEnabled: (row.marketing_page_enabled as boolean | null) ?? true,
    // Same pre-migration story as guestModeEnabled (0041).
    emailSignupEnabled: (row.email_signup_enabled as boolean | null) ?? true,
    // Same pre-migration story as guestModeEnabled (0042).
    chatBubbleColor: (row.chat_bubble_color as string | null) ?? "gold",
    // Same pre-migration story as chatBubbleColor (0044).
    themeColor: (row.theme_color as string | null) ?? "forest",
    // Spin & Win prizes (0045); defaults while absent/malformed.
    spinPrizes: normalizeSpinPrizes(row.spin_prizes),
    // Floating contact buttons (0046); empty pre-migration.
    contactLinks: {
      whatsapp: {
        value: (row.whatsapp_link as string | null) ?? "",
        enabled: (row.whatsapp_enabled as boolean | null) ?? true,
      },
      facebook: {
        value: (row.facebook_link as string | null) ?? "",
        enabled: (row.facebook_enabled as boolean | null) ?? true,
      },
      telegram: {
        value: (row.telegram_link as string | null) ?? "",
        enabled: (row.telegram_enabled as boolean | null) ?? true,
      },
    },
    // Player-home hero (0048); built-in defaults pre-migration.
    hero: normalizeHeroConfig(row.hero_config),
    recentSpins: await recentSpinWins(),
  };
}

/** Super-admin-only: flip the site-wide guest mode switch.
 *  Returns instead of throwing (React #441): the toggle shows the
 *  real message. A missing column means migration 0029 hasn't run
 *  yet — the message says so instead of a generic failure. Turning
 *  guest mode OFF only hides NEW guest entry (marketing + login);
 *  existing guest sessions keep working and are pushed to activate,
 *  because kicking them would orphan their chat. */
export async function updateGuestMode(
  adminId: string,
  enabled: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireSuperAdmin(adminId);
    const { error } = await svc()
      .from("branding")
      .upsert({ id: 1, guest_mode_enabled: enabled });
    if (error) {
      if (error.message.includes("guest_mode_enabled")) {
        return {
          ok: false,
          error: "Migration 0029 hasn't been run yet — run it in the SQL Editor, then try again.",
        };
      }
      return { ok: false, error: "Could not save guest mode" };
    }
    await audit(adminId, "branding.guest_mode", enabled ? "on" : "off");
    revalidateSection("/admin/branding");
    return { ok: true };
  } catch {
    return { ok: false, error: "Not authorized — only the super admin can change guest mode" };
  }
}

/** Super-admin-only: flip the marketing page switch. Same shape and
 *  guards as updateGuestMode (missing column -> run-0030 message).
 *  OFF sends every guest straight to /login; signed-in players
 *  still land in /app, so this never locks a player out. */
export async function updateMarketingPage(
  adminId: string,
  enabled: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireSuperAdmin(adminId);
    const { error } = await svc()
      .from("branding")
      .upsert({ id: 1, marketing_page_enabled: enabled });
    if (error) {
      if (error.message.includes("marketing_page_enabled")) {
        return {
          ok: false,
          error: "Migration 0030 hasn't been run yet — run it in the SQL Editor, then try again.",
        };
      }
      return { ok: false, error: "Could not save marketing page setting" };
    }
    await audit(adminId, "branding.marketing_page", enabled ? "on" : "off");
    revalidateSection("/admin/branding");
    return { ok: true };
  } catch {
    return { ok: false, error: "Not authorized — only the super admin can change the marketing page" };
  }
}

/** Super-admin-only: flip the email/password sign-up switch. Same
 *  shape and guards as updateGuestMode (missing column -> run-0041
 *  message). OFF hides the "Create account" email form/link on the
 *  player sign-in page; Continue with Google, guest entry and
 *  existing email sign-in keep working, so nobody is locked out. */
export async function updateEmailSignup(
  adminId: string,
  enabled: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireSuperAdmin(adminId);
    const { error } = await svc()
      .from("branding")
      .upsert({ id: 1, email_signup_enabled: enabled });
    if (error) {
      if (error.message.includes("email_signup_enabled")) {
        return {
          ok: false,
          error: "Migration 0041 hasn't been run yet — run it in the SQL Editor, then try again.",
        };
      }
      return { ok: false, error: "Could not save email sign-up setting" };
    }
    await audit(adminId, "branding.email_signup", enabled ? "on" : "off");
    revalidateSection("/admin/branding");
    return { ok: true };
  } catch {
    return { ok: false, error: "Not authorized — only the super admin can change email sign-up" };
  }
}

/** Admin: pick the player chat bubble colour. Applies to player
 *  message bubbles on the player site AND the admin site. Only ids
 *  from the professional palette are accepted; a missing column
 *  means migration 0042 hasn't run yet. */
export async function updateChatBubbleColor(
  adminId: string,
  colorId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireAdmin(adminId);
    if (!isBubbleColorId(colorId)) {
      return { ok: false, error: "Pick a colour from the list" };
    }
    const { error } = await svc()
      .from("branding")
      .upsert({ id: 1, chat_bubble_color: colorId });
    if (error) {
      if (error.message.includes("chat_bubble_color")) {
        return {
          ok: false,
          error:
            "Migration 0042 hasn't been run yet. Run this in the Supabase SQL Editor, then try again: alter table public.branding add column if not exists chat_bubble_color text not null default 'gold';",
        };
      }
      return { ok: false, error: "Could not save bubble colour" };
    }
    await audit(adminId, "branding.chat_bubble_color", colorId);
    revalidateSection("/admin/branding");
    revalidatePath("/admin");
    revalidatePath("/app/chat");
    return { ok: true };
  } catch {
    return { ok: false, error: "Not authorized — only an admin can change the bubble colour" };
  }
}

/** Admin: pick the site theme colour. Every gold accent on the
 *  admin AND player sides changes to it (CSS variables, applied
 *  live via realtime + cache). Only ids from the professional
 *  palette are accepted; a missing column means migration 0044
 *  hasn't run yet. */
export async function updateThemeColor(
  adminId: string,
  colorId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireAdmin(adminId);
    if (!isThemeColorId(colorId)) {
      return { ok: false, error: "Pick a colour from the list" };
    }
    const { error } = await svc()
      .from("branding")
      .upsert({ id: 1, theme_color: colorId });
    if (error) {
      if (error.message.includes("theme_color")) {
        return {
          ok: false,
          error:
            "Migration 0044 hasn't been run yet. Run this in the Supabase SQL Editor, then try again: alter table public.branding add column if not exists theme_color text not null default 'gold';",
        };
      }
      return { ok: false, error: "Could not save theme colour" };
    }
    await audit(adminId, "branding.theme_color", colorId);
    revalidateSection("/admin/branding");
    return { ok: true };
  } catch {
    return { ok: false, error: "Not authorized — only an admin can change the theme colour" };
  }
}

/** Latest Spin & Win results for the Branding page (fail-soft
 *  pre-migration 0045: empty list, no crash). */
async function recentSpinWins(): Promise<BrandingRow["recentSpins"]> {
  try {
    const { data, error } = await svc()
      .from("spin_wins")
      .select("prize_label, created_at, players(display_name)")
      .order("created_at", { ascending: false })
      .limit(10);
    if (error || !data) return [];
    return (data as Array<Record<string, unknown>>).map((r) => {
      const player = r.players as { display_name?: string } | null;
      return {
        playerName: player?.display_name ?? "Player",
        prizeLabel: (r.prize_label as string) ?? "",
        createdAt: (r.created_at as string) ?? "",
      };
    });
  } catch {
    return [];
  }
}

/** Admin: edit Spin & Win prizes, one per line "Label | weight".
 *  Plain errors where Save was pressed; missing column means
 *  migration 0045 hasn't run yet. */
export async function updateSpinPrizes(
  adminId: string,
  text: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireAdmin(adminId);
    const parsed = parseSpinPrizesText(
      z.string().trim().min(1).max(2000).parse(text),
    );
    if ("error" in parsed) return { ok: false, error: parsed.error };
    const { error } = await svc()
      .from("branding")
      .upsert({ id: 1, spin_prizes: parsed.prizes });
    if (error) {
      if (error.message.includes("spin_prizes")) {
        return {
          ok: false,
          error:
            "Migration 0045 hasn't been run yet. Run the Spin & Win SQL in the Supabase SQL Editor, then try again.",
        };
      }
      return { ok: false, error: "Could not save spin prizes" };
    }
    await audit(adminId, "branding.spin_prizes", `${parsed.prizes.length} prizes`);
    revalidateSection("/admin/branding");
    revalidatePath("/app/spin");
    return { ok: true };
  } catch {
    return { ok: false, error: "Not authorized — only an admin can change spin prizes" };
  }
}

const contactChannelSchema = z.object({
  value: z.string().trim().max(300),
  enabled: z.boolean(),
});

const contactLinksSchema = z.object({
  whatsapp: contactChannelSchema,
  facebook: contactChannelSchema,
  telegram: contactChannelSchema,
});

/** Admin: floating contact buttons (WhatsApp / Facebook page /
 *  Telegram). Each channel has its own link/number and on/off
 *  toggle; empty or off means no button on the player site.
 *  Plain validation errors at Save; missing columns mean
 *  migration 0046 hasn't run yet. */
export async function updateContactLinks(
  adminId: string,
  input: z.input<typeof contactLinksSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireAdmin(adminId);
    const parsed = contactLinksSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: "Check the contact links and try again" };
    }
    const links = parsed.data;
    for (const id of ["whatsapp", "facebook", "telegram"] as const) {
      const error = validateContactValue(id, links[id].value);
      if (error) return { ok: false, error };
    }
    const { error } = await svc()
      .from("branding")
      .upsert({
        id: 1,
        whatsapp_link: links.whatsapp.value || null,
        whatsapp_enabled: links.whatsapp.enabled,
        facebook_link: links.facebook.value || null,
        facebook_enabled: links.facebook.enabled,
        telegram_link: links.telegram.value || null,
        telegram_enabled: links.telegram.enabled,
      });
    if (error) {
      if (
        error.message.includes("whatsapp_link") ||
        error.message.includes("facebook_link") ||
        error.message.includes("telegram_link")
      ) {
        return {
          ok: false,
          error:
            "Migration 0046 hasn't been run yet. Run the contact buttons SQL in the Supabase SQL Editor, then try again.",
        };
      }
      return { ok: false, error: "Could not save contact buttons" };
    }
    await audit(adminId, "branding.contact_links");
    revalidateSection("/admin/branding");
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Not authorized — only an admin can change contact buttons",
    };
  }
}

/** Admin: player-home hero (promo ticker, rotating headlines,
 *  bottom ticker, hero sound + mute default). Add-more lines,
 *  exact text; plain validation errors at Save; missing column
 *  means migration 0048 hasn't run yet. */
export async function updateHeroConfig(
  adminId: string,
  input: HeroConfig,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await requireAdmin(adminId);
    const validated = validateHeroConfig(input);
    if (!validated.ok) return validated;
    const { error } = await svc()
      .from("branding")
      .upsert({ id: 1, hero_config: validated.config });
    if (error) {
      if (error.message.includes("hero_config")) {
        return {
          ok: false,
          error:
            "Migration 0048 hasn't been run yet. Run the hero SQL in the Supabase SQL Editor, then try again.",
        };
      }
      return { ok: false, error: "Could not save hero settings" };
    }
    await audit(adminId, "branding.hero");
    revalidateSection("/admin/branding");
    revalidatePath("/app");
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Not authorized — only an admin can change hero settings",
    };
  }
}

const brandingSchema = z.object({
  brandName: z.string().trim().min(1).max(60),
  signinHeading: z.string().trim().min(1).max(80),
  signinSubtext: z.string().trim().max(160),
});

export async function updateBranding(
  adminId: string,
  input: z.input<typeof brandingSchema>,
): Promise<void> {
  await requireAdmin(adminId);
  const b = brandingSchema.parse(input);
  const { error } = await svc().from("branding").upsert({
    id: 1,
    brand_name: b.brandName,
    signin_heading: b.signinHeading,
    signin_subtext: b.signinSubtext,
  });
  if (error) throw new Error("Could not save branding");
  await audit(adminId, "branding.update");
  revalidateSection("/admin/branding");
}

/** Upload the brand logo to the public brand-logos bucket. Returns its public URL. */
export async function uploadBrandLogo(
  adminId: string,
  formData: FormData,
): Promise<{ url: string }> {
  await requireAdmin(adminId);
  const file = formData.get("file");
  if (!(file instanceof File)) throw new Error("No file provided");
  const validated = await validateImageFile(file, MAX_UPLOAD_BYTES);
  const path = `logo.${validated.extension}`;
  const { error: uploadError } = await svc()
    .storage.from("brand-logos")
    .upload(path, validated.bytes, { contentType: validated.contentType, upsert: true });
  if (uploadError) throw new Error("Could not upload logo");

  await svc().from("branding").upsert({ id: 1, logo_path: path });
  await audit(adminId, "branding.upload_logo");
  revalidateSection("/admin/branding");
  return { url: publicUrl("brand-logos", path) };
}

/** Remove the brand logo: clears the branding row's logo path (the
 *  sign-in screen and app header fall back to the default mark) and
 *  deletes the stored file when one is recorded. Idempotent — removing
 *  when no logo is set still succeeds. Returns instead of throwing so
 *  the editor shows the real message (React #441). */
export async function removeBrandLogo(
  adminId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin(adminId);
  try {
    const { data: row } = await svc()
      .from("branding")
      .select("logo_path")
      .eq("id", 1)
      .maybeSingle();
    const path = (row as { logo_path: string | null } | null)?.logo_path;
    if (path) {
      // A missing file is fine — the path clearing below is what
      // matters for display; an orphaned file is harmless.
      await svc().storage.from("brand-logos").remove([path]);
    }
    const { error } = await svc()
      .from("branding")
      .update({ logo_path: null })
      .eq("id", 1);
    if (error) return { ok: false, error: "Could not remove logo" };
    await audit(adminId, "branding.remove_logo");
    revalidateSection("/admin/branding");
    return { ok: true };
  } catch {
    return { ok: false, error: "Could not remove logo" };
  }
}

/* ── Sheet Log ─────────────────────────────────────────────────────────── */

/**
 * Sheet Log rows: the permanent created/deleted account log
 * (account_events, migration 0034), newest first.
 *
 * - Period filter (user, 2026-12-23): only events inside the window
 *   are fetched, so the log stays short at any scale. null = all time.
 * - Player search (user, 2026-12-23): searching a player name shows
 *   EVERY account they created and every account deleted, across all
 *   time — the period filter is ignored while searching.
 * - Pre-0034 fallback: the events table does not exist yet, so rows
 *   derive from current game_accounts (created only; deletions were
 *   never recorded and cannot be shown until the migration runs).
 */
export async function getSheetLog(
  periodDays?: number | null,
  search?: string,
): Promise<SheetLogRow[]> {
  const me = await requireSessionAdmin();
  // Super admin controls Sheet Log access per agent (user,
  // 2026-12-23): agents need the sheet_log grant, default off.
  if (me.role !== "super_admin" && !me.permissions.sheet_log) return [];
  const client = svc();
  const q = search?.trim();
  const cutoff =
    !q && periodDays && periodDays > 0
      ? new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

  type EventRow = {
    id: string;
    player_name: string;
    player_email: string | null;
    game_id: string | null;
    game_name: string;
    username: string;
    event: "created" | "deleted";
    created_at: string;
  };
  const events: EventRow[] = [];
  let eventsAvailable = true;
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    let query = client
      .from("account_events")
      .select(
        "id, player_name, player_email, game_id, game_name, username, event, created_at",
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (cutoff) query = query.gte("created_at", cutoff);
    if (q) {
      const pattern = `%${escapeLikePattern(q)}%`;
      query = query.or(
        `player_name.ilike.${pattern},player_email.ilike.${pattern},username.ilike.${pattern},game_name.ilike.${pattern}`,
      );
    }
    const { data: page, error } = await query.range(offset, offset + PAGE - 1);
    if (error) {
      eventsAvailable = false;
      break;
    }
    const rows = (page ?? []) as EventRow[];
    events.push(...rows);
    if (rows.length < PAGE) break;
  }

  if (eventsAvailable) {
    if (events.length === 0) return [];
    // Current status for created rows (creating/active); a created
    // account that no longer exists shows plain "Created", and the
    // deletion itself is its own row.
    const usernames = [...new Set(events.map((e) => e.username))];
    const statusMap = new Map<string, "creating" | "active">();
    for (let i = 0; i < usernames.length; i += 500) {
      const { data } = await client
        .from("game_accounts")
        .select("username, game_id, status")
        .in("username", usernames.slice(i, i + 500));
      for (const a of ((data ?? []) as Array<{
        username: string;
        game_id: string;
        status: "creating" | "active";
      }>)) {
        statusMap.set(`${a.game_id}:${a.username}`, a.status);
      }
    }
    return events.map((e) => ({
      accountId: e.id,
      username: e.username,
      playerName: e.player_name,
      playerEmail:
        me.role === "super_admin" ? e.player_email : maskEmail(e.player_email),
      gameName: e.game_name,
      event: e.event,
      status:
        e.event === "deleted"
          ? "deleted"
          : (statusMap.get(`${e.game_id}:${e.username}`) ?? "created"),
      createdAt: e.created_at,
    }));
  }

  // Pre-0034 fallback: current accounts only, period/search applied.
  type AccountRow = {
    id: string;
    username: string;
    player_id: string;
    game_id: string;
    status: string;
    created_at: string;
  };
  const list: AccountRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    let query = client
      .from("game_accounts")
      .select("id, username, player_id, game_id, status, created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });
    if (cutoff) query = query.gte("created_at", cutoff);
    const { data: page } = await query.range(offset, offset + PAGE - 1);
    const rows = (page ?? []) as AccountRow[];
    list.push(...rows);
    if (rows.length < PAGE) break;
  }
  if (list.length === 0) return [];

  const playerIds = [...new Set(list.map((a) => a.player_id))];
  const gameIds = [...new Set(list.map((a) => a.game_id))];

  const fetchInChunks = async <T>(
    table: string,
    columns: string,
    ids: string[],
  ): Promise<T[]> => {
    const out: T[] = [];
    for (let i = 0; i < ids.length; i += 500) {
      const { data } = await client
        .from(table)
        .select(columns)
        .in("id", ids.slice(i, i + 500));
      out.push(...((data ?? []) as T[]));
    }
    return out;
  };

  const [players, games] = await Promise.all([
    fetchInChunks<{ id: string; display_name: string; email: string | null }>(
      "players",
      "id, display_name, email",
      playerIds,
    ),
    fetchInChunks<{ id: string; name: string }>("games", "id, name", gameIds),
  ]);

  const playerMap = new Map(players.map((p) => [p.id, p] as const));
  const gameMap = new Map(games.map((g) => [g.id, g.name] as const));

  const rows: SheetLogRow[] = list.map((a) => {
    const p = playerMap.get(a.player_id);
    return {
      accountId: a.id,
      username: a.username,
      playerName: p?.display_name ?? "—",
      playerEmail:
        me.role === "super_admin"
          ? (p?.email ?? null)
          : maskEmail(p?.email ?? null),
      gameName: gameMap.get(a.game_id) ?? a.game_id,
      event: "created" as const,
      status: a.status as "creating" | "active",
      createdAt: a.created_at,
    };
  });
  if (!q) return rows;
  const needle = q.toLowerCase();
  return rows.filter(
    (r) =>
      r.playerName.toLowerCase().includes(needle) ||
      (r.playerEmail ?? "").toLowerCase().includes(needle) ||
      r.gameName.toLowerCase().includes(needle) ||
      r.username.toLowerCase().includes(needle),
  );
}

/* ── Agent Management (super-admin only) ───────────────────────────────── */
/* These actions return {ok, error} instead of throwing user-facing
 * errors: production redacts thrown server-action messages, which
 * reached the agents page as "Minified React error #441" (2026-12-22). */

export async function getAgents(adminId: string): Promise<AgentRow[]> {
  await requireSuperAdmin(adminId);
  const { data } = await svc()
    .from("admin_users")
    .select("id, email, display_name, role, is_active, created_at, permissions")
    .order("created_at", { ascending: true });
  return ((data ?? []) as Array<{
    id: string;
    email: string;
    display_name: string | null;
    role: string;
    is_active: boolean;
    created_at: string;
    permissions: unknown;
  }>).map((a) => ({
    id: a.id,
    email: a.email,
    displayName: a.display_name || a.email,
    role: a.role as AdminRole,
    isActive: a.is_active,
    createdAt: a.created_at,
    permissions: parsePermissions(a.permissions, a.role as AdminRole),
  }));
}

const createAgentSchema = z.object({
  email: z.email("Enter a valid email"),
  password: z.string().min(8, "Temporary password must be at least 8 characters"),
  displayName: z.string().trim().min(1).max(80),
});

export async function createAgent(
  adminId: string,
  input: z.input<typeof createAgentSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperAdmin(adminId);
  const parsed = createAgentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid agent details",
    };
  }
  const { email, password, displayName } = parsed.data;
  const client = svc();

  // Email already registered? Three cases (user hit this 2026-12-24
  // creating "Danish" while a PLAYER with that email existed):
  // 1. Already an agent -> say so plainly.
  // 2. Existing player -> promote that same login to agent (dual
  //    identity like Bilal): set the temporary password on it and add
  //    the admin row. Deleting the user instead would cascade away
  //    the player's accounts and chat.
  // 3. Nobody -> create fresh below.
  const { data: existingAgent } = await client
    .from("admin_users")
    .select("id")
    .ilike("email", email)
    .maybeSingle();
  if (existingAgent) {
    return {
      ok: false,
      error: "An agent with this email already exists — see the list below.",
    };
  }
  const { data: existingPlayer } = await client
    .from("players")
    .select("id")
    .ilike("email", email)
    .maybeSingle();
  const promoteExisting = async (
    userId: string,
    note: string,
  ): Promise<{ ok: true } | { ok: false; error: string }> => {
    const { error: pwError } = await client.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
      user_metadata: { display_name: displayName, is_staff: true },
    });
    if (pwError) {
      return { ok: false, error: "Could not set the agent password — try again" };
    }
    const { error: promoteError } = await client.from("admin_users").insert({
      id: userId,
      email,
      display_name: displayName,
      role: "agent",
      is_active: true,
    });
    if (promoteError) {
      return {
        ok: false,
        error: "An agent with this email already exists — see the list below.",
      };
    }
    await audit(adminId, "agents.create", `${email} (${note})`);
    revalidateSection("/admin/agents");
    return { ok: true };
  };
  if (existingPlayer) {
    return promoteExisting(
      (existingPlayer as { id: string }).id,
      "promoted player",
    );
  }

  const { data: created, error: createError } = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName, is_staff: true },
  });
  if (createError || !created.user) {
    // Orphan auth user: registered in Auth but no players/admin_users
    // row (deleted player row, abandoned signup). Find it by email
    // and promote it instead of surfacing "already registered".
    if (createError?.message?.toLowerCase().includes("already")) {
      for (let page = 1; page <= 20; page++) {
        const { data: listed, error: listError } =
          await client.auth.admin.listUsers({ page, perPage: 1000 });
        if (listError || !listed?.users?.length) break;
        const match = listed.users.find(
          (u) => u.email?.toLowerCase() === email.toLowerCase(),
        );
        if (match) return promoteExisting(match.id, "promoted orphan login");
        if (listed.users.length < 1000) break;
      }
    }
    return {
      ok: false,
      error: createError?.message ?? "Could not create agent account",
    };
  }

  const { error: insertError } = await client.from("admin_users").insert({
    id: created.user.id,
    email,
    display_name: displayName,
    role: "agent",
    is_active: true,
  });
  if (insertError) {
    // Avoid an orphaned auth user.
    await client.auth.admin.deleteUser(created.user.id);
    return { ok: false, error: "Could not register agent — try again" };
  }
  await audit(adminId, "agents.create", email);
  revalidateSection("/admin/agents");
  return { ok: true };
}

const updateAgentSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string().trim().min(1).max(80),
  password: z
    .string()
    .min(8, "New password must be at least 8 characters")
    .optional()
    .or(z.literal("")),
});

export async function updateAgent(
  adminId: string,
  input: z.input<typeof updateAgentSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperAdmin(adminId);
  const parsed = updateAgentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid agent details",
    };
  }
  const { id, displayName, password } = parsed.data;
  const client = svc();

  if (id === adminId) {
    return { ok: false, error: "You cannot edit your own account here" };
  }

  if (password) {
    const { error } = await client.auth.admin.updateUserById(id, { password });
    if (error) {
      return { ok: false, error: error.message || "Could not change password" };
    }
  }
  const { error } = await client
    .from("admin_users")
    .update({ display_name: displayName })
    .eq("id", id);
  if (error) return { ok: false, error: "Could not update agent" };
  await audit(adminId, "agents.update", id);
  revalidateSection("/admin/agents");
  return { ok: true };
}

export async function toggleAgentActive(
  adminId: string,
  targetId: string,
  isActive: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperAdmin(adminId);
  if (
    !z.string().uuid().safeParse(targetId).success ||
    !z.boolean().safeParse(isActive).success
  ) {
    return { ok: false, error: "Invalid request" };
  }
  if (targetId === adminId) {
    return { ok: false, error: "You cannot disable your own account" };
  }
  const { error } = await svc()
    .from("admin_users")
    .update({ is_active: isActive })
    .eq("id", targetId);
  if (error) return { ok: false, error: "Could not change agent status" };
  await audit(adminId, isActive ? "agents.enable" : "agents.disable", targetId);
  revalidateSection("/admin/agents");
  return { ok: true };
}

const permissionsSchema = z.object({
  player_block: z.boolean(),
  chat_clear: z.boolean(),
  player_delete: z.boolean(),
  shortcuts_manage: z.boolean(),
  // Optional so a stale client bundle saving permissions does not
  // fail validation; the current UI always sends it explicitly.
  password_reset: z.boolean().optional().default(false),
  sheet_log: z.boolean().optional().default(false),
  sheet_log_export: z.boolean().optional().default(false),
});

/** Super admin grants/revokes an AGENT's moderation permissions. */
export async function setAgentPermissions(
  adminId: string,
  targetId: string,
  perms: z.input<typeof permissionsSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireSuperAdmin(adminId);
  if (!z.string().uuid().safeParse(targetId).success) {
    return { ok: false, error: "Invalid request" };
  }
  if (targetId === adminId) {
    return { ok: false, error: "Super admin always has all permissions" };
  }
  const parsedPerms = permissionsSchema.safeParse(perms);
  if (!parsedPerms.success) {
    return { ok: false, error: "Invalid permissions" };
  }
  const parsed = parsedPerms.data;
  const client = svc();
  const { data: target } = await client
    .from("admin_users")
    .select("role")
    .eq("id", targetId)
    .single();
  if (!target || target.role !== "agent") {
    return { ok: false, error: "Permissions can only be set for agents" };
  }
  const { error } = await client
    .from("admin_users")
    .update({ permissions: parsed })
    .eq("id", targetId);
  if (error) return { ok: false, error: "Could not save permissions" };
  await audit(adminId, "agents.permissions", `${targetId}:${JSON.stringify(parsed)}`);
  revalidateSection("/admin/agents");
  return { ok: true };
}

/* ── Player moderation (Build 43 — permission-gated) ───────────────────── */

/** Block or unblock a player. Blocked players are locked out of the app. */
export async function setPlayerBlocked(
  adminId: string,
  playerId: string,
  blocked: boolean,
): Promise<void> {
  await requirePermission(adminId, "player_block");
  z.string().uuid().parse(playerId);
  z.boolean().parse(blocked);
  const client = svc();
  const { data: target } = await client
    .from("players")
    .select("display_name")
    .eq("id", playerId)
    .single();
  const targetName =
    (target as { display_name: string | null } | null)?.display_name ??
    "Player";
  const { error } = await client
    .from("players")
    .update(
      blocked
        ? {
            is_blocked: true,
            blocked_at: new Date().toISOString(),
            blocked_by: adminId,
            is_online: false,
          }
        : { is_blocked: false, blocked_at: null, blocked_by: null },
    )
    .eq("id", playerId);
  if (error) throw new Error("Could not update player");
  await audit(adminId, blocked ? "player.block" : "player.unblock", playerId);
  await alertSuperAdmin({
    actorId: adminId,
    kind: blocked ? "player_blocked" : "player_unblocked",
    playerId,
    playerName: targetName,
    verb: blocked ? "blocked" : "unblocked",
  });
}

/**
 * Portal sign-in password reset for a registered player (player
 * detail panel). Super admin always; agents only with the
 * password_reset grant (user rule 2026-12-23 — agents had no reset
 * option at all). Guests have no password, so the action refuses
 * them. The same auth account backs the player app and the admin
 * app, so one reset fixes both sign-ins. Returns {ok, error}
 * (never throws) so the panel can show the outcome inline. The new
 * password is hashed by Supabase Auth; it is never stored anywhere
 * else. Audited as player.password_reset (best-effort).
 */
export async function resetPlayerPassword(
  adminId: string,
  playerId: string,
  password: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    await requirePermission(adminId, "password_reset");
  } catch {
    return { ok: false, error: "Not authorized" };
  }
  const parsed = z
    .object({
      playerId: z.string().uuid(),
      password: z.string().min(6, "Password must be at least 6 characters"),
    })
    .safeParse({ playerId, password });
  if (!parsed.success) {
    return { ok: false, error: "Password must be at least 6 characters" };
  }
  const client = svc();
  const { data: target } = await client
    .from("players")
    .select("id, email")
    .eq("id", playerId)
    .single();
  if (!target) return { ok: false, error: "Player not found" };
  if ((target as { email: string | null }).email === null) {
    return { ok: false, error: "Guest accounts have no password to reset" };
  }
  const { error } = await client.auth.admin.updateUserById(playerId, {
    password,
  });
  if (error) return { ok: false, error: "Could not update password" };
  await audit(adminId, "player.password_reset", playerId);
  return { ok: true };
}

/* ── Screenshot storage lifecycle (v2 Phase 1, audit H7) ─────────────── */

/**
 * User decision (2026-10-24): EVERY screenshot — deposit proofs and chat
 * images alike — is deleted 30 days after its owning event (deposit
 * decision / message share). Clearing a chat deletes its screenshots
 * IMMEDIATELY, both kinds, from storage and from the database references.
 * Sharp edge, recorded deliberately: clearing a player who has a PENDING
 * deposit deletes that deposit AND its proof too (2026-12-27: clear
 * history removes everything except the player account itself). That
 * is the user's explicit instruction, not an oversight — do not "fix"
 * it back.
 */
const SCREENSHOT_RETENTION_DAYS = 30;
const STORAGE_REMOVE_CHUNK = 100;

function retentionCutoffIso(): string {
  return new Date(
    Date.now() - SCREENSHOT_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
}

/** screenshot_path values out of chat shot-message bodies. */
function shotPaths(rows: Array<{ body: unknown }>): string[] {
  const out: string[] = [];
  for (const row of rows ?? []) {
    const body = row.body as { screenshot_path?: unknown } | null;
    if (body && typeof body.screenshot_path === "string" && body.screenshot_path) {
      out.push(body.screenshot_path);
    }
  }
  return out;
}

/**
 * Best-effort batch removal from the private screenshots bucket. Never
 * throws: a money/user action must not fail because cleanup failed —
 * leftovers are caught by the next sweep. Returns the paths actually
 * removed, so callers null only references that are really gone.
 */
async function removeScreenshotObjects(paths: string[]): Promise<string[]> {
  const unique = [...new Set(paths.filter((p) => p.length > 0))];
  if (unique.length === 0) return [];
  const client = svc();
  const removed: string[] = [];
  for (let i = 0; i < unique.length; i += STORAGE_REMOVE_CHUNK) {
    const chunk = unique.slice(i, i + STORAGE_REMOVE_CHUNK);
    const { error } = await client.storage.from("screenshots").remove(chunk);
    if (!error) removed.push(...chunk);
  }
  return removed;
}

/**
 * Deletes screenshots of deposits decided more than 30 days ago and nulls
 * their deposit references. Pending deposits are NEVER touched here.
 * Bounded: one batch per call; the manual sweep loops. Returns the number
 * of screenshots deleted.
 */
async function sweepDecidedDepositScreenshots(batchSize = 500): Promise<number> {
  const client = svc();
  const { data: rows } = await client
    .from("deposits")
    .select("id, screenshot_path")
    .in("status", ["approved", "rejected"])
    .lt("decided_at", retentionCutoffIso())
    .not("screenshot_path", "is", null)
    .limit(batchSize);
  const list = (rows ?? []) as Array<{ id: string; screenshot_path: string }>;
  if (list.length === 0) return 0;
  const removed = await removeScreenshotObjects(
    list.map((d) => d.screenshot_path),
  );
  if (removed.length === 0) return 0;
  const removedSet = new Set(removed);
  const ids = list
    .filter((d) => removedSet.has(d.screenshot_path))
    .map((d) => d.id);
  if (ids.length > 0) {
    await client
      .from("deposits")
      .update({ screenshot_path: null })
      .in("id", ids);
  }
  return removed.length;
}

/**
 * Deletes objects of shot messages shared more than 30 days ago, EXCEPT
 * paths still referenced by a deposit row — those belong to the deposit
 * sweep, so a pending deposit's proof survives its chat message aging out.
 * The message rows stay (caption intact); only the image goes — both chat
 * UIs already render a placeholder for a missing screenshot. Bounded: one
 * batch per call. Returns the number of screenshots deleted.
 */
async function sweepOldChatScreenshots(batchSize = 200): Promise<number> {
  const client = svc();
  const { data: rows } = await client
    .from("chat_messages")
    .select("body")
    .eq("kind", "shot")
    .lt("created_at", retentionCutoffIso())
    .limit(batchSize);
  const paths = shotPaths((rows ?? []) as Array<{ body: unknown }>);
  if (paths.length === 0) return 0;
  const { data: owned } = await client
    .from("deposits")
    .select("screenshot_path")
    .in("screenshot_path", paths);
  const ownedSet = new Set(
    ((owned ?? []) as Array<{ screenshot_path: string }>).map(
      (d) => d.screenshot_path,
    ),
  );
  const free = paths.filter((p) => !ownedSet.has(p));
  const removed = await removeScreenshotObjects(free);
  return removed.length;
}

/**
 * Retention sweep after a deposit decision. Best-effort by design: a sweep
 * failure must never fail the decision itself — the next decision or the
 * manual sweep retries.
 */
async function sweepScreenshotRetentionBestEffort(): Promise<void> {
  try {
    await sweepDecidedDepositScreenshots(500);
    await sweepOldChatScreenshots(200);
  } catch {
    // Next decision / manual sweep retries.
  }
}

/**
 * Objects in the screenshots bucket with no live reference (left behind by
 * pre-fix clears/deletes, when rows were removed but objects were not).
 * Bucket layout: every upload lives under its owner's id folder
 * (`<playerId>/<uuid>.<ext>`), so root entries without a "." are folders
 * and entries with one are stray root files. List order is by name, so a
 * capped run still makes progress: deleted orphans are gone on re-run.
 */
async function findOrphanScreenshotPaths(
  cap: number,
): Promise<{ paths: string[]; capped: boolean }> {
  const client = svc();
  const referenced = new Set<string>();
  for (let offset = 0; ; offset += 1000) {
    const { data } = await client
      .from("deposits")
      .select("screenshot_path")
      .not("screenshot_path", "is", null)
      .range(offset, offset + 999);
    const rows = (data ?? []) as Array<{ screenshot_path: string }>;
    for (const r of rows) referenced.add(r.screenshot_path);
    if (rows.length < 1000) break;
  }
  for (let offset = 0; ; offset += 1000) {
    const { data } = await client
      .from("chat_messages")
      .select("body")
      .eq("kind", "shot")
      .range(offset, offset + 999);
    const rows = (data ?? []) as Array<{ body: unknown }>;
    for (const path of shotPaths(rows)) referenced.add(path);
    if (rows.length < 1000) break;
  }
  const orphans: string[] = [];
  let capped = false;
  for (let rootOffset = 0; !capped; rootOffset += 100) {
    const { data: root } = await client.storage
      .from("screenshots")
      .list("", { limit: 100, offset: rootOffset });
    const entries = (root ?? []) as Array<{ name: string }>;
    if (entries.length === 0) break;
    for (const entry of entries) {
      if (!entry.name) continue;
      if (entry.name.includes(".")) {
        if (!referenced.has(entry.name)) orphans.push(entry.name);
        continue;
      }
      for (let offset = 0; !capped; offset += 100) {
        const { data: files } = await client.storage
          .from("screenshots")
          .list(entry.name, { limit: 100, offset });
        const names = (files ?? []).map((f) => f.name).filter(Boolean);
        for (const name of names) {
          const path = `${entry.name}/${name}`;
          if (!referenced.has(path)) orphans.push(path);
          if (orphans.length >= cap) {
            capped = true;
            break;
          }
        }
        if (names.length < 100) break;
      }
      if (capped) break;
    }
    if (entries.length < 100) break;
  }
  return { paths: orphans, capped };
}

/**
 * Manual storage cleanup (super-admin only, Storage page): retention
 * sweeps looped to completion plus the orphan diff. Reports counts and
 * whether a cap stopped the run early (run again to continue).
 */
export async function runStorageCleanup(adminId: string): Promise<{
  decided: number;
  chat: number;
  orphans: number;
  capped: boolean;
}> {
  await requireSuperAdmin(adminId);
  let decided = 0;
  let chat = 0;
  let capped = false;
  for (let i = 0; i < 20; i++) {
    const n = await sweepDecidedDepositScreenshots(1000);
    decided += n;
    if (n < 1000) break;
    if (i === 19) capped = true;
  }
  for (let i = 0; i < 20; i++) {
    const n = await sweepOldChatScreenshots(500);
    chat += n;
    if (n < 500) break;
    if (i === 19) capped = true;
  }
  const { paths, capped: orphanCapped } =
    await findOrphanScreenshotPaths(1000);
  if (orphanCapped) capped = true;
  const removed = await removeScreenshotObjects(paths);
  await audit(
    adminId,
    "storage.cleanup",
    `decided=${decided} chat=${chat} orphans=${removed.length} capped=${capped}`,
  );
  return { decided, chat, orphans: removed.length, capped };
}

/**
 * Clear a player's history (user rule, 2026-12-27): EVERYTHING goes —
 * chat messages (incl. account cards), game accounts, deposits and
 * their screenshots, notifications, promotion history, tags and notes.
 * Only the player account itself remains (login, profile, device /
 * notification setup), plus the audit trail: the audit_log entry, the
 * super-admin alert and the Sheet Log account_events deleted rows.
 *
 * Full clear (no olderThanDays) wipes all of it. A partial clear only
 * deletes rows OLDER than the cutoff — recent chat, accounts and
 * deposits stay, exactly as the confirmation wording promises.
 *
 * The deletes are separate statements (no cross-table transaction via
 * PostgREST), so each one is checked and a failure throws a plain
 * error the panel shows; re-running clear finishes whatever is left
 * because every delete is scoped to this player and idempotent.
 */
export async function clearPlayerChat(
  adminId: string,
  playerId: string,
  olderThanDays?: number,
): Promise<void> {
  await requirePermission(adminId, "chat_clear");
  z.string().uuid().parse(playerId);
  const days =
    olderThanDays === undefined
      ? undefined
      : z.number().int().min(1).max(3650).parse(olderThanDays);
  const cutoff =
    days === undefined
      ? null
      : new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const client = svc();
  const { data: target } = await client
    .from("players")
    .select("display_name")
    .eq("id", playerId)
    .single();
  const targetName =
    (target as { display_name: string | null } | null)?.display_name ??
    "Player";

  // Screenshot paths in scope FIRST (audit H7, user decision
  // 2026-10-24): the rows are about to disappear, and with them the
  // only record of which objects to delete. Both sources: chat shot
  // messages AND deposit rows (a deposit proof may have no chat shot,
  // and the deposit row itself is deleted by this clear now).
  let shotQuery = client
    .from("chat_messages")
    .select("body")
    .eq("player_id", playerId)
    .eq("kind", "shot");
  let depositShotQuery = client
    .from("deposits")
    .select("screenshot_path")
    .eq("player_id", playerId)
    .not("screenshot_path", "is", null);
  if (cutoff) {
    shotQuery = shotQuery.lt("created_at", cutoff);
    depositShotQuery = depositShotQuery.lt("created_at", cutoff);
  }
  const [{ data: shots }, { data: depositShots }] = await Promise.all([
    shotQuery,
    depositShotQuery,
  ]);
  const paths = [
    ...shotPaths((shots ?? []) as Array<{ body: unknown }>),
    ...((depositShots ?? []) as Array<{ screenshot_path: string | null }>)
      .map((d) => d.screenshot_path)
      .filter((p): p is string => typeof p === "string" && p.length > 0),
  ];

  // Sheet Log deleted events BEFORE the game-account rows go — the
  // log is the permanent record that these accounts existed.
  const accountsCleared = await logPlayerAccountsDeleted(client, playerId, {
    createdBefore: cutoff ?? undefined,
  });

  // Every history table, scoped to this player (+ cutoff on partial).
  // promotion_recipients may not exist pre-migration 0039 — that one
  // delete fails soft, the rest are core schema and must succeed.
  const historyTables = [
    "chat_messages",
    "game_accounts",
    "deposits",
    "notifications",
    "player_tags",
    "player_notes",
  ] as const;
  for (const table of historyTables) {
    let query = client.from(table).delete().eq("player_id", playerId);
    if (cutoff) query = query.lt("created_at", cutoff);
    const { error } = await query;
    if (error) throw new Error("Could not clear history");
  }
  try {
    let promoQuery = client
      .from("promotion_recipients")
      .delete()
      .eq("player_id", playerId);
    if (cutoff) promoQuery = promoQuery.lt("created_at", cutoff);
    await promoQuery;
  } catch {
    // Pre-0039: no promotion history exists to clear.
  }

  // Storage objects last, best-effort: rows are already gone, and any
  // leftover object is caught by the orphan sweep. No deposit
  // reference nulling — the deposit rows themselves were deleted.
  if (paths.length > 0) {
    await removeScreenshotObjects(paths);
  }

  await audit(
    adminId,
    "player.clear_chat",
    `${playerId}:${cutoff ? `older_than_${days}d` : "all"} accounts=${accountsCleared}`,
  );
  await alertSuperAdmin({
    actorId: adminId,
    kind: "chat_cleared",
    playerId,
    playerName: targetName,
    verb: cutoff
      ? `cleared history older than ${days} days of`
      : "cleared all history of",
  });
}

/**
 * Permanently delete a player: removing the auth user cascades the
 * players row, chat, game accounts, deposits, tags and notes.
 */
export async function deletePlayer(
  adminId: string,
  playerId: string,
): Promise<void> {
  await requirePermission(adminId, "player_delete");
  z.string().uuid().parse(playerId);
  const client = svc();
  // Name FIRST: the auth delete below cascades the player row, so a
  // later lookup would find nothing. The delete alert carries a name
  // snapshot and a null player_id for the same reason.
  const { data: target } = await client
    .from("players")
    .select("display_name")
    .eq("id", playerId)
    .single();
  const targetName =
    (target as { display_name: string | null } | null)?.display_name ??
    "Player";
  await logPlayerAccountsDeleted(client, playerId, { markerIfEmpty: true });
  const { error } = await client.auth.admin.deleteUser(playerId);
  if (error) throw new Error("Could not delete player");
  await audit(adminId, "player.delete", playerId);
  // Storage cleanup + super-admin alert in background: the player is
  // already deleted, the click must not wait on file listing.
  await background(async () => {
    // Storage (audit H7): the auth cascade removes the rows but not
    // the player's screenshots — delete the whole prefix, best-effort.
    try {
      for (let i = 0; i < 50; i++) {
        const { data: files } = await client.storage
          .from("screenshots")
          .list(playerId, { limit: 100 });
        const names = (files ?? [])
          .map((f) => f.name)
          .filter((n) => n && !n.endsWith("/"));
        if (names.length === 0) break;
        await client.storage
          .from("screenshots")
          .remove(names.map((n) => `${playerId}/${n}`));
        if (names.length < 100) break;
      }
    } catch {
      // Leftovers are caught by the manual storage sweep.
    }
    // Null player_id: the row is gone and the FK cascade would erase
    // a linked alert — the name snapshot is what the bell shows.
    await alertSuperAdmin({
      actorId: adminId,
      kind: "player_deleted",
      playerId: null,
      playerName: targetName,
      verb: "deleted the account of",
    });
  });
}

/* ── Create game account for player (from details panel) ── */

import { generateGamePassword } from "@/lib/crypto";
import { insertGameAccountWithUniqueUsername } from "@/lib/utils";

export async function createGameAccountForPlayer(
  adminId: string,
  playerId: string,
  gameId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  z.string().min(1).parse(gameId); // games.id is TEXT (slug), not uuid (Build 41)
  const client = svc();

  const { data: game } = await client
    .from("games")
    .select("id, name")
    .eq("id", gameId)
    .maybeSingle();
  if (!game) throw new Error("Game not found");
  const gameName = (game as { name: string }).name;

  // Check if account already exists
  const { data: existing } = await client
    .from("game_accounts")
    .select("id")
    .eq("player_id", playerId)
    .eq("game_id", gameId)
    .maybeSingle();
  if (existing) {
    throw new Error(`This player already has a ${gameName} account`);
  }

  // Status starts at "creating" — NOT active. The admin verifies it from
  // the card in the thread (markAccountActive), like a chat-requested
  // account. (Build 62: this used to insert "active" directly and never
  // sent anything to the player, so Create looked broken.)
  // Username collisions with other players are retried inside the helper
  // (audit H6); a (player_id, game_id) race surfaces as "already has".
  const { data: playerRow } = await client
    .from("players")
    .select("display_name, email")
    .eq("id", playerId)
    .maybeSingle();
  const playerName =
    (playerRow as { display_name: string } | null)?.display_name ?? "Player";
  const playerEmail =
    (playerRow as { email: string | null } | null)?.email ?? null;
  const inserted = await insertGameAccountWithUniqueUsername(
    playerName,
    gameName,
    {
    tryInsert: async (username) => {
      const { data, error } = await client
        .from("game_accounts")
        .insert({
          player_id: playerId,
          game_id: gameId,
          username,
          password_enc: encryptPassword(generateGamePassword()),
          status: "creating",
        })
        .select("id")
        .single();
      return {
        id: (data as { id: string } | null)?.id ?? null,
        errorCode: (error as { code?: string } | null)?.code ?? null,
      };
    },
    findExisting: async () => {
      const { data: retry } = await client
        .from("game_accounts")
        .select("id")
        .eq("player_id", playerId)
        .eq("game_id", gameId)
        .maybeSingle();
      if (!retry) return null;
      return { id: (retry as { id: string }).id, status: "creating" as const };
      },
    },
  );
  if (!inserted) throw new Error("Could not create account");
  if (!inserted.created) {
    throw new Error(`This player already has a ${gameName} account`);
  }
  const accountId = inserted.id;
  if (inserted.username) {
    await logAccountEvent(client, {
      playerId,
      playerName,
      playerEmail,
      gameId,
      gameName,
      username: inserted.username,
      event: "created",
    });
  }

  // Send it to the player in chat, exactly like a requested account:
  // a short setup note, a human beat, then the CREATING card.
  // Atomicity (v2 Phase 2, audit M4): the three writes used to run
  // unchecked — a failed note/card insert succeeded SILENTLY, leaving an
  // orphan "creating" account with no card (recoverable only from the
  // panel, confusing for the player). Now every write is checked, and
  // any failure after the account insert rolls the sequence back
  // (note message + account row, best-effort) before the error surfaces.
  // Residual gap, stated plainly: a process crash during the 900 ms beat
  // still orphans — closing that needs a single-transaction RPC, which
  // cannot encrypt the password (the key lives server-side only).
  let noteId: string | null = null;
  try {
    const { data: note, error: noteError } = await client
      .from("chat_messages")
      .insert({
        player_id: playerId,
        sender: "system",
        kind: "text",
        body: { text: accountCreating(gameName) },
        is_read_by_player: false,
        is_read_by_admin: true,
      })
      .select("id")
      .single();
    if (noteError || !note) throw new Error("Could not send setup note");
    noteId = (note as { id: string }).id;
    void broadcastAgentTyping(playerId);
    await sleep(900);
    const { error: cardError } = await client.from("chat_messages").insert({
      player_id: playerId,
      sender: "system",
      kind: "account",
      body: { game_id: gameId, account_id: accountId, status: "creating" },
      is_read_by_player: false,
      is_read_by_admin: true,
    });
    if (cardError) throw new Error("Could not send account card");
  } catch (err) {
    if (noteId) {
      await client.from("chat_messages").delete().eq("id", noteId);
    }
    const { error: cleanupError } = await client
      .from("game_accounts")
      .delete()
      .eq("id", accountId);
    if (cleanupError) {
      await audit(
        adminId,
        "accounts.create_cleanup_failed",
        `${playerId}/${gameId}/${accountId}`,
      );
    }
    throw err;
  }

  await audit(adminId, "accounts.create", `${playerId}/${gameId}`);
}

/** SEND bar: push a single game to the player's chat. */
export async function sendSingleGame(
  adminId: string,
  playerId: string,
  gameId: string,
): Promise<void> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  z.string().min(1).parse(gameId); // games.id is TEXT (slug), not uuid (Build 41)
  const { data: game } = await svc()
    .from("games")
    .select("id, name")
    .eq("id", gameId)
    .single();
  if (!game) throw new Error("Game not found");
  const { error } = await svc().from("chat_messages").insert({
    player_id: playerId,
    sender: "admin",
    kind: "games_list",
    body: {
      title: singleGameTitle((game as { name: string }).name),
      games: [{ id: (game as { id: string }).id, name: (game as { name: string }).name }],
      picked: null,
    },
    is_read_by_player: false,
    is_read_by_admin: true,
  });
  if (error) throw new Error("Could not send game");
  await audit(adminId, "chat.send_single_game", `${playerId}/${gameId}`);
}

/* ── Text shortcuts (Build 59) ───────────────────────────────────────────
 * Blaze-style text expander: centrally managed by the super admin (or an
 * agent granted "shortcuts_manage"); every staff member can USE the
 * enabled shortcuts in any admin chat. Storage: text_shortcuts (0012).
 * All reads/writes are permission-checked server-side. */

export interface TextShortcut {
  id: string;
  key: string;
  expansion: string;
  description: string | null;
  isEnabled: boolean;
  triggerMode: "instant" | "space";
  category: string;
  pinned: boolean;
  autoSend: boolean;
  updatedAt: string;
}

const shortcutInputSchema = z.object({
  key: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[^\s]{1,32}$/,
      "Shortcut must be 1–32 chars: letters, numbers, - or _ (no spaces)",
    ),
  // No trim: the user's exact formatting (new lines, blank lines,
  // leading spaces) is preserved as pasted (2026-12-25).
  expansion: z
    .string()
    .min(1, "Expansion text can't be empty")
    .max(2000, "Expansion is too long (2000 chars max)")
    .refine((v) => v.trim().length > 0, "Expansion text can't be empty"),
  description: z.string().trim().max(120, "Description is too long").optional(),
  triggerMode: z.enum(["instant", "space"]).default("instant"),
});

type ShortcutRow = {
  id: string;
  key: string;
  expansion: string;
  description: string | null;
  is_enabled: boolean;
  trigger_mode?: string | null;
  category?: string | null;
  pinned?: boolean | null;
  auto_send?: boolean | null;
  updated_at: string;
};

const SHORTCUT_COLUMNS =
  "id, key, expansion, description, is_enabled, trigger_mode, updated_at";
const SHORTCUT_COLUMNS_FULL =
  "id, key, expansion, description, is_enabled, trigger_mode, category, pinned, auto_send, updated_at";
const SHORTCUT_COLUMNS_LEGACY =
  "id, key, expansion, description, is_enabled, updated_at";

function toTextShortcut(r: ShortcutRow): TextShortcut {
  return {
    id: r.id,
    key: r.key,
    expansion: r.expansion,
    description: r.description,
    isEnabled: r.is_enabled,
    triggerMode: r.trigger_mode === "space" ? "space" : "instant",
    category: r.category ?? "",
    pinned: r.pinned === true,
    autoSend: r.auto_send === true,
    updatedAt: r.updated_at,
  };
}

function shortcutError(error: { code?: string; message: string }): Error {
  if (error.code === "23505") {
    return new Error("That shortcut key is already taken — pick another one.");
  }
  return new Error("Could not save the shortcut. Try again.");
}

export async function getShortcuts(adminId: string): Promise<TextShortcut[]> {
  await requirePermission(adminId, "shortcuts_manage");
  let { data, error } = (await svc()
    .from("text_shortcuts")
    .select(SHORTCUT_COLUMNS_FULL)
    .order("key", { ascending: true })) as {
    data: ShortcutRow[] | null;
    error: { message: string } | null;
  };
  if (error) {
    // Pre-migration 0036/0037: no category/pinned/auto_send yet.
    ({ data, error } = await svc()
      .from("text_shortcuts")
      .select(SHORTCUT_COLUMNS)
      .order("key", { ascending: true }));
  }
  if (error) {
    // Pre-migration 0035: no trigger_mode column yet.
    ({ data, error } = await svc()
      .from("text_shortcuts")
      .select(SHORTCUT_COLUMNS_LEGACY)
      .order("key", { ascending: true }));
  }
  if (error) throw new Error("Could not load shortcuts");
  return ((data ?? []) as ShortcutRow[]).map(toTextShortcut);
}

export async function createShortcut(
  adminId: string,
  input: {
    key: string;
    expansion: string;
    description?: string;
    triggerMode?: "instant" | "space";
  },
): Promise<TextShortcut> {
  const me = await requirePermission(adminId, "shortcuts_manage");
  const parsed = shortcutInputSchema.parse(input);
  let { data, error } = (await svc()
    .from("text_shortcuts")
    .insert({
      key: parsed.key,
      expansion: parsed.expansion,
      description: parsed.description || null,
      trigger_mode: parsed.triggerMode,
      created_by: me.id,
    })
    .select(SHORTCUT_COLUMNS)
    .single()) as {
    data: ShortcutRow | null;
    error: { code?: string; message: string } | null;
  };
  if (error && parsed.triggerMode === "instant") {
    // Pre-migration 0035 fallback (instant is the legacy default).
    ({ data, error } = await svc()
      .from("text_shortcuts")
      .insert({
        key: parsed.key,
        expansion: parsed.expansion,
        description: parsed.description || null,
        created_by: me.id,
      })
      .select(SHORTCUT_COLUMNS_LEGACY)
      .single());
  }
  if (error) throw shortcutError(error);
  revalidateSection("/admin/shortcuts");
  return toTextShortcut(data as ShortcutRow);
}

export async function updateShortcut(
  adminId: string,
  id: string,
  input: {
    key: string;
    expansion: string;
    description?: string;
    triggerMode?: "instant" | "space";
  },
): Promise<TextShortcut> {
  await requirePermission(adminId, "shortcuts_manage");
  z.string().uuid().parse(id);
  const parsed = shortcutInputSchema.parse(input);
  let { data, error } = (await svc()
    .from("text_shortcuts")
    .update({
      key: parsed.key,
      expansion: parsed.expansion,
      description: parsed.description || null,
      trigger_mode: parsed.triggerMode,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(SHORTCUT_COLUMNS)
    .single()) as {
    data: ShortcutRow | null;
    error: { code?: string; message: string } | null;
  };
  if (error && parsed.triggerMode === "instant") {
    ({ data, error } = await svc()
      .from("text_shortcuts")
      .update({
        key: parsed.key,
        expansion: parsed.expansion,
        description: parsed.description || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select(SHORTCUT_COLUMNS_LEGACY)
      .single());
  }
  if (error) throw shortcutError(error);
  revalidateSection("/admin/shortcuts");
  return toTextShortcut(data as ShortcutRow);
}

/**
 * Bulk import (Text Blaze export, 2026-12-24): inserts shortcuts
 * whose key is not already taken; existing keys are skipped and
 * reported, never overwritten silently.
 */
export async function importShortcuts(
  adminId: string,
  items: Array<{ key: string; expansion: string; description?: string }>,
): Promise<{ added: number; skipped: string[] }> {
  const me = await requirePermission(adminId, "shortcuts_manage");
  const parsed = z
    .array(
      z.object({
        key: z.string().trim().toLowerCase().regex(/^[^\s]{1,32}$/),
        expansion: z.string().trim().min(1).max(2000),
        description: z.string().trim().max(120).optional(),
      }),
    )
    .max(1000)
    .parse(items);
  const { data: existing } = await svc()
    .from("text_shortcuts")
    .select("key");
  const taken = new Set(
    ((existing ?? []) as Array<{ key: string }>).map((r) => r.key),
  );
  const fresh = parsed.filter((i) => !taken.has(i.key));
  const skipped = parsed.filter((i) => taken.has(i.key)).map((i) => i.key);
  if (fresh.length) {
    const rows = fresh.map((i) => ({
      key: i.key,
      expansion: i.expansion,
      description: i.description || null,
      created_by: me.id,
    }));
    const { error } = await svc().from("text_shortcuts").insert(rows);
    if (error) {
      // One bad row should not block the rest: insert one by one.
      let added = 0;
      for (const row of rows) {
        const r = await svc().from("text_shortcuts").insert(row);
        if (!r.error) added++;
        else skipped.push(row.key);
      }
      revalidateSection("/admin/shortcuts");
      return { added, skipped };
    }
  }
  revalidateSection("/admin/shortcuts");
  return { added: fresh.length, skipped };
}

export async function setShortcutEnabled(
  adminId: string,
  id: string,
  enabled: boolean,
): Promise<void> {
  await requirePermission(adminId, "shortcuts_manage");
  z.string().uuid().parse(id);
  const { error } = await svc()
    .from("text_shortcuts")
    .update({ is_enabled: enabled, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error("Could not update the shortcut");
  revalidateSection("/admin/shortcuts");
}

export async function deleteShortcut(adminId: string, id: string): Promise<void> {
  await requirePermission(adminId, "shortcuts_manage");
  z.string().uuid().parse(id);
  const { error } = await svc().from("text_shortcuts").delete().eq("id", id);
  if (error) throw new Error("Could not delete the shortcut");
  revalidateSection("/admin/shortcuts");
}

/**
 * Enabled shortcuts for the chat composer — usable by EVERY staff member.
 * Fails soft to an empty list (e.g. before migration 0012 is run) so the
 * chat itself never breaks.
 */
export async function getShortcutsForChat(
  adminId: string,
): Promise<
  Array<{ key: string; expansion: string; triggerMode: "instant" | "space" }>
> {
  await requireAdmin(adminId);
  try {
    let { data, error } = (await svc()
      .from("text_shortcuts")
      .select("key, expansion, trigger_mode")
      .eq("is_enabled", true)
      .order("key", { ascending: true })) as {
      data: Array<{
        key: string;
        expansion: string;
        trigger_mode?: string | null;
      }> | null;
      error: { message: string } | null;
    };
    if (error) {
      ({ data, error } = await svc()
        .from("text_shortcuts")
        .select("key, expansion")
        .eq("is_enabled", true)
        .order("key", { ascending: true }));
    }
    if (error) return [];
    return ((data ?? []) as Array<{
      key: string;
      expansion: string;
      trigger_mode?: string | null;
    }>).map((r) => ({
      key: r.key,
      expansion: r.expansion,
      triggerMode: r.trigger_mode === "space" ? "space" : "instant",
    }));
  } catch {
    return [];
  }
}

/* ── Offers ticker (migration 0026) ──────────────────────────────────────
 * Admin-managed offer lines every player sees: desktop right rail
 * (bottom-to-top) + mobile top bar (right-to-left). Mutations return
 * results (never throw) so the manager form shows the real message —
 * thrown action errors surface in production as a minified React
 * digest instead (see the #441 fix). Reads fail soft pre-migration. */

export interface OfferRow {
  id: string;
  text: string;
  is_active: boolean;
  sort_order: number;
  created_at: string;
  expires_at: string | null;
  // Computed server-side at list time (server clock), so the client
  // never calls Date.now() during render (React purity rule).
  expired: boolean;
}

type OfferResult =
  | { ok: true; id?: string }
  | { ok: false; error: string };

const offerSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Write the offer text")
    .max(120, "Keep the offer under 120 characters so it fits the ticker"),
  sortOrder: z.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
  // null = never expires; undefined (update only) = keep the current end.
  expiresAt: z.string().datetime().nullable().optional(),
});

const MIGRATION_0026_MSG =
  "Offers need migration 0026 — please run it in the SQL Editor first.";

function isMissingOffersTable(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? "");
  return /offers|offer_settings/.test(msg);
}

/** All offers (active + paused) for the manager, in display order. */
export async function listOffers(
  adminId: string,
): Promise<{ offers: OfferRow[]; needsMigration: boolean }> {
  await requireAdmin(adminId);
  try {
    const { data, error } = await svc()
      .from("offers")
      .select("id, text, is_active, sort_order, created_at, expires_at")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (error) {
      return { offers: [], needsMigration: isMissingOffersTable(error) };
    }
    const nowMs = Date.now();
    const offers = ((data ?? []) as Array<
      Omit<OfferRow, "expired"> & { expires_at: string | null }
    >).map((r) => ({
      ...r,
      expired:
        !!r.expires_at && new Date(r.expires_at).getTime() <= nowMs,
    }));
    return { offers, needsMigration: false };
  } catch {
    return { offers: [], needsMigration: true };
  }
}

export async function createOffer(
  adminId: string,
  input: {
    text: string;
    sortOrder?: number;
    isActive?: boolean;
    expiresAt?: string | null;
  },
): Promise<OfferResult> {
  await requireAdmin(adminId);
  const parsed = offerSchema.safeParse({
    text: input.text,
    sortOrder: input.sortOrder ?? 0,
    isActive: input.isActive ?? true,
    expiresAt: input.expiresAt ?? null,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid offer" };
  }
  const { data, error } = await svc()
    .from("offers")
    .insert({
      text: parsed.data.text,
      sort_order: parsed.data.sortOrder,
      is_active: parsed.data.isActive,
      expires_at: parsed.data.expiresAt,
    })
    .select("id")
    .single();
  if (error) {
    return {
      ok: false,
      error: isMissingOffersTable(error)
        ? MIGRATION_0026_MSG
        : "Could not save the offer",
    };
  }
  await audit(adminId, "offers.create", data?.id);
  revalidateSection("/admin/offers");
  return { ok: true, id: data?.id };
}

export async function updateOffer(
  adminId: string,
  id: string,
  input: {
    text: string;
    sortOrder?: number;
    isActive?: boolean;
    expiresAt?: string | null;
  },
): Promise<OfferResult> {
  await requireAdmin(adminId);
  const parsed = offerSchema.safeParse({
    text: input.text,
    sortOrder: input.sortOrder ?? 0,
    isActive: input.isActive ?? true,
    expiresAt: input.expiresAt,
  });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid offer" };
  }
  // expiresAt undefined (form "keep") leaves the current end untouched;
  // an explicit value (or null) overwrites it.
  const patch: {
    text: string;
    sort_order: number;
    is_active: boolean;
    expires_at?: string | null;
  } = {
    text: parsed.data.text,
    sort_order: parsed.data.sortOrder,
    is_active: parsed.data.isActive,
  };
  if (parsed.data.expiresAt !== undefined) {
    patch.expires_at = parsed.data.expiresAt;
  }
  const { error } = await svc().from("offers").update(patch).eq("id", id);
  if (error) {
    return {
      ok: false,
      error: isMissingOffersTable(error)
        ? MIGRATION_0026_MSG
        : "Could not save the offer",
    };
  }
  await audit(adminId, "offers.update", id);
  revalidateSection("/admin/offers");
  return { ok: true, id };
}

export async function deleteOffer(
  adminId: string,
  id: string,
): Promise<OfferResult> {
  await requireAdmin(adminId);
  const { error } = await svc().from("offers").delete().eq("id", id);
  if (error) {
    return {
      ok: false,
      error: isMissingOffersTable(error)
        ? MIGRATION_0026_MSG
        : "Could not delete the offer",
    };
  }
  await audit(adminId, "offers.delete", id);
  revalidateSection("/admin/offers");
  return { ok: true };
}

/** Global ticker switch (single row, id = 1). Missing row = enabled,
 *  so the ticker works right after the migration, before anyone
 *  touches the switch. */
export async function getTickerEnabled(adminId: string): Promise<boolean> {
  await requireAdmin(adminId);
  try {
    const { data, error } = await svc()
      .from("offer_settings")
      .select("ticker_enabled")
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) return true;
    return (data as { ticker_enabled: boolean }).ticker_enabled;
  } catch {
    return true;
  }
}

export async function setTickerEnabled(
  adminId: string,
  enabled: boolean,
): Promise<OfferResult> {
  await requireAdmin(adminId);
  const { error } = await svc()
    .from("offer_settings")
    .upsert(
      { id: 1, ticker_enabled: enabled, updated_at: new Date().toISOString() },
      { onConflict: "id" },
    );
  if (error) {
    return {
      ok: false,
      error: isMissingOffersTable(error)
        ? MIGRATION_0026_MSG
        : "Could not change the ticker switch",
    };
  }
  await audit(adminId, "offers.ticker_toggle", enabled ? "on" : "off");
  revalidateSection("/admin/offers");
  return { ok: true };
}

/* ── Alerts, palette, presence, analytics (2026-12-25) ─────────────── */

/** Admin presence heartbeat (migration 0038). Fail-soft pre-migration. */
export async function adminHeartbeat(): Promise<void> {
  const me = await requireSessionAdmin();
  await svc()
    .from("admin_users")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", me.id);
  // Promotion queue fallback: admin anywhere in the panel (chat,
  // minimized tab heartbeats included) keeps the paced queue moving
  // server-side — the Promotions page does not need to stay open.
  await background(() => maybeProcessPromotionQueueOnActivity(svc()));
}

/** Ctrl+K palette: find a player by name/email, jump to their chat. */
export async function searchPlayersForPalette(
  q: string,
): Promise<Array<{ id: string; name: string; email: string | null }>> {
  await requireSessionAdmin();
  const needle = q.trim().slice(0, 60);
  if (!needle) return [];
  const { data } = await svc()
    .from("players")
    .select("id, display_name, email")
    .or(`display_name.ilike.%${needle}%,email.ilike.%${needle}%`)
    .order("created_at", { ascending: false })
    .limit(12);
  return ((data ?? []) as Array<{ id: string; display_name: string; email: string | null }>).map(
    (p) => ({ id: p.id, name: p.display_name, email: p.email }),
  );
}

export interface DashboardAnalytics {
  days: Array<{
    date: string;
    messages: number;
    deposits: number;
    depositTotal: number;
    newPlayers: number;
    freeplay: number;
  }>;
  today: { messages: number; deposits: number; depositTotal: number; newPlayers: number; freeplay: number };
  yesterday: { messages: number; deposits: number; depositTotal: number; newPlayers: number; freeplay: number };
  topPlayers: Array<{ id: string; name: string; messages: number }>;
  totals: { players: number; guests: number; messages30d: number; deposits30d: number; depositTotal30d: number; freeplay30d: number };
  agents: Array<{ name: string; role: string; online: boolean; lastSeen: string | null }>;
  reportLines: string[];
}

/** Super-admin analytics: 30-day daily series, today vs yesterday,
 *  most-active players, agent presence, and a chat-style daily report. */
export async function getDashboardAnalytics(): Promise<DashboardAnalytics> {
  const me = await requireSessionAdmin();
  if (me.role !== "super_admin") throw new Error("Not authorized");
  const client = svc();
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [msgsRes, depsRes, playersRes, totalRes, guestRes, agentsRes] =
    await Promise.all([
      client
        .from("chat_messages")
        .select("player_id, sender, kind, body, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: true })
        .limit(20000),
      client
        .from("deposits")
        .select("amount, status, created_at")
        .gte("created_at", since)
        .limit(5000),
      client
        .from("players")
        .select("id, display_name, email, created_at")
        .gte("created_at", since)
        .limit(5000),
      client.from("players").select("id", { count: "exact", head: true }),
      client.from("players").select("id", { count: "exact", head: true }).is("email", null),
      client
        .from("admin_users")
        .select("display_name, email, role, last_seen_at")
        .order("created_at", { ascending: true }),
    ]);
  const dayKey = (iso: string) => iso.slice(0, 10);
  const days: DashboardAnalytics["days"] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    days.push({ date: d.toISOString().slice(0, 10), messages: 0, deposits: 0, depositTotal: 0, newPlayers: 0, freeplay: 0 });
  }
  const byDate = new Map(days.map((d) => [d.date, d]));
  const perPlayer = new Map<string, number>();
  for (const m of (msgsRes.data ?? []) as Array<{ player_id: string; sender: string; kind: string; body: unknown; created_at: string }>) {
    const day = byDate.get(dayKey(m.created_at));
    if (!day) continue;
    if (m.sender === "player") {
      day.messages++;
      perPlayer.set(m.player_id, (perPlayer.get(m.player_id) ?? 0) + 1);
      const text = (m.body as { text?: string } | null)?.text ?? "";
      if (/free\s*play/i.test(text)) day.freeplay++;
    }
    if (m.kind === "games_list") day.freeplay++;
  }
  for (const dep of (depsRes.data ?? []) as Array<{ amount: number; status: string; created_at: string }>) {
    const day = byDate.get(dayKey(dep.created_at));
    if (!day) continue;
    day.deposits++;
    if (dep.status === "approved") day.depositTotal += Number(dep.amount) || 0;
  }
  for (const p of (playersRes.data ?? []) as Array<{ created_at: string }>) {
    const day = byDate.get(dayKey(p.created_at));
    if (day) day.newPlayers++;
  }
  const topIds = [...perPlayer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  const { data: topRows } = topIds.length
    ? await client.from("players").select("id, display_name").in("id", topIds.map(([id]) => id))
    : { data: [] };
  const nameOf = new Map(((topRows ?? []) as Array<{ id: string; display_name: string }>).map((p) => [p.id, p.display_name]));
  const today = days[29];
  const yesterday = days[28];
  const agents = ((agentsRes.data ?? []) as Array<{ display_name: string | null; email: string; role: string; last_seen_at: string | null }>).map((a) => ({
    name: a.display_name || a.email,
    role: a.role,
    online: !!a.last_seen_at && Date.now() - new Date(a.last_seen_at).getTime() < 90_000,
    lastSeen: a.last_seen_at,
  }));
  const totals = {
    players: totalRes.count ?? 0,
    guests: guestRes.count ?? 0,
    messages30d: days.reduce((s, d) => s + d.messages, 0),
    deposits30d: days.reduce((s, d) => s + d.deposits, 0),
    depositTotal30d: days.reduce((s, d) => s + d.depositTotal, 0),
    freeplay30d: days.reduce((s, d) => s + d.freeplay, 0),
  };
  const diff = (a: number, b: number) => (a === b ? "same as yesterday" : a > b ? `up ${a - b} from yesterday` : `down ${b - a} from yesterday`);
  const reportLines = [
    `Assalam o Alaikum! Aaj ki report — ${today.date}`,
    `New messages: ${today.messages} (${diff(today.messages, yesterday.messages)})`,
    `Deposits: ${today.deposits} requests, $${today.depositTotal.toFixed(0)} approved (${diff(today.deposits, yesterday.deposits)})`,
    `New players: ${today.newPlayers} (${diff(today.newPlayers, yesterday.newPlayers)})`,
    `Freeplay interest: ${today.freeplay} (${diff(today.freeplay, yesterday.freeplay)})`,
    `Total players: ${totals.players} (${totals.guests} guests)`,
    `Agents online now: ${agents.filter((a) => a.online).map((a) => a.name).join(", ") || "none"}`,
    topIds.length ? `Most active player (30 days): ${nameOf.get(topIds[0][0]) ?? "—"} with ${topIds[0][1]} messages` : "No player messages in the last 30 days",
  ];
  return {
    days,
    today,
    yesterday,
    topPlayers: topIds.map(([id, messages]) => ({ id, name: nameOf.get(id) ?? "—", messages })),
    totals,
    agents,
    reportLines,
  };
}
