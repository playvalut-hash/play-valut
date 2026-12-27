/**
 * Player-side notification actions (2026-12-26): report permission /
 * installed state, save the push subscription, mark a promotion
 * opened. All fail soft — pre-migration or on any hiccup they return
 * {ok:false} and the player app carries on exactly as before.
 */
"use server";

import { headers } from "next/headers";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import {
  applyNotifyReport,
  markPromoOpened,
  savePushSubscription,
} from "@/lib/promotions-server";

type Result = { ok: true } | { ok: false; error: string };

async function currentPlayerId(): Promise<string | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

const reportSchema = z.object({
  permission: z.enum(["granted", "denied", "default"]).optional(),
  installed: z.boolean().optional(),
  event: z
    .enum(["granted", "denied", "off", "on", "installed", "install_dismissed"])
    .optional(),
});

export async function reportNotifyState(
  input: z.input<typeof reportSchema>,
): Promise<Result> {
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid report" };
  const playerId = await currentPlayerId();
  if (!playerId) return { ok: false, error: "Signed out" };
  const ua = (await headers()).get("user-agent");
  const result = await applyNotifyReport(createServiceClient(), playerId, {
    ...parsed.data,
    userAgent: ua ?? undefined,
  });
  return result.ok ? { ok: true } : { ok: false, error: result.error ?? "Failed" };
}

const subscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  p256dh: z.string().min(10).max(500),
  auth: z.string().min(5).max(200),
});

export async function savePushSubscriptionAction(
  input: z.input<typeof subscriptionSchema>,
): Promise<Result> {
  const parsed = subscriptionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid subscription" };
  const playerId = await currentPlayerId();
  if (!playerId) return { ok: false, error: "Signed out" };
  const ua = (await headers()).get("user-agent");
  const result = await savePushSubscription(
    createServiceClient(),
    playerId,
    parsed.data,
    ua,
  );
  return result.ok ? { ok: true } : { ok: false, error: result.error ?? "Failed" };
}

/** Player landed in chat from a push/email (?promo=ID): mark opened. */
export async function markPromotionOpened(promotionId: string): Promise<Result> {
  if (!z.string().uuid().safeParse(promotionId).success) {
    return { ok: false, error: "Invalid promotion" };
  }
  const playerId = await currentPlayerId();
  if (!playerId) return { ok: false, error: "Signed out" };
  await markPromoOpened(createServiceClient(), promotionId, playerId);
  return { ok: true };
}
