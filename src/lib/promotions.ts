/**
 * Promotions + notifications — pure logic (2026-12-26).
 *
 * No DB, no env, no browser APIs: personalisation, audience filtering,
 * email eligibility, throttle batch planning, the once-a-day guard,
 * permission-event reduction and the chat-chip wire format all live
 * here so they are unit-testable and shared by admin, player and API
 * code. Server/DB work lives in promotions-server.ts.
 */

export type Audience =
  | "all"
  | "all_registered"
  | "regulars"
  | "inactive_7d"
  | "notify_on";

export const AUDIENCES: Array<{ value: Audience; label: string; hint: string }> = [
  {
    value: "all",
    label: "All customers",
    hint: "Every customer, registered or guest (blocked excluded)",
  },
  {
    value: "all_registered",
    label: "All registered customers",
    hint: "Everyone with an email account (guests excluded)",
  },
  {
    value: "regulars",
    label: "Regulars",
    hint: "Registered customers with a game account or a deposit",
  },
  {
    value: "inactive_7d",
    label: "Inactive 7+ days",
    hint: "Registered customers not seen in the last 7 days",
  },
  {
    value: "notify_on",
    label: "Notifications on",
    hint: "Everyone who allowed notifications (push reaches them)",
  },
];

export interface PromoChannels {
  inbox: boolean;
  push: boolean;
  email: boolean;
}

/**
 * Simple two-channel model (2027-01-02, supersedes 2026-12-26
 * inbox-always-on): Notification and/or Inbox message, admin picks.
 * Email is no longer a promotion channel, whatever the client sent.
 */
export function normalizeChannels(channels: PromoChannels): PromoChannels {
  return { inbox: channels.inbox === true, push: channels.push === true, email: false };
}

/**
 * Sending-queue state per promotion (2027-01-02), stored in the
 * promotions.channels jsonb (queue_state) so no SQL migration is
 * needed. "sending" = batches go out at the paced rate; "paused" =
 * queue held, Resume continues where it stopped; "cancelled" =
 * unsent recipients dropped, already-sent messages stay.
 */
export type PromoQueueState = "sending" | "paused" | "cancelled" | "scheduled";

export function promoQueueState(channels: unknown): PromoQueueState {
  if (channels && typeof channels === "object") {
    const s = (channels as { queue_state?: unknown }).queue_state;
    if (s === "paused" || s === "cancelled" || s === "scheduled") return s;
  }
  return "sending";
}

/* ── Scheduled promotions + message variations (2027-01-02) ──────────
 * Both live in promotions.channels jsonb — no SQL migration.
 * Scheduled: queue_state "scheduled" + scheduled_at ISO; recipients
 * are created only when due (audience = customers at send time), then
 * the normal paced queue takes over. Variations: channels.variations
 * holds extra message bodies; each customer gets one variation so
 * 1500 customers do not all receive identical text (spam signal for
 * Chrome/Google and for customers). Unlimited variation boxes, random
 * pick per customer, previous variation excluded when known.
 */

export function promoScheduledAt(channels: unknown): string | null {
  if (channels && typeof channels === "object") {
    const s = (channels as { scheduled_at?: unknown }).scheduled_at;
    if (typeof s === "string" && Number.isFinite(Date.parse(s))) return s;
  }
  return null;
}

export function isPromoDue(
  channels: unknown,
  now: number = Date.now(),
): boolean {
  if (promoQueueState(channels) !== "scheduled") return false;
  const at = promoScheduledAt(channels);
  return at !== null && Date.parse(at) <= now;
}

/** All message bodies for a promotion: main body first, then extras. */
export function promoVariations(body: string, channels: unknown): string[] {
  const extras =
    channels && typeof channels === "object"
      ? (channels as { variations?: unknown }).variations
      : null;
  const list = [body];
  if (Array.isArray(extras)) {
    for (const v of extras) {
      if (typeof v === "string" && v.trim()) {
        list.push(v);
      }
    }
  }
  return list;
}

