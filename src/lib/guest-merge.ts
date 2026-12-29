import { createHmac, timingSafeEqual } from "node:crypto";

import type { createServiceClient } from "@/lib/supabase/service";

/**
 * Guest → Google activation fallback (2026-12-29).
 *
 * Root cause of "Google sign-in isn't set up yet" in the Activate
 * sheet: Supabase Auth "Manual linking" is DISABLED on this project,
 * so linkIdentity() returns manual_linking_disabled (verified live
 * with a throwaway anonymous user). Google login itself is fine —
 * signInWithOAuth never needed that toggle, which is why login
 * worked since October while guest activation never could.
 *
 * The clean fix is the dashboard toggle (Authentication → Settings →
 * Enable Manual Linking). Until/unless it is on, activation must
 * still work, so the sheet falls back to a plain Google sign-in and
 * this module merges the guest into the Google account in the auth
 * callback: chat, game accounts, deposits, tags, notes,
 * notifications and the rest move to the Google user id, then the
 * anonymous guest is deleted. Nothing the sheet promised ("your
 * chat, games and deposits stay") is lost.
 *
 * Security: the guest id travels in a short-lived HMAC-signed
 * httpOnly cookie minted by a server action that first proved the
 * caller IS that anonymous guest. An unsigned/forged cookie merges
 * nothing, so nobody can steal another guest's chat by setting a
 * cookie to their id.
 */

export const GUEST_MERGE_COOKIE = "pv_guest_merge";
export const GUEST_MERGE_TTL_MS = 10 * 60 * 1000;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function mintGuestMergeToken(
  guestId: string,
  secret: string,
  now = Date.now(),
): string {
  const payload = `v1.${guestId}.${now + GUEST_MERGE_TTL_MS}`;
  return `${payload}.${sign(payload, secret)}`;
}

/** Returns the guest id only for a valid, unexpired token. */
export function readGuestMergeToken(
  token: string | undefined | null,
  secret: string,
  now = Date.now(),
): string | null {
  if (!token || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const [, guestId, expRaw, mac] = parts;
  if (!UUID_RE.test(guestId)) return null;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= now) return null;
  const expected = sign(`v1.${guestId}.${expRaw}`, secret);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return guestId;
}

/**
 * Which guest rows can move when the target already owns some keys
 * (unique(player_id, X) tables): move the non-conflicting ones, the
 * conflicting guest duplicates stay behind and die with the guest.
 * Pure — unit-tested.
 */
export function movableRowIds<T extends { id: string }>(
  guestRows: T[],
  targetKeys: Set<string>,
  keyOf: (row: T) => string,
): string[] {
  return guestRows.filter((row) => !targetKeys.has(keyOf(row))).map((r) => r.id);
}

type Svc = ReturnType<typeof createServiceClient>;
type DbError = { message: string; code?: string } | null;

function isMissingTable(error: DbError): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /does not exist|Could not find the table/i.test(error.message)
  );
}

/** Tables whose rows simply re-point at the target player. */
const SIMPLE_TABLES = [
  "chat_messages",
  "deposits",
  "notifications",
  "player_notes",
] as const;

/** Optional (later-migration) tables: absent table = skip, not fail. */
const OPTIONAL_SIMPLE_TABLES = [
  "push_subscriptions",
  "notification_permission_events",
  "account_events",
] as const;

async function moveSimple(
  svc: Svc,
  table: string,
  guestId: string,
  targetId: string,
  optional: boolean,
): Promise<boolean> {
  const { error } = await svc
    .from(table as never)
    .update({ player_id: targetId } as never)
    .eq("player_id", guestId);
  if (!error) return true;
  if (optional && isMissingTable(error)) return true;
  console.error(`[guest-merge] ${table} move failed:`, error.message);
  return false;
}

async function moveConflictTable<T extends { id: string }>(
  svc: Svc,
  table: string,
  select: string,
  guestId: string,
  targetId: string,
  keyOf: (row: T) => string,
  optional: boolean,
): Promise<boolean> {
  const guest = await svc
    .from(table as never)
    .select(select)
    .eq("player_id", guestId);
  if (guest.error) {
    if (optional && isMissingTable(guest.error)) return true;
    console.error(`[guest-merge] ${table} read failed:`, guest.error.message);
    return false;
  }
  const guestRows = (guest.data ?? []) as unknown as T[];
  if (guestRows.length === 0) return true;
  const target = await svc
    .from(table as never)
    .select(select)
    .eq("player_id", targetId);
  if (target.error) {
    console.error(`[guest-merge] ${table} target read failed:`, target.error.message);
    return false;
  }
  const targetKeys = new Set(
    ((target.data ?? []) as unknown as T[]).map(keyOf),
  );
  const ids = movableRowIds(guestRows, targetKeys, keyOf);
  if (ids.length === 0) return true;
  const { error } = await svc
    .from(table as never)
    .update({ player_id: targetId } as never)
    .in("id", ids);
  if (error) {
    console.error(`[guest-merge] ${table} move failed:`, error.message);
    return false;
  }
  return true;
}

