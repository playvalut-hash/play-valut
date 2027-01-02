/**
 * Promotions + notifications — server/DB core (2026-12-26).
 *
 * Shared by the admin actions, the player notify actions and the
 * /api/promo routes. Service-role client only; callers do their own
 * auth checks first. Everything fails soft before migration 0039:
 * reads come back empty, writes return a plain error naming the
 * migration — never a raw Postgres message to the user.
 */

import { randomBytes } from "node:crypto";

import type { createServiceClient } from "@/lib/supabase/service";
import {
  chunk,
  escapeHtml,
  eventForObservation,
  filterAudience,
  nextBatchWaitMs,
  normalizeChannels,
  personalize,
  promoQueueState,
  promoScheduledAt,
  promoVariations,
  pickVariationIndex,
  isPromoDue,
  promoHistoryCutoffIso,
  promotionsToDelete,
  PROMO_BATCH_SIZE,
  PROMO_PER_HOUR,
  estimatePromoMinutes,
  promoDailyLimit,
  reducePermissionEvents,
  statusAfterEvent,
  summarizeRecipients,
  type Audience,
  type AudiencePlayer,
  type NotifyEventType,
  type NotifyStatus,
  type NotifySummary,
  type ObservedPermission,
  type PromoChannels,
  type PromoQueueState,
  type RecipientStats,
} from "@/lib/promotions";
import { cleanupChatRetention } from "@/lib/chat-retention-server";
import { sendPush, vapidFromEnv } from "@/lib/push-send";
import { playerInApp } from "@/lib/alert-decision";
import { EMAIL_NOT_CONFIGURED, emailProvider, sendEmail } from "@/lib/email-send";

type Svc = ReturnType<typeof createServiceClient>;

export const MIGRATION_HINT =
  "Promotions tables are not in the database yet. Run migration " +
  "0039_promotions_notifications.sql in the Supabase SQL editor, then try again.";

export function isMissingPromoSchema(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  if (e.code === "42P01" || e.code === "42703" || e.code === "PGRST205") return true;
  const m = (e.message ?? "").toLowerCase();
  return (
    m.includes("promotions") ||
    m.includes("push_subscriptions") ||
    m.includes("notification_permission_events") ||
    m.includes("notify_status") ||
    m.includes("unsubscribe_token") ||
    m.includes("schema cache")
  );
}

export function siteBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL || "https://play-valut.vercel.app"
  ).replace(/\/$/, "");
}

/* ── Paged fetch helper (Supabase caps a page at 1000 rows) ─────────── */

async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{
    data: T[] | null;
    error: unknown;
  }>,
  maxPages = 20,
): Promise<{ rows: T[]; error: unknown }> {
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const { data, error } = await build(page * 1000, page * 1000 + 999);
    if (error) return { rows, error };
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { rows, error: null };
}

/* ── Audience assembly ───────────────────────────────────────────────── */

interface PlayerBaseRow {
  id: string;
  display_name: string;
  email: string | null;
  is_blocked: boolean | null;
  is_online: boolean | null;
  last_seen_at: string | null;
  created_at: string;
}

export async function fetchAudiencePlayers(
  svc: Svc,
): Promise<{ players: AudiencePlayer[]; needsMigration: boolean }> {
  const base = await fetchAll<PlayerBaseRow>((from, to) =>
    svc
      .from("players")
      .select("id, display_name, email, is_blocked, is_online, last_seen_at, created_at")
      .order("created_at", { ascending: true })
      .range(from, to) as never,
  );
  if (base.error) return { players: [], needsMigration: false };

  // Notify snapshot columns arrive with 0039 — separate fail-soft read
  // so the audience still works (inbox channel) before the migration.
  const notify = new Map<
    string,
    {
      notify_status: string;
      pwa_installed: boolean;
      email_unsubscribed: boolean;
    }
  >();
  let needsMigration = false;
  const notifyRes = await fetchAll<{
    id: string;
    notify_status: string;
    pwa_installed: boolean;
    email_unsubscribed: boolean;
  }>((from, to) =>
    svc
      .from("players")
      .select("id, notify_status, pwa_installed, email_unsubscribed")
      .range(from, to) as never,
  );
  if (notifyRes.error) {
    needsMigration = isMissingPromoSchema(notifyRes.error);
  } else {
    for (const r of notifyRes.rows) notify.set(r.id, r);
  }

  const [accounts, deposits, chats] = await Promise.all([
    fetchAll<{ player_id: string }>((from, to) =>
      svc.from("game_accounts").select("player_id").range(from, to) as never,
    ),
    fetchAll<{ player_id: string }>((from, to) =>
      svc.from("deposits").select("player_id").range(from, to) as never,
    ),
    fetchAll<{ player_id: string }>((from, to) =>
      svc
        .from("chat_messages")
        .select("player_id")
        .eq("sender", "player")
        .range(from, to) as never,
    ),
  ]);
  const hasAccount = new Set(accounts.rows.map((r) => r.player_id));
  const hasDeposit = new Set(deposits.rows.map((r) => r.player_id));
  const hasChatted = new Set(chats.rows.map((r) => r.player_id));

  return {
    needsMigration,
    players: base.rows.map((p) => {
      const n = notify.get(p.id);
      return {
        id: p.id,
        displayName: p.display_name,
        email: p.email,
        isBlocked: p.is_blocked === true,
        notifyStatus: (n?.notify_status as NotifyStatus) ?? "unknown",
        pwaInstalled: n?.pwa_installed === true,
        emailUnsubscribed: n?.email_unsubscribed === true,
        hasAccount: hasAccount.has(p.id),
        hasDeposit: hasDeposit.has(p.id),
        hasChatted: hasChatted.has(p.id),
        lastSeenAt: p.last_seen_at,
        isOnline: p.is_online === true,
        createdAt: p.created_at,
      };
    }),
  };
}

/* ── Totals + history for the admin page ─────────────────────────────── */