/**
 * Random variation pick (like the extension auto-send variations):
 * every customer gets a random one; when the customer's previous
 * variation index is known it is excluded, so no back-to-back repeat.
 */
export function pickVariationIndex(
  count: number,
  avoidIndex: number | null = null,
  rng: () => number = Math.random,
): number {
  if (count <= 1) return 0;
  const choices = Array.from({ length: count }, (_, i) => i).filter(
    (i) => i !== avoidIndex,
  );
  return choices[Math.floor(rng() * choices.length)] ?? 0;
}

/* ── Safe pacing (2027-01-02) ────────────────────────────────────────
 * Never one giant burst: 50 players every 5 minutes = 600/hour.
 * Each player still gets only ONE message per promotion, personalised
 * with {name}; players inside the app get no push buzz. 1500 players
 * finish in ~2.5 hours, so up to 3 promotions a day stays feasible
 * without looking like spam to Chrome/Google or to players.
 */
export const PROMO_BATCH_SIZE = 50;
export const PROMO_BATCH_INTERVAL_MS = 5 * 60 * 1000;
export const PROMO_PER_HOUR =
  PROMO_BATCH_SIZE * (60 * 60 * 1000 / PROMO_BATCH_INTERVAL_MS); // 600
export const PROMO_MAX_PER_DAY = 3;

/** Ms to wait before the next batch may go out (0 = send now). */
export function nextBatchWaitMs(
  lastBatchAt: string | null | undefined,
  now: number = Date.now(),
): number {
  if (!lastBatchAt) return 0;
  const t = Date.parse(lastBatchAt);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, PROMO_BATCH_INTERVAL_MS - (now - t));
}

/** Rough minutes for `count` recipients at the safe rate. */
export function estimatePromoMinutes(count: number): number {
  if (count <= PROMO_BATCH_SIZE) return 0;
  return Math.ceil((count - PROMO_BATCH_SIZE) / PROMO_BATCH_SIZE) * 5;
}

/* ── History retention (2027-01-02) ──────────────────────────────────
 * Past promotions are kept for 3 days only — in the admin list AND in
 * the database. Older promotions (with their recipient rows, via the
 * FK cascade) are auto-deleted so the tables never grow without
 * bound: at max 3 promotions/day that is ~9 promotions of history.
 * A promotion still sitting in the sending queue is never deleted,
 * however old — unsent players must not silently lose the message.
 * The inbox chat messages themselves follow the chat-retention
 * rule (chat-retention.ts): promo messages delete rolling after
 * 10 days, newer promos and real conversation stay.
 */
export const PROMO_HISTORY_DAYS = 3;

/** ISO cutoff: promotions created before this are out of history. */
export function promoHistoryCutoffIso(now: number = Date.now()): string {
  return new Date(now - PROMO_HISTORY_DAYS * DAY_MS).toISOString();
}

export function isWithinPromoHistory(
  createdAt: string,
  now: number = Date.now(),
): boolean {
  const t = Date.parse(createdAt);
  return Number.isFinite(t) && now - t < PROMO_HISTORY_DAYS * DAY_MS;
}

/**
 * Which old promotions may be deleted now: created before the cutoff
 * and with no queued recipients left.
 */
export function promotionsToDelete(
  rows: Array<{ id: string; createdAt: string }>,
  queuedPromotionIds: ReadonlySet<string>,
  now: number = Date.now(),
): string[] {
  return rows
    .filter(
      (r) => !isWithinPromoHistory(r.createdAt, now) && !queuedPromotionIds.has(r.id),
    )
    .map((r) => r.id);
}

export type NotifyStatus =
  | "unknown"
  | "granted"
  | "denied"
  | "default"
  | "off";

export type NotifyEventType =
  | "granted"
  | "denied"
  | "off"
  | "on"
  | "installed"
  | "install_dismissed";

