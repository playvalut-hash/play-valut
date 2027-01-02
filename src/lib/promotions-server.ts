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
  emailEligible,
  escapeHtml,
  eventForObservation,
  filterAudience,
  normalizeChannels,
  personalize,
  promoDayGuard,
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
  type RecipientStats,
} from "@/lib/promotions";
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
  createdAt: string;
  sentAt: string | null;
  stats: RecipientStats;
}

export async function listPromotions(
  svc: Svc,
): Promise<{ promotions: PromotionView[]; needsMigration: boolean }> {
  const { data, error } = await svc
    .from("promotions")
    .select("id, title, body, audience, channels, created_at, sent_at")
    .order("created_at", { ascending: false })
    .limit(50);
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
      createdAt: r.created_at,
      sentAt: r.sent_at,
      stats: summarizeRecipients(byPromo.get(r.id) ?? []),
    })),
  };
}

export async function previewAudience(
  svc: Svc,
  audience: Audience,
): Promise<{
  total: number;
  emailEligibleCount: number;
  notifyOnCount: number;
  needsMigration: boolean;
}> {
  const { players, needsMigration } = await fetchAudiencePlayers(svc);
  const picked = filterAudience(players, audience);
  return {
    total: picked.length,
    emailEligibleCount: picked.filter(emailEligible).length,
    notifyOnCount: picked.filter((p) => p.notifyStatus === "granted").length,
    needsMigration,
  };
}

/* ── Sending a promotion ─────────────────────────────────────────────── */

export interface SendPromotionInput {
  adminId: string;
  title: string;
  body: string;
  audience: Audience;
  channels: PromoChannels;
  /** Super-admin only; caller enforces the role. */
  overrideDailyLimit: boolean;
}

export type SendPromotionResult =
  | {
      ok: true;
      promotionId: string;
      recipients: number;
      inboxSent: number;
      inboxFailed: number;
      pushSent: number;
      pushFailed: number;
      pushNote: string | null;
      emailQueued: number;
    }
  | { ok: false; error: string };