export interface PromoTotals {
  totalPlayers: number;
  registered: number;
  notifyOn: number;
  notifyOff: number;
  installed: number;
  emailUnsubscribed: number;
  needsMigration: boolean;
}

export async function getPromoTotals(svc: Svc): Promise<PromoTotals> {
  const { players, needsMigration } = await fetchAudiencePlayers(svc);
  return {
    totalPlayers: players.length,
    registered: players.filter((p) => p.email?.includes("@")).length,
    notifyOn: players.filter((p) => p.notifyStatus === "granted").length,
    notifyOff: players.filter(
      (p) => p.notifyStatus === "off" || p.notifyStatus === "denied",
    ).length,
    installed: players.filter((p) => p.pwaInstalled).length,
    emailUnsubscribed: players.filter((p) => p.emailUnsubscribed).length,
    needsMigration,
  };
}

export interface PromotionView {
  id: string;
  title: string;
  body: string;
  audience: Audience;
  channels: PromoChannels;
  queueState: PromoQueueState;
  scheduledAt: string | null;
  variationCount: number;
  createdAt: string;
  sentAt: string | null;
  stats: RecipientStats;
}

/**
 * Delete promotions older than the 3-day history window (recipient
 * rows go with them via the FK cascade) so the tables stay small.
 * Promotions with queued recipients are kept until the queue drains.
 * Fail-soft: cleanup must never break the admin page or sending.
 * Called when the admin opens Promotions and from the cron route —
 * no SQL / scheduled job needed in the database.
 */
export async function cleanupOldPromotions(svc: Svc): Promise<number> {
  try {
    const { data, error } = await svc
      .from("promotions")
      .select("id, created_at, channels")
      .lt("created_at", promoHistoryCutoffIso())
      .limit(200);
    if (error || !data || data.length === 0) return 0;
    const old = (
      data as Array<{ id: string; created_at: string; channels: unknown }>
    )
      // A future-scheduled promotion is never history-deleted.
      .filter((r) => promoQueueState(r.channels) !== "scheduled")
      .map((r) => ({ id: r.id, createdAt: r.created_at }));
    const { data: queued } = await svc
      .from("promotion_recipients")
      .select("promotion_id")
      .eq("status", "queued")
      .in(
        "promotion_id",
        old.map((r) => r.id),
      );
    const queuedIds = new Set(
      ((queued ?? []) as Array<{ promotion_id: string }>).map(
        (r) => r.promotion_id,
      ),
    );
    const ids = promotionsToDelete(old, queuedIds);
    if (ids.length === 0) return 0;
    const { error: delErr } = await svc
      .from("promotions")
      .delete()
      .in("id", ids);
    return delErr ? 0 : ids.length;
  } catch {
    return 0;
  }
}

export async function listPromotions(
  svc: Svc,
): Promise<{ promotions: PromotionView[]; needsMigration: boolean }> {
  const { data, error } = await svc
    .from("promotions")
    .select("id, title, body, audience, channels, created_at, sent_at")
    .or(`created_at.gte.${promoHistoryCutoffIso()},sent_at.is.null`)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) {
    return { promotions: [], needsMigration: isMissingPromoSchema(error) };
  }
  const rows = (data ?? []) as Array<{
    id: string;
    title: string;
    body: string;
    audience: Audience;
    channels: Partial<PromoChannels> | null;
    created_at: string;
    sent_at: string | null;
  }>;
  if (rows.length === 0) return { promotions: [], needsMigration: false };

  const recipients = await fetchAll<{
    promotion_id: string;
    status: string;
    push_status: string | null;
    email_status: string | null;
    opened_at: string | null;
    chatted_at: string | null;
  }>((from, to) =>
    svc
      .from("promotion_recipients")
      .select("promotion_id, status, push_status, email_status, opened_at, chatted_at")
      .in(
        "promotion_id",
        rows.map((r) => r.id),
      )
      .range(from, to) as never,
  );
  const byPromo = new Map<string, typeof recipients.rows>();
  for (const r of recipients.rows) {
    const list = byPromo.get(r.promotion_id) ?? [];
    list.push(r);
    byPromo.set(r.promotion_id, list);
  }
  return {
    needsMigration: false,
    promotions: rows.map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      audience: r.audience,
      channels: {
        inbox: r.channels?.inbox === true,
        push: r.channels?.push === true,
        email: r.channels?.email === true,
      },
      queueState: promoQueueState(r.channels),
      scheduledAt: promoScheduledAt(r.channels),
      variationCount: promoVariations(r.body, r.channels).length,
      createdAt: r.created_at,
      sentAt: r.sent_at,
      stats: summarizeRecipients(byPromo.get(r.id) ?? [], { inbox: r.channels?.inbox === true }),
    })),
  };
}

export async function previewAudience(
  svc: Svc,
): Promise<{
  total: number;
  notifyOnCount: number;
  needsMigration: boolean;
}> {
  const { players, needsMigration } = await fetchAudiencePlayers(svc);
  const picked = filterAudience(players, "all");
  return {
    total: picked.length,
    notifyOnCount: picked.filter((p) => p.notifyStatus === "granted").length,
    needsMigration,
  };
}

/* ── Sending a promotion (simple model, 2027-01-02) ───────────────────
 * All players (guest or registered, blocked excluded). Two channels:
 * Notification (push — technically only reaches players who allowed
 * notifications; the offer is also set inside the app ticker) and/or
 * Inbox message (chat message to everyone, both sides). Delivery is
 * paced: PROMO_BATCH_SIZE every 5 minutes (600/hour), first batch
 * immediately, the rest from the queue — admin page auto-processes
 * while open, /api/promo/process lets a cron do it unattended.
 */

