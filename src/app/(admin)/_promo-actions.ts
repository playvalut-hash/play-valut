/**
 * Admin actions for promotions + notifications (2026-12-26).
 * Same contract as _actions.ts: session-bound admin check on every
 * call, service-role DB access, {ok, error} results for anything the
 * UI shows the agent (never a thrown raw error).
 */
"use server";

import { z } from "zod";

import { createServiceClient } from "@/lib/supabase/service";
import {
  chipText,
  type ChipKind,
  type PromoQueueState,
} from "@/lib/promotions";
import {
  cleanupOldPromotions,
  getPlayerNotify,
  getPromoTotals,
  listPromotions,
  previewAudience,
  processEmailBatch,
  processPromotionQueueCore,
  setPromotionQueueStateCore,
  type PromoQueueResult,
  sendPromotionCore,
  type EmailBatchResult,
  type PlayerNotifyView,
  type PromoTotals,
  type PromotionView,
} from "@/lib/promotions-server";
import { cleanupChatRetention } from "@/lib/chat-retention-server";
import { assertSessionMatches } from "./_auth";
import type { AdminRole } from "./_actions";

async function requireAdmin(adminId: string): Promise<{ id: string; role: AdminRole }> {
  await assertSessionMatches(adminId);
  const { data, error } = await createServiceClient()
    .from("admin_users")
    .select("id, role, is_active")
    .eq("id", adminId)
    .single();
  if (error || !data || data.is_active !== true) {
    throw new Error("Not authorized");
  }
  return { id: data.id as string, role: data.role as AdminRole };
}

export interface PromotionsOverview {
  totals: PromoTotals;
  promotions: PromotionView[];
  needsMigration: boolean;
  queueRemaining: number;
  pushConfigured: boolean;
  emailConfigured: boolean;
}

export async function getPromotionsOverview(
  adminId: string,
): Promise<PromotionsOverview> {
  await requireAdmin(adminId);
  const svc = createServiceClient();
  // 3-day history: drop older promotions + recipients before listing.
  await cleanupOldPromotions(svc);
  // Chat retention: old promo inbox messages (10 days) + old
  // conversation text (3 months), rolling batches, fail-soft.
  await cleanupChatRetention(svc);
  const [totals, list, queue] = await Promise.all([
    getPromoTotals(svc),
    listPromotions(svc),
    svc
      .from("promotion_recipients")
      .select("id", { count: "exact", head: true })
      .eq("status", "queued"),
  ]);
  return {
    totals,
    promotions: list.promotions,
    needsMigration: totals.needsMigration || list.needsMigration,
    queueRemaining: queue.count ?? 0,
    pushConfigured: Boolean(
      process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY,
    ),
    emailConfigured: Boolean(
      process.env.RESEND_API_KEY || process.env.SMTP_HOST,
    ),
  };
}

export async function previewPromotionAudience(
  adminId: string,
): Promise<{
  total: number;
  notifyOnCount: number;
  needsMigration: boolean;
}> {
  await requireAdmin(adminId);
  return previewAudience(createServiceClient());
}

const sendSchema = z.object({
  title: z.string().trim().max(120),
  body: z.string().trim().min(1, "Write the promotion message first").max(2000),
  variations: z.array(z.string().trim().max(2000)).max(50).optional(),
  scheduledAt: z.string().nullable().optional(),
  channels: z.object({
    notification: z.boolean(),
    inbox: z.boolean(),
  }),
  overrideDailyLimit: z.boolean(),
});

export async function sendPromotion(
  adminId: string,
  input: z.input<typeof sendSchema>,
): Promise<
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
  | { ok: false; error: string }
> {
  const me = await requireAdmin(adminId);
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid promotion" };
  }
  // Daily-limit override is super-admin only, whatever the client sent.
  const override =
    parsed.data.overrideDailyLimit && me.role === "super_admin";
  const result = await sendPromotionCore(createServiceClient(), {
    adminId: me.id,
    title: parsed.data.title,
    body: parsed.data.body,
    variations: parsed.data.variations ?? [],
    scheduledAt: parsed.data.scheduledAt ?? null,
    channels: {
      inbox: parsed.data.channels.inbox,
      push: parsed.data.channels.notification,
      email: false,
    },
    overrideDailyLimit: override,
  });
  if (result.ok) {
    console.info(
      JSON.stringify({
        scope: "admin",
        adminId: me.id,
        action: "promotion.send",
        detail: `${result.promotionId} recipients=${result.recipients}`,
        at: new Date().toISOString(),
      }),
    );
  }
  return result;
}

/** Send the next paced promotion batch if the 5-minute gate is open. */
export async function processPromotionQueue(
  adminId: string,
): Promise<PromoQueueResult> {
  await requireAdmin(adminId);
  return processPromotionQueueCore(createServiceClient());
}

/** Pause / Resume / Cancel one promotion's sending queue. */
export async function setPromotionQueueState(
  adminId: string,
  promotionId: string,
  state: PromoQueueState,
): Promise<
  | { ok: true; state: PromoQueueState; dropped: number; queued: number }
  | { ok: false; error: string }
> {
  await requireAdmin(adminId);
  if (!z.string().uuid().safeParse(promotionId).success) {
    return { ok: false, error: "Invalid promotion" };
  }
  if (state !== "sending" && state !== "paused" && state !== "cancelled" && state !== "scheduled") {
    return { ok: false, error: "Invalid queue action" };
  }
  return setPromotionQueueStateCore(
    createServiceClient(),
    promotionId,
    state,
  );
}

/** One throttled email batch (legacy queue; email channel removed). */
export async function processPromotionEmailQueue(
  adminId: string,
): Promise<EmailBatchResult> {
  await requireAdmin(adminId);
  return processEmailBatch(createServiceClient(), 50);
}

/**
 * Send a permission-request card into one player's chat. Stored as a
 * plain system row with a PVCHIP marker — no new chat kind needed, so
 * this works even before migration 0039/0033.
 */
export async function sendPermissionChip(
  adminId: string,
  playerId: string,
  kind: ChipKind,
): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdmin(adminId);
  if (!z.string().uuid().safeParse(playerId).success) {
    return { ok: false, error: "Invalid customer" };
  }
  if (kind !== "notify" && kind !== "install") {
    return { ok: false, error: "Invalid card" };
  }
  const { error } = await createServiceClient()
    .from("chat_messages")
    .insert({
      player_id: playerId,
      sender: "admin",
      kind: "system",
      body: { text: chipText(kind) },
      is_read_by_player: false,
      is_read_by_admin: true,
    });
  if (error) return { ok: false, error: "Could not send the card. Try again." };
  return { ok: true };
}

export async function getPlayerNotifyState(
  adminId: string,
  playerId: string,
): Promise<PlayerNotifyView> {
  await requireAdmin(adminId);
  z.string().uuid().parse(playerId);
  return getPlayerNotify(createServiceClient(), playerId);
}