export async function sendPromotionCore(
  svc: Svc,
  input: SendPromotionInput,
): Promise<SendPromotionResult> {
  // Inbox is mandatory: the promotion must show in every recipient's
  // chat on BOTH admin and customer side (user rule 2026-12-26).
  const channels = normalizeChannels(input.channels);

  // Once-a-day guard.
  const { data: last, error: lastErr } = await svc
    .from("promotions")
    .select("sent_at")
    .not("sent_at", "is", null)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastErr) {
    return {
      ok: false,
      error: isMissingPromoSchema(lastErr) ? MIGRATION_HINT : "Could not check recent promotions. Try again.",
    };
  }
  const guard = promoDayGuard(
    (last as { sent_at: string } | null)?.sent_at,
    Date.now(),
    input.overrideDailyLimit,
  );
  if (!guard.allowed) return { ok: false, error: guard.reason! };

  const { players } = await fetchAudiencePlayers(svc);
  const audience = filterAudience(players, input.audience);
  if (audience.length === 0) {
    return { ok: false, error: "No players match this audience yet." };
  }

  const { data: promo, error: promoErr } = await svc
    .from("promotions")
    .insert({
      title: input.title,
      body: input.body,
      audience: input.audience,
      channels,
      created_by: input.adminId,
      sent_at: new Date().toISOString(),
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

  // Recipient rows first, so stats exist even if a channel fails.
  const recipientRows = audience.map((p) => ({
    promotion_id: promotionId,
    player_id: p.id,
    status: channels.email && !channels.inbox && !channels.push
      ? "email_queued"
      : "queued",
    push_status: channels.push ? "queued" : null,
    email_status: channels.email
      ? emailEligible(p)
        ? "queued"
        : p.emailUnsubscribed
          ? "unsubscribed"
          : "skipped"
      : null,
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
  const emailQueued = recipientRows.filter(
    (r) => r.email_status === "queued",
  ).length;

  // Inbox: one personalised chat message per player, landing at the
  // bottom of their thread like any support message.
  let inboxSent = 0;
  let inboxFailed = 0;
  {
    const messages = audience.map((p) => ({
      player_id: p.id,
      sender: "admin",
      kind: "text",
      body: { text: personalize(input.body, p.displayName), promo_id: promotionId },
      is_read_by_player: false,
      is_read_by_admin: true,
    }));
    for (const part of chunk(messages, 500)) {
      const { error } = await svc.from("chat_messages").insert(part);
      if (!error) {
        inboxSent += part.length;
      } else {
        // One bad row must not lose the whole batch: retry row by row
        // and count failures plainly instead of silently dropping.
        for (const row of part) {
          const { error: rowErr } = await svc.from("chat_messages").insert(row);
          if (!rowErr) inboxSent++;
          else inboxFailed++;
        }
      }
    }
  }

  // Push: every subscription of every recipient who allowed it.
  let pushSent = 0;
  let pushFailed = 0;
  let pushNote: string | null = null;
  if (channels.push) {
    const cfg = vapidFromEnv();
    if (!cfg) {
      pushNote =
        "Push is not configured yet (VAPID keys missing in Vercel) — inbox/email still went out.";
      await svc
        .from("promotion_recipients")
        .update({ push_status: "not_configured" })
        .eq("promotion_id", promotionId);
    } else {
      const subs = await fetchAll<{
        player_id: string;
        endpoint: string;
        p256dh: string;
        auth: string;
      }>((from, to) =>
        svc
          .from("push_subscriptions")
          .select("player_id, endpoint, p256dh, auth")
          .in(
            "player_id",
            audience.map((p) => p.id),
          )
          .range(from, to) as never,
      );
      const byPlayer = new Map<string, typeof subs.rows>();
      for (const s of subs.rows) {
        const list = byPlayer.get(s.player_id) ?? [];
        list.push(s);
        byPlayer.set(s.player_id, list);
      }
      const nameById = new Map(audience.map((p) => [p.id, p.displayName]));
      // Anti-spam (2026-12-26): a player inside the app right now
      // sees the promotion land in chat — no phone buzz on top.
      const inAppIds = new Set(
        audience
          .filter((p) => playerInApp(p.isOnline, p.lastSeenAt))
          .map((p) => p.id),
      );
      const jobs: Array<() => Promise<void>> = [];
      const perPlayer = new Map<string, boolean>();
      const goneEndpoints: string[] = [];
      for (const [playerId, list] of byPlayer) {
        if (inAppIds.has(playerId)) continue;
        for (const sub of list) {
          jobs.push(async () => {
            const result = await sendPush(
              sub,
              {
                title: personalize(input.title || "PlayVault", nameById.get(playerId)),
                body: personalize(input.body, nameById.get(playerId)),
                url: `/app/chat?promo=${promotionId}`,
                tag: `promo-${promotionId}`,
                promoId: promotionId,
                playerId,
              },
              cfg,
            );
            if (result.ok) {
              pushSent++;
              perPlayer.set(playerId, true);
            } else {
              pushFailed++;
              if (!perPlayer.has(playerId)) perPlayer.set(playerId, false);
              if (result.gone) goneEndpoints.push(sub.endpoint);
            }
          });
        }
      }
      for (const part of chunk(jobs, 20)) {
        await Promise.all(part.map((j) => j()));
      }
      if (goneEndpoints.length > 0) {
        await svc
          .from("push_subscriptions")
          .delete()
          .in("endpoint", goneEndpoints);
      }
      const sentIds = [...perPlayer.entries()].filter(([, ok]) => ok).map(([id]) => id);
      const failedIds = [...perPlayer.entries()].filter(([, ok]) => !ok).map(([id]) => id);
      const noSubIds = audience
        .filter((p) => !byPlayer.has(p.id) && !inAppIds.has(p.id))
        .map((p) => p.id);
      for (const [ids, status] of [
        [sentIds, "sent"],
        [failedIds, "failed"],
        [noSubIds, "no_subscription"],
        [[...inAppIds], "in_app"],
      ] as Array<[string[], string]>) {
        for (const part of chunk(ids, 500)) {
          if (part.length === 0) continue;
          await svc
            .from("promotion_recipients")
            .update({ push_status: status })
            .eq("promotion_id", promotionId)
            .in("player_id", part);
        }
      }
      if (subs.rows.length === 0) {
        pushNote = "No player has a push subscription yet — ask them to turn on notifications.";
      }
    }
  }

  if (channels.inbox || channels.push) {
    await svc
      .from("promotion_recipients")
      .update({ status: "sent" })
      .eq("promotion_id", promotionId)
      .eq("status", "queued");
  }

  return {
    ok: true,
    promotionId,
    recipients: audience.length,
    inboxSent,
    inboxFailed,
    pushSent,
    pushFailed,
    pushNote,
    emailQueued,
  };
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