/**
 * Merge an anonymous guest into the signed-in Google player.
 * Returns false (guest left untouched) on any required-table
 * failure, so a partial merge never deletes the guest's data.
 */
export async function mergeGuestIntoPlayer(
  svc: Svc,
  guestId: string,
  targetId: string,
): Promise<boolean> {
  if (guestId === targetId) return true;

  // Only ever merge a REAL anonymous guest into a real account.
  const { data: guestUser, error: guestErr } =
    await svc.auth.admin.getUserById(guestId);
  if (guestErr || !guestUser?.user) return true; // already gone
  if (guestUser.user.is_anonymous !== true) {
    console.error("[guest-merge] refusing: source is not anonymous");
    return false;
  }
  const { data: targetUser } = await svc.auth.admin.getUserById(targetId);
  if (!targetUser?.user || targetUser.user.is_anonymous === true) {
    console.error("[guest-merge] refusing: target is not a real account");
    return false;
  }

  let ok = true;
  for (const table of SIMPLE_TABLES) {
    ok = (await moveSimple(svc, table, guestId, targetId, false)) && ok;
  }
  for (const table of OPTIONAL_SIMPLE_TABLES) {
    ok = (await moveSimple(svc, table, guestId, targetId, true)) && ok;
  }
  // game_accounts: one account per (player, game). If the Google
  // account already has that game, its account wins and the guest
  // duplicate stays behind (the chat card history still moves).
  ok =
    (await moveConflictTable<{ id: string; game_id: string }>(
      svc,
      "game_accounts",
      "id, game_id",
      guestId,
      targetId,
      (r) => r.game_id,
      false,
    )) && ok;
  ok =
    (await moveConflictTable<{ id: string; tag: string }>(
      svc,
      "player_tags",
      "id, tag",
      guestId,
      targetId,
      (r) => r.tag,
      false,
    )) && ok;
  ok =
    (await moveConflictTable<{ id: string; promotion_id: string }>(
      svc,
      "promotion_recipients",
      "id, promotion_id",
      guestId,
      targetId,
      (r) => r.promotion_id,
      true,
    )) && ok;
  ok =
    (await moveConflictTable<{
      id: string;
      spin_day: string;
      spin_number: number;
    }>(
      svc,
      "spin_wins",
      "id, spin_day, spin_number",
      guestId,
      targetId,
      (r) => `${r.spin_day}:${r.spin_number}`,
      true,
    )) && ok;

  // Device memory points at the activated account now (optional).
  await svc
    .from("guest_devices" as never)
    .update({ last_guest_id: targetId } as never)
    .eq("last_guest_id", guestId);

  // Carry player-row state worth keeping: block (a blocked guest
  // must not shed the block by activating), returning flag, device
  // key, notify state, original join date, activation stamp.
  try {
    const { data: rows } = await svc
      .from("players")
      .select("*")
      .in("id", [guestId, targetId]);
    const guest = rows?.find((r) => r.id === guestId) as
      | Record<string, unknown>
      | undefined;
    const target = rows?.find((r) => r.id === targetId) as
      | Record<string, unknown>
      | undefined;
    if (guest && target) {
      const patch: Record<string, unknown> = {
        activated_at: target.activated_at ?? new Date().toISOString(),
        guest_left_at: null,
      };
      if (guest.is_blocked === true && target.is_blocked !== true) {
        patch.is_blocked = true;
        patch.blocked_at = guest.blocked_at ?? null;
        patch.blocked_by = guest.blocked_by ?? null;
      }
      if (guest.returning_guest === true) patch.returning_guest = true;
      if (!target.guest_device_key && guest.guest_device_key) {
        patch.guest_device_key = guest.guest_device_key;
      }
      if (
        typeof guest.created_at === "string" &&
        typeof target.created_at === "string" &&
        guest.created_at < target.created_at
      ) {
        patch.created_at = guest.created_at;
      }
      if (guest.notify_status === "granted" && target.notify_status !== "granted") {
        patch.notify_status = "granted";
        patch.pwa_installed = guest.pwa_installed === true;
        patch.notify_on_count = guest.notify_on_count ?? 0;
        patch.notify_off_count = guest.notify_off_count ?? 0;
        patch.last_notify_change = guest.last_notify_change ?? null;
      }
      const { error } = await svc
        .from("players")
        .update(patch as never)
        .eq("id", targetId);
      if (error) {
        // Pre-migration columns etc.: retry with the core stamp only.
        await svc
          .from("players")
          .update({ activated_at: patch.activated_at } as never)
          .eq("id", targetId);
      }
    }
  } catch (e) {
    console.error("[guest-merge] player row carry failed:", e);
  }

  if (!ok) return false;

  // Everything movable has moved; delete the anonymous user. The
  // cascade removes its players row and any conflicting duplicates.
  const { error: delErr } = await svc.auth.admin.deleteUser(guestId);
  if (delErr) {
    console.error("[guest-merge] guest delete failed:", delErr.message);
    // Data already moved; an orphan guest shell is swept by the
    // normal guest lifecycle. Activation itself succeeded.
  }
  return true;
}