/** The player shape audience filtering needs (server builds this). */
export interface AudiencePlayer {
  id: string;
  displayName: string;
  email: string | null;
  isBlocked: boolean;
  notifyStatus: NotifyStatus;
  pwaInstalled: boolean;
  emailUnsubscribed: boolean;
  hasAccount: boolean;
  hasDeposit: boolean;
  hasChatted: boolean;
  lastSeenAt: string | null;
  /** Visible-heartbeat flag: true + fresh lastSeenAt = inside the
   *  app right now, so promotion push is suppressed (anti-spam). */
  isOnline?: boolean;
  createdAt: string;
}

/* ── Personalisation ─────────────────────────────────────────────────── */

/** First name for greetings; falls back to "friend" for blank names. */
export function firstName(displayName: string | null | undefined): string {
  const first = (displayName ?? "").trim().split(/\s+/)[0] ?? "";
  return first || "friend";
}

/**
 * Replace {name} (any case, optional spaces) with the player's first
 * name. Unknown placeholders are left untouched so a typo is visible
 * in the preview instead of silently vanishing.
 */
export function personalize(
  template: string,
  displayName: string | null | undefined,
): string {
  return template.replace(/\{\s*name\s*\}/gi, firstName(displayName));
}

/* ── Audience ────────────────────────────────────────────────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;

export function isRegistered(p: AudiencePlayer): boolean {
  return typeof p.email === "string" && p.email.includes("@");
}

/**
 * Who a promotion goes to. Blocked players are ALWAYS excluded.
 * Registered audiences exclude guests (no email); notify_on includes
 * any customer who granted permission, guest or registered — push and
 * inbox both reach them.
 */
export function filterAudience(
  players: AudiencePlayer[],
  audience: Audience,
  now: number = Date.now(),
): AudiencePlayer[] {
  return players.filter((p) => {
    if (p.isBlocked) return false;
    switch (audience) {
      case "all":
        return true; // everyone non-blocked, guest or registered
      case "all_registered":
        return isRegistered(p);
      case "regulars":
        return isRegistered(p) && (p.hasAccount || p.hasDeposit);
      case "inactive_7d": {
        if (!isRegistered(p)) return false;
        const seen = p.lastSeenAt ?? p.createdAt;
        const t = Date.parse(seen);
        return Number.isFinite(t) && now - t >= 7 * DAY_MS;
      }
      case "notify_on":
        return p.notifyStatus === "granted";
      default:
        return false;
    }
  });
}

/**
 * Email is the strictest channel (anti-spam): only registered players
 * who have actually chatted with support, never unsubscribed, never
 * blocked. Inbox/push do not need this gate.
 */
export function emailEligible(p: AudiencePlayer): boolean {
  return (
    !p.isBlocked &&
    isRegistered(p) &&
    p.hasChatted &&
    !p.emailUnsubscribed
  );
}

/* ── Throttling ──────────────────────────────────────────────────────── */

export interface BatchPlan {
  index: number;
  start: number;
  end: number; // exclusive
  size: number;
  /** Suggested wait before this batch, ms (0 for the first). */
  delayBeforeMs: number;
}

/**
 * Split `count` sends into throttled batches. Email providers (and
 * spam filters) punish one giant burst; the email-batch route sends
 * one batch per call and the caller waits between calls.
 */