export interface SendPromotionInput {
  adminId: string;
  title: string;
  body: string;
  /** Extra message variations; each customer gets one (rotated). */
  variations?: string[];
  /** Future ISO time = schedule instead of sending now. */
  scheduledAt?: string | null;
  channels: PromoChannels;
  /** Super-admin only; caller enforces the role. */
  overrideDailyLimit: boolean;
}

export type SendPromotionResult =
  | {
      ok: true;
      promotionId: string;
      recipients: number;
      sentNow: number;
      queuedRemaining: number;
      inboxSent: number;
      inboxFailed: number;
      pushSent: number;
      pushFailed: number;
      pushNote: string | null;
      offerSet: boolean;
      scheduledAt: string | null;
      perHour: number;
      estimatedMinutes: number;
    }
  | { ok: false; error: string };

export interface PromoQueueResult {
  processed: number;
  remaining: number;
  waitMs: number;
  inboxSent: number;
  inboxFailed: number;
  pushSent: number;
  pushFailed: number;
  pushNote: string | null;
}

async function queuedRemaining(svc: Svc): Promise<number> {
  const { count } = await svc
    .from("promotion_recipients")
    .select("id", { count: "exact", head: true })
    .eq("status", "queued");
  return count ?? 0;
}

/** Put the offer inside the app (offers ticker) for 24 hours. */
async function setOfferInApp(
  svc: Svc,
  title: string,
  body: string,
): Promise<boolean> {
  const raw = (title.trim() || body.trim().split("\n")[0] || "")
    .replace(/\{\s*name\s*\}/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  if (!raw) return false;
  const { error } = await svc.from("offers").insert({
    text: raw,
    sort_order: -100,
    is_active: true,
    expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
  });
  return !error;
}

export async function sendPromotionCore(
  svc: Svc,
  input: SendPromotionInput,
): Promise<SendPromotionResult> {
  const channels = normalizeChannels(input.channels);
  if (!channels.inbox && !channels.push) {
    return { ok: false, error: "Turn on Notification, Inbox message, or both." };
  }

  const scheduledAt =
    input.scheduledAt && Date.parse(input.scheduledAt) > Date.now() + 60_000
      ? new Date(input.scheduledAt).toISOString()
      : null;
  const variations = (input.variations ?? [])
    .map((v) => v.trim())
    .filter(Boolean)
  const sendMoment = scheduledAt ? Date.parse(scheduledAt) : Date.now();
  const since = new Date(sendMoment - 24 * 60 * 60 * 1000).toISOString();
  const { data: recentPromos, error: lastErr } = await svc
    .from("promotions")
    .select("sent_at, channels")
    .gte("created_at", new Date(sendMoment - 8 * 24 * 60 * 60 * 1000).toISOString())
    .limit(100);
  const sentLast24h = ((recentPromos ?? []) as Array<{
    sent_at: string | null; channels: unknown;
  }>).filter((r) => {
    const t = r.sent_at ?? promoScheduledAt(r.channels);
    return t !== null && t >= since && Date.parse(t) <= sendMoment;
  }).length;
  if (lastErr) {
    return {
      ok: false,
      error: isMissingPromoSchema(lastErr) ? MIGRATION_HINT : "Could not check recent promotions. Try again.",
    };
  }
  const guard = promoDailyLimit(sentLast24h, input.overrideDailyLimit);
  if (!guard.allowed) return { ok: false, error: guard.reason! };

  const { players } = scheduledAt
    ? { players: [] as AudiencePlayer[] }
    : await fetchAudiencePlayers(svc);
  const audience = filterAudience(players, "all");
  if (!scheduledAt && audience.length === 0) {
    return { ok: false, error: "No customers yet." };
  }

  const { data: promo, error: promoErr } = await svc
    .from("promotions")
    .insert({
      title: input.title,
      body: input.body,
      // DB check constraint predates the "all" audience; the recipient
      // rows are the truth (everyone non-blocked).
      audience: "all_registered",
      channels: {
        ...channels,
        last_batch_at: null,
        ...(variations.length ? { variations } : {}),
        ...(scheduledAt
          ? { queue_state: "scheduled", scheduled_at: scheduledAt }
          : {}),
      },
      created_by: input.adminId,
      sent_at: scheduledAt ? null : new Date().toISOString(),
    })
    .select("id")
    .single();
  if (promoErr || !promo) {
    return {
      ok: false,
      error: isMissingPromoSchema(promoErr) ? MIGRATION_HINT : "Could not create the promotion. Try again.",
    };
  }
  const promotionId = (promo as { id: string }).id;

  if (scheduledAt) {
    return {
      ok: true, promotionId, recipients: 0, sentNow: 0, queuedRemaining: 0,
      inboxSent: 0, inboxFailed: 0, pushSent: 0, pushFailed: 0,
      pushNote: null, offerSet: false, scheduledAt,
      perHour: PROMO_PER_HOUR, estimatedMinutes: 0,
    };
  }

  const recipientRows = audience.map((p) => ({
    promotion_id: promotionId,
    player_id: p.id,
    status: "queued",
    push_status: channels.push ? "queued" : null,
    email_status: null,
  }));
  for (const part of chunk(recipientRows, 500)) {
    const { error } = await svc.from("promotion_recipients").insert(part);
    if (error) {
      return {
        ok: false,
        error: isMissingPromoSchema(error) ? MIGRATION_HINT : "Could not save the recipient list. Try again.",
      };
    }
  }

  // Notification on = the offer also lives inside the app, so players
  // who never allowed notifications still see it when they open it.
  const offerSet = channels.push
    ? await setOfferInApp(svc, input.title, input.body)
    : false;

  const first = await processPromotionQueueCore(svc);
  return {
    ok: true,
    promotionId,
    recipients: audience.length,
    sentNow: first.processed,
    queuedRemaining: first.remaining,
    inboxSent: first.inboxSent,
    inboxFailed: first.inboxFailed,
    pushSent: first.pushSent,
    pushFailed: first.pushFailed,
    pushNote: first.pushNote,
    offerSet,
    scheduledAt: null,
    perHour: PROMO_PER_HOUR,
    estimatedMinutes: estimatePromoMinutes(audience.length),
  };
}

/**
 * Send the next paced batch (oldest queued first, across promotions).
 * Global gate: one batch per PROMO_BATCH_INTERVAL_MS, tracked in
 * promotions.channels.last_batch_at — no new column needed. Rows are
 * claimed (queued -> sent) before delivery so two processors can
 * never send the same player twice.
 */
/** Activate due scheduled promotions: create recipients (audience at
 *  send time), set the in-app offer, hand over to the paced queue. */
async function activateDueScheduledPromotions(svc: Svc): Promise<void> {
  const { data } = await svc
    .from("promotions")
    .select("id, title, body, channels")
    .is("sent_at", null)
    .limit(20);
  const due = ((data ?? []) as Array<{
    id: string; title: string; body: string;
    channels: Record<string, unknown> | null;
  }>).filter((r) => isPromoDue(r.channels));
  for (const promo of due) {
    const { players } = await fetchAudiencePlayers(svc);
    const audience = filterAudience(players, "all");
    const channels = normalizeChannels({
      inbox: promo.channels?.inbox === true,
      push: promo.channels?.push === true,
      email: false,
    });
    // Claim first so two processors never double-create recipients.
    const { data: claimed } = await svc
      .from("promotions")
      .update({
        sent_at: new Date().toISOString(),
        channels: { ...(promo.channels ?? {}), queue_state: "sending" },
      })
      .eq("id", promo.id)
      .is("sent_at", null)
      .select("id");
    if (!claimed || claimed.length === 0) continue;
    const rows = audience.map((pl) => ({
      promotion_id: promo.id,
      player_id: pl.id,
      status: "queued",
      push_status: channels.push ? "queued" : null,
      email_status: null,
    }));
    for (const part of chunk(rows, 500)) {
      await svc.from("promotion_recipients").insert(part);
    }
    if (channels.push) await setOfferInApp(svc, promo.title, promo.body);
  }
}

export async function processPromotionQueueCore(
  svc: Svc,
): Promise<PromoQueueResult> {
  await activateDueScheduledPromotions(svc).catch(() => null);
  const empty: PromoQueueResult = {
    processed: 0, remaining: 0, waitMs: 0,
    inboxSent: 0, inboxFailed: 0, pushSent: 0, pushFailed: 0, pushNote: null,
  };
  // Which promotions still have queued recipients? Paused/cancelled
  // ones are skipped entirely — their players wait (pause) or were
  // dropped (cancel), other promotions keep sending.
  const { data: queuedPromos, error: qpError } = await svc
    .from("promotion_recipients")
    .select("promotion_id")
    .eq("status", "queued")
    .limit(2000);
  if (qpError || !queuedPromos || queuedPromos.length === 0) {
    return { ...empty, remaining: qpError ? 0 : 0 };
  }
  const queuedPromoIds = [
    ...new Set(
      (queuedPromos as Array<{ promotion_id: string }>).map(
        (r) => r.promotion_id,
      ),
    ),
  ];
  const { data: promoData } = await svc
    .from("promotions")
    .select("id, title, body, channels, created_at")
    .in("id", queuedPromoIds);
  const promoRows = (promoData ?? []) as Array<{
    id: string; title: string; body: string; created_at: string;
    channels: (Partial<PromoChannels> & { last_batch_at?: string | null }) | null;
  }>;
  const promoById = new Map(promoRows.map((r) => [r.id, r]));
  const activeIds = queuedPromoIds.filter(
    (id) => promoQueueState(promoById.get(id)?.channels) === "sending",
  );
  if (activeIds.length === 0) {
    // Everything queued is paused — nothing to send right now.
    return { ...empty, remaining: await queuedRemaining(svc) };
  }

  // Pacing gate from the most recent batch of any promotion (recent
  // window included, so a finished promotion still paces the next).
  const { data: recent } = await svc
    .from("promotions")
    .select("channels")
    .order("created_at", { ascending: false })
    .limit(20);
  const lastBatchAt = [
    ...promoRows.map((r) => r.channels?.last_batch_at ?? null),
    ...((recent ?? []) as Array<{
      channels: { last_batch_at?: string | null } | null;
    }>).map((r) => r.channels?.last_batch_at ?? null),
  ]
    .filter(Boolean)
    .sort()
    .at(-1) ?? null;
  const waitMs = nextBatchWaitMs(lastBatchAt);
  if (waitMs > 0) {
    return { ...empty, remaining: await queuedRemaining(svc), waitMs };
  }

  const { data: queued, error } = await svc
    .from("promotion_recipients")
    .select("id, promotion_id, player_id")
    .eq("status", "queued")
    .in("promotion_id", activeIds)
    .order("created_at", { ascending: true })
    .limit(PROMO_BATCH_SIZE);
  if (error || !queued || queued.length === 0) {
    return { ...empty, remaining: error ? 0 : await queuedRemaining(svc) };
  }
  const rows = queued as Array<{ id: string; promotion_id: string; player_id: string }>;

  // Claim first.
  const { data: claimed } = await svc
    .from("promotion_recipients")
    .update({ status: "sent" })
    .in("id", rows.map((r) => r.id))
    .eq("status", "queued")
    .select("id, promotion_id, player_id");
  const claimedRows = (claimed ?? []) as typeof rows;
  if (claimedRows.length === 0) {
    return { ...empty, remaining: await queuedRemaining(svc) };
  }

  // Stamp the batch time on each involved promotion.
  const nowIso = new Date().toISOString();
  for (const pid of new Set(claimedRows.map((r) => r.promotion_id))) {
    const promo = promoById.get(pid);
    await svc
      .from("promotions")
      .update({ channels: { ...(promo?.channels ?? {}), last_batch_at: nowIso } })
      .eq("id", pid);
  }

  const playerIds = [...new Set(claimedRows.map((r) => r.player_id))];
  const { data: playerData } = await svc
    .from("players")
    .select("id, display_name, is_online, last_seen_at, is_blocked")
    .in("id", playerIds);
  const playerById = new Map(
    ((playerData ?? []) as Array<{
      id: string; display_name: string; is_online: boolean | null;
      last_seen_at: string | null; is_blocked: boolean | null;
    }>).map((p) => [p.id, p]),
  );

  let inboxSent = 0;
  let inboxFailed = 0;
  let pushSent = 0;
  let pushFailed = 0;
  let pushNote: string | null = null;

  const byPromo = new Map<string, typeof claimedRows>();
  for (const r of claimedRows) {
    const list = byPromo.get(r.promotion_id) ?? [];
    list.push(r);
    byPromo.set(r.promotion_id, list);
  }

  for (const [promotionId, list] of byPromo) {
    const promo = promoById.get(promotionId);
    if (!promo) continue;
    const channels = normalizeChannels({
      inbox: promo.channels?.inbox === true,
      push: promo.channels?.push === true,
      email: false,
    });
    const live = list.filter((r) => playerById.get(r.player_id)?.is_blocked !== true);
    const bodies = promoVariations(promo.body, promo.channels);
    // Previous variation per customer (from their last promo inbox
    // message) is excluded from the random pick — no back-to-back.
    const avoidByPlayer = new Map<string, number>();
    if (bodies.length > 1) {
      const { data: lastPromoMsgs } = await svc
        .from("chat_messages")
        .select("player_id, body, created_at")
        .in("player_id", live.map((r) => r.player_id))
        .not("body->promo_id", "is", null)
        .order("created_at", { ascending: false })
        .limit(500);
      for (const m of (lastPromoMsgs ?? []) as Array<{
        player_id: string;
        body: { promo_variation?: unknown } | null;
      }>) {
        if (avoidByPlayer.has(m.player_id)) continue;
        const idx = m.body?.promo_variation;
        if (typeof idx === "number") avoidByPlayer.set(m.player_id, idx);
      }
    }
    const pickFor = new Map<string, number>();
    for (const r of live) {
      pickFor.set(
        r.player_id,
        pickVariationIndex(bodies.length, avoidByPlayer.get(r.player_id) ?? null),
      );
    }
    const bodyFor = (playerId: string) => bodies[pickFor.get(playerId) ?? 0];

    if (channels.inbox) {
      const messages = live.map((r) => ({
        player_id: r.player_id,
        sender: "admin",
        kind: "text",
        body: {
          text: personalize(bodyFor(r.player_id), playerById.get(r.player_id)?.display_name),
          promo_id: promotionId,
          promo_variation: pickFor.get(r.player_id) ?? 0,
        },
        is_read_by_player: false,
        is_read_by_admin: true,
      }));
      const { error: insErr } = await svc.from("chat_messages").insert(messages);
      if (!insErr) {
        inboxSent += messages.length;
      } else {
        for (const row of messages) {
          const { error: rowErr } = await svc.from("chat_messages").insert(row);
          if (!rowErr) inboxSent++;
          else inboxFailed++;
        }
      }
    }

    if (channels.push) {
      const cfg = vapidFromEnv();
      if (!cfg) {
        pushNote = "Notification is not configured yet (VAPID keys missing in Vercel).";
        await svc
          .from("promotion_recipients")
          .update({ push_status: "not_configured" })
          .in("id", list.map((r) => r.id));
      } else {
        const { data: subData } = await svc
          .from("push_subscriptions")
          .select("player_id, endpoint, p256dh, auth")
          .in("player_id", live.map((r) => r.player_id));
        const subs = (subData ?? []) as Array<{
          player_id: string; endpoint: string; p256dh: string; auth: string;
        }>;
        const byPlayer = new Map<string, typeof subs>();
        for (const s of subs) {
          const l = byPlayer.get(s.player_id) ?? [];
          l.push(s);
          byPlayer.set(s.player_id, l);
        }
        const perPlayer = new Map<string, boolean>();
        const gone: string[] = [];
        const jobs: Array<() => Promise<void>> = [];
        for (const r of live) {
          const player = playerById.get(r.player_id);
          // Inside the app right now: they see the offer/inbox land —
          // no phone buzz on top (anti-spam, 2026-12-26).
          if (playerInApp(player?.is_online, player?.last_seen_at)) {
            perPlayer.set(r.player_id, true);
            continue;
          }
          const list2 = byPlayer.get(r.player_id) ?? [];
          if (list2.length === 0) continue; // no subscription: cannot reach
          for (const sub of list2) {
            jobs.push(async () => {
              const result = await sendPush(
                sub,
                {
                  title: personalize(promo.title || "PlayVault", player?.display_name),
                  body: personalize(bodyFor(r.player_id), player?.display_name),
                  url: channels.inbox ? `/app/chat?promo=${promotionId}` : "/app",
                  tag: `promo-${promotionId}`,
                  promoId: promotionId,
                  playerId: r.player_id,
                },
                cfg,
              );
              if (result.ok) {
                pushSent++;
                perPlayer.set(r.player_id, true);
              } else {
                pushFailed++;
                if (!perPlayer.has(r.player_id)) perPlayer.set(r.player_id, false);
                if (result.gone) gone.push(sub.endpoint);
              }
            });
          }
        }
        for (const part of chunk(jobs, 10)) {
          await Promise.all(part.map((j) => j()));
        }
        if (gone.length > 0) {
          await svc.from("push_subscriptions").delete().in("endpoint", gone);
        }
        const inAppIds = list
          .filter((r) => {
            const p = playerById.get(r.player_id);
            return playerInApp(p?.is_online, p?.last_seen_at);
          })
          .map((r) => r.id);
        const noSubIds = list
          .filter(
            (r) =>
              !inAppIds.includes(r.id) && !perPlayer.has(r.player_id),
          )
          .map((r) => r.id);
        for (const [ids, status] of [
          [inAppIds, "in_app"],
          [noSubIds, "no_subscription"],
          [list.filter((r) => perPlayer.get(r.player_id) === true && !inAppIds.includes(r.id)).map((r) => r.id), "sent"],
          [list.filter((r) => perPlayer.get(r.player_id) === false).map((r) => r.id), "failed"],
        ] as Array<[string[], string]>) {
          if (ids.length === 0) continue;
          await svc
            .from("promotion_recipients")
            .update({ push_status: status })
            .in("id", ids);
        }
      }
    }
  }

  return {
    processed: claimedRows.length,
    remaining: await queuedRemaining(svc),
    waitMs: 0,
    inboxSent,
    inboxFailed,
    pushSent,
    pushFailed,
    pushNote,
  };
}

/**
 * Pause / Resume / Cancel one promotion's sending queue.
 * Pause holds the queued rows; Resume ("sending") continues from
 * exactly where it stopped. Cancel drops the unsent recipient rows
 * (messages already delivered stay in player chats) so the queue
 * count and 3-day cleanup stay truthful. State lives in
 * channels.queue_state — no SQL migration.
 */
export async function setPromotionQueueStateCore(
  svc: Svc,
  promotionId: string,
  state: PromoQueueState,
): Promise<
  | { ok: true; state: PromoQueueState; dropped: number; queued: number }
  | { ok: false; error: string }
> {
  const { data: promo, error } = await svc
    .from("promotions")
    .select("id, channels")
    .eq("id", promotionId)
    .maybeSingle();
  if (error || !promo) {
    return { ok: false, error: "Promotion not found. Refresh and try again." };
  }
  const channels =
    (promo as { channels: Record<string, unknown> | null }).channels ?? {};
  const { error: updErr } = await svc
    .from("promotions")
    .update({ channels: { ...channels, queue_state: state } })
    .eq("id", promotionId);
  if (updErr) {
    return { ok: false, error: "Could not update the queue. Try again." };
  }
  let dropped = 0;
  if (state === "cancelled") {
    const { data: removed } = await svc
      .from("promotion_recipients")
      .delete()
      .eq("promotion_id", promotionId)
      .eq("status", "queued")
      .select("id");
    dropped = (removed ?? []).length;
  }
  // Resume: nudge the queue right away (pacing gate still applies).
  if (state === "sending") {
    await processPromotionQueueCore(svc).catch(() => null);
  }
  const { count } = await svc
    .from("promotion_recipients")
    .select("id", { count: "exact", head: true })
    .eq("promotion_id", promotionId)
    .eq("status", "queued");
  return { ok: true, state, dropped, queued: count ?? 0 };
}

/**
 * Activity fallback so the queue never depends on the Promotions
 * page being open: any admin/player heartbeat may trigger the next
 * paced batch server-side (admin tab minimized/behind/closed does
 * not matter — players opening the app keep it moving too).
 * Module-level throttle keeps this to one check a minute per server
 * instance; the 5-minute pacing gate inside the core is the real
 * anti-spam limit. Never throws into the heartbeat.
 */
let lastActivityCheckAt = 0;
let lastRetentionCheckAt = 0;
export async function maybeProcessPromotionQueueOnActivity(
  svc: Svc,
): Promise<void> {
  const now = Date.now();
  if (now - lastActivityCheckAt < 60_000) return;
  lastActivityCheckAt = now;
  try {
    await processPromotionQueueCore(svc);
  } catch {
    /* queue retries on the next activity/cron tick */
  }
  // Chat retention rides the same heartbeat, at most once an hour
  // per server instance (the daily cron is the guaranteed run):
  // promo inbox messages past 10 days and conversation text past
  // 3 months delete rolling, so the database stays light on the
  // free plan while recent promos/conversation remain.
  if (now - lastRetentionCheckAt >= 60 * 60 * 1000) {
    lastRetentionCheckAt = now;
    await cleanupChatRetention(svc, now).catch(() => null);
  }
}

/* ── Email queue ─────────────────────────────────────────────────────── */

export interface EmailBatchResult {
  ok: boolean;
  processed: number;
  sent: number;
  failed: number;
  remaining: number;
  error: string | null;
}

async function ensureUnsubscribeToken(
  svc: Svc,
  playerId: string,
  existing: string | null,
): Promise<string> {
  if (existing) return existing;
  const token = randomBytes(24).toString("hex");
  await svc.from("players").update({ unsubscribe_token: token }).eq("id", playerId);
  return token;
}

export function promoEmailHtml(args: {
  title: string;
  bodyText: string;
  chatUrl: string;
  unsubscribeUrl: string;
}): string {
  const bodyHtml = escapeHtml(args.bodyText).replace(/\n/g, "<br>");
  return `<!doctype html><html><body style="margin:0;background:#0c1424;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:32px 20px">
  <div style="font-size:22px;font-weight:800;color:#D4AF37">PlayVault</div>
  ${args.title ? `<h1 style="color:#ffffff;font-size:20px;margin:18px 0 8px">${escapeHtml(args.title)}</h1>` : ""}
  <p style="color:#d7dce8;font-size:15px;line-height:1.6">${bodyHtml}</p>
  <p style="margin:24px 0"><a href="${args.chatUrl}" style="background:#D4AF37;color:#0c1424;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:999px">Open PlayVault chat</a></p>
  <p style="color:#8b93a7;font-size:12px;line-height:1.6">You are receiving this because you have a PlayVault account and chatted with our support team.
  <a href="${args.unsubscribeUrl}" style="color:#D4AF37">Unsubscribe from promotion emails</a>.</p>
</div></body></html>`;
}

/**
 * Send one throttled batch of queued promotion email. The admin page
 * loops this until the queue drains; /api/promo/email-batch lets a
 * cron do the same unattended. One batch per call is the throttle.
 */
export async function processEmailBatch(
  svc: Svc,
  limit = 50,
): Promise<EmailBatchResult> {
  const { data, error } = await svc
    .from("promotion_recipients")
    .select("id, promotion_id, player_id, status")
    .eq("email_status", "queued")
    .order("created_at", { ascending: true })
    .limit(Math.max(1, Math.min(limit, 100)));
  if (error) {
    return {
      ok: false,
      processed: 0,
      sent: 0,
      failed: 0,
      remaining: 0,
      error: isMissingPromoSchema(error) ? MIGRATION_HINT : "Could not read the email queue.",
    };
  }
  const rows = (data ?? []) as Array<{
    id: string;
    promotion_id: string;
    player_id: string;
    status: string;
  }>;

  const remainingCount = async (): Promise<number> => {
    const { count } = await svc
      .from("promotion_recipients")
      .select("id", { count: "exact", head: true })
      .eq("email_status", "queued");
    return count ?? 0;
  };

  if (rows.length === 0) {
    return { ok: true, processed: 0, sent: 0, failed: 0, remaining: 0, error: null };
  }
  if (!emailProvider()) {
    return {
      ok: false,
      processed: 0,
      sent: 0,
      failed: 0,
      remaining: await remainingCount(),
      error: EMAIL_NOT_CONFIGURED,
    };
  }

  const promoIds = [...new Set(rows.map((r) => r.promotion_id))];
  const playerIds = [...new Set(rows.map((r) => r.player_id))];
  const [{ data: promos }, { data: players }] = await Promise.all([
    svc.from("promotions").select("id, title, body").in("id", promoIds),
    svc
      .from("players")
      .select("id, display_name, email, email_unsubscribed, unsubscribe_token")
      .in("id", playerIds),
  ]);
  const promoById = new Map(
    ((promos ?? []) as Array<{ id: string; title: string; body: string }>).map(
      (p) => [p.id, p],
    ),
  );
  const playerById = new Map(
    (
      (players ?? []) as Array<{
        id: string;
        display_name: string;
        email: string | null;
        email_unsubscribed: boolean;
        unsubscribe_token: string | null;
      }>
    ).map((p) => [p.id, p]),
  );

  let sent = 0;
  let failed = 0;
  let firstError: string | null = null;
  for (const part of chunk(rows, 10)) {
    await Promise.all(
      part.map(async (row) => {
        const promo = promoById.get(row.promotion_id);
        const player = playerById.get(row.player_id);
        if (!promo || !player?.email) {
          failed++;
          await svc
            .from("promotion_recipients")
            .update({ email_status: "failed" })
            .eq("id", row.id);
          return;
        }
        if (player.email_unsubscribed) {
          await svc
            .from("promotion_recipients")
            .update({ email_status: "unsubscribed", status: "unsubscribed" })
            .eq("id", row.id);
          return;
        }
        const token = await ensureUnsubscribeToken(
          svc,
          player.id,
          player.unsubscribe_token,
        );
        const unsubscribeUrl = `${siteBaseUrl()}/unsubscribe?token=${token}`;
        const title = personalize(promo.title || "PlayVault", player.display_name);
        const bodyText = personalize(promo.body, player.display_name);
        const result = await sendEmail({
          to: player.email,
          subject: title,
          html: promoEmailHtml({
            title,
            bodyText,
            chatUrl: `${siteBaseUrl()}/app/chat?promo=${row.promotion_id}`,
            unsubscribeUrl,
          }),
          text: `${bodyText}\n\nOpen PlayVault chat: ${siteBaseUrl()}/app/chat?promo=${row.promotion_id}\nUnsubscribe: ${unsubscribeUrl}`,
          unsubscribeUrl,
        });
        if (result.ok) {
          sent++;
          await svc
            .from("promotion_recipients")
            .update({
              email_status: "sent",
              ...(row.status === "email_queued" ? { status: "email_sent" } : {}),
            })
            .eq("id", row.id);
        } else {
          failed++;
          firstError ??= result.error;
          await svc
            .from("promotion_recipients")
            .update({
              email_status: "failed",
              ...(row.status === "email_queued" ? { status: "email_failed" } : {}),
            })
            .eq("id", row.id);
        }
      }),
    );
  }

  return {
    ok: failed === 0,
    processed: rows.length,
    sent,
    failed,
    remaining: await remainingCount(),
    error: firstError,
  };
}

/* ── Opened / chatted stats ──────────────────────────────────────────── */

export async function markPromoOpened(
  svc: Svc,
  promotionId: string,
  playerId: string,
): Promise<void> {
  try {
    await svc
      .from("promotion_recipients")
      .update({ opened_at: new Date().toISOString(), status: "opened" })
      .eq("promotion_id", promotionId)
      .eq("player_id", playerId)
      .is("opened_at", null)
      .neq("status", "chatted");
  } catch {
    /* stats never break the chat */
  }
}

/** Player just sent a chat message: credit the latest promotion. */
export async function markPromoChatted(svc: Svc, playerId: string): Promise<void> {
  try {
    const { data } = await svc
      .from("promotion_recipients")
      .select("id, opened_at")
      .eq("player_id", playerId)
      .is("chatted_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return;
    const row = data as { id: string; opened_at: string | null };
    const now = new Date().toISOString();
    await svc
      .from("promotion_recipients")
      .update({
        chatted_at: now,
        status: "chatted",
        ...(row.opened_at ? {} : { opened_at: now }),
      })
      .eq("id", row.id);
  } catch {
    /* stats never break the chat */
  }
}

/* ── Player notify state ─────────────────────────────────────────────── */

export interface NotifyReport {
  /** Browser Notification.permission right now, if known. */
  permission?: ObservedPermission;
  /** Running as installed PWA (display-mode standalone / iOS flag). */
  installed?: boolean;
  /** Explicit outcome from a prompt the player just answered. */
  event?: NotifyEventType;
  userAgent?: string;
}

export async function applyNotifyReport(
  svc: Svc,
  playerId: string,
  report: NotifyReport,
): Promise<{ ok: boolean; error: string | null; status: NotifyStatus }> {
  const { data: player, error } = await svc
    .from("players")
    .select("notify_status, pwa_installed, notify_on_count, notify_off_count")
    .eq("id", playerId)
    .maybeSingle();
  if (error || !player) {
    return {
      ok: false,
      error: isMissingPromoSchema(error) ? MIGRATION_HINT : "Could not save notification state.",
      status: "unknown",
    };
  }
  const row = player as {
    notify_status: NotifyStatus;
    pwa_installed: boolean;
    notify_on_count: number;
    notify_off_count: number;
  };

  const events: NotifyEventType[] = [];
  if (report.event) {
    // Prompt outcomes still pass the dedupe mapping where it applies.
    if (report.event === "granted" || report.event === "on") {
      const mapped = eventForObservation(row.notify_status, "granted");
      if (mapped) events.push(mapped);
    } else if (report.event === "denied") {
      const mapped = eventForObservation(row.notify_status, "denied");
      if (mapped) events.push(mapped);
    } else if (report.event === "installed") {
      if (!row.pwa_installed) events.push("installed");
    } else {
      events.push(report.event); // install_dismissed / off as reported
    }
  }
  if (report.permission) {
    const mapped = eventForObservation(row.notify_status, report.permission);
    if (mapped && !events.includes(mapped)) events.push(mapped);
  }
  if (report.installed === true && !row.pwa_installed && !events.includes("installed")) {
    events.push("installed");
  }

  let status = row.notify_status;
  let onCount = row.notify_on_count;
  let offCount = row.notify_off_count;
  for (const e of events) {
    status = statusAfterEvent(status, e);
    if (e === "granted" || e === "on") onCount++;
    if (e === "off") offCount++;
  }

  if (events.length > 0) {
    await svc.from("notification_permission_events").insert(
      events.map((type) => ({
        player_id: playerId,
        type,
        meta: { user_agent: report.userAgent ?? null },
      })),
    );
  }
  const patch: Record<string, unknown> = {
    notify_status: status,
    notify_on_count: onCount,
    notify_off_count: offCount,
  };
  if (report.installed === true) patch.pwa_installed = true;
  if (events.length > 0) patch.last_notify_change = new Date().toISOString();
  // Even with no event, a first observation of "default" is worth
  // storing so the panel can tell "never asked" from "unknown".
  if (
    events.length === 0 &&
    row.notify_status === "unknown" &&
    report.permission === "default"
  ) {
    patch.notify_status = "default";
    status = "default";
  }
  const { error: updateErr } = await svc
    .from("players")
    .update(patch)
    .eq("id", playerId);
  if (updateErr) {
    return { ok: false, error: "Could not save notification state.", status };
  }
  return { ok: true, error: null, status };
}

export async function savePushSubscription(
  svc: Svc,
  playerId: string,
  sub: { endpoint: string; p256dh: string; auth: string },
  userAgent: string | null,
): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await svc.from("push_subscriptions").upsert(
    {
      player_id: playerId,
      endpoint: sub.endpoint,
      p256dh: sub.p256dh,
      auth: sub.auth,
      user_agent: userAgent,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: "endpoint" },
  );
  if (error) {
    return {
      ok: false,
      error: isMissingPromoSchema(error) ? MIGRATION_HINT : "Could not save the push subscription.",
    };
  }
  return { ok: true, error: null };
}

/* ── Per-player admin view ───────────────────────────────────────────── */

export interface PlayerNotifyView {
  status: NotifyStatus;
  installed: boolean;
  onCount: number;
  offCount: number;
  lastChangeAt: string | null;
  emailUnsubscribed: boolean;
  subscriptionCount: number;
  summary: NotifySummary;
  history: Array<{ type: NotifyEventType; createdAt: string }>;
  needsMigration: boolean;
}

export async function getPlayerNotify(
  svc: Svc,
  playerId: string,
): Promise<PlayerNotifyView> {
  const empty: PlayerNotifyView = {
    status: "unknown",
    installed: false,
    onCount: 0,
    offCount: 0,
    lastChangeAt: null,
    emailUnsubscribed: false,
    subscriptionCount: 0,
    summary: reducePermissionEvents([]),
    history: [],
    needsMigration: false,
  };
  // All three reads in ONE parallel round (was player, then events+subs
  // — two Mumbai round-trips before the section could render).
  const [{ data: player, error }, { data: events }, { count: subCount }] =
    await Promise.all([
      svc
        .from("players")
        .select(
          "notify_status, pwa_installed, notify_on_count, notify_off_count, last_notify_change, email_unsubscribed",
        )
        .eq("id", playerId)
        .maybeSingle(),
      svc
        .from("notification_permission_events")
        .select("type, created_at")
        .eq("player_id", playerId)
        .order("created_at", { ascending: false })
        .limit(200),
      svc
        .from("push_subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("player_id", playerId),
    ]);
  if (error || !player) {
    return { ...empty, needsMigration: isMissingPromoSchema(error) };
  }
  const p = player as {
    notify_status: NotifyStatus;
    pwa_installed: boolean;
    notify_on_count: number;
    notify_off_count: number;
    last_notify_change: string | null;
    email_unsubscribed: boolean;
  };
  const history = (
    (events ?? []) as Array<{ type: NotifyEventType; created_at: string }>
  ).map((e) => ({ type: e.type, createdAt: e.created_at }));
  return {
    status: p.notify_status,
    installed: p.pwa_installed,
    onCount: p.notify_on_count,
    offCount: p.notify_off_count,
    lastChangeAt: p.last_notify_change,
    emailUnsubscribed: p.email_unsubscribed,
    subscriptionCount: subCount ?? 0,
    summary: reducePermissionEvents(history),
    history,
    needsMigration: false,
  };
}