export function planBatches(
  count: number,
  batchSize = 50,
  delayMs = 60_000,
): BatchPlan[] {
  if (count <= 0) return [];
  const size = Math.max(1, Math.floor(batchSize));
  const plans: BatchPlan[] = [];
  for (let start = 0, index = 0; start < count; start += size, index++) {
    const end = Math.min(count, start + size);
    plans.push({
      index,
      start,
      end,
      size: end - start,
      delayBeforeMs: index === 0 ? 0 : delayMs,
    });
  }
  return plans;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const n = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/* ── Once-a-day guard ────────────────────────────────────────────────── */

/**
 * Max one promotion per day (anti-spam). `lastSentAt` is the most
 * recent sent promotion; a super-admin override bypasses the guard.
 */
export function promoDayGuard(
  lastSentAt: string | null | undefined,
  now: number = Date.now(),
  override = false,
): { allowed: boolean; reason: string | null } {
  if (override) return { allowed: true, reason: null };
  if (!lastSentAt) return { allowed: true, reason: null };
  const t = Date.parse(lastSentAt);
  if (!Number.isFinite(t)) return { allowed: true, reason: null };
  if (now - t < DAY_MS) {
    return {
      allowed: false,
      reason:
        "A promotion was already sent in the last 24 hours. " +
        "To protect deliverability, only one promotion per day is allowed.",
    };
  }
  return { allowed: true, reason: null };
}

/** Max PROMO_MAX_PER_DAY promotions per rolling 24h (anti-spam). */
export function promoDailyLimit(
  sentLast24h: number,
  override = false,
): { allowed: boolean; reason: string | null } {
  if (override || sentLast24h < PROMO_MAX_PER_DAY) {
    return { allowed: true, reason: null };
  }
  return {
    allowed: false,
    reason:
      `Already ${PROMO_MAX_PER_DAY} promotions in the last 24 hours. ` +
      "Sending more risks Chrome marking notifications as spam — wait, or use the super-admin override.",
  };
}

/* ── Permission events ───────────────────────────────────────────────── */

export interface NotifyEvent {
  type: NotifyEventType;
  createdAt: string;
}

export interface NotifySummary {
  status: NotifyStatus;
  installed: boolean;
  onCount: number;
  offCount: number;
  deniedCount: number;
  grantedCount: number;
  installedCount: number;
  installDismissedCount: number;
  totalEvents: number;
  lastChangeAt: string | null;
  /** When notifications last turned on (granted/on), if ever. */
  lastOnAt: string | null;
  /** When notifications last turned off, if ever. */
  lastOffAt: string | null;
}

/**
 * Fold a player's event history (any order) into the snapshot the
 * admin panel shows: current status, installed, on/off counts and
 * when each last happened.
 */
export function reducePermissionEvents(events: NotifyEvent[]): NotifySummary {
  const sorted = [...events].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
  const s: NotifySummary = {
    status: "unknown",
    installed: false,
    onCount: 0,
    offCount: 0,
    deniedCount: 0,
    grantedCount: 0,
    installedCount: 0,
    installDismissedCount: 0,
    totalEvents: sorted.length,
    lastChangeAt: null,
    lastOnAt: null,
    lastOffAt: null,
  };
  for (const e of sorted) {
    switch (e.type) {
      case "granted":
        s.grantedCount++;
        s.onCount++;
        s.status = "granted";
        s.lastOnAt = e.createdAt;
        s.lastChangeAt = e.createdAt;
        break;
      case "on":
        s.onCount++;
        s.status = "granted";
        s.lastOnAt = e.createdAt;
        s.lastChangeAt = e.createdAt;
        break;
      case "off":
        s.offCount++;
        s.status = "off";
        s.lastOffAt = e.createdAt;
        s.lastChangeAt = e.createdAt;
        break;
      case "denied":
        s.deniedCount++;
        if (s.status !== "granted") s.status = "denied";
        s.lastChangeAt = e.createdAt;
        break;
      case "installed":
        s.installedCount++;
        s.installed = true;
        s.lastChangeAt = e.createdAt;
        break;
      case "install_dismissed":
        s.installDismissedCount++;
        s.lastChangeAt = e.createdAt;
        break;
    }
  }
  return s;
}

export type ObservedPermission = "granted" | "denied" | "default";

/**
 * Decide which history event (if any) an observed browser permission
 * represents, given the stored status. This is how "turned off in
 * browser settings" is detected: the app opens, permission reads
 * denied/default while we last knew granted → an `off` event.
 * Repeated identical observations record nothing (no history spam).
 */
export function eventForObservation(
  prev: NotifyStatus,
  observed: ObservedPermission,
): NotifyEventType | null {
  if (observed === "granted") {
    if (prev === "granted") return null;
    if (prev === "off" || prev === "denied") return "on";
    return "granted"; // unknown / default → first grant
  }
  if (observed === "denied") {
    if (prev === "granted") return "off";
    if (prev === "denied") return null;
    return "denied";
  }
  // observed default (never asked, or reset in browser settings)
  if (prev === "granted") return "off";
  return null;
}

/** Status to store after an event is recorded. */
export function statusAfterEvent(
  prev: NotifyStatus,
  event: NotifyEventType,
): NotifyStatus {
  switch (event) {
    case "granted":
    case "on":
      return "granted";
    case "off":
      return "off";
    case "denied":
      return prev === "granted" ? prev : "denied";
    default:
      return prev; // installed / install_dismissed don't move permission
  }
}

/* ── Chat permission chips ─────────────────────────────────────────────
 * Agents send these as ordinary chat rows (kind "system") whose body
 * text starts with a marker, so no new chat kind / migration is
 * needed for the chip itself. The player chat renders the marker as
 * a gold card with a real button; the admin thread renders a label.
 */
export type ChipKind = "notify" | "install";

export const CHIP_PREFIX = "PVCHIP:";

export function chipText(kind: ChipKind): string {
  return `${CHIP_PREFIX}${kind}`;
}

export function parseChip(text: string | null | undefined): ChipKind | null {
  if (!text || !text.startsWith(CHIP_PREFIX)) return null;
  const kind = text.slice(CHIP_PREFIX.length).trim();
  return kind === "notify" || kind === "install" ? kind : null;
}

export function chipAdminLabel(kind: ChipKind): string {
  return kind === "notify"
    ? "Sent a “Turn on notifications” card"
    : "Sent an “Add to home screen” card";
}

/* ── Recipient stats ─────────────────────────────────────────────────── */

export interface RecipientRow {
  status: string;
  push_status?: string | null;
  email_status?: string | null;
  opened_at?: string | null;
  chatted_at?: string | null;
}

export interface RecipientStats {
  total: number;
  queued: number;
  inboxSent: number;
  pushSent: number;
  pushFailed: number;
  emailQueued: number;
  emailSent: number;
  emailFailed: number;
  opened: number;
  chatted: number;
  unsubscribed: number;
}

export function summarizeRecipients(
  rows: RecipientRow[],
  channels?: { inbox?: boolean },
): RecipientStats {
  const s: RecipientStats = {
    total: rows.length,
    queued: 0,
    inboxSent: 0,
    pushSent: 0,
    pushFailed: 0,
    emailQueued: 0,
    emailSent: 0,
    emailFailed: 0,
    opened: 0,
    chatted: 0,
    unsubscribed: 0,
  };
  for (const r of rows) {
    if (r.status === "queued") s.queued++;
    if (
      channels?.inbox !== false &&
      r.status !== "queued" &&
      r.status !== "unsubscribed"
    )
      s.inboxSent++;
    if (r.push_status === "sent") s.pushSent++;
    if (r.push_status === "failed") s.pushFailed++;
    if (r.email_status === "queued") s.emailQueued++;
    if (r.email_status === "sent") s.emailSent++;
    if (r.email_status === "failed") s.emailFailed++;
    if (r.opened_at || r.status === "opened" || r.status === "chatted") s.opened++;
    if (r.chatted_at || r.status === "chatted") s.chatted++;
    if (r.status === "unsubscribed" || r.email_status === "unsubscribed") {
      s.unsubscribed++;
    }
  }
  return s;
}

/* ── Email helpers ───────────────────────────────────────────────────── */

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
